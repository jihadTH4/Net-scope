import { useCallback, useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'motion/react'
import { Activity, AlertCircle, ArrowDownToLine, ArrowLeft, ArrowUpFromLine, Bell, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Command, Compass, Globe2, Gauge, LayoutDashboard, LoaderCircle, LockKeyhole, Map, Moon, MoreHorizontal, Network, PanelLeftClose, PanelLeftOpen, Search, Settings, ShieldCheck, Signal, Smartphone, Sun, X } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useAppStore } from './store'
import { isDesktop, type Device, type NetworkSnapshot, type Page } from './types'
import { averageJitter, isNeighborReachable, speedMbps } from './utils'
import i18n from './i18n'

const nav: { id: Page; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', icon: LayoutDashboard }, { id: 'devices', icon: Network }, { id: 'map', icon: Map }, { id: 'access', icon: ShieldCheck },
  { id: 'speed', icon: Gauge }, { id: 'tools', icon: Compass }, { id: 'activity', icon: Activity }, { id: 'notifications', icon: Bell }, { id: 'settings', icon: Settings },
]
const tKey: Record<Page, string> = { dashboard: 'dashboard', devices: 'devices', map: 'networkMap', access: 'accessControl', speed: 'speedTest', tools: 'tools', activity: 'activity', notifications: 'notifications', settings: 'settings' }
type SpeedResult = { date: string; download: number; upload: number; latency: number; jitter?: number; probe_failures?: number; public_ip?: string | null; server?: string }
const getHistory = (): SpeedResult[] => { try { return JSON.parse(localStorage.getItem('netscope-speed-history') || '[]') as SpeedResult[] } catch { return [] } }

