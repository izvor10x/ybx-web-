import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const server = join(root, 'server')
const children = []
let stopping = false

function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) child.kill()
  process.exitCode = code
}

function start(label, cwd, args, env = process.env) {
  const child = spawn(process.execPath, args, { cwd, stdio: 'inherit', windowsHide: true, env })
  children.push(child)
  child.once('error', (error) => {
    console.error(`[${label}] ${error.message}`)
    stop(1)
  })
  child.once('exit', (code) => {
    if (stopping) return
    console.error(`[${label}] Process exited (${code ?? 'signal'}).`)
    stop(code ?? 1)
  })
}

process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
const apiPort = process.env.PORT || '3001'
const sitePort = process.env.SITE_PORT || '5174'
start('API / Discord', server, ['src/index.mjs'])
start('Website', root, ['node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', sitePort, '--strictPort'], { ...process.env, API_PROXY_TARGET: process.env.API_PROXY_TARGET || `http://127.0.0.1:${apiPort}` })
