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
| `src/App.tsx` | Page layout, filters, undo |
| `src/Views.tsx` | Tracker cards, Priorities, Maid |
| `src/TrackerForm.tsx`, `src/TrackerDetail.tsx`, `src/More.tsx` | The three pop-up sheets |

Not built yet: phone notifications and automatic Google Calendar sync. Both
need the installed iPhone and Android app, or a server.