export function App() {
  const { t } = useTranslation()
  const page = useAppStore((s) => s.page), setPage = useAppStore((s) => s.setPage)
  const snapshot = useAppStore((s) => s.snapshot), setSnapshot = useAppStore((s) => s.setSnapshot)
  const scanBusy = useAppStore((s) => s.scanBusy), setScanBusy = useAppStore((s) => s.setScanBusy)
  const error = useAppStore((s) => s.error), setError = useAppStore((s) => s.setError)
  const [collapsed, setCollapsed] = useState(false)
  const [theme, setTheme] = useState(localStorage.getItem('netscope-theme') || 'system')
  const [language, setLanguage] = useState(i18n.language)
  const [query, setQuery] = useState('')
  const [history, setHistory] = useState(getHistory)
  const [speedBusy, setSpeedBusy] = useState(false)
  const [speedProgress, setSpeedProgress] = useState(0)
  const [speedAbort, setSpeedAbort] = useState<AbortController | null>(null)
  const [speedError, setSpeedError] = useState<string | null>(null)
  const [publicIp, setPublicIp] = useState<string | null>(null)
  const [pingTarget, setPingTarget] = useState('1.1.1.1')
  const [pingResult, setPingResult] = useState<string | null>(null)
  const [pingBusy, setPingBusy] = useState(false)
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null)
  const dir = language === 'ar' ? 'rtl' : 'ltr'

  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => { document.documentElement.dataset.theme = (theme === 'dark' || (theme === 'system' && preference.matches)) ? 'dark' : 'light' }
    applyTheme()
    preference.addEventListener('change', applyTheme)
    document.documentElement.lang = language
    document.documentElement.dir = dir
    return () => preference.removeEventListener('change', applyTheme)
  }, [theme, language, dir])
  const scan = useCallback(async (active = false) => {
    if (!isDesktop()) { setError('Native Windows network data is available in the desktop build.'); return }
    setScanBusy(true); setError(null)
    try { const fresh = await invoke<NetworkSnapshot>(active ? 'scan_local_network' : 'get_network_snapshot'); setSnapshot(fresh) }
    catch (err) { setError(String(err)) }
    finally { setScanBusy(false) }
  }, [setError, setScanBusy, setSnapshot])

  useEffect(() => { void scan() }, [scan]) // Refresh on launch. A browser preview reports that native data is unavailable.

  const runSpeedTest = async () => {
    const controller = new AbortController(); setSpeedAbort(controller); setSpeedBusy(true); setSpeedProgress(3); setSpeedError(null); setPublicIp(null)
    try {
      const started = performance.now()
      let ip: string | null = null
      try { const traceResponse = await fetch('https://speed.cloudflare.com/cdn-cgi/trace', { signal: controller.signal, cache: 'no-store' }); const trace = await traceResponse.text(); ip = trace.match(/^ip=(.+)$/m)?.[1] || null } catch (e) { if ((e as Error).name === 'AbortError') throw e }
      setPublicIp(ip)
      const pingTimes: number[] = []; let latencyLoss = 0
      for (let n = 0; n < 5; n++) { const at = performance.now(); try { const response = await fetch(`https://speed.cloudflare.com/__down?bytes=0&ts=${Date.now()}-${n}`, { signal: controller.signal, cache: 'no-store' }); if (!response.ok) throw new Error(`HTTP ${response.status}`); pingTimes.push(performance.now() - at) } catch (e) { if ((e as Error).name === 'AbortError') throw e; latencyLoss++ } }
      if (!pingTimes.length) throw new Error('Cloudflare latency requests failed.')
      const latency = pingTimes.reduce((a, b) => a + b, 0) / pingTimes.length
      setSpeedProgress(28)
      const downloadBytes = 10_000_000, downStart = performance.now()
      const down = await fetch(`https://speed.cloudflare.com/__down?bytes=${downloadBytes}&ts=${Date.now()}`, { signal: controller.signal, cache: 'no-store' })
      await down.arrayBuffer()
      if (!down.ok) throw new Error(`Download test failed with HTTP ${down.status}.`)
      const download = speedMbps(downloadBytes, performance.now() - downStart)
      setSpeedProgress(62)
      const uploadBytes = 5_000_000, uploadBuffer = new Uint8Array(5_000_000)
      for (let offset = 0; offset < uploadBuffer.length; offset += 65_536) crypto.getRandomValues(uploadBuffer.subarray(offset, Math.min(offset + 65_536, uploadBuffer.length)))
      const payload = new Blob([uploadBuffer])
      const upStart = performance.now()
      const uploadResponse = await fetch(`https://speed.cloudflare.com/__up?ts=${Date.now()}`, { method: 'POST', body: payload, signal: controller.signal, cache: 'no-store' })
      if (!uploadResponse.ok) throw new Error(`Upload test failed with HTTP ${uploadResponse.status}.`)
      const upload = speedMbps(uploadBytes, performance.now() - upStart)
      const result: SpeedResult = { date: new Date().toISOString(), download: Math.round(download * 10) / 10, upload: Math.round(upload * 10) / 10, latency: Math.round(latency), jitter: Math.round(averageJitter(pingTimes)), probe_failures: Math.round((latencyLoss / 5) * 100), public_ip: ip, server: 'Cloudflare nearest edge' }
      if (isDesktop()) await invoke('save_speed_test', { record: { ...result, jitter: result.jitter || 0, probe_failures: result.probe_failures || 0, public_ip: result.public_ip || null, server: result.server } })
      const updated = [result, ...history].slice(0, 24); setHistory(updated); if (!isDesktop()) localStorage.setItem('netscope-speed-history', JSON.stringify(updated)); setSpeedProgress(100)
      if (!isDesktop()) useAppStore.getState().addActivity(`Internet speed test completed · ${result.download} / ${result.upload} Mbps · ${Math.round(performance.now() - started) / 1000}s`)
    } catch (e) { if ((e as Error).name !== 'AbortError') setSpeedError(String(e)) }
    finally { setSpeedBusy(false); setSpeedAbort(null) }
  }

  const runPing = async () => {
    const target = pingTarget.trim()
    if (!target || !/^[\w.:-]+$/.test(target)) { setPingResult('Enter a valid host name or IP address.'); return }
    setPingBusy(true); setPingResult(null)
    try { if (!isDesktop()) throw new Error('Ping requires the NetScope desktop app.'); const result = await invoke<string>('ping_host', { target }); setPingResult(result); useAppStore.getState().addActivity(`Ping · ${target}`) }
    catch (e) { setPingResult(String(e)) }
    finally { setPingBusy(false) }
  }

  const saveDevice = async (changes: { customName: string | null; trusted: boolean; notes: string | null; category: string | null }) => {
    if (!selectedDevice) return
    try {
      if (!isDesktop()) throw new Error('Device editing is available in the NetScope desktop app.')
      await invoke('rename_device', { ip: selectedDevice.ip, ...changes })
      setSelectedDevice({ ...selectedDevice, custom_name: changes.customName, trusted: changes.trusted, notes: changes.notes, category: changes.category })
      await scan()
    } catch (e) { setError(String(e)) }
  }

  const savePreference = async (key: string, value: string) => { localStorage.setItem(`netscope-${key}`, value); if (isDesktop()) { try { await invoke('save_preference', { key, value }) } catch (e) { setError(String(e)) } } }
  const changeTheme = (next: string) => { setTheme(next); void savePreference('theme', next) }
  const changeLanguage = async (next: string) => { setLanguage(next); await savePreference('language', next); await i18n.changeLanguage(next) }
  useEffect(() => {
    if (!isDesktop()) return
    void invoke<Record<string, string>>('get_preferences').then(async (preferences) => {
      const savedTheme = preferences.theme; const savedLanguage = preferences.language
      if (savedTheme && !localStorage.getItem('netscope-theme')) setTheme(savedTheme)
      if (savedLanguage && !localStorage.getItem('netscope-language')) { setLanguage(savedLanguage); await i18n.changeLanguage(savedLanguage) }
    }).catch((e) => setError(String(e)))
    void invoke<SpeedResult[]>('get_speed_history').then((records) => setHistory(records)).catch((e) => setError(String(e)))
  }, [setError])
  const filteredDevices = useMemo(() => (snapshot?.devices || []).filter((d) => `${d.ip} ${d.mac} ${d.hostname || ''} ${d.custom_name || ''}`.toLowerCase().includes(query.toLowerCase())), [snapshot, query])

  return <div className="app-frame" dir={dir}>
    <a href="#main" className="skip-link">{t('skipToContent')}</a>
    <aside className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <div className="brand"><div className="brand-mark"><img src="/netscope-mark.svg" alt=""/></div>{!collapsed && <div><strong>NetScope</strong><span>{t('tagline')}</span></div>}</div>
      <div className="workspace-label">{!collapsed && <>{t('overview')} <span>{t('local').toUpperCase()}</span></>}</div>
      <nav aria-label={t('overview')}>{nav.map(({ id, icon: Icon }) => <button key={id} title={collapsed ? t(tKey[id]) : undefined} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => { setPage(id); setSelectedDevice(null) }} aria-current={page === id ? 'page' : undefined}><Icon size={18}/>{!collapsed && <span>{t(tKey[id])}</span>}{id === 'devices' && snapshot?.devices.length ? <small>{snapshot.devices.length}</small> : null}</button>)}</nav>
      <div className="sidebar-bottom"><div className="privacy-pill"><ShieldCheck size={16}/>{!collapsed && <div><b>{t('privateByDesign')}</b><span>{t('localOnly')}</span></div>}</div><button className="collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')}>{collapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>} {!collapsed && <span>{t('collapseSidebar')}</span>}</button></div>
    </aside>
    <div className="content-shell">
      <header className="topbar"><div className="crumb"><span>NETSCOPE</span><ChevronRight size={13}/><b>{selectedDevice ? t('deviceDetails') : t(tKey[page])}</b></div><div className="topbar-actions"><span className={`connection-chip ${snapshot?.interface_name ? 'connected' : ''}`}><i/>{snapshot?.interface_name || t('noInterface')}</span><button className="icon-button" aria-label={t('theme')} title={t('theme')} onClick={() => { const next = theme === 'dark' ? 'light' : 'dark'; changeTheme(next) }}>{theme === 'dark' ? <Sun size={17}/> : <Moon size={17}/>}</button><button className="avatar-button" aria-label={t('settings')} onClick={() => setPage('settings')}>N</button></div></header>
      <main id="main" className="main-content">
        <AnimatePresence mode="wait"><motion.div key={selectedDevice ? 'details' : page} className="page-wrap" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: .16 }}>
          {selectedDevice ? <DeviceDetail device={selectedDevice} onBack={() => setSelectedDevice(null)} onSave={saveDevice} t={t}/> : page === 'dashboard' ? <Dashboard snapshot={snapshot} scan={() => scan(true)} scanBusy={scanBusy} setPage={setPage} t={t} history={history}/> :
           page === 'devices' ? <Devices snapshot={snapshot} rows={filteredDevices} query={query} setQuery={setQuery} onSelect={setSelectedDevice} scan={() => scan(true)} scanBusy={scanBusy} t={t}/> :
           page === 'map' ? <NetworkMap snapshot={snapshot} onSelect={(device) => setSelectedDevice(device)} t={t}/> :
           page === 'access' ? <AccessControl t={t}/> :
           page === 'speed' ? <SpeedPage busy={speedBusy} progress={speedProgress} run={runSpeedTest} cancel={() => speedAbort?.abort()} results={history} publicIp={publicIp} error={speedError} t={t}/> :
           page === 'tools' ? <Tools target={pingTarget} setTarget={setPingTarget} run={runPing} busy={pingBusy} result={pingResult} snapshot={snapshot} t={t}/> :
           page === 'activity' ? <ActivityPage t={t}/> : page === 'notifications' ? <NotificationsPage t={t}/> :
           <SettingsPage theme={theme} setTheme={changeTheme} language={language} setLanguage={changeLanguage} t={t}/>}
        </motion.div></AnimatePresence>
        <footer className="app-footer"><span>NETSCOPE <i>0.1.0</i></span><span><ShieldCheck size={13}/> {t('privateByDesign')}</span><button onClick={() => setPage('settings')}><CircleHelp size={13}/>{t('settings')}</button></footer>
      </main>
      {error && <div className="toast" role="alert"><AlertCircle size={17}/><span>{error}</span><button onClick={() => setError(null)} aria-label={t('dismiss')}><X size={16}/></button></div>}
    </div>
  </div>
}

