import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, describeInterval, statusOf, todayLocal, type AppData, type CalendarState, type Tracker } from './logic'
import type { useStore } from './store'

// Keeps one Google Calendar event per tracker, through the viewer's own Google
// Calendar connector. The calendar app then does the alerting, which works on
// iPhone and Android with this page closed.
//
// Events are matched by the id we stored, or failing that by the "Ref" line in
// their description, so nothing the app did not create is ever touched.

const SERVER = 'Google Calendar'
const MAX_LEAD_DAYS = 28 // Google's limit for a reminder

type Call = (tool: string, input: object) => Promise<unknown>
export type CalendarEvent = {
  summary: string; description: string; startTime: string; endTime: string
  availability: string; overrideReminders: { method: string; minutes: number }[]
}

const refLine = (id: string) => `Ref ${id}`
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function eventFor(t: Tracker, today: string, now: string, time: string): CalendarEvent {
  const { due } = statusOf(t, today)
  // An alert in the past never rings, so an overdue item moves to the next chance.
  const day = due >= today ? due : now < time ? today : addDays(today, 1)
  const start = new Date(`${day}T${time}:00Z`)
  const minutes = [...new Set([0, Math.min(t.remindDays, MAX_LEAD_DAYS) * 1440])]
  return {
    summary: t.title,
    description: [describeInterval(t), escapeHtml(t.notes), 'From Every so often. Mark it done there and this moves to the next date.', refLine(t.id)]
      .filter(Boolean).join('\n'),
    startTime: start.toISOString().slice(0, 19),
    endTime: new Date(+start + 15 * 60_000).toISOString().slice(0, 19),
    availability: 'AVAILABILITY_FREE',
    overrideReminders: minutes.map((m) => ({ method: 'popup', minutes: m })),
  }
}

/** Short fingerprint of what was last sent, so an unchanged event costs no call. */
function fingerprint(e: CalendarEvent): string {
  let a = 0x811c9dc5
  let b = 5381
  for (const ch of JSON.stringify(e)) {
    const c = ch.codePointAt(0)!
    a = Math.imul(a ^ c, 0x01000193)
    b = (Math.imul(b, 33) + c) | 0
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

type Step =
  | { kind: 'create' | 'update'; id: string; event: CalendarEvent; sig: string; eventId?: string }
  | { kind: 'delete'; id: string; eventId: string }

export function nextStep(d: AppData, today: string, now: string): Step | null {
  const { on, time, events } = d.calendar
  const wanted = on ? d.trackers.filter((t) => !t.finished) : []
  const ids = new Set(wanted.map((t) => t.id))
  for (const [id, e] of Object.entries(events)) if (!ids.has(id)) return { kind: 'delete', id, eventId: e.id }
  for (const t of wanted) {
    const event = eventFor(t, today, now, time)
    const sig = fingerprint(event)
    const known = events[t.id]
    if (!known) return { kind: 'create', id: t.id, event, sig }
    if (known.sig !== sig) return { kind: 'update', id: t.id, event, sig, eventId: known.id }
  }
  return null
}

const isGone = (e: unknown) => {
  const { code, message } = (e ?? {}) as { code?: string; message?: string }
  return code === 'tool_error' && /not.?found|404|410|been deleted|resource.*gone/i.test(message ?? '')
}
const idOf = (payload: unknown) => {
  const id = (payload as { id?: unknown } | null)?.id
  if (typeof id !== 'string' || !id) throw { code: 'bad_reply', message: 'No event id in the reply.' }
  return id
}

/** Our events for one tracker already in the calendar, e.g. after a reply that never arrived. */
async function findExisting(call: Call, id: string, event: CalendarEvent, today: string): Promise<string[]> {
  const found: string[] = []
  let pageToken: string | undefined
  do {
    const page = (await call('list_events', {
      fullText: id, pageSize: 250, startTime: `${addDays(today, -365)}T00:00:00`,
      endTime: `${addDays(event.startTime.slice(0, 10), 366)}T00:00:00`, ...(pageToken && { pageToken }),
    })) as { events?: { id?: string; description?: string }[]; nextPageToken?: string } | null
    if (!page || typeof page !== 'object') throw { code: 'bad_reply', message: 'Unexpected reply to list_events.' }
    for (const e of page.events ?? [])
      if (e.id && e.description?.split(/\n|<br\s*\/?>/).some((l) => l.trim() === refLine(id))) found.push(e.id)
    pageToken = page.nextPageToken || undefined
  } while (pageToken)
  return found
}

/** Works through the differences one by one, recording each as soon as it is confirmed. Throws on the first failure. */
export async function syncCalendar(
  get: () => AppData, record: (id: string, e: { id: string; sig: string } | null) => void, call: Call, clock: () => { today: string; now: string },
): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    const { today, now } = clock()
    const step = nextStep(get(), today, now)
    if (!step) return
    if (step.kind === 'delete') {
      await call('delete_event', { eventId: step.eventId }).catch((e) => { if (!isGone(e)) throw e })
      record(step.id, null)
    } else if (step.kind === 'update') {
      try {
        await call('update_event', { eventId: step.eventId, ...step.event })
        record(step.id, { id: step.eventId!, sig: step.sig })
      } catch (e) {
        if (!isGone(e)) throw e
        record(step.id, null) // deleted in Google Calendar: made again on the next pass
      }
    } else {
      const [first, ...extras] = await findExisting(call, step.id, step.event, today)
      for (const eventId of extras) await call('delete_event', { eventId }).catch((e) => { if (!isGone(e)) throw e })
      if (first) record(step.id, { id: first, sig: '' }) // adopted: brought up to date on the next pass
      else record(step.id, { id: idOf(await call('create_event', step.event)), sig: step.sig })
    }
  }
}

