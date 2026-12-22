import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, profile, identity } from '../src/profiles.mjs'
import { createHash, X509Certificate } from 'node:crypto'
import * as service from '../src/service/sql.mjs'
import { rdsEndpoint } from '../src/rds.mjs'
import { allowEdit } from '../src/service/policy.mjs'

const instance = 'sample.abcdefghijkl.eu-west-1.rds.amazonaws.com'
const reader = 'sample.cluster-ro-abcdefghijkl.eu-west-1.rds.amazonaws.com'
const writer = 'sample.cluster-abcdefghijkl.eu-west-1.rds.amazonaws.com'
const patch = { editing: true, confirmed: true }

test('a reader endpoint cannot be edited even if it is marked as a development writer', () => {
  for (const host of [reader, reader.toUpperCase(), reader + '.']) {
    const p = profile({ engine: 'postgresql', host, port: 5432, env: 'dev', name: 'Sample' })
    assert.throws(() => allowEdit(p, patch), /readonly/)
    assert.doesNotThrow(() => allowEdit({ ...p, host: writer }, patch))
    assert.throws(() => allowEdit({ ...p, host: writer, env: 'prod' }, patch), /readonly/)
  }
})

test('JDBC imports force TLS for AWS SQL hosts, including the AWS wrapper, and discard connection options', () => {
  for (const [engine, host, port] of [
    ['mysql', writer, 3306],
    ['postgresql', reader, 5432],
    ['mariadb', instance, 3306],
  ]) {
    for (const prefix of ['jdbc:', 'jdbc:aws-wrapper:']) {
      assert.deepEqual(endpoint(prefix + engine + '://' + host + '/store?sslmode=disable&password=ignored'), {
        engine,
        host,
        port,
        database: 'store',
        tls: true,
      })
    }
  }
  assert.equal(endpoint('jdbc:mysql://' + instance + '.example.invalid/store').tls, false)
  assert.equal(endpoint('jdbc:postgresql://localhost/test').tls, false)
  assert.throws(() => endpoint('jdbc:aws-wrapper:postgresql://localhost/test'))
  assert.throws(() => endpoint('jdbc:aws-wrapper:redis://' + instance + '/0'))
})

test('SQL transport pins the commercial RDS roots even when the profile requests no TLS', () => {
  const legacy = profile({
    name: 'Existing',
    engine: 'mysql',
    host: instance,
    port: 3306,
    user: 'reader',
    database: 'sample',
    tls: false,
  })
  const binding = JSON.stringify([legacy.id, '', 'mysql', instance, 3306, 'sample', 'reader', false, 'other'])
  const tls = service.sqlTls(legacy)
  assert.equal(identity(legacy), binding)
  assert.ok(tls.rejectUnauthorized && tls.verifyIdentity)
  assert.equal(
    createHash('sha256').update(tls.ca).digest('hex'),
    '90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b',
  )
  const certs = tls.ca.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g)
  assert.equal(new Set(certs).size, 114)
  for (const block of certs) {
    const cert = new X509Certificate(block)
    assert.ok(cert.ca && cert.subject === cert.issuer && cert.verify(cert.publicKey))
    assert.match(cert.subject, /OU=Amazon RDS/)
  }
  for (const engine of ['mysql', 'mariadb', 'postgresql']) {
    for (const host of [reader, writer, instance.toUpperCase(), reader + '.']) {
      assert.deepEqual(service.sqlTls({ ...legacy, engine, host, tls: false, ca: 'untrusted' }), tls)
    }
  }
  assert.equal(service.sqlTls({ ...legacy, host: 'localhost' }), false)
  const strict = { rejectUnauthorized: true, verifyIdentity: true }
  assert.deepEqual(service.sqlTls({ ...legacy, host: 'localhost', tls: true }), strict)
  assert.deepEqual(
    service.sqlTls({ ...legacy, host: 'test.proxy-abcdefghijkl.eu-west-1.rds.amazonaws.com' }),
    strict,
  )
  assert.deepEqual(
    service.sqlTls({ ...legacy, host: 'test.abcdefghijkl.us-gov-west-1.rds.amazonaws.com' }),
    strict,
  )
})

test('endpoint metadata is derived only from supported RDS DNS names', () => {
  const match = (host) => rdsEndpoint({ engine: 'postgresql', host })
  for (const [host, kind] of [
    [instance, 'instance'],
    [reader, 'reader'],
    [writer, 'cluster'],
    ['sample.cluster-custom-abcdefghijkl.eu-west-1.rds.amazonaws.com', 'custom'],
    ['sample.endpoint.proxy-abcdefghijkl.eu-west-1.rds.amazonaws.com', 'proxy'],
  ])
    assert.deepEqual(match(host.toUpperCase() + '.'), { kind, region: 'eu-west-1' })
  for (const name of [
    'localhost',
    reader + '.example.invalid',
    'https://' + reader,
    'reader@' + reader,
    reader + ':5432',
    reader + '..',
    'x..' + reader,
    'test.bad_value.eu-west-1.rds.amazonaws.com',
    'a.endpoint.cluster-ro-abcdefghijkl.eu-west-1.rds.amazonaws.com',
    'a.abcdefgh.us-west-1.rds.amazonaws.com:3306',
    'a.abcdefgh.us-west-1.rds.amazonaws.com.example',
  ])
    assert.equal(match(name), undefined, name)
  assert.equal(rdsEndpoint({ engine: 'redis', host: instance }), undefined)
})

test('Chinese cluster readers and Aurora global endpoints cannot opt out of TLS', () => {
  const commercial = service.sqlTls({ engine: 'mysql', host: instance })
  for (const suffix of ['rds.cn-north-1.amazonaws.com.cn', 'cn-north-1.rds.amazonaws.com.cn']) {
    const host = 'sample.cluster-ro-abcdefghijkl.' + suffix
    const saved = profile({ name: 'Existing', engine: 'mysql', env: 'test', port: 3306, host, tls: false })
    assert.equal(endpoint('jdbc:mysql://' + host + '/store?sslmode=disable').tls, true)
    assert.deepEqual(rdsEndpoint(saved), { kind: 'reader', region: 'cn-north-1' })
    assert.deepEqual(service.sqlTls(saved), { rejectUnauthorized: true, verifyIdentity: true })
    assert.throws(() => allowEdit(saved, patch), /readonly/)
  }
  const globalHost = 'sample.global-abcdefghijkl.global.rds.amazonaws.com'
  assert.equal(endpoint('jdbc:aws-wrapper:postgresql://' + globalHost + '/store?sslmode=disable').tls, true)
  const saved = profile({ name: 'Global', engine: 'postgresql', port: 5432, host: globalHost, tls: false })
  assert.deepEqual(rdsEndpoint(saved), { kind: 'global', region: 'global' })
  assert.deepEqual(service.sqlTls(saved), commercial)
})
