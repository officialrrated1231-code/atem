'use strict'
const http = require('node:http')
const path = require('node:path')
const net = require('node:net')
const express = require('express')
const { WebSocketServer } = require('ws')
const { Discovery, localSubnets } = require('./discovery')
const { Switchers } = require('./switchers')

const PORT = Number(process.env.PORT) || 3000
const HOST = process.env.HOST || '0.0.0.0'
// Optional comma-separated IPs to always list, e.g. ATEM_HOSTS=192.168.10.240,10.0.0.50
// Web pages hosted elsewhere that may control this bridge (the GitHub Pages
// copy of the UI). Pages served by the bridge itself are always allowed.
// Any other website is refused, so it can't switch your shows from your browser.
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? 'https://officialrrated1231-code.github.io')
    .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)
)
const PRESET = (process.env.ATEM_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean)

const discovery = new Discovery()
const switchers = new Switchers()
PRESET.forEach((ip) => discovery.addManual(ip))

const app = express()
app.use(express.json())
app.use(express.static(path.join(__dirname, '..', 'public')))
app.get('/api/devices', (_req, res) => res.json(discovery.list()))
app.get('/api/subnets', (_req, res) => res.json(localSubnets()))

const server = http.createServer(app)
const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ origin, req }) => {
    if (!origin) return true // non-browser clients
    if (ALLOWED_ORIGINS.has('*') || ALLOWED_ORIGINS.has(origin)) return true
    try {
      if (new URL(origin).host === req.headers.host) return true // served by this bridge
    } catch {}
    console.warn(`[bridge] refused WebSocket from origin ${origin} (add it to ALLOWED_ORIGINS to allow)`)
    return false
  },
})

function broadcast(msg) {
  const data = JSON.stringify(msg)
  for (const c of wss.clients) if (c.readyState === 1) c.send(data)
}
discovery.on('update', (devices) => broadcast({ type: 'devices', devices }))
discovery.on('scan', (s) => broadcast({ type: 'scan', ...s }))
switchers.on('state', (state) => broadcast({ type: 'state', state }))

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'devices', devices: discovery.list() }))
  ws.send(JSON.stringify({ type: 'scan', scanning: discovery.scanning }))
  for (const ip of switchers.conns.keys()) ws.send(JSON.stringify({ type: 'state', state: switchers.get(ip) }))

  ws.on('message', async (raw) => {
    let msg
    try { msg = JSON.parse(raw) } catch { return }
    const reply = (extra) => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'result', id: msg.id, ...extra }))
    try {
      switch (msg.type) {
        case 'scan': {
          const extra = (msg.prefixes || []).filter((p) => /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p))
          discovery.scan(extra)
          return reply({ ok: true })
        }
        case 'add':
          if (!net.isIPv4(msg.ip)) throw new Error('Enter a valid IPv4 address')
          discovery.addManual(msg.ip, msg.name)
          return reply({ ok: true })
        case 'remove':
          await switchers.disconnect(msg.ip)
          discovery.remove(msg.ip)
          return reply({ ok: true })
        case 'connect':
          if (!net.isIPv4(msg.ip)) throw new Error('Enter a valid IPv4 address')
          discovery.addManual(msg.ip)
          await switchers.connect(msg.ip)
          return reply({ ok: true })
        case 'disconnect':
          await switchers.disconnect(msg.ip)
          return reply({ ok: true })
        case 'cmd':
          await switchers.run(msg.ip, msg.action, msg.args)
          return reply({ ok: true })
      }
    } catch (err) {
      reply({ ok: false, error: err.message })
    }
  })
})

discovery.startMdns()
server.listen(PORT, HOST, () => {
  console.log(`ATEM Multi-Switcher running at http://localhost:${PORT}`)
  console.log('Also accepting control from:', [...ALLOWED_ORIGINS].join(', ') || 'none')
  console.log('Local subnets:', localSubnets().map((s) => `${s.prefix}.0/24 (${s.ifname})`).join(', ') || 'none')
  discovery.scan()
})

const stop = async () => {
  discovery.stop()
  await switchers.shutdown()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