export type CalendarStatus = { phase: 'checking' | 'unavailable' | 'idle' | 'syncing' } | { phase: 'error'; message: string; connect: boolean }

function explain(e: unknown): { message: string; connect: boolean } {
  const code = (e as { code?: string } | null)?.code
  switch (code) {
    case 'server_not_connected': case 'server_not_found':
      return { message: "Google Calendar isn't connected to your Claude account yet.", connect: true }
    case 'needs_reauth':
      return { message: 'Claude has been signed out of Google Calendar. Reconnect it, then try again.', connect: true }
    case 'selection_required':
      return { message: 'You have more than one Google Calendar connected. Try again and choose one when Claude asks.', connect: false }
    case 'approval_required': case 'consent_required': case 'not_in_manifest': case 'cancelled':
      return { message: 'This page needs your permission to use Google Calendar. Try again and choose Allow.', connect: false }
    case 'blocked_by_policy':
      return { message: "Your Google Calendar connection doesn't let this page add events.", connect: true }
    case 'rate_limited':
      return { message: 'Too many changes at once. Wait a minute, then try again.', connect: false }
    case 'not_granted': case 'capability_disabled': case 'capability_removed': case 'held_export': case 'user_changed':
      return { message: "Google Calendar can't be used in this view. Open the app on claude.ai.", connect: false }
    case 'tool_error':
      return { message: `Google Calendar refused a change: ${String((e as { message?: string }).message ?? '').slice(0, 200)}`, connect: false }
    default:
      return { message: "Google Calendar didn't answer properly. Try again in a moment.", connect: false }
  }
}

const clock = () => {
  const d = new Date()
  return { today: todayLocal(d), now: d.toTimeString().slice(0, 5) }
}

export function useCalendar(store: ReturnType<typeof useStore>, today: string) {
  const { data, state, edits, read, update } = store
  const [status, setStatus] = useState<CalendarStatus>({ phase: 'checking' })
  const callRef = useRef<Call | null>(null)
  const running = useRef(false)
  const failed = useRef(false)
  const ready = (state === 'synced' || state === 'saving') && status.phase !== 'checking' && status.phase !== 'unavailable'

  useEffect(() => {
    let ended = false
    void (async () => {
      const mcp = await window.claude?.use?.('mcp').catch(() => null)
      if (ended) return
      callRef.current = mcp ? async (tool, input) => (await mcp.callTool(SERVER, tool, input)).payload : null
      setStatus({ phase: mcp ? 'idle' : 'unavailable' })
    })()
    return () => { ended = true }
  }, [])

  const run = useCallback(async () => {
    const call = callRef.current
    const { today: day, now } = clock()
    if (!call || running.current) return
    if (!nextStep(read(), day, now)) { failed.current = false; setStatus({ phase: 'idle' }); return }
    running.current = true
    setStatus({ phase: 'syncing' })
    try {
      await syncCalendar(read, (id, e) => update((d) => {
        const events = { ...d.calendar.events }
        if (e) events[id] = e
        else delete events[id]
        return { ...d, calendar: { ...d.calendar, events } }
      }, { quiet: true }), call, clock)
      failed.current = false
      setStatus({ phase: 'idle' })
    } catch (e) {
      failed.current = true
      setStatus({ phase: 'error', ...explain(e) })
    }
    running.current = false
  }, [read, update])

  // Runs on open, after a change made here, and on a new day. A change that
  // arrives from another device is left to that device, so events aren't made twice.
  useEffect(() => {
    if (!ready) return
    const id = setTimeout(run, 800)
    return () => clearTimeout(id)
  }, [ready, edits, today, run])

  useEffect(() => {
    if (!ready) return
    let id: ReturnType<typeof setTimeout>
    const onShow = () => {
      clearTimeout(id)
      if (document.visibilityState === 'visible' && !failed.current) id = setTimeout(run, 3000)
    }
    document.addEventListener('visibilitychange', onShow)
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', onShow) }
  }, [ready, run])

  const set = (p: Partial<Pick<CalendarState, 'on' | 'time'>>) => update((d) => ({ ...d, calendar: { ...d.calendar, ...p } }))
  const { today: day, now } = clock()
  /** Whether Google Calendar still differs from the list on screen. */
  const behind = nextStep(data, day, now) !== null
  return { status, behind, set, retry: run }
}
