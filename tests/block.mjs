// Reuse an actual Web ready snapshot, with a stub parent instead of a chat model.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
export async function testBlock(browser, snapshot, stored) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const url = 'http://127.0.0.1:48957/'
  await page.route(url + '**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    if (['index.html', 'main.js', 'query.html', 'query.js', 'style.css'].includes(name))
      return route.fulfill({ path: resolve('panel', name) })
    return route.fulfill({ contentType: 'text/html', body: '<body></body>' })
  })
  await page.goto(url)
  await page.evaluate(
    ({ snapshot, stored }) => {
      window.answers = []
      window.requests = []
      window.googleCalls = []
      window.loadLegacy = (profile) => {
        stored = {
          profiles: [{ ...profile, database: '0', port: 15432, tls: false }],
          blobs: { [profile.id]: 'opaque' },
          header: { version: 1 },
        }
        window.legacy = true
        window.changeDirectory = false
        const pane = document.querySelector('iframe')
        pane.width = 820
        pane.src = 'index.html'
      }
      window.setLimitInPanel = (limit) => {
        stored.profiles.find((p) => p.engine === 'bigquery').maxMiB = limit
      }
      window.pushConnection = (connected) =>
        document.querySelector('iframe').contentWindow.postMessage(
          {
            channel: 'openchamber.sdk',
            v: 1,
            type: 'connection',
            payload: { connection: { connected, account: '' } },
          },
          '*',
        )
      window.addEventListener('message', ({ source, data }) => {
        const { channel, v, id, type, payload } = data
        const send = (message) => source.postMessage({ channel, v, ...message }, '*')
        const done = (payload) => send({ type: 'result', id, ok: true, payload })
        if (type === 'hello')
          return send({
            type: 'ready',
            payload: {
              ...snapshot,
              surface: window.legacy ? 'page' : 'block',
              block: {
                name: 'DatabaseQuery',
                args: { query: 'SELECT 1', profile: 'injected' },
                answered: null,
              },
            },
          })
        if (type === 'storage') {
          if (payload.op === 'set') {
            window.saved = stored = payload.value
            return done({ op: 'set', storage: true })
          }
          if (window.changeDirectory) send({ type: 'directory', payload: { directory: '/another-project' } })
          return done({ op: 'get', storage: true, found: true, value: stored })
        }
        if (type === 'request') {
          const body = JSON.parse(payload.body)
          window.googleCalls.push(body)
          return done({
            status: 200,
            body: JSON.stringify(
              body.dryRun
                ? { statementType: 'SELECT', totalBytesProcessed: '52428800', jobComplete: true }
                : {
                    jobComplete: true,
                    schema: { fields: [{ name: 'units', type: 'INT64' }] },
                    rows: [{ f: [{ v: '42' }] }],
                  },
            ),
          })
        }
        if (type === 'service-request') {
          window.requests.push(JSON.parse(payload.body))
          return done({
            status: 200,
            body: JSON.stringify({ columns: ['example'], rows: [['private field']] }),
          })
        }
        if (type === 'block-answer') window.answers.push(payload.text)
        if (id) done({})
      })
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.width = 380
      frame.height = 700
      frame.src = 'query.html'
      document.body.append(frame)
    },
    { snapshot, stored },
  )
  const frame = page.frameLocator('iframe')
  const query = frame.locator('#query')
  await query.waitFor()
  assert.equal(await query.inputValue(), 'SELECT 1')
  assert(await frame.locator('#run').isDisabled())
  await frame.locator('#connection').selectOption({ index: 2 })
  assert.equal(await page.evaluate(() => window.requests.length), 0)
  await query.fill('SELECT 2')
  await frame.locator('#run').click()
  const output = frame.locator('#result')
  await output.waitFor()
  assert((await output.inputValue()).includes('private field'))
  assert.deepEqual(await page.evaluate(() => window.answers), [])
  const requests = await page.evaluate(() => window.requests)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].op, 'query')
  assert.equal(requests[0].query, 'SELECT 2')
  assert.equal(requests[0].profile.engine, 'postgresql')
  await query.fill('SELECT 3')
  assert.equal(await frame.locator('#share').count(), 0)
  await frame.locator('#run').click()
  await output.waitFor()
  assert.equal(await page.evaluate(() => window.answers.length), 0)
  await output.fill('2')
  await frame.locator('#share').click()
  await frame.locator('pre').waitFor()
  assert.deepEqual(await page.evaluate(() => window.answers), ['2'])
  await page.evaluate(() => {
    document.querySelector('iframe').src = 'query.html?decline'
  })
  await frame.locator('#decline').click()
  await frame.locator('pre').waitFor()
  assert.equal(await page.evaluate(() => window.requests.length), 2)
  assert.equal(await page.evaluate(() => window.answers.length), 2)
  await page.evaluate(() => {
    document.querySelector('iframe').src = 'query.html?google'
  })
  const googleProfile = stored.profiles.find((p) => p.engine === 'bigquery')
  assert.ok(googleProfile)
  await frame.locator('#connection').selectOption(googleProfile.id)
  assert.equal(await frame.locator('input[type=password]').count(), 0)
  assert.ok(await frame.locator('#run').isDisabled())
  await page.evaluate(() => window.pushConnection(true))
  await frame.locator('#run').click()
  await frame.locator('#google-confirm').waitFor()
  assert.deepEqual(await page.evaluate(() => window.googleCalls.map((c) => c.dryRun)), [true])
  await page.evaluate(() => window.pushConnection(false))
  await frame.locator('dialog').waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => window.googleCalls.length), 1)
  await page.evaluate(() => window.pushConnection(true))
  await page.evaluate(() => window.setLimitInPanel(5))
  await frame.locator('#run').click()
  await frame
    .locator('.status')
    .filter({ hasText: /profile|perfil/i })
    .waitFor()
  assert.equal(await page.evaluate(() => window.googleCalls.length), 1)
  await page.evaluate(() => window.setLimitInPanel(100))
  await frame.locator('#run').click()
  await frame.locator('#google-confirm').waitFor()
  await page.evaluate(() => window.setLimitInPanel(5))
  await frame.locator('#google-confirm').click()
  await frame
    .locator('.status')
    .filter({ hasText: /profile|perfil/i })
    .waitFor()
  assert.deepEqual(await page.evaluate(() => window.googleCalls.map((c) => c.dryRun)), [true, true])
  await page.evaluate(() => window.setLimitInPanel(100))
  await frame.locator('#run').click()
  await frame.locator('#google-confirm').click()
  await output.waitFor()
  assert.match(await output.inputValue(), /42/)
  assert.equal(await page.evaluate(() => window.answers.length), 2)
  assert.equal(await page.evaluate(() => window.requests.length), 2)
  assert.deepEqual(await page.evaluate(() => window.googleCalls.map((c) => c.dryRun)), [
    true,
    true,
    true,
    false,
  ])
  await output.fill('Reviewed')
  await frame.locator('#share').click()
  await frame.locator('pre').waitFor()
  assert.equal(await page.evaluate(() => window.answers[2]), 'Reviewed')
  await page.evaluate(() => {
    document.querySelector('iframe').src = 'query.html?aws'
  })
  const reader = stored.profiles.find((p) => p.host?.includes('.cluster-ro-'))
  assert.ok(reader)
  await frame.locator('#connection').selectOption(reader.id)
  assert.match(await frame.locator('.target').innerText(), /RDS.*(reader endpoint|endpoint de lectura).*TLS/i)
  assert.equal(await page.evaluate(() => window.requests.length), 2)
  await frame.locator('#run').click()
  await output.waitFor()
  const awsRequest = await page.evaluate(() => window.requests.at(-1))
  assert.equal(awsRequest.profile.host, reader.host)
  assert.equal(awsRequest.profile.tls, true)
  assert.equal(awsRequest.op, 'query')
  assert.equal(await page.evaluate(() => window.answers.length), 3)
  assert.equal(await frame.locator('#editing').count(), 0)
  await page.evaluate(() => {
    window.changeDirectory = true
    document.querySelector('iframe').src = 'query.html?reopen'
  })
  await frame.getByText(/Project changed|El proyecto ha cambiado/).waitFor()
  assert.equal(await frame.locator('#connection').count(), 0)
  // A rename keeps a legacy vault entry bound to its destination. Changing
  // the user must remove that entry. Never request real credentials here.
  await page.evaluate((p) => window.loadLegacy(p), reader)
  await frame.locator('.source').click()
  assert.match(await frame.locator('.details').innerText(), /Required|Obligatorio/)
  await frame.locator('#edit-profile').click()
  assert.ok(await frame.locator('#verify-tls').isChecked())
  assert.ok(await frame.locator('#verify-tls').isDisabled())
  await frame.locator('#engine').selectOption('postgresql')
  assert.equal(await frame.locator('#database').inputValue(), '0')
  assert.equal(await frame.locator('#port').inputValue(), '15432')
  assert.ok(await frame.locator('#verify-tls').isDisabled())
  await frame.locator('#name').fill('Read reports')
  await frame.locator('#save').click()
  await frame.locator('.details').filter({ hasText: 'Read reports' }).waitFor()
  const renamed = await page.evaluate(() => window.saved)
  assert.equal(renamed.blobs[reader.id], 'opaque')
  assert.equal(renamed.profiles[0].tls, false)
  assert.equal(renamed.profiles[0].database, '0')
  assert.equal(renamed.profiles[0].port, 15432)
  await frame.locator('#edit-profile').click()
  await frame.locator('#user').fill('new_reader')
  await frame
    .locator('dialog .warning')
    .filter({ hasText: /removes|elimina/i })
    .waitFor()
  await frame.locator('#save').click()
  await frame.locator('.details').filter({ hasText: 'new_reader' }).waitFor()
  const changed = await page.evaluate(() => window.saved)
  assert.deepEqual(changed.blobs, {})
  assert.equal(changed.profiles[0].tls, true)
  assert.equal(await page.evaluate(() => window.requests.length), 3)
  await page.close()
  console.log('Verified DatabaseQuery with a simulated SDK parent')
}
