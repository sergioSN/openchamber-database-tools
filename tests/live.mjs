import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import mysql from 'mysql2/promise'
import pg from 'pg'
import Redis from 'ioredis'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

const { DB_MARIA, DB_MYSQL, DB_REDIS, DB_POSTGRES, DB_TEST_PASS: password } = process.env
assert.ok(DB_MARIA && DB_MYSQL && DB_POSTGRES && DB_REDIS && password, 'Use pnpm run test:db')
const host = '127.0.0.1',
  base = { name: 'Local', user: 'reader', database: 'sample', host, env: 'dev', tls: false }
const token = randomUUID()
const listener = createServer().listen(0, host)
await once(listener, 'listening')
const { port } = listener.address()
listener.close()
const url = 'http://' + host + ':' + port
const service = spawn(process.execPath, ['--import', './tests/rds-local.mjs', 'service/main.js'], {
  env: {
    NODE_EXTRA_CA_CERTS: process.env.TEST_CA,
    OPENCHAMBER_SERVICE_PORT: String(port),
    OPENCHAMBER_SERVICE_TOKEN: token,
  },
  stdio: 'inherit',
})
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
async function until(fn) {
  for (let i = 0; i < 70; i++) {
    try {
      return await fn()
    } catch (err) {
      if (i === 69 || service.exitCode !== null) throw err
      await wait(600)
    }
  }
}
try {
  await until(() => fetch(url + '/health', { headers }).then((r) => assert.equal(r.status, 200)))
  assert.equal((await fetch(url + '/health')).status, 401)
  assert.equal((await fetch(url + '/run', { method: 'POST', body: '{}' })).status, 401)
  assert.equal(
    (await fetch(url + '/run', { method: 'POST', headers: { Authorization: 'Bearer wrong' }, body: '{}' }))
      .status,
    401,
  )
  assert.equal((await fetch(url + '/run', { method: 'POST', headers, body: '{}' })).status, 400)
  for (const op of ['test', 'query', 'edit']) {
    const response = await fetch(url + '/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        profile: { ...base, engine: 'bigquery', projectId: 'data-sample' },
        password: '',
        op,
        query: 'SELECT 1',
        editing: true,
        confirmed: true,
      }),
    })
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'engine' })
  }
  const redis = new Redis({ port: Number(DB_REDIS), host, password })
  await redis.set('counter', '42')
  await redis.set(Buffer.from([0xff]), 'binary')
  await redis.set('�', 'unicode')
  await redis.set('large', 'x'.repeat(500000))
  await redis.hset('sample', 'field', 'value')
  await redis.quit()
  for (const [engine, dbPort] of [
    ['mariadb', DB_MARIA],
    ['mysql', DB_MYSQL],
    ['postgresql', DB_POSTGRES],
    ['redis', DB_REDIS],
  ]) {
    const profile = { ...base, engine, port: Number(dbPort), tls: engine === 'mysql' }
    if (engine === 'redis') {
      profile.user = ''
      profile.database = '0'
    }
    const run = async (op, fields = {}) => {
      const response = await fetch(url + '/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({ profile, password, op, ...fields }),
      })
      const text = await response.text()
      assert(!text.includes(password))
      const data = JSON.parse(text)
      if (data.error) throw Error(data.error)
      assert.equal(response.status, 200)
      return data
    }
    await until(() => run('test'))
    await assert.rejects(run('test', { password: 'incorrect' }))
    if (engine === 'redis') {
      const keys = await run('keys')
      assert.ok(keys.rows.some(([key]) => key === 'counter'))
      assert.equal(keys.rows.filter(([k]) => k === '�').length, 1)
      assert(keys.clipped)
      assert.equal((await run('query', { query: 'GET �' })).rows[0][0], 'unicode')
      assert((await run('query', { query: 'GET large' })).clipped)
      assert((await run('value', { key: 'large' })).clipped)
      assert.deepEqual((await run('query', { query: 'GET missing' })).rows, [[null]])
      assert.equal((await run('query', { query: 'GET counter' })).rows[0][0], '42')
      assert.deepEqual((await run('value', { key: 'sample' })).rows[0], ['field', 'value'])
      await assert.rejects(run('query', { query: 'SET counter 0' }), /unsafe/)
      const changes = { editing: true, confirmed: true, key: 'counter', old: '42', value: '43' }
      const unavailable = { ...profile, database: '65535' }
      await assert.rejects(run('test', { profile: unavailable }))
      await assert.rejects(run('query', { profile: unavailable, query: 'GET counter' }))
      await assert.rejects(run('edit', { ...changes, profile: unavailable }))
      assert.deepEqual(
        (await run('query', { profile: { ...profile, database: '1' }, query: 'GET counter' })).rows,
        [[null]],
      )
      assert.equal((await run('value', { key: 'counter' })).rows[0][0], '42')
      await assert.rejects(run('edit', { ...changes, profile: { ...profile, env: 'prod' } }), /readonly/)
      await run('edit', changes)
      assert.equal((await run('value', { key: 'counter' })).rows[0][0], '43')
      await assert.rejects(run('edit', changes), /stale/)
    } else {
      await assert.rejects(run('test', { profile: { ...profile, tls: !profile.tls } }))
      if (engine === 'mariadb' || engine === 'postgresql') {
        // Both of these test containers have TLS disabled. AWS must never
        // fall back to plaintext, even with valid database credentials.
        const fake = { ...profile, host: 'sample.abcdefghijkl.eu-west-1.rds.amazonaws.com', tls: false }
        await assert.rejects(run('test', { profile: fake }), /^Error: tls$/)
      }
      if (engine === 'mysql') {
        // This one-use CA is trusted by the host but must not be trusted by
        // a direct RDS connection. Proxy certificates use the host CA store.
        const fake = (label) => ({ ...profile, host: label + '.eu-west-1.rds.amazonaws.com', tls: false })
        const check = (label) => run('test', { profile: fake(label) })
        assert.deepEqual(await check('sample.proxy-abcdefghijkl'), { ok: true })
        await assert.rejects(check('sample.abcdefghijkl'), /^Error: tls$/)
        await assert.rejects(check('unexpected.proxy-abcdefghijkl'), /^Error: tls$/)
        await assert.rejects(
          run('edit', {
            profile: fake('sample.cluster-ro-abcdefghijkl'),
            editing: true,
            confirmed: true,
          }),
          /^Error: readonly$/,
        )
        console.log('RDS local TLS, hostname and reader checks passed')
      }
      const config = {
        host,
        port: Number(dbPort),
        password,
        user: base.user,
        database: base.database,
        ssl: profile.tls ? { rejectUnauthorized: true, verifyIdentity: true } : false,
      }
      const db = await until(async () => {
        if (engine !== 'postgresql') return mysql.createConnection(config)
        const c = new pg.Client(config)
        await c.connect()
        return c
      })
      const schema = engine !== 'postgresql' ? 'sample' : 'public'
      try {
        await db.query('CREATE TABLE orders (id INT PRIMARY KEY, label VARCHAR(100), note VARCHAR(100))')
        await db.query("INSERT INTO orders VALUES (1,'Demo',NULL),(2,'Trial','Ok')")
        await db.query(
          'CREATE TABLE products (sku VARCHAR(10) PRIMARY KEY, product VARCHAR(50), category VARCHAR(32), stock INT, price DECIMAL(8,2))',
        )
        await db.query(
          "INSERT INTO products VALUES ('A-105','Sketchbook','Paper',84,12.00),('A-214','Planner','Paper',46,18.75),('B-021','Fountain pen','Writing',38,35.00),('B-042','Ink refill','Writing',92,6.99),('B-207','Pencil box','Writing',57,11.50),('C-034','Desk mat','Desk',27,28.90),('C-066','Letter tray','Desk',12,17.50),('C-309','Cable clips','Desk',65,4.50)",
        )
        await db.query('CREATE TABLE events (label VARCHAR(100))')
        await db.query("INSERT INTO events VALUES ('no-key')")
        await db.query(
          'CREATE TABLE order_lines (order_id INT, line_no INT, units INT, PRIMARY KEY(order_id, line_no))',
        )
        await db.query('INSERT INTO order_lines VALUES (1,1,6),(1,2,8)')
      } finally {
        await db.end()
      }
      const table = { schema, name: 'orders' }
      assert.ok((await run('objects')).rows.some((r) => r[1] === 'orders'))
      assert.equal((await run('columns', { table })).rows[0][0], 'id')
      const page = await run('table', { table })
      assert.deepEqual(page.rows[0], ['1', 'Demo', null])
      assert.deepEqual(page.pk, ['id'])
      assert.deepEqual((await run('query', { query: 'select 9007199254740993 AS big' })).rows, [
        ['9007199254740993'],
      ])
      const many = 'SELECT a.sku FROM products a CROSS JOIN products b CROSS JOIN products c'
      const sample = await run('query', { query: many })
      assert.equal(sample.rows.length, 100)
      assert.equal(sample.more, true)
      const wide = await run('query', { query: "SELECT repeat('x', 16000) FROM (" + many + ') AS nums' })
      assert.ok(wide.clipped && wide.rows.length < 100)
      await assert.rejects(run('query', { query: 'delete from orders' }), /unsafe/)
      const changes = {
        editing: true,
        confirmed: true,
        table,
        pk: { id: '1' },
        column: 'label',
        old: 'Demo',
        value: "What's new?",
      }
      for (const env of ['prod', 'pre', 'other'])
        await assert.rejects(run('edit', { ...changes, profile: { ...profile, env } }), /readonly/)
      await assert.rejects(run('edit', { ...changes, confirmed: false }), /readonly/)
      await assert.rejects(run('edit', { ...changes, column: 'id' }))
      await assert.rejects(
        run('edit', { ...changes, table: { schema, name: 'events' }, old: 'no-key' }),
        /readonly/,
      )
      await assert.rejects(run('edit', { ...changes, editing: false }), /readonly/)
      await assert.rejects(run('edit', { ...changes, column: 'ID' }), /readonly/)
      const lines = { schema, name: 'order_lines' }
      await run('edit', {
        ...changes,
        profile: { ...profile, env: 'test' },
        table: lines,
        column: 'units',
        pk: { order_id: '1', line_no: '2' },
        old: '8',
        value: '14',
      })
      assert.deepEqual((await run('table', { table: lines })).rows, [
        ['1', '1', '6'],
        ['1', '2', '14'],
      ])
      await run('edit', changes)
      await assert.rejects(run('edit', changes), /stale/)
      assert.equal((await run('table', { table })).rows[0][1], changes.value)
    }
    console.log(engine, 'passed')
  }
} finally {
  service.kill()
}
