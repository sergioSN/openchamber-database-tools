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
  if (dns.length > 253) return
  const parts = dns.split('.')
  if (!parts.every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return
  // Additional proxy endpoints have one extra DNS label.
  if (parts[1] === 'endpoint' && parts[2]?.startsWith('proxy-')) parts.splice(1, 1)
  const [, key, ...labels] = parts
  const zone = labels.join('.')
  if (zone === 'global.rds.amazonaws.com' && key.startsWith('global-'))
    return { kind: 'global', region: 'global' }
  const region =
    zone.match(/^([^.]+)\.rds\.amazonaws\.com$/)?.[1] ??
    zone.match(/^rds\.(cn-[^.]+)\.amazonaws\.com\.cn$/)?.[1] ??
    zone.match(/^(cn-[^.]+)\.rds\.amazonaws\.com\.cn$/)?.[1]
  if (!region || !/^[a-z]{2}(?:-[a-z0-9]+)+-\d+$/.test(region)) return
  return { kind: endpointKind(key), region }
}
