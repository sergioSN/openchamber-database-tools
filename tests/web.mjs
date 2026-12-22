// Start the real Web host with an isolated home and a synthetic project.
import { testRds } from './rds-web.mjs'
import { testGoogle } from './google-web.mjs'
import { testBlock } from './block.mjs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const binary = process.env.OPENCHAMBER_BIN || resolve('dist/host/node_modules/.bin/openchamber')
assert(existsSync(binary), 'Install @openchamber/web under dist/host or set OPENCHAMBER_BIN.')
const es = process.env.TEST_LOCALE === 'es'
const archive = process.env.EXTENSION_SOURCE || resolve('dist/openchamber-database-tools.zip')
const dir = await mkdtemp(resolve(process.env.OPENCHAMBER_TEST_ROOT || tmpdir(), 'database-tools-'))
const project = dir + '/sandbox'
await mkdir(project)
const address = '127.0.0.1'
const listener = createServer()
listener.listen(0, address)
await once(listener, 'listening')
const port = listener.address().port
await new Promise((r) => listener.close(r))
const url = 'http://' + address + ':' + port
const marker = dir + '/google-fixture'
const app = spawn(binary, ['serve', '--foreground', '--host', address, '--port', String(port)], {
  cwd: project,
  env: {
    HOME: dir,
    NODE_OPTIONS: '--import=' + new URL('./google-fixture.mjs', import.meta.url).href,
    DATABASE_TOOLS_TEST_GOOGLE: marker,
    PATH: process.env.PATH,
    LANG: 'C.UTF-8',
    XDG_CONFIG_HOME: dir + '/.config',
    XDG_CACHE_HOME: dir + '/.cache',
    XDG_DATA_HOME: dir + '/.local/share',
    XDG_STATE_HOME: dir + '/.local/state',
    OPENCHAMBER_DATA_DIR: dir + '/.openchamber',
    OPENCHAMBER_RELAY_HOST: 'off',
  },
  stdio: 'ignore',
})
const stopped = once(app, 'exit')
let browser, page
async function ready(get, label, timeout = 20000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const value = await get()
    if (value) return value
    await delay(120)
  }
  throw new Error('Timed out waiting for ' + label)
}
try {
  await ready(
    () =>
      fetch(url).then(
        (r) => r.ok,
        () => false,
      ),
    'the Web host',
    60000,
  )
  const executablePath =
    process.env.CHROME_BIN || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync)
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: ['--disable-dev-shm-usage'],
  })
  page = await browser.newPage({
    locale: es ? 'es-ES' : 'en-US',
    viewport: { width: es ? 1040 : 1320, height: es ? 910 : 730 },
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(18000)
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  await page.addInitScript(() =>
    window.addEventListener('message', ({ data }) => {
      if (data?.channel !== 'openchamber.sdk') return
      if (data.type === 'ready') window.snapshot = data.payload
      if (data.type === 'storage' && data.payload?.op === 'set' && data.payload?.scope === 'device')
        window.lastSave = data.payload.value
    }),
  )
  await page.goto(url)
  await button(es ? 'Configuración' : 'Settings').waitFor()
  await button(es ? 'Elegir proyecto' : 'Choose project').click()
  await page.getByRole('option', { name: es ? /Añadir proyecto/ : /Add project/ }).click()
  await button(es ? 'Añadir' : 'Add').click()
  await button('sandbox').waitFor()
  await button(es ? 'Configuración' : 'Settings').click()
  await button(es ? 'Extensiones' : 'Extensions').click()
  await button(es ? /^Añadir extensión Carpeta/ : /^Add extension Folder/).click()
  await page.getByRole('textbox', { name: es ? 'Carpeta, ZIP o URL' : 'Folder, ZIP, or URL' }).fill(archive)
  await button(es ? /^Añadir extensión desde/ : /^Add extension from/).click()
  const enabled = button(es ? /^Activado Database Tools/ : /^Enabled Database Tools/)
  const allow = button(es ? /Permitir y (activar|habilitar)/i : /Allow and enable/i)
  await ready(async () => (await enabled.isVisible()) || (await allow.isVisible()), 'the extension', 90000)
  if (await allow.isVisible()) await allow.click()
  await enabled.waitFor({ timeout: 60000 })
  await button(es ? 'Cerrar configuración' : 'Close settings').click()
  console.log('Installed Database Tools')
  const sidebar = button(/Database Tools/)
  // OpenChamber renders package SVGs as masks. A missing icon silently falls
  // back to the generic apps glyph even when the extension opens successfully.
  await ready(
    () =>
      sidebar.evaluate((el) =>
        Array.from(el.querySelectorAll('[aria-hidden="true"]')).some((icon) =>
          getComputedStyle(icon).maskImage.startsWith('url('),
        ),
      ),
    'the database icon in the sidebar',
  )
  console.log('Verified the custom database sidebar icon')
  await sidebar.click()
  const frame = await ready(
    () => page.frames().find((f) => f.url().includes('/panel/index.html')),
    'Database Tools',
  )
  const click = (id) => frame.locator('#' + id).click()
  await frame.waitForFunction(
    (lang) => document.documentElement.lang === lang && document.documentElement.dataset.ocSurface,
    es ? 'es' : 'en',
  )
  console.log('Surface', await frame.evaluate(() => document.documentElement.dataset.ocSurface))
  const shot = async (name) => {
    const box = await (await frame.frameElement()).boundingBox()
    assert(box && box.width > 280)
    await page.screenshot({
      path: 'dist/' + name + (es ? '-es' : '') + '.png',
      clip: box,
      animations: 'disabled',
    })
  }
  await frame.locator('#app.layout').waitFor()
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'hidden' })
  await shot('welcome')
  console.log(
    'Storage',
    await frame.evaluate(() => [isSecureContext, !!crypto.subtle, window.snapshot?.features?.deviceStorage]),
  )
  await click('start-import')
  await click('example')
  await frame.locator('.preview label').first().waitFor()
  const samples = await frame.locator('.preview label').allInnerTexts()
  assert.equal(samples.length, 3)
  assert.ok(samples.every((s) => s.includes('.example.invalid:')))
  await frame.locator('dialog summary').click()
  const xmlInput = frame.locator('dialog textarea')
  await xmlInput.fill(
    '<data-sources>' +
      Array.from(
        { length: 350 },
        (_, i) =>
          '<data-source name="Sample ' +
          i +
          '"><jdbc-url>jdbc:postgresql://localhost:5432/analytics</jdbc-url></data-source>',
      ).join('') +
      '</data-sources>',
  )
  await click('import-save')
  await frame.getByText(/64 KiB/).waitFor()
  await xmlInput.fill('')
  await frame.locator('dialog summary').click()
  const port = process.env.DB_MARIA || '13306'
  const xml = (s) => Buffer.from('<data-sources>' + s + '</data-sources>')
  await frame.locator('#files').setInputFiles([
    {
      name: 'dataSources.xml',
      mimeType: 'application/xml',
      buffer: xml(`
 <data-source name="Inventory · Dev" uuid="a"><jdbc-url>jdbc:mariadb://127.0.0.1:${port}/sample?password=xml-secret</jdbc-url><password>xml-secret</password><group-name>Docker</group-name></data-source>
 <data-source name="Analytics · Test"><jdbc-url>jdbc:postgresql://localhost:5432/analytics</jdbc-url></data-source>
 <data-source name="Cache · Dev"><jdbc-url>jdbc:redis://localhost:6379/0</jdbc-url></data-source>
 <data-source name="Unsafe"><jdbc-url>jdbc:mariadb://localhost/sample%3Bpassword%3Dxml-secret</jdbc-url></data-source>
 <data-source name="Unknown"><jdbc-url>jdbc:sqlite://example</jdbc-url></data-source>
 <data-source name="Tunnel"><jdbc-url>jdbc:mysql://localhost/users</jdbc-url><ssh-config enabled="true"/></data-source>`),
    },
    {
      name: 'dataSources.local.xml',
      mimeType: 'application/xml',
      buffer: xml('<data-source uuid="a"><user-name>reader</user-name></data-source>'),
    },
  ])
  await frame.locator('.preview label').first().waitFor()
  assert.equal(await frame.locator('.preview label').count(), 3)
  assert.match(await frame.locator('.preview').innerText(), /reader@127/)
  assert.equal(await frame.locator('.preview select').first().inputValue(), 'dev')
  await shot('import')
  await click('import-save')
  await frame.locator('.details').waitFor()
  assert.equal(await frame.locator('.source').count(), 3)
  await frame.locator('.source').first().click()
  await click('open')
  await frame.locator('#remember').check()
  const stored = () => page.evaluate(() => window.lastSave)
  const check = JSON.stringify(await stored())
  assert(check && !check.includes('xml-secret'))
  console.log('Imported PhpStorm XML')
  if (process.env.DB_TEST_PASS) {
    const master = 'demo-vault-passphrase'
    await frame.locator('#password').fill(process.env.DB_TEST_PASS)
    await frame.locator('#master').fill(master)
    await frame.locator('#repeat').fill(master)
    await click('connect')
    await frame.locator('#run').waitFor()
    const disk = JSON.stringify(await stored())
    assert(!disk.includes(process.env.DB_TEST_PASS) && !disk.includes(master) && disk.includes('"iv"'))
    await frame.locator('.view').first().waitFor()
    await frame.locator('.view').filter({ hasText: 'orders' }).click()
    await frame.getByText("What's new?", { exact: true }).waitFor()
    assert.equal(await frame.locator('#editing').isChecked(), false)
    await frame.locator('#editing').check()
    await frame.getByText('Trial', { exact: true }).click()
    assert.match(await frame.locator('dialog h2').innerText(), /sample\.orders.*label/)
    await frame.locator('dialog textarea').fill('Revised')
    await click('confirm')
    await frame.getByText('Revised', { exact: true }).waitFor()
    // Remove the last vault entry without first locking, cancel, then re-create it.
    await frame.locator('.source').nth(1).click()
    await frame.locator('.source').first().click()
    await click('open')
    await frame.getByText(/Forget password|Olvidar contraseña/).click()
    await frame.locator('#password:visible').waitFor()
    await page.keyboard.press('Escape')
    await click('open')
    await frame.locator('#remember').check()
    await frame.locator('#password').fill(process.env.DB_TEST_PASS)
    await frame.locator('#master').fill(master)
    await frame.locator('#repeat').fill(master)
    await click('connect')
    await click('disconnect')
    await frame.locator('.source').first().click()
    await click('open')
    await frame.locator('#master').fill(master)
    await click('connect')
    await frame.locator('.cm-content').click()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText('SELECT id, label, note\nFROM orders\nORDER BY id;')
    await page.keyboard.press('Control+Enter')
    await frame.getByText('Revised', { exact: true }).waitFor()
    await frame.locator('.cm-content').click()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(
      'SELECT sku, product, category, stock, price\nFROM products\nORDER BY stock DESC;',
    )
    await click('run')
    await frame.getByText('Fountain pen', { exact: true }).waitFor()
    await shot('console')
    const frameElement = await frame.frameElement()
    const checkWidth = async () => {
      const [viewport, client, scroll, grid, content] = await frame.evaluate(() => [
        innerWidth,
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
        document.querySelector('.scroll').clientWidth,
        document.querySelector('.scroll').scrollWidth,
      ])
      console.log('Narrow panel widths', { viewport, client, scroll, grid, content })
      assert(scroll <= client && client <= viewport)
      assert(grid > 240 && content > grid)
    }
    await frameElement.evaluate((e) => e.style.setProperty('max-width', '360px', 'important'))
    await frame.locator('#hide-rail').waitFor()
    await click('hide-rail')
    assert(await frame.locator('#run').isVisible())
    await checkWidth()
    await click('menu')
    await frame.locator('.view').filter({ hasText: 'products' }).click()
    await frame.locator('#editing').waitFor()
    await checkWidth()
    await shot('narrow')
    await frameElement.evaluate((e) => e.style.removeProperty('max-width'))
    await click('menu')
    await click('copy')
    assert((await frame.locator('dialog textarea').inputValue()).includes('Sketchbook'))
    await page.keyboard.press('Escape')
    await click('new-tab')
    assert.equal(await frame.locator('.tab').count(), 2)
    console.log('Tested live console, confirmed edit, vault, tabs and copy')
  } else {
    await page.keyboard.press('Escape')
  }
  await click('add')
  await frame.locator('#name').fill('Reports · Prod')
  await frame.locator('#host').fill('reports.example.invalid')
  await frame.locator('#user').fill('example')
  await frame.locator('#env').selectOption('prod')
  await click('save')
  await click('open')
  await frame.locator('dialog .warning').waitFor()
  await page.keyboard.press('Escape')
  await click('add')
  assert.equal(await frame.locator('#engine option[value="bigquery"]').count(), 1)
  await frame.locator('#engine').selectOption('bigquery')
  assert.equal(await frame.locator('#host').isVisible(), false)
  assert.equal(await frame.locator('dialog input[type="password"]:visible').count(), 0)
  await frame.locator('#name').fill('Warehouse')
  await frame.locator('#project-id').fill('data-sample')
  await frame.locator('#billing-project').fill('billing-sample')
  await frame.locator('#location').fill('EU')
  await shot('google-config')
  await click('save')
  await frame.locator('#google-signin').waitFor()
  await testGoogle({ page, frame, url, marker, shot, stored })
  await testRds({ page, frame, stored, shot })
  await testBlock(browser, await frame.evaluate(() => window.snapshot), await stored())
  assert.deepEqual(errors, [])
  console.log('Web passed', es ? 'es' : 'en')
} catch (error) {
  if (page) {
    const active = page.frames().find((f) => f.url().includes('/panel/index.html'))
    if (active)
      console.error(
        (
          await active
            .locator('body')
            .innerText({ timeout: 1500 })
            .catch(() => '')
        ).slice(-450),
      )
    await page.screenshot({ path: 'dist/web-failure.png' }).catch(() => {})
    console.error(
      await page.getByRole('button').evaluateAll((bs) =>
        bs
          .map((b) => b.getAttribute('aria-label') || b.title)
          .filter((l) => l && /database|extension|panel/i.test(l))
          .slice(0, 20),
      ),
    )
  }
  throw error
} finally {
  await browser?.close()
  app.kill('SIGTERM')
  const stop = setTimeout(() => app.kill('SIGKILL'), 10000)
  await stopped
  clearTimeout(stop)
  await rm(dir, { recursive: true, force: true })
}
