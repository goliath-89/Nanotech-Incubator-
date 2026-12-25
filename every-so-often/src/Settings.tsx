import { useState, type ReactNode } from 'react'
import { CalendarDays, Download, RefreshCw, Upload } from 'lucide-react'
import type { useCalendar } from './calendar'
import { isTime, parseBackup, toIcs, type AppData } from './logic'
import { saveFile, type SaveState } from './store'
import { applyTheme, readTheme, type Theme } from './theme'
import { Segments, Sheet } from './ui'

const SAVED: Record<SaveState, string> = {
  connecting: 'Loading your list.',
  synced: 'Saved to your Claude account, so the same list shows on your phone and computer.',
  saving: 'Saving.',
  local: 'Saved in this browser only. Use a backup to move your list to another device.',
  failed: 'Your last change is only in this browser. It could not be saved to your account.',
}
const THEMES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title}><h3 className="mb-1.5 font-semibold">{title}</h3>{children}</section>
)

function Reminders({ data, state, calendar }: { data: AppData; state: SaveState; calendar: ReturnType<typeof useCalendar> }) {
  const { status, behind, set, retry } = calendar
  const { on, time, events } = data.calendar
  const count = data.trackers.filter((t) => !t.finished).length
  const usable = status.phase !== 'unavailable' && status.phase !== 'checking' && (state === 'synced' || state === 'saving')
  if (!usable) {
    return (
      <p className="text-[15px] text-slate">
        {status.phase === 'checking' || state === 'connecting' ? 'Checking for Google Calendar.'
          : state === 'failed' ? 'Reminders are paused until your list can be saved to your account.'
          : 'Open the app on claude.ai, signed in, to turn these on.'}
      </p>
    )
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <span id="sync-label" className="text-[15px]">Sync with Google Calendar</span>
        <button type="button" role="switch" aria-checked={on} aria-labelledby="sync-label" onClick={() => set({ on: !on })}
          className="flex min-h-11 shrink-0 items-center">
          <span className={`flex h-7 w-12 items-center rounded-full p-0.5 transition ${on ? 'bg-good' : 'bg-gray-400'}`}>
            <span className={`size-6 rounded-full bg-[#fff] shadow-sm transition ${on ? 'translate-x-5' : ''}`} />
          </span>
        </button>
      </div>
      {on && (
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="s-time" className="text-[15px]">Remind me at</label>
          <input id="s-time" type="time" className="field w-40" defaultValue={time}
            onChange={(e) => { if (isTime(e.target.value)) set({ time: e.target.value }) }} />
        </div>
      )}
      {status.phase === 'error' ? (
        <div role="alert" className="space-y-3 rounded-xl bg-red-50 p-3.5 text-[15px] text-red-700">
          <p className="[overflow-wrap:anywhere]">{status.message}</p>
          <div className="flex flex-wrap gap-2">
            {status.connect && <a className="btn-light text-ink" href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Open connectors</a>}
            <button type="button" className="btn-light text-ink" onClick={() => void retry()}><RefreshCw size={17} />Try again</button>
          </div>
        </div>
      ) : (
        <p role="status" className="text-[15px] font-medium">
          {status.phase === 'syncing' || behind ? (on ? `Updating Google Calendar, ${Math.min(Object.keys(events).length, count)} of ${count} there.` : 'Removing reminders from Google Calendar.')
            : on ? `Up to date: ${count} ${count === 1 ? 'reminder' : 'reminders'} in Google Calendar.` : ''}
        </p>
      )}
      <p className="text-[15px] text-slate">
        {on ? 'Marking something done moves its reminder to the next date. If something is overdue, its reminder moves to the next day when you open this app. Your phone needs the Google Calendar app with notifications allowed.'
          : `Puts ${count === 1 ? 'your tracker' : `your ${count} trackers`} in your main Google Calendar, and its app alerts your phone. Turning it off removes them again.`}
      </p>
    </div>
  )
}

export function Settings({ data, today, state, calendar, onClose, onReplace, onSamples, onRetry }: {
  data: AppData; today: string; state: SaveState; calendar: ReturnType<typeof useCalendar>; onClose: () => void
  onReplace: (d: Partial<AppData>, msg: string) => void; onSamples: () => void; onRetry: () => void
}) {
  const [note, setNote] = useState('')
  const [theme, setTheme] = useState(readTheme)
  const save = async (name: string, text: string, type: string) => {
    setNote('')
    try {
      if (!(await saveFile(name, text, type))) setNote("This view can't save files.")
    } catch {
      setNote('The file was not saved.')
    }
  }
  const backup = () => JSON.stringify({ app: 'every-so-often', version: 1, trackers: data.trackers, visitDays: data.visitDays }, null, 2)
  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="space-y-7">
        <Section title="Phone reminders"><Reminders data={data} state={state} calendar={calendar} /></Section>
        <Section title="Appearance">
          <Segments label="Appearance" value={theme} options={THEMES} onChange={(t: Theme) => { applyTheme(t); setTheme(t) }} />
        </Section>
        <Section title="Backup">
          <p className="mb-3 text-[15px] text-slate">{SAVED[state]}</p>
          {note && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-[15px] text-red-700">{note}</p>}
          {state === 'failed' && <button type="button" className="btn-dark mb-3 w-full" onClick={onRetry}>Try saving again</button>}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-light" onClick={() => save(`every-so-often-${today}.json`, backup(), 'application/json')}>
              <Download size={18} />Save backup
            </button>
            <label className="btn-light cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
              <Upload size={18} />Restore
              <input type="file" accept=".json,application/json" className="sr-only" aria-label="Restore a backup file"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  try {
                    onReplace(parseBackup(await file.text()), 'Backup restored')
                  } catch (err) {
                    setNote((err as Error).message)
                  }
                }} />
            </label>
            <button type="button" className="btn-light col-span-2" onClick={() => save('every-so-often.ics', toIcs(data.trackers, today), 'text/calendar')}>
              <CalendarDays size={18} />Save calendar file
            </button>
          </div>
          <p className="mt-2 text-sm text-slate">The calendar file is for other calendar apps. It is a snapshot and doesn't update.</p>
        </Section>
        <Section title="Start over">
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-light" onClick={() => onReplace({ trackers: [] }, 'List cleared')}>Clear the list</button>
            <button type="button" className="btn-light" onClick={onSamples}>Load samples</button>
          </div>
        </Section>
      </div>
    </Sheet>
  )
}
