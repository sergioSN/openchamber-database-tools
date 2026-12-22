// Classify the SQL destination, never a caller-supplied "reader" flag.
// RDS Multi-AZ and Aurora clusters share the same DNS conventions.
function endpointKind(key) {
  if (key.startsWith('cluster-ro-')) return 'reader'
  if (key.startsWith('cluster-custom-')) return 'custom'
  if (key.startsWith('cluster-')) return 'cluster'
  if (key.startsWith('proxy-')) return 'proxy'
  return 'instance'
}

export function rdsEndpoint({ engine, host }) {
  if (!['mysql', 'mariadb', 'postgresql'].includes(engine) || typeof host !== 'string') return
  const dns = host.trim().toLowerCase().replace(/\.$/, '')
  if (dns.length > 253 || !dns.endsWith('.rds.amazonaws.com')) return
  const parts = dns.split('.')
  if (!parts.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return
  const region = parts.at(-4)
  if (!/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/.test(region)) return
  if (parts.length !== 6 && !(parts.length === 7 && parts[1] === 'endpoint' && parts[2].startsWith('proxy-')))
    return
  return { kind: endpointKind(parts.at(-5)), region }
}
