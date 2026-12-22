import mysql from 'mysql2'
import pg from 'pg'
import { rdsEndpoint } from '../rds.mjs'
import roots from './rds-roots.mjs'
import { abortable, allowEdit, collect, grid, requireThat } from './policy.mjs'

const scalar = (x) => typeof x === 'string' && x.length <= 16384 && !x.includes('\0')
function quote(id, pgMode) {
  requireThat(scalar(id) && id.length > 0 && id.length <= 256)
  const q = pgMode ? '"' : '`'
  return q + id.replaceAll(q, q + q) + q
}

export function sqlTls(p) {
  // Enforce TLS independently of the stored preference, including legacy
  // profiles. RDS Proxy uses ACM, and other partitions have separate roots.
  const aws = rdsEndpoint(p)
  if (!aws && !p.tls) return false
  const strict = { rejectUnauthorized: true, verifyIdentity: true }
  if (!aws || aws.kind === 'proxy' || /^(us-gov-|cn-)/.test(aws.region)) return strict
  return { ...strict, ca: roots }
}

// Use one connection per operation. An early disconnect rolls back the transaction.
async function connect(p, password, isPG, signal) {
  requireThat(p.user && (!isPG || p.database))
  const options = {
    host: p.host,
    port: p.port,
    user: p.user,
    database: p.database || undefined,
    ssl: sqlTls(p),
  }
  if (isPG) {
    const db = new pg.Client({
      ...options,
      password: () => password,
      connectionTimeoutMillis: 5000,
      statement_timeout: 7000,
      query_timeout: 9000,
      types: { getTypeParser: () => (v) => v },
    })
    db.on('error', () => {})
    const close = () => db.end().catch(() => {})
    signal.addEventListener('abort', close, { once: true })
    try {
      await db.connect()
    } catch (e) {
      await close()
      throw e
    }
    const run = async (text, values = []) => {
      const result = await db.query({ text, values, queryMode: 'extended', rowMode: 'array' })
      return { rows: result.rows, columns: result.fields.map((f) => f.name), count: result.rowCount }
    }
    return {
      run,
      close,
      async read(text) {
        await run('DECLARE oc_result NO SCROLL CURSOR FOR ' + text)
        const page = collect()
        for (;;) {
          const { columns, rows } = await run('FETCH 8 FROM oc_result')
          if (!rows.every(page.add) || rows.length < 8) return page.finish(columns)
        }
      },
    }
  }
  const raw = mysql.createConnection({
    ...options,
    password,
    rowsAsArray: true,
    bigNumberStrings: true,
    supportBigNumbers: true,
    dateStrings: true,
    jsonStrings: true,
    multipleStatements: false,
    flags: '-LOCAL_FILES',
    connectTimeout: 5000,
    charset: 'UTF8MB4_UNICODE_CI',
  })
  raw.on('error', () => {})
  const close = () => {
    raw.destroy()
    raw.stream.destroy()
  }
  signal.addEventListener('abort', close, { once: true })
  try {
    await abortable(
      signal,
      new Promise((resolve, reject) => raw.connect((err) => (err ? reject(err) : resolve()))),
    )
  } catch (e) {
    close()
    throw e
  }
  const db = raw.promise()
  const run = async (text, params = []) => {
    signal.throwIfAborted()
    const [rows, fields] = await abortable(signal, params.length ? db.execute(text, params) : db.query(text))
    return { rows, columns: fields?.map((f) => f.name), count: rows.affectedRows }
  }
  return {
    run,
    close,
    async read(text) {
      // A user LIMIT can override sql_select_limit. Stop reading after the first page.
      signal.throwIfAborted()
      const result = raw.query(text),
        page = collect()
      let columns
      result.on('fields', (fields) => {
        columns = fields.map((f) => f.name)
      })
      // A transport failure can reach the connection without reaching Query.stream().
      const rows = result.stream({ highWaterMark: 1 })
      const stop = () => rows.destroy(Error('connect'))
      raw.on('error', stop)
      raw.stream.on('close', stop)
      signal.addEventListener('abort', stop, { once: true })
      try {
        for await (const row of rows) if (!page.add(row)) break
        return page.finish(columns)
      } finally {
        signal.removeEventListener('abort', stop)
        raw.off('error', stop)
        raw.stream.off('close', stop)
      }
    },
  }
}

