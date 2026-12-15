// Start the built app in opt-in mock device mode (no adb / phone needed).
//   npm run build:main && npm run build:preload && npm run build:renderer
//   npm run start:mock
// Equivalent to setting AYA_MOCK_DEVICE=1 yourself before `npm start`.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const electron = require('electron')

const child = spawn(electron, ['./dist/main/index.js', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, AYA_MOCK_DEVICE: '1' },
})
child.on('exit', (code) => process.exit(code ?? 0))
