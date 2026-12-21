import test from 'node:test'
import assert from 'node:assert/strict'
import { bigQuery } from '../src/bigquery.mjs'

const project = { engine: 'bigquery', name: 'Reports', projectId: 'data-sample' }
const p = { ...project, billingProject: 'billing-sample', datasetId: 'retail', location: 'EU' }
const base = '/bigquery/v2/projects/data-sample/datasets'
const queryPath = '/bigquery/v2/projects/billing-sample/queries'
const query = { op: 'query', query: 'SELECT 1 AS units;' }
const table = { op: 'table', table: { schema: 'retail', name: 'orders' } }
function api(...replies) {
  const calls = []
  return {
    calls,
    async request(call) {
      calls.push(call)
      const reply = replies.shift()
      if (!reply) throw Error('unexpected network request')
      return { status: 200, body: JSON.stringify(reply) }
    },
  }
}

test('browse datasets, tables and pages via authenticated GET without a query', async () => {
  const host = api(
    {
      datasets: [{ datasetReference: { datasetId: 'retail' }, location: 'EU' }],
      nextPageToken: 'next+cursor',
    },
    { tables: [{ tableReference: { tableId: 'orders' }, type: 'TABLE' }] },
    {},
  )
  const datasets = await bigQuery(project, { op: 'objects' }, host)
  assert.deepEqual(datasets.rows, [['data-sample', 'retail', 'EU']])
  assert.equal(datasets.cursor, 'next+cursor')
  const tables = await bigQuery(p, { op: 'objects', cursor: 'abc+/=' }, host)
  assert.deepEqual(tables.rows, [['retail', 'orders', 'TABLE']])
  assert.equal(tables.more, false)
  await bigQuery(p, { op: 'test' }, host)
  assert.deepEqual(
    host.calls.map((c) => [c.method, c.path]),
    [
      ['GET', base],
      ['GET', base + '/retail/tables'],
      ['GET', base + '/retail/tables'],
    ],
  )
  assert.equal(host.calls[1].query.pageToken, 'abc+/=')
  assert.equal(host.calls[2].query.maxResults, '1')
})

const units = { name: 'units', type: 'INT64' }
const schema = {
  fields: [
    units,
    {
      name: 'detail',
      type: 'RECORD',
      fields: [
        { name: 'sku', type: 'STRING' },
        { name: 'sizes', type: 'INTEGER', mode: 'REPEATED' },
      ],
    },
    { name: 'notes', type: 'STRING' },
  ],
}
const row = {
  f: [{ v: '9007199254740993' }, { v: { f: [{ v: 'SKU1' }, { v: [{ v: '3' }, { v: '4' }] }] } }, { v: null }],
}
test('preview physical tables without a billed job, preserving NULL, integers and nested fields', async () => {
  const host = api(
    { schema, type: 'TABLE' },
    { rows: [row], pageToken: 'more' },
    { schema, type: 'VIEW' },
    { schema, type: 'VIEW' },
  )
  const result = await bigQuery(p, { ...table, cursor: 'last' }, host)
  assert.deepEqual(result.columns, ['units', 'detail', 'notes'])
  assert.deepEqual(result.rows, [['9007199254740993', '{"sku":"SKU1","sizes":["3","4"]}', null]])
  assert.equal(result.cursor, 'more')
  assert.equal(host.calls[1].query.pageToken, 'last')
  assert.equal(host.calls[1].path, base + '/retail/tables/orders/data')
  const description = await bigQuery(p, { ...table, op: 'columns' }, host)
  assert.deepEqual(description.rows[1], ['detail', 'RECORD', 'NULLABLE'])
  await assert.rejects(bigQuery(p, table, host), /googlePreview/)
  assert.ok(host.calls.every((c) => c.method === 'GET'))
})
test('never follow untrusted identifiers or take edits, even for a dev profile', async () => {
  const host = api()
  for (const action of [
    { op: 'edit', editing: true, confirmed: true },
    { op: 'keys' },
    { ...table, table: { schema: 'elsewhere', name: 'orders' } },
    ...['', '..', 'table/row', '%2e', 'name?x=3', 'name#', 'a\\b', 'x\u202eabc'].map((name) => ({
      ...table,
      table: { schema: 'retail', name },
    })),
  ]) {
    await assert.rejects(bigQuery({ ...p, env: 'dev' }, action, host))
  }
  assert.equal(host.calls.length, 0)
})

