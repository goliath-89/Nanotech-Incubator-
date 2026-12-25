import { useEffect, useRef, useState } from 'react'
import { CircleCheck, Plus, Settings as Gear } from 'lucide-react'
import {
  byDue, formatDate, markDone, sampleTrackers, snooze, statusOf, todayLocal, type AppData, type Category, type Tracker,
} from './logic'
import { useCalendar } from './calendar'
import { Settings } from './Settings'
import { useStore } from './store'
import { TrackerDetail } from './TrackerDetail'
import { applyDraft, draftOf, emptyDraft, TrackerForm, type Draft } from './TrackerForm'
import { CATEGORIES, Pill, Segments } from './ui'
import { MaidView, Priorities, TrackerCard } from './Views'

type View = 'trackers' | 'priorities' | 'maid'
type Glance = 'overdue' | 'week' | 'ok'
const VIEWS = [['trackers', 'Trackers'], ['priorities', 'Priorities'], ['maid', 'Maid']] as const
const DRAFT_KEY = 'every-so-often:draft'

const viewFromHash = (): View => VIEWS.find(([v]) => v === location.hash.slice(1))?.[0] ?? 'trackers'

function useToday() {
  const [today, setToday] = useState(() => todayLocal())
  useEffect(() => {
    const check = () => setToday(todayLocal())
    const id = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', check) }
  }, [])
  return today
}

/** Keeps a half-filled form through a reload. */
function useDraft() {
  const [draft, set] = useState<Draft | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') } catch { return null }
  })
  return [draft, (d: Draft | null) => {
    set(d)
    try {
      if (d) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d))
      else sessionStorage.removeItem(DRAFT_KEY)
    } catch { /* storage unavailable: the form still works */ }
  }] as const
}

const glanceOf = (t: Tracker, today: string): Glance => {
  const n = statusOf(t, today).daysLeft
  return n < 0 ? 'overdue' : n <= 7 ? 'week' : 'ok'
}