function PageTitle({ eyebrow, title, copy, action }: { eyebrow: string; title: string; copy?: string; action?: React.ReactNode }) { return <div className="page-title"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{copy && <p>{copy}</p>}</div>{action}</div> }
function StatCard({ icon: Icon, label, value, unit, sub, accent }: { icon: typeof Network; label: string; value: React.ReactNode; unit?: string; sub: string; accent?: string }) { return <div className="stat-card"><div className={`stat-icon ${accent || ''}`}><Icon size={17}/></div><span className="stat-label">{label}</span><strong>{value}{unit && <small>{unit}</small>}</strong><span className="stat-sub">{sub}</span></div> }

function Dashboard({ snapshot, scan, scanBusy, setPage, t, history }: { snapshot: NetworkSnapshot | null; scan: () => void; scanBusy: boolean; setPage: (page: Page) => void; t: (key: string) => string; history: SpeedResult[] }) {
  const devices = snapshot?.devices || []
  const online = devices.filter((d) => isNeighborReachable(d.state)).length
  const offline = devices.filter((d) => ['unreachable', 'failed'].includes(d.state.trim().toLowerCase())).length
  const unidentified = devices.filter((d) => !d.hostname && !d.custom_name).length
  const trusted = devices.filter((d) => d.trusted).length
  const localNetwork = snapshot?.ipv4 ? `${snapshot.ipv4}${snapshot.prefix_length === null ? '' : `/${snapshot.prefix_length}`}` : null
  const networkDescription = snapshot ? [snapshot.interface_name, localNetwork, snapshot.gateway && `${t('gateway')} ${snapshot.gateway}`].filter(Boolean).join(' · ') : `${t('lastUpdated')} · ${t('notAvailable')}`
  return <><PageTitle eyebrow={t('networkOverview')} title={t('liveNetwork')} copy={networkDescription} action={<button className="primary-button" onClick={scan} disabled={scanBusy}><span>{scanBusy ? <LoaderCircle className="spin" size={16}/> : <Compass size={16}/>}</span>{scanBusy ? t('scanning') : t('scanNetwork')}</button>}/>
    <div className="stats-grid"><StatCard icon={Network} label={t('devicesFound')} value={snapshot ? devices.length : '—'} sub={snapshot?.interface_kind || t('notAvailable')} accent="blue"/><StatCard icon={Signal} label={t('online')} value={snapshot ? online : '—'} sub={snapshot?.interface_name || t('notAvailable')} accent="green"/><StatCard icon={Globe2} label={t('offline')} value={snapshot ? offline : '—'} sub={t('unreachable')} accent="violet"/><StatCard icon={CircleHelp} label={t('unidentified')} value={snapshot ? unidentified : '—'} sub={t('categoryUnknown')} accent="amber"/><StatCard icon={ShieldCheck} label={t('trusted')} value={snapshot ? trusted : '—'} sub={t('privateByDesign')} accent="green"/><StatCard icon={LockKeyhole} label={t('blocked')} value="—" sub={t('unsupported')} accent="violet"/></div>
    <div className="dashboard-grid"><section className="panel chart-panel"><div className="panel-head"><div><h2>{t('speedTest')}</h2><p>{t('testHistory')}</p></div><button className="text-link" onClick={() => setPage('speed')}>{t('details')} <ChevronRight size={14}/></button></div>{history.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={[...history].reverse()} margin={{ top: 8, right: 6, left: -22, bottom: 0 }}><CartesianGrid strokeDasharray="3 4" vertical={false}/><XAxis dataKey="date" tickFormatter={(v: string) => new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} tickLine={false} axisLine={false}/><YAxis tickLine={false} axisLine={false} unit="M"/><Tooltip labelFormatter={(v) => new Date(String(v)).toLocaleString()}/><Line type="monotone" dataKey="download" stroke="var(--blue)" strokeWidth={2.5} dot={false}/><Line type="monotone" dataKey="upload" stroke="var(--violet)" strokeWidth={2} dot={false}/></LineChart></ResponsiveContainer></div> : <EmptyChart icon={Gauge} title={t('noTests')} action={t('runTest')} onClick={() => setPage('speed')}/>}</section>
      <section className="panel recent-panel"><div className="panel-head"><div><h2>{t('devices')}</h2><p>{snapshot ? `${snapshot.devices.length} ${t('devicesFound').toLowerCase()}` : t('noDevices')}</p></div><button className="icon-button" onClick={() => setPage('devices')} aria-label={t('devices')}><ChevronRight size={17}/></button></div>{snapshot?.devices.length ? <div className="mini-device-list">{snapshot.devices.slice(0, 5).map((d) => <DeviceRow key={d.ip + d.mac} device={d} onClick={() => setPage('devices')}/>)}</div> : <EmptyChart icon={Network} title={t('noDevices')} action={t('newScan')} onClick={scan}/>}</section></div>
    <div className="quick-grid"><button className="quick-action" onClick={() => setPage('devices')}><div className="quick-icon cyan"><Network size={19}/></div><div><b>{t('devices')}</b><span>{t('search')}</span></div><ChevronRight size={16}/></button><button className="quick-action" onClick={() => setPage('map')}><div className="quick-icon purple"><Map size={19}/></div><div><b>{t('networkMap')}</b><span>{t('inferredMap')}</span></div><ChevronRight size={16}/></button><button className="quick-action" onClick={() => setPage('tools')}><div className="quick-icon orange"><Command size={19}/></div><div><b>{t('tools')}</b><span>{t('toolsIntro')}</span></div><ChevronRight size={16}/></button></div>
  </>
}

