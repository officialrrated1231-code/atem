'use strict'
const $ = (s, el = document) => el.querySelector(s)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Port types (atem-connection InternalPortType) that never belong on a PGM/PVW bus.
const HIDDEN_PORTS = new Set([129, 130, 131, 132]) // aux, mask, multiviewer, audio monitor
const STYLES = ['MIX', 'DIP', 'WIPE', 'DVE', 'STING']

const app = {
  devices: [],
  states: {},    // ip -> snapshot from server
  open: [],      // ips with an open tab
  active: null,  // ip of visible tab
  me: {},        // ip -> selected M/E index
  scanning: false,
  dragging: false,
}

// ---------- WebSocket ----------
// The page is either served by the bridge itself (same host) or from a static
// host such as GitHub Pages, in which case it talks to a bridge running on the
// operator's computer, by default localhost:3000.
const STATIC_HOST = /\.github\.io$/i.test(location.hostname) || location.protocol === 'file:'
const DEFAULT_BRIDGE = STATIC_HOST ? 'localhost:3000' : location.host
function bridgeAddr() {
  const q = new URLSearchParams(location.search).get('bridge')
  return (q || localStorage.getItem('atem.bridge') || DEFAULT_BRIDGE).replace(/^(wss?|https?):\/\//, '').replace(/\/.*$/, '')
}
function bridgeUrl() {
  const addr = bridgeAddr()
  const local = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i.test(addr)
  // An https page may only open ws:// to localhost; otherwise it needs wss://.
  const secure = location.protocol === 'https:' && !local
  return `${secure ? 'wss' : 'ws'}://${addr}/ws`
}

let ws, seq = 0, retry = 0, retryTimer
const pending = new Map()
function setBridge(status) {
  app.bridge = status
  const el = $('#bridge-status')
  el.className = 'status ' + (status === 'up' ? 'connected' : status === 'trying' ? 'connecting' : '')
  $('#bridge-text').textContent = status === 'up' ? `Bridge ${bridgeAddr()}` : status === 'trying' ? `Connecting to bridge ${bridgeAddr()}…` : `Bridge ${bridgeAddr()} not reachable`
  $('#bridge-help').hidden = status === 'up'
  if (status === 'down') $('#bridge').open = true
}
function connectWs() {
  clearTimeout(retryTimer)
  if (ws) { ws.onclose = null; ws.close() }
  setBridge('trying')
  try { ws = new WebSocket(bridgeUrl()) } catch (e) { setBridge('down'); toast(e); return }
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.type === 'devices') { app.devices = msg.devices; renderDevices() }
    else if (msg.type === 'scan') { app.scanning = msg.scanning; renderScan() }
    else if (msg.type === 'state') {
      app.states[msg.state.ip] = msg.state
      renderDevices(); renderTabs()
      if (msg.state.ip === app.active) renderPanel()
    } else if (msg.type === 'result') {
      const p = pending.get(msg.id); pending.delete(msg.id)
      if (p) msg.ok ? p.resolve() : p.reject(new Error(msg.error))
    }
  }
  ws.onopen = () => {
    retry = 0
    setBridge('up')
    app.open.forEach((ip) => send({ type: 'connect', ip }).catch(toast))
  }
  ws.onclose = () => {
    setBridge('down')
    app.devices = []; app.states = {}; renderAll()
    retryTimer = setTimeout(connectWs, Math.min(1000 * 2 ** retry++, 10000))
  }
}
function send(msg) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) return reject(new Error('Bridge not connected'))
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ ...msg, id }))
  })
}
const cmd = (action, args = {}) => send({ type: 'cmd', ip: app.active, action, args: { me: app.me[app.active] || 0, ...args } }).catch(toast)

let toastTimer
function toast(err) {
  const el = $('#toast')
  el.textContent = err.message || String(err)
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.hidden = true), 3500)
}

// ---------- Opening / closing switchers ----------
function openSwitcher(ip) {
  ip = ip.trim()
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return toast('Enter a valid IPv4 address')
  if (!app.open.includes(ip)) app.open.push(ip)
  app.active = ip
  localStorage.setItem('atem.open', JSON.stringify(app.open))
  renderAll()
  send({ type: 'connect', ip }).catch(toast)
}
function closeSwitcher(ip) {
  app.open = app.open.filter((x) => x !== ip)
  if (app.active === ip) app.active = app.open[app.open.length - 1] || null
  localStorage.setItem('atem.open', JSON.stringify(app.open))
  send({ type: 'disconnect', ip }).catch(() => {})
  delete app.states[ip]
  renderAll()
}

