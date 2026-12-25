import { useCallback, useEffect, useRef, useState } from 'react'
import { cleanCalendar, isTracker, isVisitDays, sampleTrackers, type AppData, type Tracker } from './logic'

// Data is always kept in this browser. When the page is hosted as a Claude
// artifact it is also saved to the viewer's private store there, one document
// per tracker, so the same list shows on their phone and computer.

type Snap = { id: string; data(): Record<string, unknown> | undefined }
type QuerySnap = { docs: Snap[]; metadata: { fromCache: boolean } }
type Collection = {
  doc(id: string): { set(d: object): Promise<void>; delete(): Promise<void> }
  get(): Promise<QuerySnap>
  onSnapshot(next: (s: QuerySnap) => void, error: (e: unknown) => void): () => void
}
type ClaudeHost = {
  use(name: 'db'): Promise<{ collection(path: string): Collection } | null>
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>
  use(name: 'mcp'): Promise<{ callTool(server: string, tool: string, input: object): Promise<{ payload?: unknown }> } | null>
  use(name: 'downloads'): Promise<{ save(f: { filename: string; data: string }): Promise<unknown> } | null>
}
declare global {
  interface Window { claude?: ClaudeHost }
}

export type SaveState = 'connecting' | 'synced' | 'saving' | 'local' | 'failed'

const KEY = 'every-so-often:v1'
const SETTINGS = 'settings'
const CALENDAR = 'calendar'
const WAIT_MS = 10_000

const clean = (trackers: unknown, visitDays: unknown, calendar: unknown): AppData => ({
  trackers: Array.isArray(trackers) ? trackers.filter(isTracker) : [],
  visitDays: isVisitDays(visitDays) ? visitDays : [2, 5],
  calendar: cleanCalendar(calendar),
})

function readLocal(): AppData | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return raw ? clean(raw.trackers, raw.visitDays, raw.calendar) : null
  } catch {
    return null
  }
}
function writeLocal(d: AppData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(d))
    return true
  } catch {
    return false
  }
}

/** Object keys in a fixed order, since a store may hand them back in another. */
const canon = (v: unknown) => JSON.stringify(v, (_, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)
const same = (a: unknown, b: unknown) => canon(a) === canon(b)
/** Trackers come back from the store in id order. */
const sorted = (d: AppData): AppData => ({ ...d, trackers: [...d.trackers].sort((a, b) => (a.id < b.id ? -1 : 1)) })

export function useStore(today: string) {
  const [data, setData] = useState<AppData>(() => readLocal() ?? clean(sampleTrackers(today), null, null))
  const [state, setState] = useState<SaveState>(window.claude?.use ? 'connecting' : 'local')
  /** Counts changes made on this device. */
  const [edits, setEdits] = useState(0)
  const current = useRef(data)
  const remote = useRef<Collection | null>(null)
  /** What the remote store is known to hold; null until its first confirmed answer says it is empty. */
  const saved = useRef<AppData | null>(null)
  const busy = useRef(false)
  const missed = useRef(false)

  const show = useCallback((d: AppData) => {
    current.current = d
    setData(d)
    return writeLocal(d)
  }, [])

  const accept = useCallback((snap: QuerySnap) => {
    const settings = snap.docs.find((d) => d.id === SETTINGS)?.data()
    // No settings document means nothing has ever been saved here: keep what is on screen.
    if (!settings) return
    const d = clean(
      snap.docs.filter((x) => x.id !== SETTINGS && x.id !== CALENDAR).map((x) => x.data()),
      settings.visitDays, snap.docs.find((x) => x.id === CALENDAR)?.data())
    saved.current = d
    if (!same(sorted(d), sorted(current.current))) show(d)
  }, [show])

  /** Sends differences one at a time until the store matches the screen. */
  const push = useCallback(async () => {
    const col = remote.current
    if (!col || busy.current) return
    busy.current = true
    setState('saving')
    try {
      while (!saved.current || !same(saved.current, current.current)) {
        const target = current.current
        const before = saved.current
        const old = new Map(before?.trackers.map((t) => [t.id, t]))
        for (const t of target.trackers) {
          if (!same(old.get(t.id), t)) await col.doc(t.id).set(JSON.parse(JSON.stringify(t)))
          old.delete(t.id)
        }
        for (const id of old.keys()) await col.doc(id).delete()
        if (!same(before?.calendar, target.calendar)) await col.doc(CALENDAR).set(JSON.parse(JSON.stringify(target.calendar)))
        // Written last on a first save, so a half-finished one is not mistaken for a full list.
        if (!before || !same(before.visitDays, target.visitDays)) await col.doc(SETTINGS).set({ visitDays: target.visitDays })
        saved.current = target
      }
      setState('synced')
    } catch {
      setState('failed')
    }
    busy.current = false
    if (missed.current) {
      missed.current = false
      const snap = await col.get().catch(() => null)
      if (snap && !snap.metadata.fromCache && !busy.current && same(saved.current, current.current)) accept(snap)
    }
  }, [accept])

  useEffect(() => {
    const host = window.claude
    if (!host?.use) return
    let stop = () => {}
    let ended = false
    const giveUp = () => { ended = true; stop(); setState((s) => (s === 'connecting' ? 'local' : s)) }
    const timer = setTimeout(giveUp, WAIT_MS)
    ;(async () => {
      const [db, user] = await Promise.all([host.use('db'), host.use('user')])
      const id = await user?.id()
      if (ended) return
      if (!db || !id) { clearTimeout(timer); giveUp(); return }
      const col = db.collection(`data/users/${id}`)
      stop = col.onSnapshot(
        (snap) => {
          if (snap.metadata.fromCache || ended) return
          if (!remote.current) {
            clearTimeout(timer)
            remote.current = col
            setState('synced')
          }
          if (busy.current) { missed.current = true; return }
          accept(snap)
        },
        () => { clearTimeout(timer); remote.current = null; setState('failed') },
      )
    })().catch(() => { clearTimeout(timer); giveUp() })
    return () => { ended = true; clearTimeout(timer); stop(); remote.current = null }
  }, [accept])

  const update = useCallback((change: (d: AppData) => AppData, opts?: { quiet: boolean }) => {
    if (!opts?.quiet) setEdits((n) => n + 1)
    const ok = show(change(current.current))
    if (remote.current) void push()
    else if (!ok) setState('failed')
  }, [push, show])

  const updateTracker = useCallback((id: string, change: (t: Tracker) => Tracker) => {
    update((d) => ({ ...d, trackers: d.trackers.map((t) => (t.id === id ? change(t) : t)) }))
  }, [update])

  const read = useCallback(() => current.current, [])
  return { data, state, edits, read, update, updateTracker, retry: push }
}

/** Saves a file, or returns false when this view can't. */
export async function saveFile(filename: string, text: string, type: string): Promise<boolean> {
  if (window.claude?.use) {
    const downloads = await window.claude.use('downloads')
    if (!downloads) return false
    await downloads.save({ filename, data: text })
    return true
  }
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