export default function App() {
  const today = useToday()
  const store = useStore(today)
  const { data, state, update, updateTracker, retry } = store
  const calendar = useCalendar(store, today)
  const [view, setView] = useState(viewFromHash)
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [glance, setGlance] = useState<Glance | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [draft, setDraft] = useDraft()
  const [more, setMore] = useState(false)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void; key: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    const onHash = () => setView(viewFromHash())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const say = (msg: string, undoTo?: AppData) => {
    clearTimeout(timer.current)
    setToast({ msg, key: Date.now(), undo: undoTo && (() => {
      // The calendar record tracks what is really in Google Calendar, so undo must not rewind it.
      update((d) => ({ ...undoTo, calendar: d.calendar }))
      setToast(null)
    }) })
    timer.current = setTimeout(() => setToast(null), undoTo ? 7000 : 3000)
  }

  const live = data.trackers.filter((t) => !t.finished)
  const finished = data.trackers.filter((t) => t.finished)
  const counts = { overdue: 0, week: 0, ok: 0 }
  for (const t of live) counts[glanceOf(t, today)]++
  const allClear = live.length > 0 && counts.overdue === 0 && counts.week === 0

  const tabs = CATEGORIES.filter((c) => c.id !== 'documents' || live.some((t) => t.category === 'documents'))
  // The Cards & Documents tab goes away with its last item.
  const activeCategory = tabs.some((c) => c.id === category) ? category : 'all'
  const shown = byDue(
    live.filter((t) => (activeCategory === 'all' || t.category === activeCategory) && (!glance || glanceOf(t, today) === glance)), today)
  const open = data.trackers.find((t) => t.id === openId)

  const complete = (ids: string[], on = today) => {
    const before = data
    const done = data.trackers.filter((t) => ids.includes(t.id)).map((t) => markDone(t, on, today))
    update((d) => ({ ...d, trackers: d.trackers.map((t) => done.find((n) => n.id === t.id) ?? t) }))
    setOpenId(null)
    const one = done.length === 1 ? done[0] : null
    say(one ? (one.finished ? `${one.title}: done and filed away` : `Done. Next due ${formatDate(statusOf(one, today).due, { weekday: true })}`)
      : `${done.length} jobs marked done`, before)
  }

  const saveDraft = () => {
    if (!draft) return
    const existing = data.trackers.find((t) => t.id === draft.id)
    const t = applyDraft(draft, existing, today)
    update((d) => ({ ...d, trackers: existing ? d.trackers.map((x) => (x.id === t.id ? t : x)) : [...d.trackers, t] }))
    if (!existing) { setCategory('all'); setGlance(null) }
    setDraft(null)
    say(existing ? 'Changes saved' : `Added ${t.title}`)
  }

  const reminderText = (t: Tracker) => {
    const { on, time, events } = data.calendar
    if (!on || t.finished || calendar.status.phase === 'unavailable') return null
    if (!events[t.id] || calendar.status.phase !== 'idle' || calendar.behind) return 'Reminder not in Google Calendar yet.'
    const { due } = statusOf(t, today)
    return due < today ? `Overdue. Google Calendar reminds you again at ${time}.` : `Google Calendar reminds you ${formatDate(due, { weekday: true })} at ${time}.`
  }

  const go = (v: View) => { setView(v); location.hash = v }

  const PILLS: { id: Glance; label: string; dot: string }[] = [
    { id: 'overdue', label: 'Overdue', dot: 'bg-late' },
    { id: 'week', label: 'Due This Week', dot: 'bg-soon' },
    { id: 'ok', label: 'All Caught Up', dot: 'bg-good' },
  ]

  return (
    <div className="mx-auto max-w-5xl px-4 pt-5 pb-28 sm:px-6 sm:pt-8">
      <header className="mb-5 flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold tracking-tight whitespace-nowrap sm:text-3xl">Every so often</h1>
          <p className="text-sm text-slate">{formatDate(today, { weekday: true })}</p>
        </div>
        <button type="button" aria-label="Settings" title="Settings" onClick={() => setMore(true)} className="btn-light w-11 px-0"><Gear size={19} /></button>
        <button type="button" onClick={() => setDraft(emptyDraft(today))} disabled={state === 'connecting'} className="btn-dark px-3 sm:px-4"><Plus size={18} />Add Tracker</button>
      </header>

      <main inert={state === 'connecting'} aria-busy={state === 'connecting'} className={state === 'connecting' ? 'opacity-50' : ''}>
        <div role="group" aria-label="At a glance" className="mb-5 grid grid-cols-3 gap-2 sm:gap-3">
          {PILLS.map((p) => (
            <button key={p.id} type="button" aria-pressed={view === 'trackers' && glance === p.id}
              onClick={() => { setGlance(view === 'trackers' && glance === p.id ? null : p.id); if (view !== 'trackers') go('trackers') }}
              className={`flex min-h-14 flex-col items-start justify-between gap-1 rounded-2xl border bg-surface px-3 py-2.5 text-left shadow-xs transition hover:bg-gray-50 active:scale-[0.98] sm:flex-row sm:items-center sm:px-4 ${view === 'trackers' && glance === p.id ? 'border-ink' : 'border-line'}`}>
              <span className="flex items-center gap-2 text-[13px] leading-tight font-medium text-gray-600 sm:text-sm">
                <span className={`size-2 shrink-0 rounded-full ${p.dot}`} />{p.label}
              </span>
              <span className="text-xl font-semibold tabular-nums">{counts[p.id]}</span>
            </button>
          ))}
        </div>

        <nav aria-label="Views" className="mb-5 sm:max-w-sm"><Segments label="View" value={view} options={VIEWS} onChange={go} /></nav>

        {state === 'failed' && (
          <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-red-50 p-4 text-[15px] text-red-700">
            Your last change wasn't saved to your account. It's still here in this browser.
            <button type="button" className="btn-light text-ink" onClick={() => void retry()}>Try again</button>
          </div>
        )}

        {calendar.status.phase === 'error' && (
          <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-amber-50 p-4 text-[15px] text-amber-800">
            Your phone reminders are not up to date.
            <button type="button" className="btn-light text-ink" onClick={() => setMore(true)}>See why</button>
          </div>
        )}

        {view === 'trackers' && (
          <>
            <div role="group" aria-label="Category" className="no-bar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
              <Pill on={activeCategory === 'all'} onClick={() => setCategory('all')}>All</Pill>
              {tabs.map((c) => <Pill key={c.id} on={activeCategory === c.id} onClick={() => setCategory(c.id)}>{c.label}</Pill>)}
            </div>
            {allClear && activeCategory === 'all' && !glance && (
              <p className="mb-5 flex items-center gap-2.5 rounded-2xl bg-emerald-50 p-4 text-[15px] font-medium text-emerald-800"><CircleCheck size={20} />All caught up. Nothing is due this week.</p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {shown.map((t) => <TrackerCard key={t.id} t={t} today={today} onOpen={() => setOpenId(t.id)} onDone={() => complete([t.id])} />)}
            </div>
            {shown.length === 0 && (
              <div className="card px-5 py-12 text-center">
                <p className="mb-4 text-[15px] text-slate">{live.length ? 'Nothing matches these filters.' : 'No trackers yet. Add the first thing you keep forgetting.'}</p>
                {live.length
                  ? <button type="button" className="btn-light" onClick={() => { setCategory('all'); setGlance(null) }}>Show everything</button>
                  : <button type="button" className="btn-dark" onClick={() => setDraft(emptyDraft(today))}><Plus size={18} />Add Tracker</button>}
              </div>
            )}
            {finished.length > 0 && activeCategory === 'all' && !glance && (
              <details className="mt-6">
                <summary className="min-h-11 py-2.5 text-[15px] font-medium text-gray-600">Finished one-offs ({finished.length})</summary>
                <ul className="card divide-y divide-line px-5">
                  {finished.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-[15px]">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{t.title}<span className="block text-[13px] text-slate">Done {formatDate(t.lastDone!)}</span></span>
                      <button type="button" className="btn-light shrink-0 text-sm" aria-label={`Bring back ${t.title}`} onClick={() => updateTracker(t.id, (x) => ({ ...x, finished: false, lastDone: null }))}>Bring back</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {view === 'priorities' && (
          <Priorities trackers={live} today={today} onOpen={setOpenId} onStar={(id) => updateTracker(id, (t) => ({ ...t, important: !t.important }))} />
        )}
        {view === 'maid' && (
          <MaidView trackers={live} visitDays={data.visitDays} today={today} onOpen={setOpenId} onDone={(ids) => complete(ids)} say={say}
            onDays={(visitDays) => update((d) => ({ ...d, visitDays }))} />
        )}
      </main>

      {open && !draft && (
        <TrackerDetail t={open} today={today} reminder={reminderText(open)} onClose={() => setOpenId(null)} onDone={(on) => complete([open.id], on)}
          onSnooze={(n) => {
            const next = snooze(open, n, today)
            updateTracker(open.id, () => next)
            setOpenId(null)
            say(`Snoozed until ${formatDate(next.snoozedUntil!, { weekday: true })}`, data)
          }}
          onToggle={(k) => updateTracker(open.id, (t) => ({ ...t, [k]: !t[k] }))}
          onEdit={() => { setDraft(draftOf(open)); setOpenId(null) }}
          onDelete={() => {
            update((d) => ({ ...d, trackers: d.trackers.filter((t) => t.id !== open.id) }))
            setOpenId(null)
            say(`Deleted ${open.title}`, data)
          }} />
      )}
      {draft && <TrackerForm draft={draft} today={today} onChange={setDraft} onClose={() => setDraft(null)} onSave={saveDraft} />}
      {more && (
        <Settings data={data} today={today} state={state} calendar={calendar} onClose={() => setMore(false)} onRetry={() => void retry()}
          onSamples={() => { update((d) => ({ ...d, trackers: sampleTrackers(today) })); setMore(false); say('Samples loaded', data) }}
          onReplace={(d, msg) => { update((cur) => ({ ...cur, ...d })); setMore(false); say(msg, data) }} />
      )}

      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-5 z-10 flex justify-center px-4">
        {toast && (
          <div key={toast.key} className="pointer-events-auto flex min-h-12 max-w-full animate-toast items-center gap-3 rounded-2xl bg-ink py-1 pr-2 pl-4 text-[15px] text-onink shadow-lg">
            <CircleCheck size={18} className="shrink-0 text-good" aria-hidden /><span className="py-2 pr-2 [overflow-wrap:anywhere]">{toast.msg}</span>
            {toast.undo && <button type="button" onClick={toast.undo} className="min-h-10 shrink-0 rounded-xl px-3 font-semibold outline-onink hover:bg-onink/10">Undo</button>}
          </div>
        )}
      </div>
    </div>
  )
}
