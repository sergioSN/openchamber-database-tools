import { profile } from './profiles.mjs'
import { requireThat, collect, grid, select } from './service/policy.mjs'
const root = '/bigquery/v2/projects/'

// OpenChamber owns Google credentials and fixes the HTTPS origin. Nothing from a
// profile, query or result can choose a second origin or supply request headers.
function transport(host) {
  // A stale local view cannot retract an already submitted BigQuery job.
  let submitted = false
  return async (call, { startsJob = false } = {}) => {
    const current = () =>
      requireThat(!host.current || host.current(), submitted ? 'googlePending' : 'cancelled')
    current()
    if (startsJob) submitted = true
    let response
    try {
      response = await host.request(call)
    } catch (error) {
      if (error?.code === 'DISCONNECTED') throw Error('googleAuth')
      if (error?.code === 'NOT_GRANTED') throw Error('googleAccess')
      if (error?.code === 'RESPONSE_TOO_LARGE') throw Error('large')
      throw Error('googleRequest')
    }
    current()
    const { status, body } = response ?? {}
    if (status === 401) throw Error('googleAuth')
    if (status === 403) throw Error('googleAccess')
    if (status === 404) throw Error('googleMissing')
    if (status === 429) throw Error('busy')
    requireThat(status === 200 && typeof body === 'string' && body.length <= 8_000_000, 'googleRequest')
    let data
    try {
      data = JSON.parse(body)
    } catch {
      throw Error('googleRequest')
    }
    requireThat(data && typeof data === 'object' && !Array.isArray(data) && !data.error, 'googleRequest')
    return data
  }
}

function pageToken(value) {
  if (value === undefined || value === '') return {}
  requireThat(
    typeof value === 'string' && value.length <= 2000 && !/[\x00-\x1f\x7f]/.test(value),
    'googleRequest',
  )
  return { pageToken: value }
}
const locationPattern = /^(?:[a-z][a-z0-9-]{0,62})?$/i
function name(value, pattern) {
  requireThat(typeof value === 'string' && pattern.test(value), 'bigquery')
  return value
}
const tableName = (value) => name(value, /^[\p{L}\p{M}\p{N}\p{Pc}\p{Pd}\p{Zs}]{1,1024}$/u)
async function browse(p, action, send, path) {
  const datasets = !p.datasetId
  const query = {
    maxResults: action.op === 'test' ? '1' : '100',
    ...pageToken(action.cursor),
    fields: datasets
      ? 'nextPageToken,datasets(datasetReference/datasetId,location),unreachable'
      : 'nextPageToken,tables(tableReference/tableId,type)',
  }
  const data = await send({ method: 'GET', path, query })
  if (action.op === 'test') return { ok: true }
  const items = (datasets ? data.datasets : data.tables) ?? []
  requireThat(Array.isArray(items) && items.length <= 100, 'googleRequest')
  const rows = items.map((item) =>
    datasets
      ? [
          p.projectId,
          name(item.datasetReference?.datasetId, /^[a-zA-Z0-9_]{1,1024}$/),
          name(item.location ?? '', locationPattern),
        ]
      : [p.datasetId, tableName(item.tableReference?.tableId), name(item.type ?? '', /^[A-Z_]{0,40}$/)],
  )
  const { pageToken: cursor } = pageToken(data.nextPageToken)
  return { rows, cursor, more: !!cursor, clipped: !!data.unreachable?.length }
}

function fieldsOf(schema) {
  const fields = schema?.fields
  requireThat(Array.isArray(fields) && fields.length > 0 && fields.length <= 10000, 'googleRequest')
  for (const field of fields) name(field?.name, /^[^\x00-\x1f\x7f\p{Bidi_Control}]{1,300}$/u)
  return fields
}

// BigQuery uses positional {f:[{v:...}]} records, including inside arrays.
// Bound expansion because each decoded record repeats its schema's field names.
function decode(row, fields) {
  let remaining = 20000
  function cell(field, entry, depth, repeated) {
    requireThat(depth <= 32 && --remaining >= 0, 'large')
    requireThat(entry && Object.hasOwn(entry, 'v'), 'googleRequest')
    const value = entry.v
    if (value === null) return null
    if (repeated) {
      requireThat(Array.isArray(value), 'googleRequest')
      return value.map((part) => cell(field, part, depth + 1, false))
    }
    if (field.type === 'RECORD' || field.type === 'STRUCT') {
      const nested = fieldsOf(field)
      requireThat(Array.isArray(value.f) && value.f.length === nested.length, 'googleRequest')
      return Object.fromEntries(
        nested.map((child, i) => [child.name, cell(child, value.f[i], depth + 1, child.mode === 'REPEATED')]),
      )
    }
    requireThat(['string', 'boolean', 'number'].includes(typeof value), 'googleRequest')
    return value
  }
  requireThat(Array.isArray(row?.f) && row.f.length === fields.length, 'googleRequest')
  return row.f.map((entry, i) => cell(fields[i], entry, 0, fields[i].mode === 'REPEATED'))
}

