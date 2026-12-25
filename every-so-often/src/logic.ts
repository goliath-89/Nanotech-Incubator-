// Dates are plain 'YYYY-MM-DD' strings and all arithmetic is on UTC day
// numbers, so time zones and daylight saving can't shift a due date.

export type Unit = 'days' | 'weeks' | 'months' | 'years'
export type Category = 'home' | 'auto' | 'health' | 'restock' | 'documents'
/** interval: next date counts from when it was last done. fixed: stays on calendar dates. once: a single date. */
export type Mode = 'interval' | 'fixed' | 'once'

export type Tracker = {
  id: string
  title: string
  category: Category
  mode: Mode
  every: number
  unit: Unit
  lastDone: string | null
  /** Next date, for fixed and once. */
  due: string | null
  /** Day of the month a fixed date belongs to, so the 31st survives February. */
  anchorDay?: number
  createdOn: string
  snoozedUntil: string | null
  important: boolean
  helper: boolean
  remindDays: number
  notes: string
  /** Completion dates, newest first. */
  history: string[]
  finished: boolean
}

const DAY = 86_400_000
const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function todayLocal(now = new Date()): string {
  return fromMs(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
}
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(toMs(s)) && fromMs(toMs(s)) === s
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY)
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)
export const weekday = (d: string) => new Date(toMs(d)).getUTCDay()

export function addInterval(d: string, n: number, unit: Unit, anchorDay = +d.slice(8, 10)): string {
  if (unit === 'days') return addDays(d, n)
  if (unit === 'weeks') return addDays(d, n * 7)
  const months = unit === 'months' ? n : n * 12
  const y = +d.slice(0, 4)
  const m = +d.slice(5, 7) - 1 + months
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return fromMs(Date.UTC(y, m, Math.min(anchorDay, lastDay)))
}

export function formatDate(d: string, opts: { weekday?: boolean } = {}): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', ...(opts.weekday && { weekday: 'short' }),
  }).format(toMs(d))
}

export type Status = {
  level: 'overdue' | 'soon' | 'ok'
  due: string
  daysLeft: number
  /** 0 to 1: how much of the interval has gone. */
  progress: number
}