const estimate = { statementType: 'SELECT', totalBytesProcessed: '8000000' }
const complete = {
  jobComplete: true,
  schema: { fields: [units] },
  rows: [{ f: [{ v: '1' }] }],
  totalBytesProcessed: '8000000',
  totalBytesBilled: '10485760',
}
test('only an explicit approval converts an estimate into the same GoogleSQL request with a hard billing cap', async () => {
  const host = api(estimate, complete)
  host.confirm = async (offer) => {
    assert.equal(host.calls.length, 1)
    assert.equal(offer.query, 'SELECT 1 AS units')
    assert.equal(offer.bytes, 8000000)
    assert.equal(offer.profile.billingProject, 'billing-sample')
    return true
  }
  const result = await bigQuery(p, query, host)
  assert.deepEqual(result.rows, [['1']])
  assert.equal(result.billed, '10485760')
  assert.equal(host.calls.length, 2)
  const [dry, real] = host.calls.map((c) => {
    assert.equal(c.method, 'POST')
    assert.equal(c.path, queryPath)
    return JSON.parse(c.body)
  })
  assert.equal(dry.dryRun, true)
  assert.equal(real.dryRun, false)
  assert.equal(real.useLegacySql, false)
  assert.equal(real.query, dry.query)
  assert.equal(real.query, 'SELECT 1 AS units')
  assert.equal(real.maximumBytesBilled, '104857600')
  assert.equal(real.maxResults, 100)
  assert.equal(real.location, 'EU')
  assert.deepEqual(real.defaultDataset, { projectId: 'data-sample', datasetId: 'retail' })
  assert.deepEqual(dry.defaultDataset, real.defaultDataset)
})
test('over-budget, ambiguous, expired, missing or rejected consent never starts a job', async () => {
  for (const [dry, reason] of [
    [{ ...estimate, totalBytesProcessed: '104857601' }, 'googleBudget'],
    [{ totalBytesProcessed: '-1' }, 'googleEstimate'],
    [{ totalBytesProcessed: null }, 'googleEstimate'],
    [{}, 'googleEstimate'],
    [{ ...estimate, errors: [{ message: 'hidden' }] }, 'googleEstimate'],
    [{ ...estimate, statementType: 'DELETE' }, 'unsafe'],
  ]) {
    const host = api(dry)
    host.confirm = () => true
    await assert.rejects(bigQuery(p, query, host), { message: reason })
    assert.equal(host.calls.length, 1)
    assert.equal(JSON.parse(host.calls[0].body).dryRun, true)
  }
  for (const answer of [false, 'yes', undefined, 'expired']) {
    const host = api({ ...estimate, totalBytesProcessed: '0' })
    let active = true
    host.current = () => active
    if (answer !== undefined)
      host.confirm = async () => {
        if (answer === 'expired') {
          active = false
          return true
        }
        return answer
      }
    await assert.rejects(bigQuery(p, query, host), /cancelled/)
    assert.equal(host.calls.length, 1)
  }
})
test('reject scripts, modifications, external queries and qualified routines before contacting Google', async () => {
  const host = api()
  for (const sql of [
    'DROP TABLE t',
    'WITH a AS (SELECT 1) DELETE FROM x',
    'SELECT 1; SELECT 2',
    'SELECT * FROM EXTERNAL_QUERY("id","SELECT 1")',
    'SELECT remote.fn(1)',
    'SELECT `demo.other.fn`(1)',
    'SELECT * FROM ML.PREDICT(MODEL m, t)',
    'SELECT /* note */ 1',
  ]) {
    await assert.rejects(bigQuery(p, { ...query, query: sql }, host), /unsafe/)
  }
  assert.equal(host.calls.length, 0)
})

const pending = {
  jobComplete: false,
  jobReference: { projectId: 'billing-sample', jobId: 'query_demo-1', location: 'europe-west1' },
}
test('pending jobs are polled in their own location without repeating the paid request', async () => {
  const host = api(estimate, pending, { jobComplete: false }, complete)
  host.confirm = () => true
  const result = await bigQuery({ ...p, location: '' }, query, host)
  assert.deepEqual(result.rows, [['1']])
  assert.equal(host.calls.length, 4)
  for (const call of host.calls.slice(2)) {
    assert.equal(call.method, 'GET')
    assert.equal(call.path, queryPath + '/query_demo-1')
    assert.equal(call.query.location, 'europe-west1')
  }
})
test('polling is finite and cannot be steered to another project or path', async () => {
  for (const bad of [{ projectId: 'billing-foreign' }, { jobId: '../orders' }, { location: 'EU&x=3' }]) {
    const host = api(estimate, { ...pending, jobReference: { ...pending.jobReference, ...bad } })
    host.confirm = () => true
    await assert.rejects(bigQuery(p, query, host))
    assert.equal(host.calls.length, 2)
  }
  const host = api(estimate, ...Array(20).fill(pending))
  host.confirm = () => true
  await assert.rejects(bigQuery(p, query, host), /googlePending/)
  assert.ok(host.calls.length > 2 && host.calls.length <= 10)
  assert.equal(host.calls.filter((c) => c.method === 'POST').length, 2)
})
test('access and provider errors are actionable without reflecting raw response text', async () => {
  for (const [status, reason] of [
    [401, 'googleAuth'],
    [403, 'googleAccess'],
    [404, 'googleMissing'],
    [429, 'busy'],
    [500, 'googleRequest'],
    [302, 'googleRequest'],
    [200, 'googleRequest'],
  ]) {
    const host = { request: () => ({ status, body: 'private text from the API' }) }
    await assert.rejects(bigQuery(p, { op: 'test' }, host), { message: reason })
  }
  const host = api(
    { ...estimate, totalBytesProcessed: '0' },
    { ...complete, rows: Array(101).fill({ f: [{ v: 'x'.repeat(17000) }] }) },
  )
  host.confirm = () => true
  const result = await bigQuery(p, query, host)
  assert.ok(result.clipped)
  assert.ok(result.rows.length > 0 && result.rows.length < 100)
  assert.ok(result.rows[0][0].length <= 16385)
})

