// Reuse an actual Web ready snapshot, with a stub parent instead of a chat model.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
export async function testBlock(browser, snapshot, stored) {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const url = 'http://127.0.0.1:48957/'
  await page.route(url + '**', async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1)
    if (['query.html', 'query.js', 'style.css'].includes(name))
      return route.fulfill({ path: resolve('panel', name) })
    return route.fulfill({ contentType: 'text/html', body: '<body></body>' })
  })
  await page.goto(url)
  await page.evaluate(
    ({ snapshot, stored }) => {
      window.answers = []
      window.requests = []
      window.addEventListener('message', ({ source, data }) => {
        const { channel, v, id, type, payload } = data
        const send = (message) => source.postMessage({ channel, v, ...message }, '*')
        const done = (payload) => send({ type: 'result', id, ok: true, payload })
        if (type === 'hello')
          return send({
            type: 'ready',
            payload: {
              ...snapshot,
              surface: 'block',
              block: {
                name: 'DatabaseQuery',
                args: { query: 'SELECT 1', profile: 'injected' },
                answered: null,
              },
            },
          })
        if (type === 'storage') {
          if (window.changeDirectory) send({ type: 'directory', payload: { directory: '/another-project' } })
          return done({ op: 'get', storage: true, found: true, value: stored })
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
    window.changeDirectory = true
    document.querySelector('iframe').src = 'query.html?reopen'
  })
  await frame.getByText(/Project changed|El proyecto ha cambiado/).waitFor()
  assert.equal(await frame.locator('#connection').count(), 0)
  await page.close()
  console.log('Verified DatabaseQuery with a simulated SDK parent')
}
