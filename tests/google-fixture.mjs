// Preloaded in the temporary OpenChamber Web test host only, never in the extension.
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const marker = process.env.DATABASE_TOOLS_TEST_GOOGLE
assert.ok(marker)
const original = globalThis.fetch
const token = randomUUID()

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.origin === 'https://oauth2.googleapis.com') {
    const form = new URLSearchParams(init.body)
    assert.equal(url.pathname, '/token')
    assert.equal(form.get('grant_type'), 'authorization_code')
    assert.equal(form.get('code'), 'test-approval')
    assert.equal(form.get('client_id'), 'test-client')
    assert.ok(form.get('client_secret'))
    assert.ok(form.get('code_verifier'))
    return Response.json({ access_token: token, expires_in: 3600, token_type: 'Bearer' })
  }
  if (url.origin === 'https://bigquery.googleapis.com') {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token)
    const base = '/bigquery/v2/projects/data-sample/datasets'
    const schema = { fields: [{ name: 'units', type: 'INT64', mode: 'REQUIRED' }] }
    if (init.method === 'GET') {
      switch (url.pathname) {
        case base:
          return Response.json({ datasets: [{ datasetReference: { datasetId: 'retail' }, location: 'EU' }] })
        case base + '/retail/tables':
          return Response.json({ tables: [{ tableReference: { tableId: 'orders' }, type: 'TABLE' }] })
        case base + '/retail/tables/orders':
          return Response.json({ schema, type: 'TABLE' })
        case base + '/retail/tables/orders/data':
          return Response.json(
            url.searchParams.has('pageToken')
              ? { rows: [{ f: [{ v: '35' }] }] }
              : { rows: [{ f: [{ v: '27' }] }], pageToken: 'second' },
          )
      }
    }
    if (init.method === 'POST' && url.pathname === '/bigquery/v2/projects/billing-sample/queries') {
      const spec = JSON.parse(init.body)
      assert.equal(spec.location, 'EU')
      assert.equal(spec.useLegacySql, false)
      assert.deepEqual(spec.defaultDataset, { projectId: 'data-sample', datasetId: 'retail' })
      if (spec.dryRun === true)
        return Response.json({
          jobComplete: true,
          statementType: 'SELECT',
          totalBytesProcessed: spec.query.includes('over_budget') ? '800000000' : '10485760',
        })
      assert.equal(spec.dryRun, false)
      assert.equal(spec.maximumBytesBilled, '104857600')
      assert.equal(spec.maxResults, 100)
      return Response.json({
        jobComplete: true,
        schema,
        rows: [{ f: [{ v: '1' }] }],
        totalBytesBilled: '10485760',
        pageToken: 'unused',
      })
    }
    return Response.json({ error: 'Unexpected fixture request' }, { status: 400 })
  }
  if (/(^|\.)(googleapis\.com|google\.com)$/.test(url.hostname))
    throw Error('Network disabled for Google tests')
  return original(input, init)
}
writeFileSync(marker, 'fixture loaded')
