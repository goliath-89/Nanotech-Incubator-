import { useState } from 'react'
import { BrushCleaning, Star } from 'lucide-react'
import { addInterval, formatDate, isDate, newId, setLastDone, type Category, type Mode, type Tracker, type Unit } from './logic'
import { CATEGORIES, Label, Pill, Segments, Sheet } from './ui'

export type Draft = {
  id: string | null
  title: string
  category: Category
  mode: Mode
  every: string
  unit: Unit
  lastDone: string
  due: string
  important: boolean
  helper: boolean
  remindDays: number
  notes: string
}

export const emptyDraft = (today: string): Draft => ({
  id: null, title: '', category: 'home', mode: 'interval', every: '30', unit: 'days', lastDone: today, due: '',
  important: false, helper: false, remindDays: 1, notes: '',
})
export const draftOf = (t: Tracker): Draft => ({
  id: t.id, title: t.title, category: t.category, mode: t.mode, every: String(t.every), unit: t.unit,
  lastDone: t.lastDone ?? '', due: t.due ?? '', important: t.important, helper: t.helper, remindDays: Math.min(t.remindDays, 28), notes: t.notes,
})

const IDEAS: (Partial<Draft> & { title: string })[] = [
  { title: 'Change smoke alarm battery', category: 'home', every: '1', unit: 'years', mode: 'interval' },
  { title: 'Clean curtains', category: 'home', every: '1', unit: 'months', mode: 'interval', helper: true },
  { title: 'Car service', category: 'auto', every: '12', unit: 'months', mode: 'interval', important: true },
  { title: 'Dentist check-up', category: 'health', every: '6', unit: 'months', mode: 'interval', important: true },
  { title: 'Loyalty points expire', category: 'documents', mode: 'once', remindDays: 14 },
  { title: 'Car insurance renewal', category: 'documents', every: '1', unit: 'years', mode: 'fixed', important: true, remindDays: 28 },
]

const MODES = [['interval', 'After last done'], ['fixed', 'Fixed dates'], ['once', 'One-off']] as const
const MODE_HELP: Record<Mode, string> = {
  interval: 'The next date counts from the day you actually do it.',
  fixed: 'Stays on the same calendar dates, like a renewal.',
  once: 'A single date, like points or a card expiring.',
}

type Errors = Partial<Record<'title' | 'every' | 'date', string>>

function check(d: Draft, today: string): Errors {
  const e: Errors = {}
  if (!d.title.trim()) e.title = 'Give it a name.'
  if (d.mode !== 'once' && !(/^\d{1,3}$/.test(d.every) && +d.every >= 1)) e.every = 'Enter a whole number from 1 to 999.'
  if (d.mode === 'interval') {
    if (!isDate(d.lastDone)) e.date = 'Pick the date you last did it.'
    else if (d.lastDone > today) e.date = "This can't be in the future."
  } else if (!isDate(d.due)) e.date = 'Pick a date.'
  return e
}

export function applyDraft(d: Draft, existing: Tracker | undefined, today: string): Tracker {
  const base: Tracker = existing ?? {
    id: newId(), title: '', category: 'home', mode: 'interval', every: 1, unit: 'days', lastDone: null, due: null,
    createdOn: today, snoozedUntil: null, important: false, helper: false, remindDays: 1, notes: '', history: [], finished: false,
  }
  const every = d.mode === 'once' ? base.every : +d.every
  const due = d.mode === 'interval' ? null : d.due
  const next: Tracker = {
    ...base, title: d.title.trim(), category: d.category, mode: d.mode, every, unit: d.unit, due,
    important: d.important, helper: d.helper, remindDays: d.remindDays, notes: d.notes.trim(),
  }
  if (d.mode === 'fixed' && due !== base.due) next.anchorDay = +d.due.slice(8, 10)
  const out = d.mode === 'interval' ? setLastDone(next, d.lastDone) : next
  const moved = (['mode', 'every', 'unit', 'due', 'lastDone'] as const).some((k) => out[k] !== base[k])
  return moved ? { ...out, snoozedUntil: null } : out
}

