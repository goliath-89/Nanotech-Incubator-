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
  const test = async (name, opts, fn) => {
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

  await test('shows the 8 samples, most urgent first', {}, async (p) => {
    assert.equal(await p.getByRole('article').count(), 8)
    assert.match(await p.getByRole('article').first().innerText(), /Clean ceiling & standing fans[\s\S]*Overdue by 4 days[\s\S]*Last done:[\s\S]*Every 30 days/)
    assert.match(await card(p, /water filter/).innerText(), /Due in 5 months[\s\S]*Every 6 months/)
    assert.deepEqual([await count(p, 'Overdue'), await count(p, 'Due This Week'), await count(p, 'All Caught Up')], [1, 3, 4])
    assert.equal(await p.getByRole('group', { name: 'Category' }).getByRole('button').count(), 5)
    await noSideScroll(p); await shot(p, 'desktop')
  })
  await test('mark done resets the card, undo restores it, reload keeps it', {}, async (p) => {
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
  await test('category tabs and summary pills filter', {}, async (p) => {
    await btn(p, 'Auto & Gear').click(); assert.equal(await p.getByRole('article').count(), 2)
    await btn(p, /^Overdue/).click(); await p.getByText('Nothing matches these filters.').waitFor()
    await btn(p, 'Show everything').click(); assert.equal(await p.getByRole('article').count(), 8)
    await btn(p, /^Due This Week/).click(); assert.equal(await p.getByRole('article').count(), 3)
  })
  await test('add: validation, preview, interval tracker', {}, async (p) => {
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
  await test('a half-filled form survives a reload', {}, async (p) => {
    await btn(p, 'Add Tracker').click(); await p.getByLabel('Title').fill('Half typed')
    await p.reload()
    assert.equal(await p.getByLabel('Title').inputValue(), 'Half typed')
    await p.keyboard.press('Escape'); await p.getByRole('dialog').waitFor({ state: 'detached' })
  })
  await test('one-off expiry: own tab, finish, bring back', {}, async (p) => {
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
  await test('fixed date stays on the calendar', {}, async (p) => {
    await btn(p, 'Add Tracker').click(); await btn(p, 'Car insurance renewal').click()
    const y = new Date().getFullYear() + 1
    await p.getByLabel('Next due date').fill(`${y}-06-15`)
    await btn(p.getByRole('dialog'), 'Add tracker').click()
    await card(p, /insurance/).getByRole('button', { name: /done today/ }).click()
    await status(p).getByText(`15 Jun ${y + 1}`).waitFor()
  })
  await test('detail: snooze, other day, edit, calendar link, delete and undo', {}, async (p) => {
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
  await test('priorities: starring moves between boxes', {}, async (p) => {
    await btn(p, 'Priorities').click(); await shot(p, 'priorities')
    const box = (n) => p.getByRole('region', { name: n })
    await box('Quick or hand off').getByRole('button', { name: /fans.*: important/ }).click()
    await box('Do first').getByText('Clean ceiling & standing fans').waitFor()
    await p.reload(); await box('Do first').waitFor()
  })
  await test('maid: days, add job, copy message, mark ticked done', {}, async (p) => {
    await btn(p, 'Maid').click()
    const jobs = p.getByRole('region', { name: 'Jobs for the next visit' })
    await jobs.getByText(/fans/).waitFor(); await shot(p, 'maid')
    for (const d of ['Tue', 'Fri']) await btn(p, d, true).click()
    await p.getByText('No visit days yet').waitFor(); await btn(p, 'Wed', true).click(); await p.getByText(/Next visit Wed|She comes today/).waitFor()
    await btn(p, /Add Deep clean AC/).click(); await jobs.getByRole('checkbox', { name: 'Deep clean AC filters' }).check(); await jobs.getByRole('checkbox', { name: /fans/ }).check()
    await btn(p, 'Copy message').click(); await status(p).getByText('Message copied').waitFor()
    assert.match(await p.evaluate(() => navigator.clipboard.readText()), /• Clean ceiling & standing fans\n[\s\S]*• Deep clean AC filters/)
    await btn(p, 'Mark 2 done').click(); await status(p).getByText('2 jobs marked done').waitFor()
    assert.equal(await count(p, 'Overdue'), 0)
  })
  await test('backup, clear, restore, calendar file, bad file', {}, async (p) => {
    const more = () => btn(p, 'Calendar and backup').click()
    await more(); await shot(p, 'more')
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
  await test('damaged saved data falls back safely', { init: (c) => c.addInitScript(() => localStorage.setItem('every-so-often:v1', '{"trackers":[{"id":3},null],"visitDays":"x"}')) }, async (p) => {
    await p.getByText('No trackers yet').waitFor()
  })
  const { defaultBrowserType, ...phone } = devices['iPhone 13']
  await test('phone: all views fit, sheets work', phone, async (p) => {
    await noSideScroll(p); await shot(p, 'phone')
    for (const v of ['Priorities', 'Maid']) { await btn(p, v, true).tap(); await noSideScroll(p); await shot(p, 'phone-' + v) }
    await btn(p, 'Trackers', true).tap(); await btn(p, 'Add Tracker').tap(); await shot(p, 'phone-form')
    await btn(p, 'Clean curtains').tap(); await btn(p.getByRole('dialog'), 'Add tracker').tap()
    await card(p, 'Clean curtains').waitFor()
  })
  await test('narrow 320px phone does not overflow', { viewport: { width: 320, height: 640 } }, async (p) => {
    for (const v of ['Trackers', 'Priorities', 'Maid']) { await btn(p, v, true).click(); await noSideScroll(p) }
    await btn(p, 'Trackers', true).click(); await shot(p, 'narrow')
  })

  // Two devices sharing one simulated account store.
  const store = new Map(), listeners = new Set()
  let fail = false, delay = 20
  const cloud = async (c) => {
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
      window.claude = { use: async (n) => n === 'db' ? { collection: (p) => { if (p !== 'data/users/u1') throw new Error('bad path ' + p); return col } } : n === 'user' ? { id: async () => 'u1' } : null }
    })
  }
  await test('account sync: nothing saved on load, then two devices agree', { init: cloud }, async (a) => {
    await a.waitForSelector('main[aria-busy=false]'); await a.waitForTimeout(150)
    assert.equal(store.size, 0, 'samples must not be saved just by opening the page')
    await card(a, /fans/).getByRole('button', { name: /done today/ }).click()
    await card(a, /bedsheets/).getByRole('button', { name: /done today/ }).click()
    await a.waitForTimeout(900); assert.equal(store.size, 9)
    const ctx = await browser.newContext(); await cloud(ctx)
    const b = await ctx.newPage(); await b.goto(url)
    await card(b, /fans/).getByText('Due in 30 days').waitFor()
    await b.getByRole('article').getByRole('button', { name: 'Descale coffee machine', exact: true }).click(); await btn(b, 'Delete').click()
    await card(a, /coffee/).waitFor({ state: 'detached' })
    assert.equal(store.size, 8)
    fail = true
    await card(a, /toothbrush/).getByRole('button', { name: /done today/ }).click()
    await a.getByRole('alert').getByText(/wasn't saved/).waitFor()
    fail = false; await btn(a, 'Try again').click()
    await card(b, /toothbrush/).getByText('Due in 3 months').waitFor()
    await ctx.close()
  })

  await browser.close(); server.close()
  errors.forEach((e) => console.log('ERROR ' + e))
  if (failed || errors.length) process.exit(1)
  console.log('all passed')
})()