function DeviceRow({ device, onClick }: { device: Device; onClick: () => void }) { const online = isNeighborReachable(device.state); return <button className="mini-device" onClick={onClick}><span className="device-kind"><Smartphone size={17}/></span><span className="mini-device-name"><b>{device.custom_name || device.hostname || device.ip}</b><small>{device.ip} · {device.mac || '—'}</small></span><i className={`status-dot ${online ? 'online' : ''}`} title={device.state}/></button> }
function EmptyChart({ icon: Icon, title, action, onClick }: { icon: typeof Network; title: string; action: string; onClick: () => void }) { return <div className="empty-chart"><div><Icon size={21}/></div><span>{title}</span><button onClick={onClick}>{action}<ChevronRight size={14}/></button></div> }

function Devices({ snapshot, rows, query, setQuery, onSelect, scan, scanBusy, t }: { snapshot: NetworkSnapshot | null; rows: Device[]; query: string; setQuery: (value: string) => void; onSelect: (device: Device) => void; scan: () => void; scanBusy: boolean; t: (key: string) => string }) {
  return <><PageTitle eyebrow={t('inventory')} title={t('devices')} copy={snapshot ? `${snapshot.devices.length} ${t('devicesFound').toLowerCase()} · ${snapshot.interface_name || t('noInterface')}` : t('scanHint')} action={<button className="primary-button" onClick={scan} disabled={scanBusy}><Compass size={16}/>{scanBusy ? t('scanning') : t('newScan')}</button>}/><section className="panel table-panel"><div className="table-toolbar"><label className="searchbox"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')}/></label><div className="filter-static"><ChevronDown size={14}/>{t('all')}</div></div>{rows.length ? <div className="table-scroll"><table><thead><tr><th>{t('device')}</th><th>{t('address')}</th><th>{t('macAddress')}</th><th>{t('inferredType')}</th><th>{t('state')}</th><th>{t('trusted')}</th><th/></tr></thead><tbody>{rows.map((d) => { const active = isNeighborReachable(d.state); return <tr key={d.ip + d.mac} onClick={() => onSelect(d)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onSelect(d)}><td><div className="table-device"><span className="device-kind"><Smartphone size={16}/></span><span><b>{d.custom_name || d.hostname || d.ip}</b><small>{d.interface_name || t('unknown')}</small></span></div></td><td className="mono">{d.ip}</td><td className="mono muted">{d.mac || '—'}</td><td>{d.category ? t(categoryKey(d.category)) : t('unknown')}</td><td><span className={`state-label ${active ? 'is-online' : ''}`}><i/>{stateLabel(d.state, t)}</span></td><td>{d.trusted ? <span className="trust-label"><Check size={13}/>{t('trusted')}</span> : <span className="muted">—</span>}</td><td><button className="icon-button row-more" aria-label={t('details')}><MoreHorizontal size={17}/> {t('details')}</button></td></tr> })}</tbody></table></div> : <div className="empty-table"><div className="empty-mark"><Network size={22}/></div><b>{t('noDevices')}</b><span>{t('scanHint')}</span>{!snapshot && <button className="secondary-button" onClick={scan} disabled={scanBusy}>{t('newScan')}</button>}</div>}</section><p className="source-note"><ShieldCheck size={14}/>{t('inferredMap')} · {snapshot?.note || t('notReported')}</p></>
}

