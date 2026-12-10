'use strict'
// Finds Blackmagic ATEM switchers on the local network two ways:
//  1. mDNS / Bonjour  (ATEMs advertise _blackmagic._tcp with class=AtemSwitcher)
//  2. A UDP sweep of each local /24 subnet on port 9910, sending the ATEM
//     protocol "hello" packet. Anything that answers with a valid ATEM
//     handshake is a switcher.
const dgram = require('node:dgram')
const os = require('node:os')
const { EventEmitter } = require('node:events')
const { Bonjour } = require('bonjour-service')

const ATEM_PORT = 9910
// ATEM handshake: flags=0x10 (hello), length=20, session id 0x53AB, payload 0x01
const HELLO = Buffer.from([
  0x10, 0x14, 0x53, 0xab, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3a, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
])

function localSubnets() {
  const out = []
  for (const [ifname, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue
      const parts = a.address.split('.').map(Number)
      out.push({ ifname, address: a.address, prefix: parts.slice(0, 3).join('.') })
    }
  }
  return out
}

class Discovery extends EventEmitter {
  constructor() {
    super()
    /** @type {Map<string, {ip:string,name:string,model?:string,source:Set<string>,lastSeen:number}>} */
    this.devices = new Map()
    this.scanning = false
    this.bonjour = null
    this.browsers = []
  }

  list() {
    return [...this.devices.values()]
      .map((d) => ({ ...d, source: [...d.source] }))
      .sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
  }

  _upsert(ip, info, source) {
    const existing = this.devices.get(ip)
    const dev = existing || { ip, name: `ATEM @ ${ip}`, source: new Set(), lastSeen: 0 }
    if (info.name) dev.name = info.name
    if (info.model) dev.model = info.model
    dev.source.add(source)
    dev.lastSeen = Date.now()
    this.devices.set(ip, dev)
    this.emit('update', this.list())
  }

  addManual(ip, name) {
    this._upsert(ip, { name: name || undefined }, 'manual')
  }

  remove(ip) {
    if (this.devices.delete(ip)) this.emit('update', this.list())
  }

  startMdns() {
    try {
      this.bonjour = new Bonjour()
      for (const type of ['blackmagic', 'switcher_ctrl']) {
        const protocol = type === 'switcher_ctrl' ? 'udp' : 'tcp'
        const b = this.bonjour.find({ type, protocol })
        b.on('up', (svc) => {
          const txt = svc.txt || {}
          const cls = String(txt.class || '')
          if (type === 'blackmagic' && cls && !/atem/i.test(cls)) return // e.g. HyperDeck
          const ip = (svc.addresses || []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)) || svc.referer?.address
          if (!ip) return
          this._upsert(ip, { name: txt.name || svc.name, model: txt.name || undefined }, 'mdns')
        })
        this.browsers.push(b)
      }
      // Re-query periodically; some devices only answer active queries.
      this._mdnsTimer = setInterval(() => this.browsers.forEach((b) => b.update()), 15000)
    } catch (err) {
      console.warn('[discovery] mDNS unavailable:', err.message)
    }
  }

  /** UDP sweep of all local /24 subnets (plus optional extra prefixes like "10.0.5"). */
  async scan(extraPrefixes = [], timeoutMs = 2500) {
    if (this.scanning) {
      // Queue it: run once the current sweep finishes.
      this._queued = [...new Set([...(this._queued || []), ...extraPrefixes])]
      return this.list()
    }
    this.scanning = true
    this.emit('scan', { scanning: true })
    const prefixes = new Set([...localSubnets().map((s) => s.prefix), ...extraPrefixes])
    const own = new Set(localSubnets().map((s) => s.address))
    const sock = dgram.createSocket('udp4')
    sock.on('message', (msg, rinfo) => {
      // A switcher replies with a hello-flagged (0x10) packet of 20 bytes.
      if (msg.length >= 12 && (msg[0] & 0xf8) === 0x10 && !own.has(rinfo.address)) {
        this._upsert(rinfo.address, {}, 'scan')
      }
    })
    sock.on('error', (e) => console.warn('[discovery] scan socket error:', e.message))
    await new Promise((r) => sock.bind(0, r))
    try {
      for (const prefix of prefixes) {
        for (let i = 1; i < 255; i++) {
          sock.send(HELLO, ATEM_PORT, `${prefix}.${i}`, () => {})
          if (i % 32 === 0) await new Promise((r) => setTimeout(r, 15))
        }
      }
      await new Promise((r) => setTimeout(r, timeoutMs))
    } finally {
      sock.close()
      this.scanning = false
      this.emit('scan', { scanning: false })
    }
    if (this._queued) {
      const next = this._queued
      this._queued = null
      return this.scan(next, timeoutMs)
    }
    return this.list()
  }

  stop() {
    clearInterval(this._mdnsTimer)
    this.browsers.forEach((b) => b.stop())
    this.bonjour?.destroy()
  }
}

module.exports = { Discovery, localSubnets }
