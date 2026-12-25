# Every so often

A tracker for things that come round every few days, weeks, months or years.
React, Tailwind CSS and Lucide icons. Separate from Strata: nothing here is
used by the rest of this repository.

```
npm ci
npm run dev        # run it locally
npm test           # date, priority, visit, calendar and backup rules
npm run build      # one self-contained file: dist/index.html
npm run test:ui    # drives the built app in Chromium (needs Playwright)
```

| File | Does |
| --- | --- |
| `src/logic.ts` | All rules, no interface code: due dates, status, priorities, visits, calendar file, backup |
| `src/store.ts` | Saving: this browser, plus the viewer's private store when hosted as a Claude artifact |
| `src/calendar.ts` | Google Calendar sync through the viewer's own connector; the calendar app does the phone alerts |
| `src/theme.ts` | Auto, light or dark; colours are the `light-dark()` pairs in `src/index.css` |
| `src/App.tsx` | Page layout, filters, undo |
| `src/Views.tsx` | Tracker cards, Priorities, Maid |
| `src/TrackerForm.tsx`, `src/TrackerDetail.tsx`, `src/Settings.tsx` | The three pop-up sheets |

Sync is one way: changes made in Google Calendar do not come back here. It runs
while the page is open, and needs the page hosted as a Claude artifact that
declares `db`, `user`, `downloads` and `mcp` (Google Calendar: `list_events`,
`create_event`, `update_event`, `delete_event`).