function DeviceDetail({ device, onBack, onSave, t }: { device: Device; onBack: () => void; onSave: (changes: { customName: string | null; trusted: boolean; notes: string | null; category: string | null }) => Promise<void>; t: (key: string) => string }) {
  const [name, setName] = useState(device.custom_name || '')
  const [trusted, setTrusted] = useState(device.trusted)
  const [notes, setNotes] = useState(device.notes || '')
  const [category, setCategory] = useState(device.category || '')
  const [saving, setSaving] = useState(false)
  const [pinging, setPinging] = useState(false)
  const [pingText, setPingText] = useState<string | null>(null)
  const [webError, setWebError] = useState<string | null>(null)
  const categories = [['', t('unknownCategory')], ['phone', t('phoneCategory')], ['computer', t('computerCategory')], ['router', t('routerCategory')], ['television', t('televisionCategory')], ['printer', t('printerCategory')], ['camera', t('cameraCategory')], ['server', t('serverCategory')], ['iot', t('iotCategory')]]
  const runDevicePing = async () => {
    setPinging(true); setPingText(null)
    try { const result = await invoke<string>('ping_host', { target: device.ip }); setPingText(result) }
    catch (error) { setPingText(String(error)) }
    finally { setPinging(false) }
  }
  const save = async () => {
    setSaving(true)
    try { await onSave({ customName: name.trim() || null, trusted, notes: notes.trim() || null, category: category || null }) }
    finally { setSaving(false) }
  }
  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/>{t('back')}</button>
    <PageTitle eyebrow={t('deviceIdentity')} title={device.custom_name || device.hostname || device.ip} copy={`${device.ip} · ${device.interface_name || t('notReported')}`}/>
    <div className="detail-grid">
      <section className="panel detail-main">
        <div className="device-hero"><span className="large-device-icon"><Smartphone size={29}/></span><div><span className={`state-label ${isNeighborReachable(device.state) ? 'is-online' : ''}`}><i/>{stateLabel(device.state, t)}</span><h2>{device.custom_name || device.hostname || device.ip}</h2><p>{device.interface_name || t('unknown')}</p></div></div>
        <h3>{t('deviceDetails')}</h3>
        <div className="detail-list">{[[t('address'), device.ip], [t('macAddress'), device.mac || t('notReported')], [t('interface'), device.interface_name || t('notReported')], [t('inferredType'), device.category ? t(({phone:'phoneCategory', computer:'computerCategory', router:'routerCategory', television:'televisionCategory', printer:'printerCategory', camera:'cameraCategory', server:'serverCategory', iot:'iotCategory'} as Record<string,string>)[device.category] || 'unknownCategory') : t('unknown')], [t('firstSeen'), device.first_seen || t('notReported')], [t('lastSeen'), device.last_seen || t('notReported')]].map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>
        <div className="device-actions"><button className="secondary-button" onClick={() => { void openUrl(`http://${device.ip}`).catch((e: unknown) => setWebError(String(e))) }}>{t('openWeb')}</button><button className="secondary-button" onClick={runDevicePing} disabled={pinging}>{pinging ? <LoaderCircle className="spin" size={15}/> : <Signal size={15}/>} {t('devicePing')}</button></div>
        {webError && <div className="notice warning">{webError}</div>}
        {pingText && <div className="ping-output"><pre>{pingText}</pre></div>}
      </section>
      <section className="panel detail-editor"><div className="panel-head"><div><h2>{t('details')}</h2><p>{t('preferences')}</p></div></div>
        <label className="editor-field">{t('rename')}<input value={name} onChange={(event) => setName(event.target.value)} maxLength={64}/></label>
        <label className="editor-field">{t('category')}<select value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label className="editor-field">{t('notes')}<textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} placeholder={t('typeNotes')}/></label>
        <label className="trust-toggle"><input type="checkbox" checked={trusted} onChange={(event) => setTrusted(event.target.checked)}/><span>{t('trustedDevice')}</span></label>
        <button className="primary-button save-device" onClick={() => void save()} disabled={saving || !isDesktop()}>{saving ? <LoaderCircle className="spin" size={15}/> : <Check size={15}/>} {t('saveChanges')}</button>
        <div className="notice info"><AlertCircle size={16}/>{t('notReported')} · {t('manufacturer')}</div>
      </section>
    </div>
  </>
}
function categoryKey(category: string): string {
  return ({phone:'phoneCategory', computer:'computerCategory', router:'routerCategory', television:'televisionCategory', printer:'printerCategory', camera:'cameraCategory', server:'serverCategory', iot:'iotCategory'} as Record<string,string>)[category] || 'unknownCategory'
}

