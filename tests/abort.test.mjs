import test from 'node:test'
import assert from 'node:assert/strict'
import { duplexPair } from 'node:stream'
import mysql from 'mysql2'
import { sql } from '../src/service/sql.mjs'

// A real driver over memory-only endpoints. The server closes mid-read or leaves a command pending.
for (const failure of ['disconnect', 'abort', 'abort before rows']) {
  test('MySQL releases a connection on ' + failure, { timeout: 3000 }, async (t) => {
    const [stream, peer] = duplexPair()
    const controller = new AbortController()
    const create = mysql.createConnection
    const server = create({ isServer: true, stream: peer, connectTimeout: 0 })
    server.on('error', () => {})
    peer.prependListener('data', (chunk) => {
      if (chunk[3] === 0) server.sequenceId = 0
    })
    server.on('stmt_prepare', () => server.writeOk())
    let interrupted = false
    server.on('query', (text) => {
      if (failure !== 'abort before rows' && text !== 'SELECT 1') return server.writeOk()
      interrupted = true
      if (failure === 'disconnect') stream.destroy()
      else controller.abort()
    })
    server.serverHandshake({
      protocolVersion: 10,
      serverVersion: '8.4.0',
      connectionId: 1,
      statusFlags: 2,
      characterSet: 45,
      capabilityFlags: 0x88200,
    })
    t.mock.method(mysql, 'createConnection', (opts) => create({ ...opts, stream }))
    const timer = setTimeout(() => assert.fail('Pending database operation'), 2500)
    try {
      await assert.rejects(
        sql(
          { engine: 'mysql', host: 'localhost', port: 3306, user: 'sample', database: 'sample' },
          '',
          { op: 'query', query: 'SELECT 1' },
          controller.signal,
        ),
      )
      assert(interrupted)
    } finally {
      clearTimeout(timer)
      stream.destroy()
      peer.destroy()
    }
  })
}
