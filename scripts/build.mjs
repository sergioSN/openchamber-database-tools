import { readFile, writeFile, readdir } from 'node:fs/promises'
import { build } from 'esbuild'

const base = { bundle: true, minify: true, charset: 'utf8', legalComments: 'none', metafile: true }
const browser = await build({
  ...base,
  entryPoints: { main: 'src/panel/main.mjs', query: 'src/panel/block.mjs' },
  outdir: 'panel',
  target: 'es2022',
  platform: 'browser',
  format: 'iife',
  supported: { 'template-literal': false },
})
const service = await build({
  ...base,
  entryPoints: ['src/service/main.mjs'],
  outfile: 'service/main.js',
  target: 'node22',
  platform: 'node',
  charset: 'ascii',
  supported: { 'template-literal': false },
  format: 'esm',
  external: ['pg-native'],
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
})
const packages = new Set()
for (const result of [browser, service]) {
  for (const output of Object.values(result.metafile.outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
      if (!bytesInOutput) continue
      const dir = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
      if (dir) packages.add(dir)
    }
  }
}
const notices = []
for (const dir of [...packages].sort()) {
  const pkg = JSON.parse(await readFile(dir + '/package.json', 'utf8'))
  const files = (await readdir(dir)).filter((n) => /^(licen[cs]e|copying|notice)([-.].*)?$/i.test(n)).sort()
  const texts = await Promise.all(files.map((n) => readFile(dir + '/' + n, 'utf8')))
  if (!files.length) {
    const readme = await readFile(dir + '/README.md', 'utf8')
    const license = readme.slice(readme.indexOf('Copyright (c)'))
    if (!license?.includes('Permission is hereby granted')) throw Error('Missing license for ' + pkg.name)
    texts.push(license)
  }
  notices.push(
    `--- ${pkg.name} ${pkg.version} (${pkg.license}) ---\n\n${texts
      .join('\n\n')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+$/gm, '')
      .trim()}`,
  )
}
await writeFile(
  'NOTICE',
  'Third-party software included in Database Tools\n\n' + [...new Set(notices)].sort().join('\n\n') + '\n',
)
