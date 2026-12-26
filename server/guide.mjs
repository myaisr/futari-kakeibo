// Build a self-contained, offline installer for the account owner.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { strToU8, zipSync } from 'fflate'
const read = (path) => readFileSync(path, 'utf8')
const notices = ['react', 'react-dom', 'scheduler', 'lucide-react', 'idb-keyval', 'jose', 'fflate']
  .map((pkg) => {
    const dir = 'node_modules/' + pkg + '/'
    return pkg + '\n' + read(dir + readdirSync(dir).find((x) => /^licen[cs]e/i.test(x)))
  })
  .join('\n\n')
writeFileSync('public/NOTICE.txt', notices)
execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', 'generated/web'], {
  env: {
    ...process.env,
    VITE_APP_URL: 'https://app.example.invalid/',
    VITE_WORKER_URL: 'https://api.example.invalid',
  },
})
const dir = 'generated/web/'
const files = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map(
    (f) =>
      f.parentPath
        .replace(/\\/g, '/')
        .replace(/\/$/, '')
        .slice('generated/web'.length)
        .replace(/^\//, '') +
      (f.parentPath.endsWith('assets') ? '/' : '') +
      f.name,
  )
const template = Object.fromEntries(files.map((f) => [f, readFileSync(dir + f).toString('base64')]))
const assets = {
  template,
  sw: read('server/sw.js'),
  gas: read('generated/Code.gs'),
  worker: read('generated/worker.mjs') + '\n/*\n' + read('node_modules/jose/LICENSE.md') + '\n*/',
}
const html = read('server/setup.html')
  .replace('/*ASSETS*/', () => JSON.stringify(assets).replace(/</g, '\\u003c'))
  .replace('/*FFLATE*/', () => read('node_modules/fflate/umd/index.js'))
writeFileSync('generated/setup.html', html)
writeFileSync(
  'generated/initial-setup.zip',
  zipSync({
    'setup.html': strToU8(html),
    'Code.gs': strToU8(assets.gas),
    'worker.mjs': strToU8(assets.worker),
    'NOTICE.txt': strToU8(notices),
    'SETUP.md': readFileSync('SETUP.md'),
  }),
)
