import { useState } from 'react'
import { BellRing, BrushCleaning, CalendarPlus, Check, Pencil, Star, Trash2 } from 'lucide-react'
import { countdown, daysBetween, describeInterval, formatDate, googleCalendarUrl, isDate, statusOf, type Tracker } from './logic'
import { Bar, Label, Pill, Sheet, categoryOf } from './ui'

export function TrackerDetail({ t, today, reminder, onClose, onDone, onSnooze, onToggle, onEdit, onDelete }: {
  t: Tracker; today: string; reminder: string | null; onClose: () => void; onDone: (on: string) => void; onSnooze: (days: number) => void
  onToggle: (k: 'important' | 'helper') => void; onEdit: () => void; onDelete: () => void
}) {
  const [other, setOther] = useState('')
  const st = statusOf(t, today)
  const snoozes = ([[1, 'Tomorrow'], [3, '3 days'], [7, '1 week']] as const).filter(([n]) => n > st.daysLeft)
  const otherOk = isDate(other) && other <= today
  const doneToday = t.lastDone === today
  return (
    <Sheet title={t.title} onClose={onClose}>
      <div className="space-y-5">
        <div>
          <p className="mb-3 text-sm text-slate">{categoryOf(t.category).label} · {describeInterval(t)}{t.mode === 'fixed' && ', fixed dates'}</p>
          <div className="mb-3 flex items-end justify-between gap-4">
            <div>
              <div className="text-2xl font-semibold tracking-tight">{countdown(st.daysLeft)}</div>
              <div className="text-sm text-slate">{formatDate(st.due, { weekday: true })}{t.snoozedUntil === st.due && ', snoozed'}</div>
            </div>
            {t.lastDone && (
              <div className="text-right">
                <div className="text-2xl font-semibold tracking-tight tabular-nums">{daysBetween(t.lastDone, today)}</div>
                <div className="text-sm text-slate">days since done</div>
              </div>
            )}
          </div>
          <Bar status={st} label="Time used" />
        </div>
        <button type="button" className="btn-dark w-full" disabled={doneToday} onClick={() => onDone(today)}>
          <Check size={18} />{doneToday ? 'Done today' : 'Mark done today'}
        </button>
        <div>
          <Label htmlFor="d-other">Did it another day?</Label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <input id="d-other" type="date" max={today} className="field" value={other} onChange={(e) => setOther(e.target.value)} />
            <button type="button" className="btn-light disabled:opacity-50" disabled={!otherOk} onClick={() => onDone(other)}>Log it</button>
          </div>
        </div>
        {st.daysLeft <= 3 && (
          <div>
            <Label>Snooze</Label>
            <div className="flex flex-wrap gap-2">{snoozes.map(([n, l]) => <Pill key={n} on={false} onClick={() => onSnooze(n)}>{l}</Pill>)}</div>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Pill on={t.important} onClick={() => onToggle('important')}><span className="flex items-center gap-2"><Star size={16} />Important</span></Pill>
          <Pill on={t.helper} onClick={() => onToggle('helper')}><span className="flex items-center gap-2"><BrushCleaning size={16} />For the maid</span></Pill>
        </div>
        {t.notes && <div><Label>Notes</Label><p className="text-[15px] whitespace-pre-line text-gray-600 [overflow-wrap:anywhere]">{t.notes}</p></div>}
        <div>
          <Label>History</Label>
          {t.history.length ? (
            <ul className="divide-y divide-line rounded-xl border border-line text-[15px]">
              {t.history.slice(0, 12).map((h, i) => (
                <li key={h} className="flex justify-between gap-3 px-3.5 py-2.5">
                  <span>{formatDate(h, { weekday: true })}</span>
                  <span className="text-slate">{t.history[i + 1] && `after ${daysBetween(t.history[i + 1], h)} days`}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[15px] text-slate">Not done yet.</p>}
        </div>
        {reminder
          ? <p className="flex items-center gap-2.5 rounded-xl bg-gray-50 p-3.5 text-[15px] text-gray-600"><BellRing size={18} className="shrink-0" />{reminder}</p>
          : <a className="btn-light w-full" href={googleCalendarUrl(t, today)} target="_blank" rel="noreferrer"><CalendarPlus size={18} />Add to Google Calendar</a>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn-light" onClick={onEdit}><Pencil size={17} />Edit</button>
          <button type="button" className="btn-light text-red-700" onClick={onDelete}><Trash2 size={17} />Delete</button>
        </div>
      </div>
    </Sheet>
  )
}
