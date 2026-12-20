// The public API of the npm packages (compiler plan 0056, F3): their
// declarations emitted to .api/dts, then API Extractor's report of each,
// etc/<package>.api.md. `npm run api` fails when a report differs from the
// committed one: an API change is committed with its report, so a review
// and the release plan see it; `npm run api -- --local` writes the reports.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const local = process.argv.includes('--local')
const packages = ['core', 'runtime', 'std-ui', 'vite']
rmSync('.api', { recursive: true, force: true })
execFileSync('npx', ['tsc', '-p', 'tsconfig.json', '--declaration', '--emitDeclarationOnly', '--noEmit', 'false', '--outDir', '.api/dts'], { stdio: 'inherit' })
let failed = false
for (const p of packages) {
  try {
    execFileSync('npx', ['api-extractor', 'run', '-c', `packages/${p}/api-extractor.json`, ...(local ? ['--local'] : [])], { stdio: 'inherit' })
  } catch {
    failed = true
  }
}
if (failed) {
  console.error('the API of a package changed: npm run api -- --local, and commit its etc/*.api.md')
  process.exit(1)
}
