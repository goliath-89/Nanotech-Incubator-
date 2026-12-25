import { describe, expect, it } from 'vitest'
import {
  addDays, addInterval, countdown, daysBetween, markDone, nextVisits, quadrant, sampleTrackers,
  setLastDone, snooze, statusOf, toIcs, visitJobs, parseBackup, googleCalendarUrl, type Tracker,
} from '../src/logic'

const T = '2026-12-25'
const make = (p: Partial<Tracker>): Tracker => ({
  id: 'x', title: 'X', category: 'home', mode: 'interval', every: 3, unit: 'weeks', lastDone: '2026-12-01',
  due: null, createdOn: '2026-01-01', snoozedUntil: null, important: false, helper: false,
  remindDays: 1, notes: '', history: [], finished: false, ...p,
})

describe('dates', () => {
  it('adds days, weeks, months and years', () => {
    expect(addInterval('2026-12-25', 10, 'days')).toBe('2027-01-04')
    expect(addInterval('2026-12-25', 3, 'weeks')).toBe('2027-01-15')
    expect(addInterval('2026-12-25', 6, 'months')).toBe('2027-06-25')
    expect(addInterval('2026-12-25', 4, 'years')).toBe('2030-12-25')
  })
  it('clamps to the end of short months', () => {
    expect(addInterval('2026-01-31', 1, 'months')).toBe('2026-02-28')
    expect(addInterval('2028-02-29', 1, 'years')).toBe('2029-02-28')
    expect(addInterval('2026-03-31', -1, 'months')).toBe('2026-02-28')
  })
  it('is not thrown off by daylight saving', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2)
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
  })
})

describe('status', () => {
  it('is overdue, due soon or on track by the 3 day rule', () => {
    const at = (left: number) => statusOf(make({ every: 30, unit: 'days', lastDone: addDays(T, left - 30) }), T)
    expect(at(-1).level).toBe('overdue')
    expect(at(0).level).toBe('soon')
    expect(at(3).level).toBe('soon')
    expect(at(4).level).toBe('ok')
    expect(at(-4).progress).toBe(1)
    expect(at(15).progress).toBeCloseTo(0.5)
  })
  it('words the countdown', () => {
    expect(countdown(-4)).toBe('Overdue by 4 days')
    expect(countdown(-1)).toBe('Overdue by 1 day')
    expect(countdown(0)).toBe('Due today')
    expect(countdown(1)).toBe('Due tomorrow')
    expect(countdown(2)).toBe('Due in 2 days')
    expect(countdown(152)).toBe('Due in 5 months')
    expect(countdown(1400)).toBe('Due in 4 years')
  })
})

describe('marking done', () => {
  it('counts the next date from the day it was done, even when late', () => {
    const late = make({ lastDone: addDays(T, -25) })
    const n = markDone(late, T, T)
    expect(n.lastDone).toBe(T)
    expect(statusOf(n, T).due).toBe('2027-01-15')
    expect(n.history).toEqual([T])
  })
  it('keeps fixed dates on the calendar', () => {
    const f = make({ mode: 'fixed', every: 1, unit: 'years', due: addDays(T, -10), lastDone: null })
    expect(markDone(f, T, T).due).toBe('2027-12-15')
    const early = make({ mode: 'fixed', every: 1, unit: 'months', due: addDays(T, 4), lastDone: null })
    expect(markDone(early, T, T).due).toBe('2027-01-29')
  })
  it('does not drift when a fixed date falls on the 31st', () => {
    let f = make({ mode: 'fixed', every: 1, unit: 'months', due: '2027-01-31', anchorDay: 31, lastDone: null })
    f = markDone(f, '2027-01-31', '2027-01-31')
    expect(f.due).toBe('2027-02-28')
    f = markDone(f, '2027-02-28', '2027-02-28')
    expect(f.due).toBe('2027-03-31')
  })
  it('finishes a one-off', () => {
    expect(markDone(make({ mode: 'once', due: T, lastDone: null }), T, T).finished).toBe(true)
  })
  it('clears a snooze', () => {
    const s = snooze(make({ lastDone: addDays(T, -25) }), 3, T)
    expect(statusOf(s, T).daysLeft).toBe(3)
    expect(markDone(s, T, T).snoozedUntil).toBeNull()
  })
  it('back-dating an older completion does not move the latest one', () => {
    const t = make({ lastDone: '2026-12-20', history: ['2026-12-20'] })
    const n = markDone(t, '2026-12-10', T)
    expect(n.lastDone).toBe('2026-12-20')
    expect(n.history).toEqual(['2026-12-20', '2026-12-10'])
  })
  it('editing the last date keeps the history in step', () => {
    const t = make({ lastDone: '2026-12-20', history: ['2026-12-20', '2026-11-20'] })
    expect(setLastDone(t, '2026-12-18').history).toEqual(['2026-12-18', '2026-11-20'])
  })
})

