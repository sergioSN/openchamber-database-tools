import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'

export async function testGoogle({ page, frame, url, marker, shot, stored }) {
  assert.ok(existsSync(marker), 'Missing test-only provider')
  const click = (id) => frame.locator('#' + id).click()
  const oauth = url + '/api/guests/database-tools/oauth'
  assert.ok(await frame.locator('#open').isDisabled())
  const secret = randomUUID()
  const save = await page.request.put(oauth + '/client', {
    headers: { Origin: url },
    data: { clientId: 'test-client', clientSecret: secret },
  })
  assert.equal(save.status(), 200)
  const calls = []
  page.on('request', (req) => {
    if (req.url() === url + '/api/guests/database-tools/request') calls.push(req.postDataJSON())
  })
  // Inspect the host's PKCE request, replacing its destination before a browser
  // window can open. The callback and session handling are real OpenChamber code.
  let start
  const started = new Promise((resolve) => {
    start = resolve
  })
  await page.context().route(url + '/test-google', (route) => route.fulfill({ body: 'Test provider' }))
  await page.route(oauth + '/start', async (route) => {
    const response = await route.fetch()
    const config = await response.json()
    start(config)
    await route.fulfill({ response, json: { ...config, authorizationUrl: url + '/test-google' } })
  })
  await click('google-signin')
  const { authorizationUrl } = await Promise.race([started, page.waitForTimeout(6000).then(() => ({}))])
  assert.ok(authorizationUrl, 'No authorization request from Web')
  const authorization = new URL(authorizationUrl)
  assert.equal(authorization.origin, 'https://accounts.google.com')
  assert.equal(authorization.pathname, '/o/oauth2/v2/auth')
  const params = authorization.searchParams
  assert.equal(params.get('scope'), 'https://www.googleapis.com/auth/cloud-platform.read-only')
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.equal(params.get('access_type'), 'online')
  assert.ok(params.get('code_challenge') && params.get('state'))
  assert.equal(params.get('redirect_uri'), oauth + '/callback')
  const callback = await page.request.get(oauth + '/callback', {
    params: { state: params.get('state'), code: 'test-approval' },
  })
  assert.equal(callback.status(), 200)
  await page.bringToFront()
  await frame.locator('#google-signout').waitFor()
  assert.equal(calls.length, 0)
  assert(!JSON.stringify(await stored()).includes(secret))
  console.log('Verified local OAuth callback and read-only Google scope with a simulated provider')
  await click('open')
  const view = (name) => frame.locator('.view').filter({ hasText: name }).click()
  await view('retail')
  await view('orders')
  const results = frame.locator('.results')
  await results.getByText('27', { exact: true }).waitFor()
  assert.equal(await frame.locator('#editing').count(), 0)
  await results.locator('footer button').last().click()
  await results.getByText('35', { exact: true }).waitFor()
  await results.locator('footer button').first().click()
  await results.getByText('27', { exact: true }).waitFor()
  await frame.locator('.object-list .icon').first().click()
  await results.getByText('REQUIRED').waitFor()
  assert.ok(calls.every((c) => c.method === 'GET'))
  const jobs = () => calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body))
  await click('run')
  await frame.locator('#google-confirm').waitFor()
  const dialog = frame.locator('dialog.google-cost')
  assert.match(await dialog.innerText(), /billing-sample/)
  assert.match(await dialog.innerText(), /10485760 B/)
  await frame.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  await shot('google-estimate')
  assert.deepEqual(
    jobs().map((j) => j.dryRun),
    [true],
  )
  await click('google-cancel')
  await results.locator('.error').waitFor()
  assert.equal(jobs().length, 1)
  await click('run')
  await click('google-confirm')
  await results.locator('tbody').waitFor()
  assert.deepEqual(
    jobs().map((j) => j.dryRun),
    [true, true, false],
  )
  assert.equal(await results.locator('footer button').count(), 0)
  assert.match(await results.innerText(), /10485760/)
  const editor = frame.locator('.cm-content')
  await editor.click()
  await editor.press('ControlOrMeta+a')
  await editor.press('Backspace')
  await editor.pressSequentially('SELECT 1 AS over_budget')
  await click('run')
  await results.locator('.error').waitFor()
  assert.match(await results.innerText(), /800000000/)
  assert.equal(await dialog.count(), 0)
  assert.deepEqual(
    jobs().map((j) => j.dryRun),
    [true, true, false, true],
  )
  // Hold a successful execution response while the user changes their selection.
  await editor.press('ControlOrMeta+a')
  await editor.press('Backspace')
  await editor.pressSequentially('SELECT 2')
  await page.route(url + '/api/guests/database-tools/request', async (route) => {
    const action = route.request().postDataJSON()
    if (action.method !== 'POST' || JSON.parse(action.body).dryRun !== false) return route.continue()
    const response = await route.fetch()
    await editor.click()
    await editor.press('End')
    await editor.press('Shift+ArrowLeft')
    await route.fulfill({ response })
  })
  await click('run')
  await click('google-confirm')
  await results.locator('.error').waitFor()
  assert.match(await results.innerText(), /job|trabajo/i)
  assert.equal(jobs().filter((j) => !j.dryRun).length, 2)
  await click('datasets')
  await frame.getByText('retail', { exact: true }).waitFor()
  await click('disconnect')
  await frame.locator('[data-engine=bigquery]').click()
  await click('google-signout')
  await click('google-confirm-disconnect')
  await frame.locator('#google-signin').waitFor()
  assert.ok(await frame.locator('#open').isDisabled())
  console.log('Verified BigQuery browsing, estimates, cancel, approval and sign-out')
}
