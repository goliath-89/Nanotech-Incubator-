import { useState } from 'react'
import { CalendarDays, Download, Upload } from 'lucide-react'
import { parseBackup, toIcs, type AppData } from './logic'
import { saveFile, type SaveState } from './store'
import { Label, Sheet } from './ui'

const SAVED: Record<SaveState, string> = {
  connecting: 'Loading your list.',
  synced: 'Saved to your Claude account, so the same list shows on your phone and computer.',
  saving: 'Saving.',
  local: 'Saved in this browser only. Use a backup to move your list to another device.',
  failed: 'Your last change is only in this browser. It could not be saved to your account.',
}

export function More({ data, today, state, onClose, onReplace, onSamples, onRetry }: {
  data: AppData; today: string; state: SaveState; onClose: () => void
  onReplace: (d: AppData, msg: string) => void; onSamples: () => void; onRetry: () => void
}) {
  const [note, setNote] = useState('')
  const save = async (name: string, text: string, type: string) => {
    setNote('')
    try {
      if (!(await saveFile(name, text, type))) setNote("This view can't save files.")
    } catch {
      setNote('The file was not saved.')
    }
  }
  return (
    <Sheet title="Calendar and backup" onClose={onClose}>
      <div className="space-y-6">
        {note && <p role="alert" className="rounded-xl bg-red-50 p-3 text-[15px] text-red-700">{note}</p>}
        <div>
          <Label>Google Calendar</Label>
          <p className="mb-3 text-[15px] text-slate">Save every next due date as one calendar file, then import it in Google Calendar on a computer (Settings, Import &amp; export). It is a snapshot: dates there don't move when you mark something done here.</p>
          <button type="button" className="btn-light w-full" onClick={() => save('every-so-often.ics', toIcs(data.trackers, today), 'text/calendar')}>
            <CalendarDays size={18} />Save calendar file
          </button>
        </div>
        <div>
          <Label>Backup</Label>
          <p className="mb-3 text-[15px] text-slate">{SAVED[state]}</p>
          {state === 'failed' && <button type="button" className="btn-dark mb-3 w-full" onClick={onRetry}>Try saving again</button>}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-light"
              onClick={() => save(`every-so-often-${today}.json`, JSON.stringify({ app: 'every-so-often', version: 1, ...data }, null, 2), 'application/json')}>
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
          </div>
        </div>
        <div>
          <Label>Start over</Label>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" className="btn-light" onClick={() => onReplace({ ...data, trackers: [] }, 'List cleared')}>Clear the list</button>
            <button type="button" className="btn-light" onClick={onSamples}>Load samples</button>
          </div>
        </div>
      </div>
    </Sheet>
  )
}