describe('priorities and visits', () => {
  it('sorts into the four boxes', () => {
    const due = (left: number, important: boolean) =>
      quadrant(make({ every: 60, unit: 'days', lastDone: addDays(T, left - 60), important }), T)
    expect(due(7, true)).toBe('first')
    expect(due(8, true)).toBe('plan')
    expect(due(-2, false)).toBe('quick')
    expect(due(30, false)).toBe('later')
  })
  it('finds the next two visits, today included', () => {
    expect(nextVisits([2, 5], T)).toEqual([T, '2026-12-29'])
    expect(nextVisits([5], T)).toEqual([T, '2027-01-01'])
    expect(nextVisits([], T)).toEqual([])
  })
  it('lists helper jobs that fall due before the visit after next', () => {
    const j = (id: string, left: number, helper = true) =>
      make({ id, helper, every: 60, unit: 'days', lastDone: addDays(T, left - 60) })
    const { now, later } = visitJobs([j('a', -3), j('b', 3), j('c', 4), j('d', 0, false)], [2, 5], T)
    expect(now.map((t) => t.id)).toEqual(['a', 'b'])
    expect(later.map((t) => t.id)).toEqual(['c'])
  })
})

describe('samples', () => {
  it('has the 8 items in the right state on any day of the year', () => {
    for (let i = 0; i < 1500; i++) {
      const day = addDays('2026-01-01', i)
      const s = sampleTrackers(day)
      expect(s).toHaveLength(8)
      const by = (w: string) => statusOf(s.find((t) => t.title.includes(w))!, day)
      expect(by('fans').daysLeft).toBe(-4)
      expect(by('car battery').level).toBe('soon')
      expect(countdown(by('water filter').daysLeft)).toBe('Due in 5 months')
      expect(s.every((t) => t.lastDone! <= day)).toBe(true)
    }
  })
})

describe('calendar and backup', () => {
  it('writes one all-day event per tracker at its next date', () => {
    const ics = toIcs([make({ title: 'Sheets, pillows; etc', lastDone: T })], T)
    expect(ics).toContain('DTSTART;VALUE=DATE:20270115')
    expect(ics).toContain('SUMMARY:Sheets\\, pillows\\; etc')
    expect(ics).toContain('TRIGGER:-PT15H')
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
  })
  it('puts overdue items on today, not in the past', () => {
    expect(toIcs([make({ lastDone: '2026-01-01' })], T)).toContain('DTSTART;VALUE=DATE:20261225')
  })
  it('builds a Google Calendar link', () => {
    const u = new URL(googleCalendarUrl(make({ title: 'A & B', lastDone: T }), T))
    expect(u.searchParams.get('text')).toBe('A & B')
    expect(u.searchParams.get('dates')).toBe('20270115/20270116')
  })
  it('round-trips a backup and rejects rubbish', () => {
    const t = sampleTrackers(T)
    const file = JSON.stringify({ app: 'every-so-often', version: 1, trackers: t, visitDays: [2] })
    expect(parseBackup(file)).toEqual({ trackers: t, visitDays: [2] })
    expect(() => parseBackup('nope')).toThrow()
    expect(() => parseBackup('{"app":"every-so-often","trackers":[{"id":1}]}')).toThrow()
  })
})
