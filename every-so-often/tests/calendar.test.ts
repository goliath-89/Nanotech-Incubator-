import { describe, expect, it } from 'vitest'
import { eventFor, nextStep, syncCalendar } from '../src/calendar'
import { cleanCalendar, markDone, sampleTrackers, type AppData } from '../src/logic'

const T = '2026-12-25'
const clock = () => ({ today: T, now: '12:00' })

function setup() {
  let data: AppData = { trackers: sampleTrackers(T), visitDays: [], calendar: { on: true, time: '09:00', events: {} } }
  const cal = new Map<string, Record<string, unknown>>()
  const calls: string[] = []
  let n = 0
  const fake = { loseReply: false, fail: null as null | { code: string; message: string } }
  const call = async (tool: string, i: Record<string, any>) => {
    calls.push(tool)
    if (fake.fail) throw fake.fail
    if (tool === 'list_events') return { events: [...cal.values()].filter((e) => String(e.description).includes(i.fullText)) }
    if (tool === 'create_event') {
      const e = { id: `g${++n}`, ...i }
      cal.set(e.id, e)
      if (fake.loseReply) throw { code: 'server_unavailable', message: '' }
      return e
    }
    if (!cal.has(i.eventId)) throw { code: 'tool_error', message: 'Not Found' }
    if (tool === 'delete_event') cal.delete(i.eventId)
    else cal.set(i.eventId, { ...cal.get(i.eventId), ...i })
    return {}
  }
  const run = () => syncCalendar(() => data, (id, e) => {
    const events = { ...data.calendar.events }
    if (e) events[id] = e
    else delete events[id]
    data = { ...data, calendar: { ...data.calendar, events } }
  }, call as never, clock)
  return { cal, calls, fake, run, get: () => data, set: (f: (d: AppData) => AppData) => { data = f(data) } }
}

describe('calendar events', () => {
  const [fans, battery] = sampleTrackers(T)
  it("rings on the day and ahead of it, within Google's 28 day limit", () => {
    const e = eventFor({ ...battery, remindDays: 7 }, T, '12:00', '09:00')
    expect(e.startTime).toBe('2026-12-27T09:00:00')
    expect(e.endTime).toBe('2026-12-27T09:15:00')
    expect(e.overrideReminders.map((r) => r.minutes)).toEqual([0, 7 * 1440])
    expect(eventFor({ ...battery, remindDays: 0 }, T, '12:00', '09:00').overrideReminders).toHaveLength(1)
    expect(eventFor({ ...battery, remindDays: 30 }, T, '12:00', '09:00').overrideReminders[1].minutes).toBe(40320)
    expect(eventFor(battery, T, '12:00', '23:50').endTime).toBe('2026-12-28T00:05:00')
  })
  it('moves overdue items to the next chance to ring', () => {
    expect(eventFor(fans, T, '08:00', '09:00').startTime).toBe('2026-12-25T09:00:00')
    expect(eventFor(fans, T, '09:00', '09:00').startTime).toBe('2026-12-26T09:00:00')
  })
  it('escapes notes, since Google reads descriptions as HTML', () => {
    expect(eventFor({ ...fans, notes: '<b>x</b>' }, T, '08:00', '09:00').description).toContain('&lt;b&gt;x')
  })
  it('repairs a damaged calendar record', () => {
    expect(cleanCalendar({ on: 1, time: '25:00', events: { a: { id: 'x', sig: 's' }, b: null } }))
      .toEqual({ on: false, time: '09:00', events: { a: { id: 'x', sig: 's' } } })
  })
})

describe('sync', () => {
  it('creates once, then only touches what changed', async () => {
    const s = setup()
    await s.run()
    expect(s.cal.size).toBe(8)
    s.calls.length = 0
    await s.run()
    expect(s.calls).toEqual([])
    s.set((d) => ({ ...d, trackers: d.trackers.map((t, i) => (i === 0 ? markDone(t, T, T) : t)) }))
    await s.run()
    expect(s.calls).toEqual(['update_event'])
    expect(s.cal.size).toBe(8)
  })
  it('makes no duplicate when a reply is lost or the record is lost', async () => {
    const s = setup()
    s.fake.loseReply = true
    await expect(s.run()).rejects.toMatchObject({ code: 'server_unavailable' })
    expect(s.cal.size).toBe(1)
    s.fake.loseReply = false
    await s.run()
    expect(s.cal.size).toBe(8)
    s.set((d) => ({ ...d, calendar: { ...d.calendar, events: {} } }))
    await s.run()
    expect(s.cal.size).toBe(8)
  })
  it('clears up duplicates and leaves other events alone', async () => {
    const s = setup()
    await s.run()
    const copy = [...s.cal.values()][0]
    s.cal.set('dup', { ...copy, id: 'dup' })
    s.cal.set('mine', { id: 'mine', summary: 'Dinner', description: 'about t_sample_fans' })
    s.set((d) => ({ ...d, calendar: { ...d.calendar, events: {} } }))
    await s.run()
    expect(s.cal.size).toBe(9)
    s.set((d) => ({ ...d, calendar: { ...d.calendar, on: false } }))
    await s.run()
    expect([...s.cal.keys()]).toEqual(['mine'])
  })
  it('makes an event again if it was deleted in Google Calendar, but not after other refusals', async () => {
    const s = setup()
    await s.run()
    s.cal.clear()
    s.set((d) => ({ ...d, calendar: { ...d.calendar, time: '10:00' } }))
    await s.run()
    expect(s.cal.size).toBe(8)
    s.set((d) => ({ ...d, calendar: { ...d.calendar, time: '11:00' } }))
    s.fake.fail = { code: 'tool_error', message: 'Quota exceeded' }
    await expect(s.run()).rejects.toMatchObject({ code: 'tool_error' })
    expect(Object.keys(s.get().calendar.events)).toHaveLength(8)
  })
  it('has nothing to do while switched off', () => {
    const s = setup()
    s.set((d) => ({ ...d, calendar: { ...d.calendar, on: false } }))
    expect(nextStep(s.get(), T, '12:00')).toBeNull()
  })
})
