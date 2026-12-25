import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
// The optional override permits use of an existing local Playwright installation.
const { chromium } = require(process.env.PARALLAX_PLAYWRIGHT_MODULE || 'playwright')
const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.PARALLAX_SMOKE_PORT || 5197)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid smoke port')
const url = `http://127.0.0.1:${port}/`
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
let output = ''
let exited = false
server.stdout.on('data', chunk => { output += chunk })
server.stderr.on('data', chunk => { output += chunk })
server.on('exit', () => { exited = true })
let browser
try {
  // Require Vite's own readiness message to avoid connecting to an unrelated server.
  for (let i = 0; i < 300 && !output.includes(`127.0.0.1:${port}`) && !exited; i++) await delay(100)
  if (exited || !output.includes(`127.0.0.1:${port}`)) throw new Error(`Vite did not start: ${output.slice(-1000)}`)
  browser = await chromium.launch({ headless: true, ...(process.env.PARALLAX_CHROME_PATH ? { executablePath: process.env.PARALLAX_CHROME_PATH } : {}) })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Agentes').click()
  await button('Projetos e missões').waitFor({ state: 'visible' })
  await button('Ferramentas e auditoria').click()
  await button('Ferramentas e auditoria').waitFor({ state: 'visible' })
  await button('Projetos e missões').click()
  await page.getByRole('button', { name: /^Nova conversa(?:\s|$)/ }).first().click()
  await button('Projetos e missões').waitFor({ state: 'hidden' })
  await button('Inferência').click()
  await page.getByRole('button', { name: /^Nova conversa(?:\s|$)/ }).first().click()
  await button('Inferência').waitFor({ state: 'visible' })
  // Check the same navigation at a narrow viewport without relying on desktop layout.
  await page.setViewportSize({ width: 390, height: 844 })
  await button('Agentes').click()
  await button('Ferramentas e auditoria').click()
  await page.getByRole('heading', { name: 'Ferramentas e auditoria' }).waitFor({ state: 'visible' })
  if (await button('Ferramentas e auditoria').getAttribute('aria-current') !== 'page') throw new Error('Active section is not announced')
  await button('Projetos e missões').click()
  if (await button('Projetos e missões').getAttribute('aria-current') !== 'page') throw new Error('Mission section is not announced')
  if (errors.length) throw new Error(`Browser errors: ${errors.join('; ')}`)
  console.log('Agent navigation smoke: PASS')
} finally {
  await browser?.close()
  server.kill()
}