// ---------- Rendering ----------
const statusOf = (ip) => app.states[ip]?.status || 'idle'
const nameOf = (ip) => {
  const d = app.devices.find((x) => x.ip === ip)
  const s = app.states[ip]
  return (s && s.model) || (d && d.name) || ip
}

function renderScan() {
  $('#scan').disabled = app.scanning
  $('#scan').textContent = app.scanning ? 'Scanning…' : 'Scan'
  $('#scan-status').textContent = app.scanning ? 'Sweeping local subnets on UDP 9910…' : `${app.devices.length} switcher${app.devices.length === 1 ? '' : 's'} found`
}

function renderDevices() {
  const ul = $('#devices')
  ul.innerHTML = app.devices.map((d) => `
    <li class="device ${d.ip === app.active ? 'active' : ''}" data-ip="${esc(d.ip)}" title="Found by ${esc(d.source.join(', '))}">
      <span class="status ${statusOf(d.ip)}"></span>
      <div class="info">
        <div class="name">${esc(app.states[d.ip]?.model || d.name)}</div>
        <div class="ip">${esc(d.ip)}</div>
      </div>
      ${d.source.includes('manual') ? `<button class="x" data-remove="${esc(d.ip)}" title="Forget">✕</button>` : ''}
    </li>`).join('') || '<li class="muted">Nothing found yet.</li>'
  renderScan()
}

function renderTabs() {
  $('#tabs').innerHTML = app.open.map((ip) => `
    <button class="tab ${ip === app.active ? 'active' : ''}" data-tab="${esc(ip)}">
      <span class="status ${statusOf(ip)}"></span>${esc(nameOf(ip))} <span class="muted">${esc(ip)}</span>
      <span class="close" data-close="${esc(ip)}" title="Disconnect">✕</span>
    </button>`).join('')
}

function busInputs(s, me) {
  return s.inputs
    .filter((i) => !HIDDEN_PORTS.has(i.port) && (i.meMask & (1 << me)))
    .sort((a, b) => (a.port !== 0) - (b.port !== 0) || a.id - b.id) // cameras first, then internal sources
}

