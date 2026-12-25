// Drives the built app (dist/index.html) in Chromium. Needs Playwright: npm run build && npm run test:ui
const { chromium, devices } = require('playwright')
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert')
const SHOTS = process.env.SHOTS
const html = () => fs.readFileSync(path.join(__dirname, '../dist/index.html'))

;(async () => {
  const server = http.createServer((_, r) => { r.setHeader('content-type', 'text/html'); r.end(html()) }).listen(0)
  const url = `http://localhost:${server.address().port}/`
  const browser = await chromium.launch()
  const errors = []
  let failed = 0
  // Tests run four at a time, except those sharing the simulated account, which go in order.
  const jobs = [], shared = []
  const test = (name, opts, fn) => { (opts.init?.name === 'cloud' ? shared : jobs).push(() => runTest(name, opts, fn)) }
  const drain = async (list) => { while (list.length) await list.shift()() }
  const runTest = async (name, opts, fn) => {
    const { init, ...ctx } = opts
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], ...ctx })
    if (init) await init(context)
    const page = await context.newPage()
    page.setDefaultTimeout(4000)
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    page.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.text()) && errors.push(`${name}: ${m.text()}`))
    try {
      if (!opts.noGoto) await page.goto(url)
      await fn(page, context)
      console.log('ok   ' + name)
    } catch (e) {
      failed++
      console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 8).join('\n     '))
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/fail-${failed}.png` }).catch(() => {})
    }
    await context.close()
  }
  const shot = (p, n) => SHOTS && p.waitForTimeout(350).then(() => p.screenshot({ path: `${SHOTS}/${n}.png` }))
  const card = (p, n) => p.getByRole('article', { name: n })
  const count = async (p, n) => +(await p.getByRole('group', { name: 'At a glance' }).getByRole('button', { name: n }).innerText()).match(/\d+/)[0]
  const status = (p) => p.getByRole('status')
  const noSideScroll = async (p) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true, 'page scrolls sideways')
  const btn = (p, name, exact) => p.getByRole('button', { name, exact })

  test('shows the 8 samples, most urgent first', {}, async (p) => {
    assert.equal(await p.getByRole('article').count(), 8)
    assert.match(await p.getByRole('article').first().innerText(), /Clean ceiling & standing fans[\s\S]*Overdue by 4 days[\s\S]*Last done:[\s\S]*Every 30 days/)
    assert.match(await card(p, /water filter/).innerText(), /Due in 5 months[\s\S]*Every 6 months/)
    assert.deepEqual([await count(p, 'Overdue'), await count(p, 'Due This Week'), await count(p, 'All Caught Up')], [1, 3, 4])
    assert.equal(await p.getByRole('group', { name: 'Category' }).getByRole('button').count(), 5)
    await noSideScroll(p); await shot(p, 'desktop')
  })
  test('mark done resets the card, undo restores it, reload keeps it', {}, async (p) => {
    const fans = card(p, /fans/)
    await fans.getByRole('button', { name: /done today/ }).click()
    await status(p).getByText(/Done\. Next due/).waitFor()
    await fans.getByText('Due in 30 days').waitFor()
    assert.equal(await count(p, 'Overdue'), 0)
    assert.equal(await fans.getByRole('button', { name: /done today/ }).isDisabled(), true)
    await shot(p, 'toast')
    await btn(p, 'Undo').click()
    await fans.getByText('Overdue by 4 days').waitFor()
    await fans.getByRole('button', { name: /done today/ }).click()
    await p.reload()
    await card(p, /fans/).getByText('Due in 30 days').waitFor()
  })
  test('category tabs and summary pills filter', {}, async (p) => {
    await btn(p, 'Auto & Gear').click(); assert.equal(await p.getByRole('article').count(), 2)
    await btn(p, /^Overdue/).click(); await p.getByText('Nothing matches these filters.').waitFor()
    await btn(p, 'Show everything').click(); assert.equal(await p.getByRole('article').count(), 8)
    await btn(p, /^Due This Week/).click(); assert.equal(await p.getByRole('article').count(), 3)
  })
  test('add: validation, preview, interval tracker', {}, async (p) => {
    await btn(p, 'Add Tracker').click()
    await btn(p.getByRole('dialog'), 'Add tracker').click()
    await p.getByText('Give it a name.').waitFor()
    await p.getByLabel('Title').fill('  Clean gutters ')
    await p.getByLabel('Every').fill('0')
    await p.getByText('Enter a whole number').waitFor()
    await p.getByLabel('Every').fill('2'); await p.getByLabel('Unit').selectOption('years')
    await p.getByLabel('Last completed').fill('2999-01-01')
    await p.getByText("can't be in the future").waitFor()
    const d = new Date(); d.setDate(d.getDate() - 10)
    await p.getByLabel('Last completed').fill(d.toLocaleDateString('en-CA'))
    await p.getByText('Next due').waitFor(); await shot(p, 'form')
    await btn(p.getByRole('dialog'), 'Add tracker').click()
    await card(p, 'Clean gutters').getByText('Every 2 years').waitFor()
    assert.equal(await p.getByRole('article').count(), 9)
  })
  test('a half-filled form survives a reload', {}, async (p) => {
    await btn(p, 'Add Tracker').click(); await p.getByLabel('Title').fill('Half typed')
    await p.reload()
    assert.equal(await p.getByLabel('Title').inputValue(), 'Half typed')
    await p.keyboard.press('Escape'); await p.getByRole('dialog').waitFor({ state: 'detached' })
  })
  test('one-off expiry: own tab, finish, bring back', {}, async (p) => {
    await btn(p, 'Add Tracker').click(); await btn(p, 'Loyalty points expire').click()
    const d = new Date(); d.setDate(d.getDate() + 20)
    await p.getByLabel('Date', { exact: true }).fill(d.toLocaleDateString('en-CA'))
    await btn(p.getByRole('dialog'), 'Add tracker').click()
    await btn(p, 'Cards & Documents').click()
    await card(p, /Loyalty/).getByText('Due in 20 days').waitFor()
    await card(p, /Loyalty/).getByRole('button', { name: /done today/ }).click()
    assert.equal(await btn(p, 'Cards & Documents').count(), 0)
    await p.getByText('Finished one-offs (1)').click(); await btn(p, /Bring back/).click()
    await card(p, /Loyalty/).getByText('Due in 20 days').waitFor()
  })
  test('fixed date stays on the calendar', {}, async (p) => {
    await btn(p, 'Add Tracker').click(); await btn(p, 'Car insurance renewal').click()
    const y = new Date().getFullYear() + 1
    await p.getByLabel('Next due date').fill(`${y}-06-15`)
    await btn(p.getByRole('dialog'), 'Add tracker').click()
    await card(p, /insurance/).getByRole('button', { name: /done today/ }).click()
    await status(p).getByText(`15 Jun ${y + 1}`).waitFor()
  })
  test('detail: snooze, other day, edit, calendar link, delete and undo', {}, async (p) => {
    const open = (n) => p.getByRole('article').getByRole('button', { name: n, exact: true }).click()
    await open('Clean ceiling & standing fans'); await shot(p, 'detail')
    assert.match(await p.getByRole('link', { name: /Google Calendar/ }).getAttribute('href'), /^https:\/\/calendar\.google\.com\/.*dates=\d{8}%2F\d{8}/)
    await btn(p, '3 days').click()
    await card(p, /fans/).getByText('Due in 3 days').waitFor()
    await open('Clean ceiling & standing fans')
    const d = new Date(); d.setDate(d.getDate() - 1)
    await p.getByLabel('Did it another day?').fill(d.toLocaleDateString('en-CA')); await btn(p, 'Log it').click()
    await card(p, /fans/).getByText('Due in 29 days').waitFor()
    await open('Clean ceiling & standing fans'); await p.getByText('after 33 days').waitFor()
    await btn(p, 'Edit').click(); await p.getByLabel('Every').fill('2'); await p.getByLabel('Unit').selectOption('weeks')
    await btn(p, 'Save changes').click(); await card(p, /fans/).getByText('Due in 13 days').waitFor()
    await open('Clean ceiling & standing fans'); await btn(p, 'Delete').click()
    assert.equal(await card(p, /fans/).count(), 0)
    await btn(p, 'Undo').click(); await card(p, /fans/).getByText('Due in 13 days').waitFor()
  })
  test('priorities: starring moves between boxes', {}, async (p) => {
    await btn(p, 'Priorities').click(); await shot(p, 'priorities')
    const box = (n) => p.getByRole('region', { name: n })
    await box('Quick or hand off').getByRole('button', { name: /fans.*: important/ }).click()
    await box('Do first').getByText('Clean ceiling & standing fans').waitFor()
    await p.reload(); await box('Do first').waitFor()
  })
  test('maid: days, add job, copy message, mark ticked done', {}, async (p) => {
    await btn(p, 'Maid').click()
    const jobs = p.getByRole('region', { name: 'Jobs for the next visit' })
    await jobs.getByText(/fans/).waitFor(); await shot(p, 'maid')
    for (const d of ['Tue', 'Fri']) await btn(p, d, true).click()
    await p.getByText('No visit days yet').waitFor(); await btn(p, 'Wed', true).click(); await p.getByText(/Next visit Wed|Visit today/).waitFor()
    await btn(p, /Add Deep clean AC/).click(); await jobs.getByRole('checkbox', { name: 'Deep clean AC filters' }).check(); await jobs.getByRole('checkbox', { name: /fans/ }).check()
    await btn(p, 'Copy message').click(); await status(p).getByText('Message copied').waitFor()
    assert.match(await p.evaluate(() => navigator.clipboard.readText()), /• Clean ceiling & standing fans\n[\s\S]*• Deep clean AC filters/)
    await btn(p, 'Mark 2 done').click(); await status(p).getByText('2 jobs marked done').waitFor()
    assert.equal(await count(p, 'Overdue'), 0)
  })
  test('backup, clear, restore, calendar file, bad file', {}, async (p) => {
    const more = () => btn(p, 'Settings').click()
    await more(); await shot(p, 'settings')
    let [d] = await Promise.all([p.waitForEvent('download'), btn(p, 'Save calendar file').click()])
    assert.equal((fs.readFileSync(await d.path(), 'utf8').match(/BEGIN:VEVENT/g) || []).length, 8)
    ;[d] = await Promise.all([p.waitForEvent('download'), btn(p, 'Save backup').click()])
    const file = { name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(await d.path()) }
    await btn(p, 'Clear the list').click(); await p.getByText('No trackers yet').waitFor(); await more()
    await p.getByLabel('Restore a backup file').setInputFiles({ ...file, buffer: Buffer.from('{}') })
    await p.getByText("isn't a backup").waitFor()
    await p.getByLabel('Restore a backup file').setInputFiles(file)
    await card(p, /fans/).waitFor(); assert.equal(await p.getByRole('article').count(), 8)
  })
  test('damaged saved data falls back safely', { init: (c) => c.addInitScript(() => localStorage.setItem('every-so-often:v1', '{"trackers":[{"id":3},null],"visitDays":"x"}')) }, async (p) => {
    await p.getByText('No trackers yet').waitFor()
  })
  const { defaultBrowserType, ...phone } = devices['iPhone 13']
  test('phone: all views fit, sheets work', phone, async (p) => {
    await noSideScroll(p); await shot(p, 'phone')
    for (const v of ['Priorities', 'Maid']) { await btn(p, v, true).tap(); await noSideScroll(p); await shot(p, 'phone-' + v) }
    await btn(p, 'Trackers', true).tap(); await btn(p, 'Add Tracker').tap(); await shot(p, 'phone-form')
    await btn(p, 'Clean curtains').tap(); await btn(p.getByRole('dialog'), 'Add tracker').tap()
    await card(p, 'Clean curtains').waitFor()
  })
  test('narrow 320px phone does not overflow', { viewport: { width: 320, height: 640 } }, async (p) => {
    for (const v of ['Trackers', 'Priorities', 'Maid']) { await btn(p, v, true).click(); await noSideScroll(p) }
    await btn(p, 'Trackers', true).click(); await shot(p, 'narrow')
  })

  // Two devices sharing one simulated account store.
  const store = new Map(), listeners = new Set()
  let fail = false, delay = 20
  // A stand-in for the Google Calendar connector, with the published reply format.
  const cal = new Map(), calls = []
  let calError = null, n = 0
  const google = (_, server, tool, i) => {
    calls.push(tool)
    if (server !== 'Google Calendar') return { error: { code: 'not_in_manifest', message: server } }
    if (calError) return { error: calError }
    if (tool === 'list_events') return { payload: { events: [...cal.values()].filter((e) => e.description.includes(i.fullText)) } }
    if (tool === 'create_event') { const e = { id: 'g' + ++n, ...i }; cal.set(e.id, e); return { payload: e } }
    if (!cal.has(i.eventId)) return { error: { code: 'tool_error', message: 'Not Found' } }
    if (tool === 'delete_event') { cal.delete(i.eventId); return { payload: {} } }
    const e = { ...cal.get(i.eventId), ...i }; cal.set(i.eventId, e); return { payload: e }
  }
  const cloud = async (c) => {
    await c.exposeBinding('__cal', google)
    await c.exposeBinding('__op', async (_, op, id, v) => {
      await new Promise((r) => setTimeout(r, delay))
      if (op !== 'all') { if (fail) throw new Error('unavailable'); op === 'set' ? store.set(id, v) : store.delete(id); for (const l of listeners) l.evaluate(() => window.__changed?.()).catch(() => {}) }
      return [...store].sort(([a], [b]) => (a < b ? -1 : 1))
    })
    c.on('page', (p) => { listeners.add(p); p.on('close', () => listeners.delete(p)) })
    await c.addInitScript(() => {
      const snap = (rows, fromCache) => ({ metadata: { fromCache }, docs: rows.map(([id, v]) => ({ id, data: () => Object.freeze(v) })) })
      const get = async () => snap(await window.__op('all'), false)
      const col = {
        doc: (id) => ({ set: (v) => window.__op('set', id, v), delete: () => window.__op('delete', id) }), get,
        onSnapshot: (next) => { let on = true; const send = async () => { const s = await get(); if (on) next(s) }; next(snap([], true)); window.__changed = send; send(); return () => { on = false } },
      }
      window.claude = { use: async (n) => n === 'mcp' ? { callTool: async (s, t, i) => { const r = await window.__cal(s, t, i); if (r.error) throw r.error; return { payload: r.payload } } } : n === 'db' ? { collection: (p) => { if (p !== 'data/users/u1') throw new Error('bad path ' + p); return col } } : n === 'user' ? { id: async () => 'u1' } : null }
    })
  }
  test('account sync: nothing saved on load, then two devices agree', { init: cloud }, async (a) => {
    await a.waitForSelector('main[aria-busy=false]'); await a.waitForTimeout(150)
    assert.equal(store.size, 0, 'samples must not be saved just by opening the page')
    await card(a, /fans/).getByRole('button', { name: /done today/ }).click()
    await card(a, /bedsheets/).getByRole('button', { name: /done today/ }).click()
    await a.waitForTimeout(900); assert.equal(store.size, 10)
    const ctx = await browser.newContext(); await cloud(ctx)
    const b = await ctx.newPage(); await b.goto(url)
    await card(b, /fans/).getByText('Due in 30 days').waitFor()
    await b.getByRole('article').getByRole('button', { name: 'Descale coffee machine', exact: true }).click(); await btn(b, 'Delete').click()
    await card(a, /coffee/).waitFor({ state: 'detached' })
    assert.equal(store.size, 9)
    fail = true
    await card(a, /toothbrush/).getByRole('button', { name: /done today/ }).click()
    await a.getByRole('alert').getByText(/wasn't saved/).waitFor()
    fail = false; await btn(a, 'Try again').click()
    await card(b, /toothbrush/).getByText('Due in 3 months').waitFor()
    await ctx.close(); store.clear()
  })

  const event = (title) => [...cal.values()].find((e) => e.summary === title)
  const inDays = (k) => { const d = new Date(); d.setDate(d.getDate() + k); return d.toLocaleDateString('en-CA') }
  test('calendar: on, moves with done and undo, edits, delete, second device, off', { init: cloud }, async (a) => {
    await a.waitForSelector('main[aria-busy=false]'); await a.waitForTimeout(1200)
    assert.equal(calls.length, 0, 'no calendar call before it is turned on')
    await btn(a, 'Settings').click(); await a.getByRole('switch').click()
    await a.getByText('Up to date: 8 reminders in Google Calendar.').waitFor()
    assert.equal(cal.size, 8); await shot(a, 'sync')
    assert.equal(event('Wash bedsheets').startTime, inDays(5) + 'T09:00:00')
    await a.getByLabel('Remind me at').fill('18:30')
    await a.waitForTimeout(1500); assert.equal(event('Wash bedsheets').startTime, inDays(5) + 'T18:30:00')
    await a.keyboard.press('Escape')
    await card(a, /bedsheets/).getByRole('button', { name: /done today/ }).click()
    await a.waitForTimeout(1300); assert.equal(event('Wash bedsheets').startTime, inDays(7) + 'T18:30:00')
    await btn(a, 'Undo').click()
    await a.waitForTimeout(1300); assert.equal(event('Wash bedsheets').startTime, inDays(5) + 'T18:30:00')
    assert.equal(cal.size, 8)
    await a.getByRole('article').getByRole('button', { name: 'Wash bedsheets', exact: true }).click()
    await a.getByText(/Google Calendar reminds you .* at 18:30/).waitFor(); await btn(a, 'Delete').click()
    await a.waitForTimeout(1300); assert.equal(cal.size, 7); assert.equal(event('Wash bedsheets'), undefined)

    const before = calls.length
    const ctx = await browser.newContext(); await cloud(ctx)
    const b = await ctx.newPage(); await b.goto(url); await card(b, /fans/).waitFor(); await b.waitForTimeout(1300)
    assert.equal(calls.length, before, 'a second device in sync makes no calls')
    await card(b, /fans/).getByRole('button', { name: /done today/ }).click()
    await b.waitForTimeout(1500); assert.equal(cal.size, 7)
    assert.equal(event('Clean ceiling & standing fans').startTime, inDays(30) + 'T18:30:00')
    assert.equal(calls.length, before + 1, 'only the device that made the change updates the calendar')
    await ctx.close()

    await btn(a, 'Settings').click(); await a.getByRole('switch').click()
    await a.waitForTimeout(1800); assert.equal(cal.size, 0)
  })
  test('calendar: not connected is explained, then recovers', { init: cloud }, async (a) => {
    await a.waitForSelector('main[aria-busy=false]')
    calError = { code: 'server_not_connected', message: 'x' }
    await btn(a, 'Settings').click(); await a.getByRole('switch').click()
    await a.getByText("isn't connected to your Claude account").waitFor(); await shot(a, 'sync-error')
    assert.equal(await a.getByRole('link', { name: 'Open connectors' }).getAttribute('href'), 'https://claude.ai/customize/connectors')
    await a.keyboard.press('Escape'); await a.getByText('not up to date').waitFor(); await btn(a, 'See why').click()
    calError = null; await btn(a, 'Try again').click()
    await a.getByText(/Up to date: 7 reminders/).waitFor(); assert.equal(cal.size, 7)
  })
  test('dark mode: follows device and Claude, choice wins and is kept, text stays readable', { colorScheme: 'dark' }, async (p) => {
    const bg = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const DARK = 'rgb(16, 18, 22)', LIGHT = 'rgb(249, 250, 251)'
    const theme = (t) => p.evaluate((v) => { if (v) document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme }, t)
    assert.equal(await bg(), DARK); await shot(p, 'dark')
    await theme('light'); assert.equal(await bg(), LIGHT); await theme(null)
    await btn(p, 'Settings').click(); await btn(p, 'Light', true).click(); assert.equal(await bg(), LIGHT)
    await theme('dark'); assert.equal(await bg(), LIGHT)
    await p.reload(); assert.equal(await bg(), LIGHT)
    await btn(p, 'Settings').click(); await btn(p, 'Dark', true).click(); await p.emulateMedia({ colorScheme: 'light' }); await theme('light')
    assert.equal(await bg(), DARK); await shot(p, 'dark-settings')
    await p.keyboard.press('Escape')
    const low = async () => p.evaluate(() => {
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data] }
      const lum = ([r, g, b]) => { const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const out = []
      for (const el of document.querySelectorAll('body *')) {
        if (el.closest('script') || ![...el.childNodes].some((x) => x.nodeType === 3 && x.data.trim()) || !el.checkVisibility()) continue
        let e = el, back = null
        while (e && !back) { const b = rgba(getComputedStyle(e).backgroundColor); if (b[3] > 150) back = b; e = e.parentElement }
        const [x, y] = [lum(rgba(getComputedStyle(el).color)), lum(back)]
        const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
        if (ratio < 4.5) out.push(`${el.textContent.trim().slice(0, 30)} ${ratio.toFixed(2)}`)
      }
      return out
    })
    const bad = []
    const look = async (where) => { await p.waitForTimeout(350); bad.push(...(await low()).map((x) => `${where}: ${x}`)); if (where.startsWith('Dark')) await shot(p, where.replace(' ', '-')) }
    for (const mode of ['Dark', 'Light']) {
      await btn(p, 'Settings').click(); await btn(p, mode, true).click(); await look(mode + ' settings'); await p.keyboard.press('Escape')
      for (const v of ['Priorities', 'Maid', 'Trackers']) { await btn(p, v, true).click(); await look(`${mode} ${v}`) }
      await btn(p, 'Add Tracker').click(); await look(mode + ' form'); await p.keyboard.press('Escape')
    }
    assert.equal(bad.join('; '), '')
  })

  await Promise.all([drain(shared), drain(jobs), drain(jobs), drain(jobs)])
  await browser.close(); server.close()
  errors.forEach((e) => console.log('ERROR ' + e))
  if (failed || errors.length) process.exit(1)
  console.log('all passed')
})()
