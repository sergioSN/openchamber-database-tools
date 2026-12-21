import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, profile, merge, identity, suggestEnvironment } from '../src/profiles.mjs'
import { createVault, unlock, seal, reveal } from '../src/vault.mjs'

test('JDBC parsing retains the address, never the username, password or driver options', () => {
  assert.deepEqual(endpoint('jdbc:mariadb://n:secret@localhost:13306/store?password=test'), {
    engine: 'mariadb',
    host: 'localhost',
    port: 13306,
    database: 'store',
    tls: false,
  })
  assert.deepEqual(endpoint('jdbc:postgresql://[::1]/app%20test?sslmode=verify-full'), {
    engine: 'postgresql',
    host: '::1',
    port: 5432,
    database: 'app test',
    tls: true,
  })
  assert.equal(endpoint('jdbc:redis://cache:6379/2').database, '2')
  assert.throws(() => endpoint('jdbc:sqlite:///etc/passwd'))
  assert.throws(() => endpoint('jdbc:mysql://a,b/app'))
  for (const tail of ['db;password=marker', 'db%3Bpassword%3Dmarker', 'db%26user%3Dmarker', 'db%00hidden'])
    assert.throws(() => endpoint('jdbc:mysql://localhost/' + tail))
  assert.throws(() => endpoint('jdbc:mysql://host/$DB$'))
  assert.throws(() => profile({ ...item, name: 'dev\u202eprod' }))
  assert.throws(() => profile({ ...item, engine: ['mariadb'] }))
})
test('environment suggestions never enable editing from DNS suffixes', () => {
  assert.equal(suggestEnvironment('Inventory', 'catalog', 'db.prod01.svc.cluster.local'), 'prod')
  assert.equal(suggestEnvironment('Inventory@svc.cluster.local', 'catalog', 'svc.cluster.local'), 'other')
  assert.equal(suggestEnvironment('Dev', 'catalog', 'cluster.local'), 'dev')
  assert.equal(suggestEnvironment('Dev', 'catalog', 'pre01.example.invalid'), 'pre')
  assert.equal(suggestEnvironment('Dev', 'test', 'localhost'), 'other')
  assert.equal(suggestEnvironment('Reports', 'sample', 'db.test.local'), 'other')
})
const item = {
  ...endpoint('jdbc:mariadb://localhost:13306/store'),
  name: 'Store',
  user: 'dev',
  env: 'dev',
  password: 'secret',
}
test('only allowlisted profile metadata is persisted and duplicates keep edits', () => {
  const a = profile(item)
  assert.ok(!JSON.stringify(a).includes('secret'))
  assert.equal(merge([a], [{ ...a, id: crypto.randomUUID() }]).length, 1)
  assert.equal(merge([a], [{ ...a, id: crypto.randomUUID(), scope: '/project' }]).length, 2)
  assert.equal(profile({ ...item, env: 'unknown' }).env, 'other')
  for (const host of [
    '/a',
    'file:///tmp',
    'user@host',
    'localhost:3306',
    '0.0.0.0:80',
    'bad\nname',
    'http://foo',
    '',
  ])
    assert.throws(() => profile({ ...item, host }))
  assert.throws(() => profile({ ...item, port: 0 }))
})
test('same master unlocks multiple bound entries but cannot move one to a different endpoint', async () => {
  const a = profile(item),
    pass = 'temporary test phrase'
  const { key, header } = await createVault(pass)
  const blob = await seal(key, identity(a), 'test-value')
  assert.ok(!JSON.stringify([header, blob]).includes('test-value'))
  const k = await unlock(header, pass)
  assert.equal(await reveal(k, identity(a), blob), 'test-value')
  await assert.rejects(reveal(k, identity({ ...a, host: 'other' }), blob))
  await assert.rejects(unlock(header, 'a different phrase'))
  await assert.rejects(reveal(k, identity(a), { ...blob, data: 'AA==' }))
})