function results(data, schema, pageable = false) {
  const fields = fieldsOf(schema)
  requireThat(fields.length <= 200, 'large')
  const rows = data.rows ?? []
  requireThat(Array.isArray(rows), 'googleRequest')
  const page = collect()
  for (const row of rows) if (!page.add(decode(row, fields))) break
  const result = page.finish(fields.map((f) => f.name))
  if (!pageable) return { ...result, more: result.more || !!data.pageToken }
  const { pageToken: cursor } = pageToken(data.pageToken)
  return { ...result, more: result.more || !!cursor, cursor }
}

async function preview(p, action, send, base) {
  requireThat(p.datasetId && action.table?.schema === p.datasetId, 'bigquery')
  const path = base + '/' + encodeURIComponent(tableName(action.table.name))
  requireThat(path.length <= 1995, 'bigquery')
  const { schema, type } = await send({ method: 'GET', path, query: { fields: 'type,schema/fields' } })
  if (action.op === 'columns')
    return grid(
      ['Column', 'Type', 'Mode'],
      fieldsOf(schema).map((f) => [f.name, f.type, f.mode || 'NULLABLE']),
    )
  requireThat(['TABLE', 'SNAPSHOT', 'CLONE'].includes(type), 'googlePreview')
  const data = await send({
    method: 'GET',
    path: path + '/data',
    query: { maxResults: '100', ...pageToken(action.cursor) },
  })
  return results(data, schema, true)
}

const byteCount = (n) => typeof n === 'string' && /^(?:0|[1-9]\d{0,19})$/.test(n)
async function runQuery(p, action, send, confirm) {
  // Query results are a bounded preview. Only metadata and table GETs can page.
  requireThat(!['cursor', 'pageToken', 'page'].some((k) => Object.hasOwn(action, k)), 'unsupported')
  const query = select(action.query)
  // Deliberately conservative. Views and functions still need restrictive IAM.
  requireThat(
    !/\b(?:external_query|export|remote|ai_\w+)\b|(?:\.\s*[\p{L}\p{N}_]+|`)\s*\(/iu.test(query),
    'unsafe',
  )
  const path = root + p.billingProject + '/queries'
  const spec = { query, useLegacySql: false, maxResults: 100, timeoutMs: 8000 }
  if (p.location) spec.location = p.location
  if (p.datasetId) spec.defaultDataset = { projectId: p.projectId, datasetId: p.datasetId }
  const submit = (options) => {
    const body = JSON.stringify({ ...spec, ...options })
    requireThat(new TextEncoder().encode(body).length <= 64000, 'large')
    return send({ method: 'POST', path, body }, { startsJob: options.dryRun === false })
  }
  const estimate = await submit({ dryRun: true })
  requireThat(
    (estimate.jobComplete === undefined || estimate.jobComplete === true) &&
      (estimate.errors === undefined || (Array.isArray(estimate.errors) && estimate.errors.length === 0)) &&
      typeof estimate.statementType === 'string' &&
      byteCount(estimate.totalBytesProcessed),
    'googleEstimate',
  )
  requireThat(estimate.statementType === 'SELECT', 'unsafe')
  const limit = p.maxMiB * 1024 * 1024
  if (BigInt(estimate.totalBytesProcessed) > BigInt(limit))
    throw Object.assign(Error('googleBudget'), { bytes: estimate.totalBytesProcessed })
  const bytes = Number(estimate.totalBytesProcessed)
  requireThat((await confirm?.({ profile: p, query, bytes })) === true, 'cancelled')
  let result = await submit({ dryRun: false, maximumBytesBilled: String(limit), jobTimeoutMs: '60000' })
  if (result.jobComplete === false) {
    const ref = result.jobReference
    requireThat(ref?.projectId === p.billingProject, 'googlePending')
    const jobId = name(ref.jobId, /^[a-zA-Z0-9_-]{1,1024}$/)
    const location = name(ref.location || p.location, locationPattern)
    const params = { timeoutMs: '8000', maxResults: '100' }
    if (location) params.location = location
    for (let i = 0; i < 6 && result.jobComplete === false; i++) {
      requireThat(!result.errors?.length, 'googleRequest')
      result = await send({ method: 'GET', path: path + '/' + jobId, query: params })
    }
  }
  requireThat(result.jobComplete === true, 'googlePending')
  requireThat(!result.errors?.length, 'googleRequest')
  return {
    ...results(result, result.schema),
    billed: byteCount(result.totalBytesBilled) ? result.totalBytesBilled : undefined,
  }
}

export async function bigQuery(raw, action, host) {
  const p = profile(raw)
  requireThat(p.engine === 'bigquery', 'engine')
  const send = transport(host)
  const base = root + p.projectId + '/datasets'
  const path = p.datasetId ? base + '/' + p.datasetId + '/tables' : base
  if (action.op === 'test' || action.op === 'objects') return browse(p, action, send, path)
  if (action.op === 'columns' || action.op === 'table') return preview(p, action, send, path)
  if (action.op === 'query') return runQuery(p, action, send, host.confirm)
  throw Error('readonly')
}
