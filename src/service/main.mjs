import { createServer } from 'node:http'
import { profile } from '../profiles.mjs'
import { redis } from './redis.mjs'
import { sql } from './sql.mjs'
import { abortable, allowEdit, requireThat, select, redisRead } from './policy.mjs'

const { OPENCHAMBER_SERVICE_PORT: port, OPENCHAMBER_SERVICE_TOKEN: token } = process.env
if (!token || !port) throw Error('Missing host configuration')
let active = 0
const server = createServer(async (req, res) => {
  const send = (status, value) => {
    if (res.destroyed) return
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  if (req.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'auth' })
  if (req.url === '/health' && req.method === 'GET') return send(200, { ok: true })
  if (req.url !== '/run' || req.method !== 'POST') return send(404, { error: 'invalid' })
  if (active >= 8) return send(429, { error: 'busy' })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12500)
  res.on('close', () => controller.abort())
  active++
  try {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      requireThat(size <= 65536)
      chunks.push(chunk)
    }
    const r = JSON.parse(Buffer.concat(chunks).toString())
    // Google requests belong to the OAuth integration, never a TCP driver.
    requireThat(r.profile?.engine !== 'bigquery', 'engine')
    const p = profile(r.profile)
    requireThat(typeof r.password === 'string' && r.password.length <= 4096)
    requireThat(['test', 'objects', 'columns', 'table', 'value', 'keys', 'query', 'edit'].includes(r.op))
    if (r.op === 'edit') allowEdit(p, r)
    // Refuse invalid statements before initiating the connection.
    if (r.op === 'query') r.query = p.engine === 'redis' ? redisRead(r.query) : select(r.query)
    controller.signal.throwIfAborted()
    const driver = p.engine === 'redis' ? redis : sql
    const result = await abortable(controller.signal, driver(p, r.password, r, controller.signal))
    send(200, result)
  } catch (e) {
    const safe = ['invalid', 'engine', 'host', 'readonly', 'stale', 'unsafe', 'unsupported', 'connect']
    const code = controller.signal.aborted
      ? 'timeout'
      : safe.includes(e.message)
        ? e.message
        : e.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED'
          ? 'tls'
          : ['ER_ACCESS_DENIED_ERROR', '28P01', '28000'].includes(e.code)
            ? 'credentials'
            : /timeout/i.test(e.message)
              ? 'timeout'
              : /^(ECONN|ENOTFOUND|EHOST|ETIMEDOUT|EAI_|ERR_TLS|CERT_|SELF_SIGNED)/.test(e.code) ||
                  /WRONGPASS|NOAUTH/.test(e.message)
                ? 'connect'
                : 'query'
    send(400, { error: code })
  } finally {
    clearTimeout(timer)
    active--
  }
})
server.requestTimeout = 15000
server.listen(Number(port), '127.0.0.1')
