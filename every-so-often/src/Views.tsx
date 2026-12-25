import { useState } from 'react'
import { Check, Copy, Star } from 'lucide-react'
import {
  byDue, countdown, describeInterval, formatDate, nextVisits, quadrant, statusOf, visitJobs, type Quadrant, type Tracker,
} from './logic'
import { Badge, Bar, categoryOf } from './ui'

export function TrackerCard({ t, today, onOpen, onDone }: { t: Tracker; today: string; onOpen: () => void; onDone: () => void }) {
  const st = statusOf(t, today)
  const Icon = categoryOf(t.category).icon
  const doneToday = t.lastDone === today
  return (
    <article aria-label={t.title} className="card flex flex-col gap-4 p-5 transition hover:shadow-md">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-600"><Icon size={21} aria-hidden /></span>
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <h2 className="min-w-0 flex-[1_1_9rem] text-[17px] leading-snug font-semibold [overflow-wrap:anywhere]">
            <button type="button" onClick={onOpen} className="min-h-11 text-left hover:underline">
              {t.title}{t.important && <Star size={14} aria-label="Important" className="ml-1.5 inline fill-current align-[-1px] text-gray-400" />}
            </button>
          </h2>
          <Badge status={st}>{countdown(st.daysLeft)}</Badge>
        </div>
      </div>
      <div className="mt-auto space-y-2.5">
        <Bar status={st} label={`Time used for ${t.title}`} />
        <div className="flex flex-wrap justify-between gap-x-4 text-sm text-slate">
          {t.mode === 'once' ? <span>On: {formatDate(t.due!)}</span> : <span>Last done: {t.lastDone ? formatDate(t.lastDone) : 'not yet'}</span>}
          <span>{describeInterval(t)}</span>
        </div>
      </div>
      <button type="button" className="btn-light w-full disabled:bg-emerald-50 disabled:text-emerald-800 disabled:shadow-none" disabled={doneToday} onClick={onDone}
        aria-label={doneToday ? `${t.title}: done today` : `Mark ${t.title} done today`}>
        <Check size={18} />{doneToday ? 'Done today' : 'Mark Done Today'}
      </button>
    </article>
  )
}

const BOXES: { id: Quadrant; title: string; hint: string }[] = [
  { id: 'first', title: 'Do first', hint: 'Important and due within a week' },
  { id: 'plan', title: 'Plan it', hint: 'Important, not due yet' },
  { id: 'quick', title: 'Quick or hand off', hint: 'Due within a week, less important' },
  { id: 'later', title: 'Later', hint: 'Neither, for now' },
]