function stateLabel(state: string, t: (key: string) => string): string {
  const normalized = state.trim().toLowerCase()
  if (normalized === 'reachable') return t('online')
  if (normalized === 'unreachable' || normalized === 'failed') return t('unreachable')
  if (normalized === 'stale' || normalized === 'delay' || normalized === 'probe' || normalized === 'cached') return t('cached')
  if (normalized === 'not currently cached') return t('notCached')
  return state || t('unknown')
}

function NetworkMap({ snapshot, onSelect, t }: { snapshot: NetworkSnapshot | null; onSelect: (device: Device) => void; t: (key: string) => string }) {
  const nodes: Node[] = [{ id: 'gateway', position: { x: 300, y: 35 }, data: { label: <div className="map-node gateway-node"><Globe2 size={18}/><b>{t('gateway')}</b><span>{snapshot?.gateway || t('notAvailable')}</span></div> }, type: 'default' }, ...(snapshot?.devices || []).map((device, idx) => ({ id: device.ip + idx, position: { x: 85 + (idx % 4) * 175, y: 200 + Math.floor(idx / 4) * 140 }, data: { label: <button className="map-node" onClick={() => onSelect(device)}><Smartphone size={18}/><b>{device.custom_name || device.hostname || device.ip}</b><span>{device.ip}</span></button> }, type: 'default' }))]
  const edges: Edge[] = (snapshot?.devices || []).map((d, i) => ({ id: `g-${i}`, source: 'gateway', target: d.ip + i, animated: false, style: { stroke: 'var(--line-strong)' } }))
  return <><PageTitle eyebrow={t('topology')} title={t('networkMap')} copy={t('inferredMap')}/><div className="notice info"><AlertCircle size={16}/>{t('topologyNotice')}</div><section className="panel flow-panel"><ReactFlow nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false} elementsSelectable panOnDrag zoomOnScroll aria-label={t('networkMap')}><Background color="var(--flow-dot)" gap={22}/><Controls/></ReactFlow></section><p className="source-note"><Globe2 size={14}/>{t('noPhysicalTopology')}</p></>
}