export function TrackerForm({ draft: d, today, onChange, onClose, onSave }: {
  draft: Draft; today: string; onChange: (d: Draft) => void; onClose: () => void; onSave: () => void
}) {
  const [tried, setTried] = useState(false)
  const errors = check(d, today)
  const set = (p: Partial<Draft>) => onChange({ ...d, ...p })
  const show = (k: keyof Errors) => (tried ? errors[k] : undefined)
  const ok = !errors.every && !errors.date
  const next = d.mode === 'interval' ? ok && addInterval(d.lastDone, +d.every, d.unit) : ok && d.due
  const Err = ({ k }: { k: keyof Errors }) =>
    show(k) ? <p id={`err-${k}`} role="alert" className="mt-1.5 text-sm text-red-700">{show(k)}</p> : null

  return (
    <Sheet title={d.id ? 'Edit tracker' : 'New tracker'} onClose={onClose} dismissOnBackdrop={false}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <button type="button" className="btn-light" onClick={onClose}>Cancel</button>
          <button type="submit" form="tracker-form" className="btn-dark">{d.id ? 'Save changes' : 'Add tracker'}</button>
        </div>
      }>
      <form id="tracker-form" noValidate className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (Object.keys(errors).length === 0) return onSave()
          setTried(true)
          document.getElementById(errors.title ? 'f-title' : errors.every ? 'f-every' : 'f-date')?.focus()
        }}>
        <div>
          <Label htmlFor="f-title">Title</Label>
          <input id="f-title" className="field" maxLength={80} autoComplete="off" placeholder="e.g. Clean curtains" value={d.title}
            aria-invalid={!!show('title')} aria-describedby="err-title" onChange={(e) => set({ title: e.target.value })} />
          <Err k="title" />
          {!d.id && !d.title && (
            <div className="mt-3">
              <p className="mb-2 text-sm text-slate">Or start from one of these</p>
              <div className="flex flex-wrap gap-2">
                {IDEAS.map((i) => (
                  <button key={i.title} type="button" onClick={() => set(i)}
                    className="min-h-10 rounded-full border border-line px-3 text-sm text-gray-600 hover:bg-gray-50 hover:text-ink">{i.title}</button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div>
          <Label htmlFor="f-category">Category</Label>
          <select id="f-category" className="field" value={d.category} onChange={(e) => set({ category: e.target.value as Category })}>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <Label>Repeats</Label>
          <Segments label="Repeats" value={d.mode} options={MODES} onChange={(mode) => set({ mode })} />
          <p className="mt-1.5 text-sm text-slate">{MODE_HELP[d.mode]}</p>
        </div>
        {d.mode !== 'once' && (
          <div>
            <Label htmlFor="f-every">Every</Label>
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
              <input id="f-every" className="field" inputMode="numeric" value={d.every} aria-invalid={!!show('every')}
                aria-describedby="err-every" onChange={(e) => set({ every: e.target.value.trim() })} />
              <select id="f-unit" aria-label="Unit" className="field" value={d.unit} onChange={(e) => set({ unit: e.target.value as Unit })}>
                {['days', 'weeks', 'months', 'years'].map((u) => <option key={u}>{u}</option>)}
              </select>
            </div>
            <Err k="every" />
          </div>
        )}
        <div>
          <Label htmlFor="f-date">{d.mode === 'interval' ? 'Last completed' : d.mode === 'fixed' ? 'Next due date' : 'Date'}</Label>
          {d.mode === 'interval'
            ? <input id="f-date" type="date" className="field" max={today} value={d.lastDone} aria-invalid={!!show('date')}
                aria-describedby="err-date" onChange={(e) => set({ lastDone: e.target.value })} />
            : <input id="f-date" type="date" className="field" value={d.due} aria-invalid={!!show('date')}
                aria-describedby="err-date" onChange={(e) => set({ due: e.target.value })} />}
          <Err k="date" />
          {next && <p className="mt-1.5 text-sm text-slate">Next due <b className="font-medium text-ink">{formatDate(next, { weekday: true })}</b></p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill on={d.important} onClick={() => set({ important: !d.important })}><span className="flex items-center gap-2"><Star size={16} />Important</span></Pill>
          <Pill on={d.helper} onClick={() => set({ helper: !d.helper })}><span className="flex items-center gap-2"><BrushCleaning size={16} />For the maid</span></Pill>
        </div>
        <div>
          <Label htmlFor="f-remind">Remind me</Label>
          <select id="f-remind" className="field" value={d.remindDays} onChange={(e) => set({ remindDays: +e.target.value })}>
            {[[0, 'On the day'], [1, '1 day before'], [3, '3 days before'], [7, '1 week before'], [14, '2 weeks before'], [28, '4 weeks before']]
              .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <p className="mt-1.5 text-sm text-slate">Turn on phone reminders in Settings. They ring on the day as well.</p>
        </div>
        <div>
          <Label htmlFor="f-notes">Notes</Label>
          <textarea id="f-notes" rows={2} maxLength={1000} className="field py-2.5" placeholder="Model, size, where you bought it" value={d.notes}
            onChange={(e) => set({ notes: e.target.value })} />
        </div>
      </form>
    </Sheet>
  )
}