test('discard late estimates, bound request size and hide authentication failures', async () => {
  let active = true
  let confirmations = 0
  const host = {
    current: () => active,
    request: async () => {
      active = false
      return { status: 200, body: JSON.stringify(estimate) }
    },
    confirm: () => {
      confirmations++
      return true
    },
  }
  await assert.rejects(bigQuery(p, query, host), /cancelled/)
  assert.equal(confirmations, 0)
  const outbound = api()
  await assert.rejects(
    bigQuery(p, { ...query, query: "SELECT '" + '領'.repeat(25000) + "'" }, outbound),
    /large/,
  )
  assert.equal(outbound.calls.length, 0)
  for (const [code, reason] of [
    ['DISCONNECTED', 'googleAuth'],
    ['NOT_GRANTED', 'googleAccess'],
    ['RESPONSE_TOO_LARGE', 'large'],
    ['TIMEOUT', 'googleRequest'],
  ]) {
    const rejected = {
      request: () => {
        throw Object.assign(Error('private provider text'), { code })
      },
    }
    await assert.rejects(bigQuery(p, query, rejected), { message: reason })
  }
})
test('metadata cannot disguise a resource or render untrusted controls', async () => {
  for (const data of [
    { datasets: [{ datasetReference: { datasetId: 'a/b' } }] },
    { datasets: [{ datasetReference: { datasetId: 'sales' }, location: 'US\u202E' }] },
    { datasets: [{ datasetReference: { datasetId: 'sales' }, location: {} }] },
  ]) {
    await assert.rejects(bigQuery(project, { op: 'objects' }, api(data)))
  }
  await assert.rejects(
    bigQuery(
      p,
      { op: 'objects' },
      api({ tables: [{ tableReference: { tableId: 'sales' }, type: 'TABLE\nVIEW' }] }),
    ),
  )
})

test('a malformed or incomplete estimate can never reach the billing prompt', async () => {
  for (const bad of [
    { jobComplete: false },
    { jobComplete: 'true' },
    { statementType: undefined },
    { errors: {} },
    { errors: null },
  ]) {
    const host = api({ ...estimate, ...bad }, complete)
    let prompted = false
    host.confirm = () => {
      prompted = true
      return true
    }
    await assert.rejects(bigQuery(p, query, host), /googleEstimate/)
    assert.equal(prompted, false)
    assert.equal(host.calls.length, 1)
  }
})
test('a result continuation cannot restart a billed query', async () => {
  const host = api(estimate, { ...complete, pageToken: 'next-page' })
  host.confirm = () => true
  const data = await bigQuery(p, query, host)
  assert.equal(data.more, true)
  assert.equal(data.cursor, undefined)
  for (const more of [{ cursor: 'next-page' }, { page: 1 }, { pageToken: 'start' }]) {
    await assert.rejects(bigQuery(p, { ...query, ...more }, host), /unsupported/)
  }
  assert.equal(host.calls.length, 2)
})
test('page tokens stay within the OpenChamber transport limit', async () => {
  const host = api({}, {})
  await bigQuery(p, { op: 'objects', cursor: 't'.repeat(2000) }, host)
  await assert.rejects(bigQuery(p, { op: 'objects', cursor: 't'.repeat(2001) }, host), /googleRequest/)
  assert.equal(host.calls.length, 1)
})

test('changing context after submission cannot be reported as a cancelled job', async () => {
  for (const late of [[complete], [pending, complete]]) {
    let active = true
    const backend = api(estimate, ...late)
    const host = {
      current: () => active,
      confirm: () => true,
      async request(call) {
        const response = await backend.request(call)
        if (backend.calls.length === late.length + 1) active = false
        return response
      },
    }
    await assert.rejects(bigQuery(p, query, host), /googlePending/)
    assert.equal(backend.calls.filter((c) => c.method === 'POST').length, 2)
  }
})
