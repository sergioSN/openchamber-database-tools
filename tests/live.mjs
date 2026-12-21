import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import mysql from 'mysql2/promise'
import pg from 'pg'
import Redis from 'ioredis'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

const { DB_MARIA, DB_REDIS, DB_POSTGRES, DB_TEST_PASS: password } = process.env
assert.ok(DB_MARIA && DB_POSTGRES && DB_REDIS && password, 'Use pnpm run test:db')
const host = '127.0.0.1',
  base = { name: 'Local', user: 'reader', database: 'sample', host, env: 'dev', tls: false }
const token = randomUUID()
const listener = createServer().listen(0, host)
await once(listener, 'listening')
const { port } = listener.address()
listener.close()
const url = 'http://' + host + ':' + port
const service = spawn(process.execPath, ['service/main.js'], {
  env: { OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: token },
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
  const redis = new Redis({ port: Number(DB_REDIS), host, password })
  await redis.set('counter', '42')
  await redis.hset('sample', 'field', 'value')
  await redis.quit()
  for (const [engine, dbPort] of [
    ['mariadb', DB_MARIA],
    ['postgresql', DB_POSTGRES],
    ['redis', DB_REDIS],
  ]) {
    const profile = { ...base, engine, port: Number(dbPort) }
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
      assert.ok((await run('keys')).rows.some(([key]) => key === 'counter'))
      assert.equal((await run('query', { query: 'GET counter' })).rows[0][0], '42')
      assert.deepEqual((await run('value', { key: 'sample' })).rows[0], ['field', 'value'])
      await assert.rejects(run('query', { query: 'SET counter 0' }), /unsafe/)
      const changes = { editing: true, confirmed: true, key: 'counter', old: '42', value: '43' }
      await assert.rejects(run('edit', { ...changes, profile: { ...profile, env: 'prod' } }), /readonly/)
      await run('edit', changes)
      assert.equal((await run('value', { key: 'counter' })).rows[0][0], '43')
      await assert.rejects(run('edit', changes), /stale/)
    } else {
      const config = { host, port: Number(dbPort), password, user: base.user, database: base.database }
      const db = await until(async () => {
        if (engine === 'mariadb') return mysql.createConnection(config)
        const c = new pg.Client(config)
        await c.connect()
        return c
      })
      const schema = engine === 'mariadb' ? 'sample' : 'public'
      try {
        await db.query('CREATE TABLE orders (id INT PRIMARY KEY, label VARCHAR(100), note VARCHAR(100))')
        await db.query("INSERT INTO orders VALUES (1,'Demo',NULL),(2,'Trial','Ok')")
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
      await run('edit', changes)
      await assert.rejects(run('edit', changes), /stale/)
      assert.equal((await run('table', { table })).rows[0][1], changes.value)
    }
    console.log(engine, 'passed')
  }
} finally {
  service.kill()
}