export function statusOf(t: Tracker, today: string): Status {
  const base = t.mode === 'interval' ? addInterval(t.lastDone ?? t.createdOn, t.every, t.unit) : t.due!
  const start =
    t.mode === 'interval' ? (t.lastDone ?? t.createdOn)
    : t.mode === 'fixed' ? addInterval(base, -t.every, t.unit)
    : t.createdOn
  const due = t.snoozedUntil && t.snoozedUntil > base ? t.snoozedUntil : base
  const daysLeft = daysBetween(today, due)
  const span = daysBetween(start, due)
  const progress = daysLeft <= 0 || span <= 0 ? 1 : Math.min(1, Math.max(0, daysBetween(start, today) / span))
  return { level: daysLeft < 0 ? 'overdue' : daysLeft <= 3 ? 'soon' : 'ok', due, daysLeft, progress }
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

export function countdown(daysLeft: number): string {
  if (daysLeft === 0) return 'Due today'
  if (daysLeft === 1) return 'Due tomorrow'
  const n = Math.abs(daysLeft)
  const months = Math.round(n / 30.44)
  const span = n < 60 ? plural(n, 'day') : months < 24 ? plural(months, 'month') : plural(Math.round(n / 365.25), 'year')
  return daysLeft < 0 ? `Overdue by ${span}` : `Due in ${span}`
}

export function describeInterval(t: Pick<Tracker, 'mode' | 'every' | 'unit'>): string {
  if (t.mode === 'once') return 'One-off date'
  return t.every === 1 ? `Every ${t.unit.slice(0, -1)}` : `Every ${t.every} ${t.unit}`
}

export function markDone(t: Tracker, on: string, today: string): Tracker {
  const history = [...new Set([on, ...t.history])].sort().reverse()
  const lastDone = t.lastDone && t.lastDone > on ? t.lastDone : on
  const next = { ...t, history, lastDone, snoozedUntil: null }
  if (t.mode === 'once') return { ...next, finished: true }
  if (t.mode === 'fixed') {
    let due = t.due!
    do due = addInterval(due, t.every, t.unit, t.anchorDay)
    while (due <= today)
    return { ...next, due }
  }
  return next
}

/** Corrects the last completion date rather than adding another one. */
export function setLastDone(t: Tracker, on: string): Tracker {
  if (t.lastDone === on) return t
  const rest = t.history.filter((h) => h !== t.lastDone)
  return { ...t, lastDone: on, history: [...new Set([on, ...rest])].sort().reverse() }
}

export const snooze = (t: Tracker, days: number, today: string): Tracker => ({ ...t, snoozedUntil: addDays(today, days) })

export type Quadrant = 'first' | 'plan' | 'quick' | 'later'
export function quadrant(t: Tracker, today: string): Quadrant {
  const urgent = statusOf(t, today).daysLeft <= 7
  return urgent ? (t.important ? 'first' : 'quick') : t.important ? 'plan' : 'later'
}

export function nextVisits(visitDays: number[], today: string): string[] {
  const out: string[] = []
  for (let i = 0; i < 15 && out.length < 2; i++) {
    const d = addDays(today, i)
    if (visitDays.includes(weekday(d))) out.push(d)
  }
  return out
}

/** Jobs to do at the next visit: anything due before the visit after it. */
export function visitJobs(trackers: Tracker[], visitDays: number[], today: string) {
  const cutoff = nextVisits(visitDays, today)[1] ?? addDays(today, 7)
  const jobs = byDue(trackers.filter((t) => t.helper && !t.finished), today)
  const isNow = (t: Tracker) => statusOf(t, today).due < cutoff
  return { now: jobs.filter(isNow), later: jobs.filter((t) => !isNow(t)) }
}

export const byDue = (ts: Tracker[], today: string) =>
  [...ts].sort((a, b) => statusOf(a, today).daysLeft - statusOf(b, today).daysLeft || a.title.localeCompare(b.title))

export const newId = () => 't_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')

export function sampleTrackers(today: string): Tracker[] {
  // Month lengths differ, so pick a start date that lands exactly on a day within the next 3 days.
  const battery = [2, 1, 3, 0]
    .map((n) => ({ due: addDays(today, n), start: addInterval(addDays(today, n), -3, 'months') }))
    .find((c) => addInterval(c.start, 3, 'months') === c.due)!.start
  const s = (
    id: string, title: string, category: Category, every: number, unit: Unit, last: string, extra: Partial<Tracker> = {},
  ): Tracker => ({
    id: 't_sample_' + id, title, category, mode: 'interval', every, unit, lastDone: last, due: null, createdOn: last,
    snoozedUntil: null, important: false, helper: false, remindDays: 1, notes: '', history: [last], finished: false, ...extra,
  })
  const ago = (n: number) => addDays(today, -n)
  return [
    s('fans', 'Clean ceiling & standing fans', 'home', 30, 'days', ago(34), { helper: true }),
    s('battery', 'Check car battery & tire pressure', 'auto', 3, 'months', battery, { important: true, remindDays: 7 }),
    s('water', 'Reorder water filter cartridges', 'restock', 6, 'months', ago(30), { important: true, remindDays: 7 }),
    s('sheets', 'Wash bedsheets', 'home', 7, 'days', ago(2), { helper: true }),
    s('coffee', 'Descale coffee machine', 'home', 60, 'days', ago(41)),
    s('brush', 'Replace toothbrush head', 'health', 90, 'days', ago(30)),
    s('ac', 'Deep clean AC filters', 'home', 45, 'days', ago(20), { helper: true }),
    s('backup', 'Backup laptop drive', 'auto', 30, 'days', ago(27), { important: true }),
  ]
}

// Calendar

const compact = (d: string) => d.replaceAll('-', '')
/** Overdue items go on today: an event in the past would never be seen. */
const eventDay = (t: Tracker, today: string) => {
  const { due } = statusOf(t, today)
  return due < today ? today : due
}