function renderPanel() {
  const panel = $('#panel')
  const ip = app.active
  if (!ip) {
    panel.innerHTML = $('#empty-tpl').innerHTML
    return
  }
  if (app.dragging) return // don't fight the user's T-bar drag
  const s = app.states[ip] || { status: 'connecting' }
  const head = `
    <div class="sw-head">
      <span class="status ${s.status}"></span>
      <h2>${esc(nameOf(ip))}</h2><span class="ip">${esc(ip)}</span>
      ${s.streaming === 4 ? '<span class="badge live">Streaming</span>' : ''}
      ${s.recording === 1 ? '<span class="badge live">Recording</span>' : ''}
      <span class="spacer"></span>
      ${s.mixEffects && s.mixEffects.length > 1 ? `<div class="me-tabs">${s.mixEffects.map((m) => `<button data-me="${m.index}" class="${(app.me[ip] || 0) === m.index ? 'on' : ''}">M/E ${m.index + 1}</button>`).join('')}</div>` : ''}
      <button data-close="${esc(ip)}">Disconnect</button>
    </div>`
  if (s.status !== 'connected' || !s.mixEffects) {
    const msg = s.status === 'reconnecting' ? 'Connection lost — reconnecting…' : `Connecting to ${esc(ip)}…`
    panel.innerHTML = head + `<div class="conn-wait">${msg}<br><small>Make sure the switcher is powered on and reachable on UDP port 9910.</small></div>`
    return
  }
  const meIdx = Math.min(app.me[ip] || 0, s.mixEffects.length - 1)
  const me = s.mixEffects[meIdx]
  const inputs = busInputs(s, meIdx)
  const srcBtn = (bus, i, on) => `<button class="src ${on ? 'on' : ''}" data-bus="${bus}" data-input="${i.id}" title="${esc(i.long)} (${i.id})">${esc(i.short)}<small>${i.port === 0 ? i.id : ''}</small></button>`
  const rateFocused = document.activeElement?.id === 'mix-rate'

  panel.innerHTML = head + `
    <div class="grid2">
      <div>
        <div class="card">
          <h3>M/E ${meIdx + 1} buses</h3>
          <div class="bus pgm"><span class="label">PROGRAM</span><div class="buttons">${inputs.map((i) => srcBtn('program', i, i.id === me.program)).join('')}</div></div>
          <div class="bus pvw"><span class="label">PREVIEW</span><div class="buttons">${inputs.map((i) => srcBtn('preview', i, i.id === me.preview)).join('')}</div></div>
        </div>

        <div class="card">
          <h3>Keyers</h3>
          <div class="keyers">
            ${me.keyers.map((k) => `<div class="keyer"><span class="name">Key ${k.index + 1}</span><button class="on-air ${k.onAir ? 'on' : ''}" data-usk="${k.index}" data-on="${!k.onAir}">On Air</button></div>`).join('')}
            ${s.dsks.map((d) => `<div class="keyer"><span class="name">DSK ${d.index + 1}</span>
              <button class="toggle ${d.tie ? 'on' : ''}" data-dsktie="${d.index}" data-on="${!d.tie}">Tie</button>
              <button class="on-air ${d.onAir ? 'on' : ''}" data-dsk="${d.index}" data-on="${!d.onAir}">On Air</button>
              <button data-dskauto="${d.index}">Auto</button></div>`).join('')}
            ${!me.keyers.length && !s.dsks.length ? '<span class="muted">No keyers on this model.</span>' : ''}
          </div>
        </div>

        ${s.aux.length ? `<div class="card"><h3>Aux outputs</h3>${s.aux.map((a) => `
          <div class="aux-row"><span>Aux ${a.index + 1}</span>
            <select data-aux="${a.index}">${s.inputs.filter((i) => i.port !== 129).map((i) => `<option value="${i.id}" ${i.id === a.source ? 'selected' : ''}>${esc(i.long)}</option>`).join('')}</select>
          </div>`).join('')}</div>` : ''}

        ${s.macros.length ? `<div class="card"><h3>Macros</h3><div class="macros">
          ${s.macros.map((m) => `<button data-macro="${m.index}" class="${s.macroRunning === m.index ? 'running' : ''}" title="${esc(m.name)}">${esc(m.name)}</button>`).join('')}
          ${s.macroRunning !== null ? '<button data-macrostop>■ Stop</button>' : ''}
        </div></div>` : ''}
      </div>

      <div class="card trans">
        <h3>Transition</h3>
        <div class="styles">${STYLES.map((n, i) => `<button data-style="${i}" class="${me.style === i ? 'on' : ''}">${n}</button>`).join('')}</div>
        <button class="toggle ${me.previewTrans ? 'on' : ''}" data-prevtrans="${!me.previewTrans}">Preview transition</button>
        <div class="big">
          <button class="cut" data-act="cut">CUT</button>
          <button class="auto ${me.inTransition ? 'running' : ''}" data-act="auto">AUTO</button>
        </div>
        <div class="tbar"><span class="muted">T-bar</span><input id="tbar" type="range" min="0" max="10000" value="${me.inTransition ? me.position : 0}" /></div>
        ${me.mixRate !== undefined ? `<label class="rate">Mix rate (frames) <input id="mix-rate" type="number" min="1" max="250" value="${me.mixRate}" /></label>` : ''}
        ${me.ftb ? `<button class="ftb ${me.ftb.black || me.ftb.inTransition ? 'on' : ''}" data-act="ftb">FADE TO BLACK</button>` : ''}
      </div>
    </div>`
  if (rateFocused) { const r = $('#mix-rate'); r?.focus() }
}

function renderAll() { renderDevices(); renderTabs(); renderPanel() }

