import Redis from 'ioredis'
import { allowEdit, grid, requireThat } from './policy.mjs'

async function stringGrid(db, key, column) {
  // Fetch at most four UTF-8 bytes per displayed character plus one.
  const bytes = await db.getrangeBuffer(key, 0, 65536)
  if (!bytes.length && !(await db.exists(key))) return grid([column], [[null]])
  const text = bytes.toString()
  return grid([column], [[Buffer.from(text).equals(bytes) ? text : bytes]])
}
const valid = (s) => typeof s === 'string' && s.length <= 16384 && !s.includes('\0')
export async function redis(p, password, r, signal) {
  const db = new Redis({
    host: p.host,
    port: p.port,
    username: p.user || undefined,
    password: password || undefined,
    db: 0,
    tls: p.tls ? { rejectUnauthorized: true, servername: p.host } : undefined,
    lazyConnect: true,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    retryStrategy: () => null,
    connectTimeout: 5000,
    commandTimeout: 7000,
    maxRetriesPerRequest: 0,
  })
  db.on('error', () => {})
  signal.addEventListener('abort', () => db.disconnect(), { once: true })
  try {
    await db.connect()
    // A failed implicit SELECT is non-fatal in ioredis. Never fall back to DB 0.
    if (Number(p.database)) requireThat((await db.select(Number(p.database))) === 'OK', 'connect')
    if (r.op === 'test') {
      requireThat((await db.ping()) === 'PONG', 'connect')
      return { ok: true }
    }
    if (r.op === 'query') {
      const [cmd, ...args] = r.query
      if (cmd === 'GET') return await stringGrid(db, args[0], cmd)
      return grid([cmd], [[await db.call(cmd, ...args)]])
    }
    const cursor = r.cursor ?? '0'
    requireThat(typeof cursor === 'string' && /^\d{1,20}$/.test(cursor))
    if (r.op === 'keys') {
      const pattern = r.pattern || '*'
      requireThat(valid(pattern) && pattern.length <= 256)
      const [next, keys] = await db.scanBuffer(cursor, 'MATCH', pattern, 'COUNT', 60)
      const rows = []
      for (const bytes of keys) {
        const key = bytes.toString()
        if (valid(key) && Buffer.from(key).equals(bytes)) rows.push([key])
      }
      const result = grid(['Key'], rows)
      return { ...result, clipped: result.clipped || rows.length !== keys.length, cursor: next.toString() }
    }
    requireThat(valid(r.key))
    const key = r.key
    if (r.op === 'edit') {
      allowEdit(p, r)
      requireThat(valid(r.old) && valid(r.value))
      await db.watch(key)
      const original = await db.getrangeBuffer(key, 0, 65536)
      requireThat(original?.equals(Buffer.from(r.old)) && (await db.exists(key)), 'stale')
      const updated = await db.multi().set(key, r.value, 'XX', 'KEEPTTL').exec()
      requireThat(updated?.[0]?.[1] === 'OK', 'stale')
      return { ok: true }
    }
    requireThat(r.op === 'value')
    const type = await db.type(key)
    if (type === 'string') return { ...(await stringGrid(db, key, 'Value')), type }
    if (type === 'list') {
      const start = Number(cursor)
      requireThat(Number.isSafeInteger(start))
      const rows = await db.lrange(key, start, start + 100)
      return {
        ...grid(
          ['Index', 'Value'],
          rows.map((v, i) => [i + start, v]),
        ),
        type,
        cursor: rows.length > 100 ? String(start + 100) : '0',
      }
    }
    requireThat(['hash', 'zset', 'set'].includes(type), 'unsupported')
    const [next, values] = await db[{ hash: 'hscan', set: 'sscan', zset: 'zscan' }[type]](
      key,
      cursor,
      'COUNT',
      45,
    )
    const rows =
      type === 'set'
        ? values.map((v) => [v])
        : values.reduce((a, x, i) => {
            if (i % 2 === 0) a.push([x, values[i + 1]])
            return a
          }, [])
    return {
      ...grid(type === 'set' ? ['Member'] : type === 'hash' ? ['Field', 'Value'] : ['Member', 'Score'], rows),
      type,
      cursor: next,
    }
  } finally {
    db.disconnect()
  }
}