export function googleCalendarUrl(t: Tracker, today: string): string {
  const d = eventDay(t, today)
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: t.title, dates: `${compact(d)}/${compact(addDays(d, 1))}`,
    details: [describeInterval(t), t.notes].filter(Boolean).join('\n'),
  })
  return `https://calendar.google.com/calendar/render?${q}`
}

/** Lines over 75 bytes must be folded (RFC 5545). */
function fold(line: string): string {
  const enc = new TextEncoder()
  const parts: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (bytes + n > 75) {
      parts.push(cur)
      cur = ' '
      bytes = 1
    }
    cur += ch
    bytes += n
  }
  return [...parts, cur].join('\r\n')
}

export function toIcs(trackers: Tracker[], today: string): string {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '')
  const events = trackers.filter((t) => !t.finished).flatMap((t) => {
    const d = eventDay(t, today)
    return [
      'BEGIN:VEVENT', `UID:${t.id}@every-so-often`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(d)}`, `DTEND;VALUE=DATE:${compact(addDays(d, 1))}`,
      `SUMMARY:${esc(t.title)}`, `DESCRIPTION:${esc([describeInterval(t), t.notes].filter(Boolean).join('\n'))}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.title)}`,
      // 9 in the morning, that many days before
      t.remindDays ? `TRIGGER:-PT${t.remindDays * 24 - 9}H` : 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT',
    ]
  })
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Every so often//EN', ...events, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

// Backup

export type CalendarState = {
  on: boolean
  /** When alerts ring, HH:MM. */
  time: string
  /** Tracker id to its Google Calendar event, and a fingerprint of what was last sent. */
  events: Record<string, { id: string; sig: string }>
}
export type AppData = { trackers: Tracker[]; visitDays: number[]; calendar: CalendarState }

export const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
export function cleanCalendar(v: unknown): CalendarState {
  const c = (v ?? {}) as Partial<CalendarState>
  const events = Object.entries(c.events ?? {}).filter(([, e]) => typeof e?.id === 'string' && typeof e.sig === 'string')
  return { on: c.on === true, time: isTime(c.time) ? c.time : '09:00', events: Object.fromEntries(events) }
}

const oneOf = <T extends string>(v: unknown, list: readonly T[]): v is T => list.includes(v as T)

export function isTracker(v: unknown): v is Tracker {
  const t = v as Tracker
  const dateOrNull = (d: unknown) => d === null || isDate(d)
  return (
    !!t && typeof t === 'object' && typeof t.id === 'string' && /^[\w-]{1,80}$/.test(t.id) &&
    typeof t.title === 'string' && t.title !== '' && typeof t.notes === 'string' &&
    oneOf(t.category, ['home', 'auto', 'health', 'restock', 'documents']) &&
    oneOf(t.mode, ['interval', 'fixed', 'once']) && oneOf(t.unit, ['days', 'weeks', 'months', 'years']) &&
    Number.isInteger(t.every) && t.every >= 1 && t.every <= 999 &&
    dateOrNull(t.lastDone) && dateOrNull(t.due) && dateOrNull(t.snoozedUntil) && isDate(t.createdOn) &&
    (t.mode === 'interval' || isDate(t.due)) &&
    typeof t.important === 'boolean' && typeof t.helper === 'boolean' && typeof t.finished === 'boolean' &&
    Number.isInteger(t.remindDays) && Array.isArray(t.history) && t.history.every(isDate)
  )
}

export const isVisitDays = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)

export function parseBackup(text: string): Pick<AppData, 'trackers' | 'visitDays'> {
  let raw: { app?: unknown; trackers?: unknown; visitDays?: unknown }
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error("That file isn't a backup from this app.")
  }
  if (raw?.app !== 'every-so-often' || !Array.isArray(raw.trackers) || !raw.trackers.every(isTracker))
    throw new Error("That file isn't a backup from this app.")
  return { trackers: raw.trackers, visitDays: isVisitDays(raw.visitDays) ? raw.visitDays : [] }
}