// ---------- Events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button, .device, [data-close]')
  if (!t) return
  const d = t.dataset
  if (d.remove) { e.stopPropagation(); return send({ type: 'remove', ip: d.remove }).then(() => closeSwitcher(d.remove)).catch(toast) }
  if (d.close) { e.stopPropagation(); return closeSwitcher(d.close) }
  if (t.classList.contains('device')) return openSwitcher(d.ip)
  if (d.tab) { app.active = d.tab; return renderAll() }
  if (d.me !== undefined) { app.me[app.active] = Number(d.me); return renderPanel() }
  if (d.bus) return cmd(d.bus, { input: Number(d.input) })
  if (d.act) return cmd(d.act)
  if (d.style !== undefined) return cmd('style', { style: Number(d.style) })
  if (d.prevtrans) return cmd('previewTrans', { on: d.prevtrans === 'true' })
  if (d.usk !== undefined) return cmd('uskOnAir', { keyer: Number(d.usk), on: d.on === 'true' })
  if (d.dsk !== undefined) return cmd('dskOnAir', { key: Number(d.dsk), on: d.on === 'true' })
  if (d.dsktie !== undefined) return cmd('dskTie', { key: Number(d.dsktie), on: d.on === 'true' })
  if (d.dskauto !== undefined) return cmd('dskAuto', { key: Number(d.dskauto) })
  if (d.macro !== undefined) return cmd('macroRun', { index: Number(d.macro) })
  if (d.macrostop !== undefined) return cmd('macroStop')
})

document.addEventListener('change', (e) => {
  if (e.target.dataset.aux !== undefined) cmd('aux', { bus: Number(e.target.dataset.aux), source: Number(e.target.value) })
  if (e.target.id === 'mix-rate') cmd('mixRate', { rate: Math.max(1, Math.min(250, Number(e.target.value) || 1)) })
})

// T-bar: stream positions while dragging, finish at the end.
let tbarRaf
document.addEventListener('input', (e) => {
  if (e.target.id !== 'tbar') return
  app.dragging = true
  cancelAnimationFrame(tbarRaf)
  tbarRaf = requestAnimationFrame(() => cmd('tbar', { position: Number(e.target.value) }))
})
document.addEventListener('pointerup', () => {
  if (!app.dragging) return
  app.dragging = false
  setTimeout(renderPanel, 60)
})

$('#bridge-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const v = $('#bridge-addr').value.trim()
  if (v && v !== DEFAULT_BRIDGE) localStorage.setItem('atem.bridge', v)
  else localStorage.removeItem('atem.bridge')
  retry = 0
  connectWs()
})
$('#bridge-addr').value = bridgeAddr()
$('#bridge-addr').placeholder = DEFAULT_BRIDGE

$('#jump').addEventListener('submit', (e) => { e.preventDefault(); openSwitcher($('#jump-ip').value); $('#jump-ip').select() })
$('#scan').addEventListener('click', () => send({ type: 'scan' }).catch(toast))
$('#scan-extra').addEventListener('submit', (e) => {
  e.preventDefault()
  const p = $('#extra-prefix').value.trim().replace(/\.(0|\*)?$/, '')
  if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p)) return toast('Enter the first three octets, e.g. 10.0.5')
  send({ type: 'scan', prefixes: [p] }).catch(toast)
})

// Keyboard: 1-0 preview, Shift+1-0 program, Space cut, Enter auto, [ ] cycle tabs.
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === '[' || e.key === ']') {
    if (!app.open.length) return
    const i = app.open.indexOf(app.active) + (e.key === ']' ? 1 : -1)
    app.active = app.open[(i + app.open.length) % app.open.length]
    return renderAll()
  }
  const s = app.states[app.active]
  if (!s || s.status !== 'connected') return
  const m = /^Digit(\d)$/.exec(e.code)
  if (m) {
    const n = m[1] === '0' ? 10 : Number(m[1])
    const input = busInputs(s, app.me[app.active] || 0).filter((i) => i.port === 0)[n - 1]
    if (input) cmd(e.shiftKey ? 'program' : 'preview', { input: input.id })
    e.preventDefault()
  } else if (e.code === 'Space') { cmd('cut'); e.preventDefault() }
  else if (e.code === 'Enter') { cmd('auto'); e.preventDefault() }
})

// Keep the empty-state markup for when every tab is closed.
const tpl = document.createElement('template')
tpl.id = 'empty-tpl'
tpl.innerHTML = $('#panel').innerHTML
document.body.appendChild(tpl)

// Restore tabs from last visit.
try { app.open = JSON.parse(localStorage.getItem('atem.open') || '[]').filter((x) => typeof x === 'string') } catch {}
app.active = app.open[0] || null
renderAll()
connectWs()
