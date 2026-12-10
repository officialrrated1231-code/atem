'use strict'
// Manages live connections to any number of ATEM switchers (one per IP) and
// turns their state into a compact snapshot for the browser.
const { EventEmitter } = require('node:events')
const { Atem, Enums } = require('atem-connection')

const MODEL_NAMES = Object.fromEntries(
  Object.entries(Enums.Model).filter(([, v]) => typeof v === 'number').map(([k, v]) => [v, k])
)

function snapshot(atem, ip, status) {
  const s = atem.state
  if (!s) return { ip, status }
  const meCount = s.info.capabilities?.mixEffects ?? s.video.mixEffects.length
  const inputs = Object.values(s.inputs)
    .filter(Boolean)
    .map((i) => ({
      id: i.inputId,
      short: i.shortName,
      long: i.longName,
      port: i.internalPortType,
      meMask: i.meAvailability,
    }))
  const mixEffects = []
  for (let me = 0; me < meCount; me++) {
    const m = s.video.mixEffects[me]
    if (!m) continue
    mixEffects.push({
      index: me,
      program: m.programInput,
      preview: m.previewInput,
      inTransition: m.transitionPosition?.inTransition ?? false,
      position: m.transitionPosition?.handlePosition ?? 0,
      style: m.transitionProperties?.nextStyle ?? 0,
      previewTrans: m.transitionPreview,
      mixRate: m.transitionSettings?.mix?.rate,
      ftb: m.fadeToBlack
        ? { black: m.fadeToBlack.isFullyBlack, inTransition: m.fadeToBlack.inTransition, rate: m.fadeToBlack.rate }
        : null,
      keyers: (m.upstreamKeyers || []).filter(Boolean).map((k) => ({ index: k.upstreamKeyerId, onAir: k.onAir })),
    })
  }
  const dsks = (s.video.downstreamKeyers || []).map((d, i) =>
    d ? { index: i, onAir: d.onAir, inTransition: d.inTransition, tie: d.properties?.tie ?? false } : null
  ).filter(Boolean)
  const macros = (s.macro?.macroProperties || [])
    .map((m, i) => (m && m.isUsed ? { index: i, name: m.name || `Macro ${i + 1}` } : null))
    .filter(Boolean)
  return {
    ip,
    status,
    model: s.info.productIdentifier || MODEL_NAMES[s.info.model] || 'ATEM',
    inputs,
    mixEffects,
    dsks,
    aux: (s.video.auxilliaries || []).map((src, i) => (src === undefined ? null : { index: i, source: src })).filter(Boolean),
    macros,
    macroRunning: s.macro?.macroPlayer?.isRunning ? s.macro.macroPlayer.macroIndex : null,
    recording: s.recording?.status?.state ?? null,
    streaming: s.streaming?.status?.state ?? null,
  }
}

// Every action the browser may call, mapped to a single atem-connection call.
const ACTIONS = {
  program: (a, { input, me = 0 }) => a.changeProgramInput(input, me),
  preview: (a, { input, me = 0 }) => a.changePreviewInput(input, me),
  cut: (a, { me = 0 }) => a.cut(me),
  auto: (a, { me = 0 }) => a.autoTransition(me),
  ftb: (a, { me = 0 }) => a.fadeToBlack(me),
  tbar: (a, { position, me = 0 }) => a.setTransitionPosition(Math.round(position), me),
  style: (a, { style, me = 0 }) => a.setTransitionStyle({ nextStyle: style }, me),
  mixRate: (a, { rate, me = 0 }) => a.setMixTransitionSettings({ rate }, me),
  previewTrans: (a, { on, me = 0 }) => a.previewTransition(on, me),
  uskOnAir: (a, { on, me = 0, keyer = 0 }) => a.setUpstreamKeyerOnAir(on, me, keyer),
  dskOnAir: (a, { on, key = 0 }) => a.setDownstreamKeyOnAir(on, key),
  dskAuto: (a, { key = 0 }) => a.autoDownstreamKey(key),
  dskTie: (a, { on, key = 0 }) => a.setDownstreamKeyTie(on, key),
  aux: (a, { source, bus = 0 }) => a.setAuxSource(source, bus),
  macroRun: (a, { index }) => a.macroRun(index),
  macroStop: (a) => a.macroStop(),
}

class Switchers extends EventEmitter {
  constructor() {
    super()
    /** @type {Map<string, {atem: Atem, status: string, timer?: NodeJS.Timeout}>} */
    this.conns = new Map()
  }

  get(ip) {
    const c = this.conns.get(ip)
    return c ? snapshot(c.atem, ip, c.status) : { ip, status: 'idle' }
  }

  async connect(ip) {
    if (this.conns.has(ip)) {
      this.emit('state', this.get(ip))
      return
    }
    const atem = new Atem({ disableMultithreaded: true })
    const entry = { atem, status: 'connecting' }
    this.conns.set(ip, entry)
    const push = () => {
      // Coalesce bursts of state changes into one push per ~30ms.
      if (entry.timer) return
      entry.timer = setTimeout(() => {
        entry.timer = undefined
        this.emit('state', this.get(ip))
      }, 30)
    }
    atem.on('connected', () => { entry.status = 'connected'; push() })
    atem.on('disconnected', () => { entry.status = 'reconnecting'; push() })
    atem.on('stateChanged', push)
    atem.on('error', (e) => console.warn(`[atem ${ip}]`, e))
    push()
    await atem.connect(ip)
  }

  async disconnect(ip) {
    const c = this.conns.get(ip)
    if (!c) return
    this.conns.delete(ip)
    clearTimeout(c.timer)
    try { await c.atem.disconnect(); await c.atem.destroy() } catch {}
    this.emit('state', { ip, status: 'idle' })
  }

  async run(ip, action, args = {}) {
    const c = this.conns.get(ip)
    if (!c || c.status !== 'connected') throw new Error(`Not connected to ${ip}`)
    const fn = ACTIONS[action]
    if (!fn) throw new Error(`Unknown action: ${action}`)
    await fn(c.atem, args)
  }

  async shutdown() {
    await Promise.all([...this.conns.keys()].map((ip) => this.disconnect(ip)))
  }
}

module.exports = { Switchers, ACTIONS }
