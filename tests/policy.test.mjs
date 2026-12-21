import test from 'node:test'
import assert from 'node:assert/strict'
import { select, redisRead, allowEdit, grid } from '../src/service/policy.mjs'
test('read-only consoles refuse additional statements and side effects', () => {
  assert.equal(select(' SELECT 1; '), 'SELECT 1')
  assert.ok(select('WITH recent AS (SELECT id FROM items) SELECT * FROM recent'))
  for (const sql of [
    '',
    'SELECT 1; DROP TABLE a',
    'SELECT 1 INTO OUTFILE "/tmp/test"',
    'WITH a AS (delete from x returning *) select * from a',
    'SELECT pg_sleep(2)',
    'SELECT \u202e1',
    'SELECT CURRENT_USER; SELECT 1',
    'SELECT 1 INTO DUMPFILE "ignored"',
    'SELECT LOAD_FILE("ignored")',
    'SELECT /*!40100 1 */',
    'SELECT 1 FOR UPDATE',
    'select get_lock("x",2)',
    'UPDATE t SET x=3',
    "SELECT set_config('x','y',false)",
  ])
    assert.throws(() => select(sql), sql)
  assert.deepEqual(redisRead('get counter'), ['GET', 'counter'])
  for (const cmd of ['SET a 1', 'GET \u202ecounter', 'FLUSHALL', 'GET a\nSET a b', 'KEYS *', 'EVAL foo'])
    assert.throws(() => redisRead(cmd))
})
test('write policy needs both explicit confirmations and a non-production profile', () => {
  for (const env of ['dev', 'test', 'pre', 'prod', 'other', ''])
    for (const editing of [false, true])
      for (const confirmed of [false, true]) {
        const action = () => allowEdit({ env }, { editing, confirmed })
        if (['dev', 'test'].includes(env) && editing && confirmed) assert.doesNotThrow(action)
        else assert.throws(action)
      }
})
test('null and big integers survive while excessive fields and rows are bounded', () => {
  const g = grid(
    ['code', 'name'],
    Array.from({ length: 101 }, () => [9007199254740993n, null]),
  )
  assert.deepEqual(g.rows[0], ['9007199254740993', null])
  assert.equal(g.rows.length, 100)
  assert.ok(g.more)
  assert.ok(grid(['a'], [['x'.repeat(70000)]]).clipped)
})

test('BigQuery profiles stay read only even after both edit confirmations', () => {
  for (const env of ['dev', 'test']) {
    assert.throws(
      () => allowEdit({ engine: 'bigquery', env }, { editing: true, confirmed: true }),
      /readonly/,
    )
  }
})