async function operate(p, r, db, pgMode) {
  const { run } = db
  const param = (n) => (pgMode ? '$' + n : '?')
  const q = (name) => quote(name, pgMode)
  if (r.op === 'test') {
    await run('SELECT 1')
    return { ok: true }
  }
  if (!pgMode)
    await run(
      p.engine === 'mariadb' ? 'SET SESSION max_statement_time=7' : 'SET SESSION max_execution_time=7000',
    )
  const edit = r.op === 'edit'
  if (edit) allowEdit(p, r)
  await run(edit ? 'START TRANSACTION' : 'START TRANSACTION READ ONLY')
  if (r.op === 'query') {
    return db.read(r.query)
  }
  const offset = r.page ?? 0
  requireThat(Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000)
  const limit = ' LIMIT 101 OFFSET ' + offset * 100
  if (r.op === 'objects') {
    const { columns, rows } = await run(
      'SELECT table_schema,table_name,table_type FROM information_schema.tables WHERE ' +
        (pgMode
          ? "table_schema NOT IN ('pg_catalog','information_schema') AND table_schema NOT LIKE 'pg_toast%'"
          : 'table_schema=DATABASE()') +
        ' ORDER BY 1,2' +
        limit,
    )
    return grid(columns, rows)
  }
  const { schema, name } = r.table ?? {}
  const target = q(schema) + '.' + q(name),
    args = [schema, name]
  const filter = 'table_schema=' + param(1) + ' AND table_name=' + param(2)
  if (r.op === 'columns') {
    const { columns, rows } = await run(
      'SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE ' +
        filter +
        ' ORDER BY ordinal_position' +
        limit,
      args,
    )
    return grid(columns, rows)
  }
  requireThat(edit || r.op === 'table')
  const { rows: keys } = await run(
    `SELECT k.column_name FROM information_schema.key_column_usage k
 JOIN information_schema.table_constraints c ON c.constraint_schema=k.constraint_schema
 AND c.constraint_name=k.constraint_name AND c.table_schema=k.table_schema AND c.table_name=k.table_name
 WHERE c.constraint_type='PRIMARY KEY' AND k.table_schema=${param(1)} AND k.table_name=${param(2)}
 ORDER BY k.ordinal_position`,
    args,
  )
  const pk = keys.map(([column]) => column)
  if (!edit) {
    const page = await db.read(
      'SELECT * FROM ' + target + (pk.length ? ' ORDER BY ' + pk.map(q).join(',') : '') + limit,
    )
    return { ...page, pk }
  }
  requireThat(
    pk.length && r.pk && pk.every((k) => Object.hasOwn(r.pk, k) && scalar(r.pk[k])) && !pk.includes(r.column),
    'readonly',
  )
  requireThat([r.old, r.value].every((v) => v === null || scalar(v)))
  // Require a real transactional table. Never update a key, even via a case-insensitive alias.
  if (!pgMode) {
    const { rows } = await run('SELECT engine FROM information_schema.tables WHERE ' + filter, args)
    requireThat(rows.length === 1 && rows[0][0] === 'InnoDB', 'readonly')
  }
  const columns = await run('SELECT * FROM ' + target + ' LIMIT 0')
  requireThat(columns.columns.includes(r.column), 'readonly')
  const column = q(r.column),
    values = pk.map((k) => r.pk[k])
  const where = (start) => pk.map((k, i) => q(k) + '=' + param(i + start)).join(' AND ')
  const { rows } = await run(
    'SELECT ' + column + ' FROM ' + target + ' WHERE ' + where(1) + ' FOR UPDATE',
    values,
  )
  const check = grid([r.column], rows)
  requireThat(!check.clipped && rows.length === 1 && check.rows[0][0] === r.old, 'stale')
  const { count } = await run('UPDATE ' + target + ' SET ' + column + '=' + param(1) + ' WHERE ' + where(2), [
    r.value,
    ...values,
  ])
  requireThat(count === 1, 'stale')
  await run('COMMIT')
  return { ok: true }
}
export async function sql(p, password, r, signal) {
  const pgMode = p.engine === 'postgresql'
  const db = await connect(p, password, pgMode, signal)
  try {
    return await operate(p, r, db, pgMode)
  } finally {
    await db.close()
  }
}