export function Priorities({ trackers, today, onOpen, onStar }: {
  trackers: Tracker[]; today: string; onOpen: (id: string) => void; onStar: (id: string) => void
}) {
  const sorted = byDue(trackers, today)
  return (
    <>
      <p className="mb-4 text-[15px] text-slate">Star what matters to you. What's urgent comes from the due date.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {BOXES.map((b) => {
          const items = sorted.filter((t) => quadrant(t, today) === b.id)
          return (
            <section key={b.id} aria-label={b.title} className="card p-5">
              <h2 className="text-[17px] font-semibold">{b.title}</h2>
              <p className="mb-2 text-sm text-slate">{b.hint}</p>
              {items.length === 0 && <p className="py-3 text-[15px] text-slate">Nothing here.</p>}
              <ul className="divide-y divide-line">
                {items.map((t) => {
                  const st = statusOf(t, today)
                  return (
                    <li key={t.id} className="flex items-center gap-1">
                      <button type="button" onClick={() => onOpen(t.id)} className="min-w-0 flex-1 py-3 text-left">
                        <span className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="text-[15px] font-medium [overflow-wrap:anywhere]">{t.title}</span>
                          <span className="text-[13px] text-slate">{countdown(st.daysLeft)}</span>
                        </span>
                        <Bar status={st} label={`Time used for ${t.title}`} />
                      </button>
                      <button type="button" aria-pressed={t.important} aria-label={`${t.title}: important`} onClick={() => onStar(t.id)}
                        className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100">
                        <Star size={18} className={t.important ? 'fill-ink text-ink' : ''} />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}

const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

export function MaidView({ trackers, visitDays, today, onDays, onOpen, onDone, say }: {
  trackers: Tracker[]; visitDays: number[]; today: string; onDays: (d: number[]) => void; onOpen: (id: string) => void
  onDone: (ids: string[]) => void; say: (msg: string) => void
}) {
  const [ticked, setTicked] = useState<string[]>([])
  const [extra, setExtra] = useState<string[]>([])
  const [visit, after] = nextVisits(visitDays, today)
  const split = visitJobs(trackers, visitDays, today)
  const now = [...split.now, ...split.later.filter((t) => extra.includes(t.id))]
  const later = split.later.filter((t) => !extra.includes(t.id))
  const chosen = now.filter((t) => ticked.includes(t.id)).map((t) => t.id)
  const when = !visit ? 'your next visit' : visit === today ? "today's visit" : `${formatDate(visit, { weekday: true })}`
  const message = `Hi! For ${when}, please:\n${now.map((t) => `• ${t.title}${t.notes ? ` (${t.notes})` : ''}`).join('\n')}\nThank you!`
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  return (
    <div className="grid items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="card p-5" aria-label="Jobs for the next visit">
        <h2 className="text-[17px] font-semibold">{visit ? (visit === today ? 'She comes today' : `Next visit ${formatDate(visit, { weekday: true })}`) : 'No visit days yet'}</h2>
        <p className="mb-3 text-sm text-slate">{visit ? `Jobs due before ${after ? formatDate(after, { weekday: true }) : 'the visit after'}. Anything left stays on the list.` : 'Pick the days she comes.'}</p>
        {now.length === 0 && <p className="py-3 text-[15px] text-slate">Nothing due for this visit. Tag a tracker "For the maid" to see it here.</p>}
        <ul className="divide-y divide-line">
          {now.map((t) => (
            <li key={t.id} className="flex items-center gap-3">
              <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                <input type="checkbox" className="size-5 shrink-0 accent-ink" checked={ticked.includes(t.id)} onChange={() => setTicked(flip(ticked, t.id))} />
                <span className="min-w-0 text-[15px] font-medium [overflow-wrap:anywhere]">{t.title}</span>
              </label>
              <button type="button" onClick={() => onOpen(t.id)} className="min-h-11 shrink-0 text-[13px] text-slate hover:underline"
                aria-label={`Details for ${t.title}`}>{countdown(statusOf(t, today).daysLeft)}</button>
            </li>
          ))}
        </ul>
        {now.length > 0 && (
          <button type="button" className="btn-dark mt-4 w-full disabled:bg-gray-100 disabled:text-slate" disabled={!chosen.length}
            onClick={() => { onDone(chosen); setTicked([]); setExtra([]) }}>
            {chosen.length ? `Mark ${chosen.length} done` : 'Tick what she did'}
          </button>
        )}
        {later.length > 0 && (
          <>
            <h3 className="mt-6 mb-1 text-sm font-medium">Not due yet</h3>
            <ul className="divide-y divide-line">
              {later.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 text-[15px] [overflow-wrap:anywhere]">{t.title}<span className="block text-[13px] text-slate">{countdown(statusOf(t, today).daysLeft)}</span></span>
                  <button type="button" className="btn-light shrink-0 text-sm" aria-label={`Add ${t.title} to this visit`} onClick={() => setExtra([...extra, t.id])}>Add</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <div className="space-y-4">
        <section className="card p-5" aria-label="Visit days">
          <h2 className="mb-3 text-[17px] font-semibold">She comes on</h2>
          <div className="grid grid-cols-7 gap-1.5">
            {DAYS.map(([n, l]) => (
              <button key={n} type="button" aria-pressed={visitDays.includes(n)}
                onClick={() => onDays(visitDays.includes(n) ? visitDays.filter((x) => x !== n) : [...visitDays, n].sort())}
                className={`min-h-11 rounded-lg border text-[13px] font-medium transition ${visitDays.includes(n) ? 'border-ink bg-ink text-white' : 'border-line bg-white text-gray-600 hover:bg-gray-50'}`}>{l}</button>
            ))}
          </div>
        </section>
        {now.length > 0 && (
          <section className="card p-5" aria-label="Message for the maid">
            <h2 className="mb-3 text-[17px] font-semibold">Message to send</h2>
            <p className="rounded-xl bg-gray-50 p-3.5 text-[15px] whitespace-pre-line select-all [overflow-wrap:anywhere]">{message}</p>
            <button type="button" className="btn-light mt-3 w-full"
              onClick={() => navigator.clipboard.writeText(message).then(() => say('Message copied'), () => say("Couldn't copy. Select the text instead."))}>
              <Copy size={17} />Copy message
            </button>
          </section>
        )}
      </div>
    </div>
  )
}
