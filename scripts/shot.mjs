import puppeteer from 'puppeteer-core'

const base = process.env.BASE || 'http://localhost:5173/app/'
const out = process.env.OUT || '/downloads'
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
})

const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
await page.goto(base, { waitUntil: 'networkidle2' })

// sign in through the dev door if it is showing
const devBtn = await page.$('button.btn.outline')
if (devBtn) {
  const label = await page.evaluate((el) => el.textContent, devBtn)
  if (label && label.includes('Dev')) await devBtn.click()
}
await page.waitForSelector('.hero-amount', { timeout: 20000 })
await new Promise((r) => setTimeout(r, 700))
await page.screenshot({ path: `${out}/shot-home.png` })

// a record sheet
await page.click('.fab')
await new Promise((r) => setTimeout(r, 350))
await page.screenshot({ path: `${out}/shot-fab.png` })
const items = await page.$$('.fab-item')
if (items[0]) await items[0].click()
await page.waitForSelector('.sheet', { timeout: 5000 })
await new Promise((r) => setTimeout(r, 500))
await page.screenshot({ path: `${out}/shot-entry.png` })
await page.keyboard.press('Escape')
await new Promise((r) => setTimeout(r, 400))

// detail sheet from the first row
const row = await page.$('.row')
if (row) {
  await row.click()
  await new Promise((r) => setTimeout(r, 600))
  await page.screenshot({ path: `${out}/shot-detail.png` })
  await page.keyboard.press('Escape')
  await new Promise((r) => setTimeout(r, 400))
}

// settings
const btns = await page.$$('.iconbtn')
if (btns[1]) {
  await btns[1].click()
  await new Promise((r) => setTimeout(r, 600))
  await page.screenshot({ path: `${out}/shot-settings.png` })
  const back = await page.$('.iconbtn')
  if (back) await back.click()
  await new Promise((r) => setTimeout(r, 500))
}

// recurring
const again = await page.$$('.iconbtn')
if (again[0]) {
  await again[0].click()
  await new Promise((r) => setTimeout(r, 600))
  await page.screenshot({ path: `${out}/shot-recurring.png` })
  const back2 = await page.$('.iconbtn')
  if (back2) await back2.click()
  await new Promise((r) => setTimeout(r, 500))
}

// dark
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
await new Promise((r) => setTimeout(r, 500))
await page.screenshot({ path: `${out}/shot-dark.png` })

// desktop
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 })
await new Promise((r) => setTimeout(r, 600))
await page.screenshot({ path: `${out}/shot-desktop.png` })

await browser.close()
console.log('shots done')