function AccessControl({ t }: { t: (key: string) => string }) { return <><PageTitle eyebrow={t('routerIntegration')} title={t('accessControl')}/><section className="panel access-empty"><div className="access-icon"><LockKeyhole size={25}/></div><h2>{t('accessUnsupported')}</h2><p>{t('accessExplain')}</p><div className="disabled-capabilities"><span><X size={14}/> {t('blockUnblock')}</span><span><X size={14}/> {t('pauseSchedule')}</span><span><X size={14}/> {t('bandwidthLimits')}</span></div><div className="notice warning"><ShieldCheck size={16}/>{t('noRouterChanges')}</div></section></> }

function SpeedPage({ busy, progress, run, cancel, results, publicIp, error, t }: { busy: boolean; progress: number; run: () => void; cancel: () => void; results: SpeedResult[]; publicIp: string | null; error: string | null; t: (key: string) => string }) {
  const latest = results[0]
  return <>
    <PageTitle eyebrow={t('connectionQuality')} title={t('speedTestTitle')} copy={t('speedIntro')}/>
    <div className="speed-layout">
      <section className="panel speed-meter-panel">
        <div className={`speed-gauge ${busy ? 'is-testing' : ''}`}><div className="gauge-ring"><div className="gauge-inner"><span>{busy ? `${progress}%` : latest ? latest.download : '—'}</span><small>{busy ? t('testing') : 'Mbps'}</small></div></div><div className="gauge-caption"><i/><span>{busy ? t('testing') : latest ? new Date(latest.date).toLocaleString() : t('noTests')}</span></div></div>
        <div className="speed-actions">{busy ? <><div className="progress-track"><i style={{ width: `${progress}%` }}/></div><button className="secondary-button danger" onClick={cancel}><X size={16}/>{t('cancel')}</button></> : <button className="primary-button" onClick={run}><Gauge size={17}/>{t('runTest')}</button>}</div>
        {error && <div className="notice warning"><AlertCircle size={16}/>{error}</div>}
        <div className="cloudflare-note"><ShieldCheck size={16}/><span>{t('cloudflareNotice')}</span></div>
      </section>
      <div className="speed-side">
        <div className="speed-stats"><MetricCard icon={ArrowDownToLine} label={t('download')} value={latest ? `${latest.download}` : '—'} unit="Mbps" color="blue"/><MetricCard icon={ArrowUpFromLine} label={t('upload')} value={latest ? `${latest.upload}` : '—'} unit="Mbps" color="violet"/><MetricCard icon={Clock3} label={t('latency')} value={latest ? `${latest.latency}` : '—'} unit="ms" color="green"/><MetricCard icon={Activity} label={t('jitter')} value={latest?.jitter !== undefined ? `${latest.jitter}` : '—'} unit="ms" color="blue"/><MetricCard icon={AlertCircle} label={t('probeFailures')} value={latest?.probe_failures !== undefined ? `${latest.probe_failures}` : '—'} unit="%" color="amber"/></div>
        <section className="panel"><div className="panel-head"><div><h2>{t('testHistory')}</h2><p>{results.length} {t('speedTest').toLowerCase()}</p></div></div>
          {latest && <div className="speed-meta"><div><span>{t('publicIp')}</span><b className="mono">{publicIp || latest.public_ip || '—'}</b></div><div><span>{t('testServer')}</span><b>{latest.server || t('cloudflareNearestEdge')}</b></div></div>}
          {results.length ? results.slice(0, 5).map((result) => <div className="history-row" key={result.date}><span>{new Date(result.date).toLocaleString()}</span><b><ArrowDownToLine size={13}/>{result.download} <ArrowUpFromLine size={13}/>{result.upload} <small>Mbps</small></b></div>) : <div className="empty-history">{t('noTests')}</div>}
          {latest && <p className="metric-note">{t('jitterSamples')}</p>}
        </section>
      </div>
    </div>
  </>
}
function MetricCard({ icon: Icon, label, value, unit, color }: { icon: typeof Network; label: string; value: string; unit: string; color: string }) { return <div className="panel metric-card"><div className={`metric-icon ${color}`}><Icon size={16}/></div><span>{label}</span><b>{value}<small> {unit}</small></b></div> }

