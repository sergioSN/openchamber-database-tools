// Only authenticated ciphertext is persisted. Keys and passphrases never leave the frame.
const utf8 = new TextEncoder()
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const decode = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0))
const random = (n) => crypto.getRandomValues(new Uint8Array(n))
async function derive(master, salt) {
  if (!crypto.subtle || master.length < 12) throw Error('master')
  const material = await crypto.subtle.importKey('raw', utf8.encode(master), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: decode(salt), hash: 'SHA-256', iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function seal(key, id, password) {
  const iv = random(12)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(id) },
    key,
    utf8.encode(password),
  )
  return { iv: encode(iv), data: encode(data) }
}
export async function reveal(key, id, blob) {
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(blob.iv), additionalData: utf8.encode(id) },
    key,
    decode(blob.data),
  )
  return new TextDecoder().decode(data)
}
export async function createVault(master) {
  const salt = encode(random(16)),
    key = await derive(master, salt)
  return { key, header: { version: 1, salt, check: await seal(key, 'vault-v1', 'ready') } }
}
export async function unlock(header, master) {
  if (header.version !== 1) throw Error('version')
  const key = await derive(master, header.salt)
  if ((await reveal(key, 'vault-v1', header.check)) !== 'ready') throw Error('unlock')
  return key
}
