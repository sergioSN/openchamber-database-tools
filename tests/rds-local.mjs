// Loaded only by the fixture service in tests/live.mjs. Never query external
// DNS for a synthetic database. Keep TLS hostname verification intact.
import dns from 'node:dns'
import assert from 'node:assert/strict'

const lookup = dns.lookup
dns.lookup = (name, ...args) => {
  if (name.endsWith('.rds.amazonaws.com') || name.endsWith('.amazonaws.com.cn'))
    return lookup('127.0.0.1', ...args)
  assert.ok(['localhost', '127.0.0.1', '::1'].includes(name))
  return lookup(name, ...args)
}