function Tools({ target, setTarget, run, busy, result, snapshot, t }: { target: string; setTarget: (value: string) => void; run: () => void; busy: boolean; result: string | null; snapshot: NetworkSnapshot | null; t: (key: string) => string }) { return <><PageTitle eyebrow={t('diagnostics')} title={t('toolsTitle')} copy={t('toolsIntro')}/><div className="tools-grid"><section className="panel tool-card"><div className="tool-card-head"><div className="tool-icon cyan"><Activity size={19}/></div><div><h2>{t('ping')}</h2><p>{t('icmpEcho')}</p></div></div><form onSubmit={(e) => { e.preventDefault(); run() }} className="ping-form"><label>{t('host')}<input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="1.1.1.1" autoComplete="url"/></label><button className="primary-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={15}/> : <Signal size={15}/>} {t('runPing')}</button></form>{result && <div className={`ping-output ${result.toLowerCase().includes('error') || result.toLowerCase().includes('failed') ? 'is-error' : ''}`}><b>{t('pingResult')}</b><pre>{result}</pre></div>}</section><section className="panel tool-card"><div className="tool-card-head"><div className="tool-icon purple"><Globe2 size={19}/></div><div><h2>{t('liveNetwork')}</h2><p>{t('interface')}</p></div></div><div className="detail-list compact">{[[t('interface'), snapshot?.interface_name || t('notAvailable')], [t('typeLabel'), snapshot?.interface_kind || t('notAvailable')], [t('localAddress'), snapshot?.ipv4 || t('notAvailable')], [t('gateway'), snapshot?.gateway || t('notAvailable')]].map(([k,v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div></section></div></> }

function ActivityPage({ t }: { t: (key: string) => string }) {
  const localActivity = useAppStore((s) => s.activity)
  const [records, setRecords] = useState<{ id: string | number; category: string; text: string; at: string }[]>([])
  const [errorText, setErrorText] = useState<string | null>(null)
  useEffect(() => {
    if (!isDesktop()) { setRecords(localActivity.map((item) => ({ id: item.id, category: 'scan', text: item.text, at: item.at }))); return }
    void invoke<{ id: number; category: string; message: string; at: string }[]>('get_activity')
      .then((items) => setRecords(items.map((item) => ({ id: item.id, category: item.category, text: item.message, at: item.at }))))
      .catch((error) => setErrorText(String(error)))
  }, [localActivity])
  return <><PageTitle eyebrow={t('localHistory')} title={t('activity')}/><section className="panel history-panel">{errorText && <div className="notice warning"><AlertCircle size={15}/>{errorText}</div>}{records.length ? records.map((item) => <div className="activity-row" key={item.id}><span className="activity-icon"><Activity size={15}/></span><span>{item.text}</span><time>{new Date(item.at).toLocaleString()}</time></div>) : <div className="empty-table"><div className="empty-mark"><Clock3 size={22}/></div><b>{t('emptyActivity')}</b></div>}</section></>
}
function NotificationsPage({ t }: { t: (key: string) => string }) { return <><PageTitle eyebrow={t('alertCenter')} title={t('notifications')}/><section className="panel notification-empty"><div className="empty-mark"><Bell size={22}/></div><b>{t('notificationsEmpty')}</b><p>{t('notificationSupportPending')}</p></section></> }
function SettingsPage({ theme, setTheme, language, setLanguage, t }: { theme: string; setTheme: (value: string) => void; language: string; setLanguage: (value: string) => void; t: (key: string) => string }) { return <><PageTitle eyebrow={t('preferencesSection')} title={t('settings')}/><div className="settings-layout"><section className="panel settings-card"><div className="panel-head"><div><h2>{t('appearance')}</h2><p>{t('preferences')}</p></div><Sun size={18}/></div><div className="setting-row"><div><b>{t('theme')}</b><span>{t('chooseAppearance')}</span></div><div className="segmented">{[['system',t('system')],['light',t('light')],['dark',t('dark')]].map(([v,l]) => <button key={v} onClick={() => setTheme(v)} className={theme === v ? 'selected' : ''}>{l}</button>)}</div></div><div className="setting-row"><div><b>{t('language')}</b><span>{t('languageChoices')}</span></div><div className="segmented">{[['en',t('english')],['ar',t('arabic')]].map(([v,l]) => <button key={v} onClick={() => setLanguage(v)} className={language === v ? 'selected' : ''}>{l}</button>)}</div></div></section><section className="panel settings-card privacy-card"><div className="privacy-large"><ShieldCheck size={21}/></div><h2>{t('privateByDesign')}</h2><p>{t('privateCopy')}</p><div><span>{t('localNeighborDiscovery')}</span><Check size={15}/></div><div><span>{t('localDeviceHistory')}</span><Check size={15}/></div><div><span>{t('optionalSpeedTest')}</span><Check size={15}/></div></section></div></> }











