import { mkdir, readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync } from 'fflate'

const files = [
  'package.json',
  'LICENSE',
  'NOTICE',
  'panel/icon.svg',
  'panel/index.html',
  'panel/style.css',
  'panel/main.js',
  'panel/query.html',
  'panel/query.js',
  'service/main.js',
]
const entries = {}
await mkdir('dist/extension/service', { recursive: true })
await mkdir('dist/extension/panel', { recursive: true })
for (const name of files) {
  entries[name] = await readFile(name)
  await writeFile('dist/extension/' + name, entries[name])
}
const { openchamber } = JSON.parse(entries['package.json'].toString())
const { panel, blocks, service, capabilities } = openchamber.contributes
for (const path of [openchamber.icon, panel.entry, blocks[0].entry, service.entry])
  assert.ok(entries[path]?.length)
assert.equal(blocks[0].answers, true)
assert.deepEqual(service.permissions, {})
assert.deepEqual(capabilities, [])
// Limit the network grant to Google's sign-in and BigQuery integration.
assert.deepEqual(openchamber.contributes.integration?.oauth, {
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?access_type=online&prompt=select_account',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  apiOrigin: 'https://bigquery.googleapis.com',
  scopes: ['https://www.googleapis.com/auth/cloud-platform.read-only'],
})
execFileSync(process.execPath, ['scripts/check.mjs', 'dist/extension'], { stdio: 'inherit' })
const zipName = 'openchamber-database-tools.zip'
const zip = zipSync(entries, { level: 9, mtime: new Date(2026, 0, 1) })
const extracted = unzipSync(zip)
assert.deepEqual(Object.keys(extracted), files)
for (const name of files) assert.ok(entries[name].equals(extracted[name]))
await writeFile('dist/' + zipName, zip)
const hash = createHash('sha256').update(zip).digest('hex')
await writeFile('dist/SHA256SUMS', hash + '  ' + zipName + '\n')
console.log('dist/' + zipName, hash)
