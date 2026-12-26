import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
mkdirSync('generated', { recursive: true })
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => f.parentPath.slice(4).replace(/^\//, '') + (f.parentPath === 'dist' ? '' : '/') + f.name)
const hash = createHash('sha256')
for (const file of files) hash.update(readFileSync('dist/' + file))
writeFileSync(
  'dist/sw.js',
  'const files=' +
    JSON.stringify(files) +
    ', revision="' +
    hash.digest('hex').slice(0, 16) +
    '";\n' +
    readFileSync('server/sw.js'),
)
await build({
  entryPoints: ['server/gas.js'],
  format: 'iife',
  bundle: true,
  target: 'es2019',
  globalName: 'Futari',
  outfile: 'generated/Code.gs',
  footer: {
    js: 'function setup(){Futari.setup()}\nfunction doPost(e){return Futari.doPost(e)}\nfunction runDaily(){Futari.runDaily()}',
  },
})
await build({
  stdin: { contents: "export {default} from './server/worker.js'", resolveDir: process.cwd() },
  format: 'esm',
  bundle: true,
  target: 'es2022',
  outfile: 'generated/worker.mjs',
})
