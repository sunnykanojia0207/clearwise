import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BatteryCharging,
  Bolt,
  Bluetooth,
  Camera,
  Chip,
  Circuitry,
  Desktop,
  Fan,
  HardDrive,
  Info,
  Keyboard,
  Laptop,
  MemoryStick,
  Monitor,
  Mouse,
  Network,
  Speaker,
  Thermometer,
  Usb,
  WindowsLogo,
  type IconType,
} from '../components/icons';
import { api } from '../lib/api';
import { errorText, usePageActive } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import NumberFlow from '@number-flow/react';
import { buildReport } from '../lib/report';
import { LaptopControls } from '../components/LaptopControls';
import { Badge, Button, Meter, Note, Skel, Sparkline } from '../components/ui';
import { formatBytes, timeAgo } from '../../shared/format';
import type { DiskSensor, HardwareInventory, HardwareSensors } from '../../shared/types';

/* ------------------------------------------------------------ visuals */

/** Semicircle gauge. `warn`/`hot` are fractions where the color changes. */
function Gauge({ value, max, label, unit, warn = 0.75, hot = 0.9, decimals = 0 }: { value: number | null; max: number; label: string; unit: string; warn?: number; hot?: number; decimals?: number }) {
  const pct = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  const color = pct >= hot ? 'var(--red-fill)' : pct >= warn ? 'var(--orange-fill)' : 'var(--accent)';
  const r = 52;
  const len = Math.PI * r;
  return (
    <div className="gauge" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? undefined}>
      <svg viewBox="0 0 128 72" aria-hidden>
        <path d="M 12 66 A 52 52 0 0 1 116 66" fill="none" stroke="var(--track)" strokeWidth="10" strokeLinecap="round" />
        <path d="M 12 66 A 52 52 0 0 1 116 66" fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - pct)} style={{ transition: 'stroke-dashoffset 700ms var(--ease), stroke 300ms' }} />
      </svg>
      <div className="gauge-value">
        <span className="num">{value == null ? '-' : value.toFixed(decimals)}</span>
        <small>{unit}</small>
      </div>
    </div>
  );
}

function BatteryVisual({ pct, charging }: { pct: number; charging: boolean }) {
  const color = pct < 0.2 ? 'var(--red-fill)' : pct < 0.4 ? 'var(--orange-fill)' : 'var(--green-fill)';
  return (
    <div className="battery-visual" aria-hidden>
      <div className="battery-body">
        <span style={{ width: `${Math.round(pct * 100)}%`, background: color }} />
        {charging && <BatteryCharging size={16} weight="fill" className="battery-bolt" />}
      </div>
      <div className="battery-tip" />
    </div>
  );
}

function Card({ icon: Icon, title, badge, children, wide }: { icon: IconType; title: string; badge?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`card hw-card ${wide ? 'hw-wide' : ''}`}>
      <header className="hw-card-head">
        <span className="tile accent" aria-hidden>
          <Icon size={17} />
        </span>
        <h2 className="t-headline" style={{ margin: 0, flex: 1 }}>
          {title}
        </h2>
        {badge}
      </header>
      {children}
    </section>
  );
}

function KV({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv-list">
      {rows
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  );
}

const ghz = (mhz: number | null) => (mhz ? `${(mhz / 1000).toFixed(2)} GHz` : '-');
const tempTone = (c: number) => (c >= 90 ? 'Very hot' : c >= 80 ? 'Hot' : c >= 65 ? 'Warm' : 'Cool');

/* ------------------------------------------------------------ page */

/** Plain words for whether the processor is running at full speed. */
function throttleText(t: HardwareSensors['throttle']): string {
  if (t.byHeat) return `Slowed down to cool off${t.passivePct != null && t.passivePct < 100 ? ` (running at ${t.passivePct}%)` : ''}. Clean the vents or use a cooling pad.`;
  if (t.limited) return `Held back by power limits (${t.limitPct}% of full speed).`;
  return 'Running at full speed: no heat or power slowdown.';
}

/** Measured watts: processor package plus graphics card. */
function totalWatts(s: HardwareSensors): number {
  return (s.power?.cpuW ?? 0) + (s.gpus[0]?.watts ?? 0);
}

/** One small bar per processor thread, showing its current clock. */
function CoreBars({ mhz, max }: { mhz: number[]; max: number }) {
  return (
    <div className="core-bars" role="img" aria-label={`Thread speeds: ${mhz.map((m) => (m / 1000).toFixed(1)).join(', ')} GHz`}>
      {mhz.map((m, i) => (
        <span key={i} title={`Thread ${i + 1}: ${(m / 1000).toFixed(2)} GHz`}>
          <span style={{ height: `${Math.max(6, Math.min(100, (m / max) * 100))}%` }} />
        </span>
      ))}
    </div>
  );
}

/** Plain words for how hard the fans are working. */
function fanTone(fans: { rpm: number }[]): string {
  const top = Math.max(...fans.map((f) => f.rpm));
  if (top === 0) return 'Fans are off: the PC is cool enough without them.';
  if (top < 2500) return 'Fans are running quietly.';
  if (top < 4500) return 'Fans are working to keep the PC cool.';
  return 'Fans are near full speed: the PC is under heavy load or running hot.';
}

/** NVIDIA power states: P0 is full speed, P8 is idle. */
function pstateText(p: string): string {
  const n = Number(p.slice(1));
  return n <= 2 ? 'Full speed' : n <= 5 ? 'Medium' : 'Idle';
}

export function HardwarePage() {
  const { memo, setMemo, toast } = useStore();
  const inv = memo.hwInventory as HardwareInventory | undefined;
  const [error, setError] = useState('');
  const [sensors, setSensors] = useState<HardwareSensors | null>(null);
  const [hist, setHist] = useState<{ clock: number[]; temp: number[]; power: number[] }>({ clock: [], temp: [], power: [] });
  const [disks, setDisks] = useState<DiskSensor[] | null>(null);
  const [diskBusy, setDiskBusy] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (inv) return;
    api.hardware.inventory().then((i) => setMemo('hwInventory', i), (e) => setError(errorText(e)));
  }, [inv, setMemo]);

  const poll = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const s = await api.hardware.sensors();
      setSensors(s);
      const hottest = Math.max(...s.thermalZones.map((z) => z.c), ...s.gpus.map((g) => g.tempC ?? 0), 0);
      setHist((h) => ({
        clock: [...h.clock.slice(-39), s.cpuMhz ? Math.min(100, (s.cpuMhz / ((inv?.cpu.baseMhz ?? 2500) * 2)) * 100) : 0],
        temp: [...h.temp.slice(-39), Math.min(100, (hottest / 110) * 100)],
        power: [...h.power.slice(-39), Math.min(100, Math.abs(s.battery?.watts ?? 0))],
      }));
    } catch {
      /* keep the last reading */
    }
    inFlight.current = false;
  }, [inv?.cpu.baseMhz]);

  const active = usePageActive();
  useEffect(() => {
    if (!inv || !active) return;
    void poll();
    const id = setInterval(() => void poll(), 3000);
    return () => clearInterval(id);
  }, [inv, poll, active]);

  const readDisks = async () => {
    setDiskBusy(true);
    try {
      const r = await api.hardware.diskSensors();
      if (r.cancelled) toast('Administrator permission was declined.', 'info');
      else setDisks(r.disks);
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setDiskBusy(false);
  };

  const s = sensors;
  const zone = s?.thermalZones.length ? s.thermalZones.reduce((a, b) => (b.c > a.c ? b : a)) : null;
  const gpu = s?.gpus[0];
  const bat = s?.battery;
  const batPct = inv?.battery && bat ? Math.min(1, bat.remainingMwh / inv.battery.fullMwh) : null;
  const health = inv?.battery ? inv.battery.fullMwh / inv.battery.designMwh : null;
  const memPct = s ? s.memUsedBytes / s.memTotalBytes : 0;

  return (
    <PageShell
      title="Hardware"
      actions={
        inv && (
          <Button
            size="md"
            onClick={async () => {
              try {
                const { html, fileName } = await buildReport((memo.checkup as { findings?: import('../lib/checkup').Finding[] } | undefined)?.findings);
                if (await api.app.saveReport(html, fileName)) toast('Report saved. It opens in any web browser.');
              } catch (e) {
                toast(errorText(e), 'error');
              }
            }}
          >
            Save report
          </Button>
        )
      }
    >
      <p className="page-intro">Everything inside your PC and how it is doing right now. Live readings refresh every 3 seconds. Fan speeds come from your PC maker's firmware where it reports them (ASUS laptops do), the same readings their own app shows.</p>

      {error && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read hardware information: {error}
        </Note>
      )}

      {!inv && !error && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="t-callout c-2">Reading your hardware. The first time takes about 15 seconds; after that it opens instantly.</div>
          <Skel w="40%" h={22} />
          <Skel w="60%" h={14} />
          <Skel h={80} />
        </div>
      )}

      {inv && (
        <>
          {/* ------------------------------------------------ summary */}
          <section className="card hw-hero">
            <div className="hero-mark" aria-hidden>
              {inv.system.laptop ? <Laptop size={38} weight="duotone" /> : <Desktop size={38} weight="duotone" />}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 className="t-title1" style={{ margin: 0 }}>{inv.system.family || inv.system.model}</h2>
              <p className="c-2" style={{ margin: '6px 0 0' }}>
                {inv.system.maker} · {inv.system.laptop ? 'Laptop' : 'Desktop'} · {inv.system.os.replace('Microsoft ', '')} {inv.system.version}
              </p>
              <div className="spec-chips">
                <span><Chip size={14} /> {inv.cpu.name.replace(/\(R\)|\(TM\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim()}</span>
                <span><MemoryStick size={14} /> {formatBytes(inv.memory.modules.reduce((a, m) => a + m.size, 0), 0)} {inv.memory.modules[0]?.type}</span>
                {inv.disks.map((d) => (
                  <span key={d.id}><HardDrive size={14} /> {formatBytes(d.size, 0)} {d.media !== 'Unspecified' ? d.media : ''}</span>
                ))}
                {inv.displays[0] && <span><Monitor size={14} /> {inv.displays[0].inches ? `${inv.displays[0].inches}" ` : ''}{inv.displays[0].width}×{inv.displays[0].height} {inv.displays[0].hz} Hz</span>}
              </div>
            </div>
          </section>

          <LaptopControls />

          {/* ------------------------------------------------ live sensors */}
          <section aria-label="Live sensors">
            <h2 className="group-title" style={{ margin: '0 2px 10px' }}>Live sensors</h2>
            <div className="hw-live">
              <div className="stat hw-sensor">
                <div className="stat-head"><Chip size={15} /> Processor</div>
                <Gauge value={s?.cpuUsage ?? null} max={100} unit="% busy" label="Processor usage" />
                <div className="hw-sensor-foot">
                  <div><span className="t-caption c-3">Clock now</span><strong className="num">{ghz(s?.cpuMhz ?? null)}</strong></div>
                  <div><span className="t-caption c-3">Base</span><strong className="num">{ghz(inv.cpu.baseMhz)}</strong></div>
                  {s?.power ? (
                    <div><span className="t-caption c-3">Power</span><strong className="num">{s.power.cpuW.toFixed(1)} W</strong></div>
                  ) : inv.cpu.voltage ? (
                    <div><span className="t-caption c-3">Voltage</span><strong className="num">{inv.cpu.voltage.toFixed(2)} V</strong></div>
                  ) : null}
                </div>
                {s && (
                  <div className={`throttle-line ${s.throttle.limited ? 'warn' : ''}`}>
                    {throttleText(s.throttle)}
                  </div>
                )}
                {s && s.coreMhz.length > 1 && <CoreBars mhz={s.coreMhz} max={(inv.cpu.baseMhz || 2500) * 1.8} />}
                <Sparkline values={hist.clock} label="Processor clock over time" />
              </div>

              <div className="stat hw-sensor">
                <div className="stat-head"><Thermometer size={15} /> Temperature</div>
                <Gauge value={zone?.c ?? null} max={110} unit="°C" warn={0.7} hot={0.82} label="System temperature" />
                <div className="t-callout c-2" style={{ textAlign: 'center' }}>
                  {zone ? `${tempTone(zone.c)}. ` : ''}Main board sensor, closest to the processor on most laptops.
                </div>
                <Sparkline values={hist.temp} label="Temperature over time" />
              </div>

              {gpu ? (
                <div className="stat hw-sensor">
                  <div className="stat-head"><Monitor size={15} /> {gpu.name.replace('NVIDIA GeForce ', '')}</div>
                  <Gauge value={gpu.tempC} max={100} unit="°C" warn={0.75} hot={0.87} label="Graphics card temperature" />
                  <div className="hw-sensor-foot">
                    <div><span className="t-caption c-3">Power</span><strong className="num">{gpu.watts != null ? `${gpu.watts.toFixed(0)} W` : '-'}</strong></div>
                    <div><span className="t-caption c-3">Clock</span><strong className="num">{gpu.clockMhz ? `${gpu.clockMhz} MHz` : '-'}</strong></div>
                    <div><span className="t-caption c-3">Busy</span><strong className="num">{gpu.usage != null ? `${gpu.usage}%` : '-'}</strong></div>
                    <div><span className="t-caption c-3">Memory clock</span><strong className="num">{gpu.memClockMhz ? `${gpu.memClockMhz} MHz` : '-'}</strong></div>
                    {gpu.fanPct != null && <div><span className="t-caption c-3">Fan</span><strong className="num">{gpu.fanPct}%</strong></div>}
                    {gpu.pstate && <div><span className="t-caption c-3">Mode</span><strong>{pstateText(gpu.pstate)}</strong></div>}
                  </div>
                </div>
              ) : null}

              {inv.battery && (
                <div className="stat hw-sensor">
                  <div className="stat-head"><BatteryCharging size={15} /> Battery</div>
                  <div className="battery-row">
                    <BatteryVisual pct={batPct ?? 0} charging={!!bat?.charging} />
                    <span className="stat-value">{batPct != null ? Math.round(batPct * 100) : '-'}<small>%</small></span>
                  </div>
                  <div className="t-callout c-2">{bat ? (bat.charging ? 'Charging' : bat.discharging ? 'On battery' : bat.pluggedIn ? 'Plugged in, not charging' : 'Idle') : ' '}</div>
                  <div className="hw-sensor-foot">
                    <div><span className="t-caption c-3">Voltage</span><strong className="num">{bat ? `${bat.volts.toFixed(2)} V` : '-'}</strong></div>
                    <div><span className="t-caption c-3">Current</span><strong className="num">{bat ? `${bat.amps.toFixed(2)} A` : '-'}</strong></div>
                    <div><span className="t-caption c-3">Power</span><strong className="num">{bat ? `${bat.watts.toFixed(1)} W` : '-'}</strong></div>
                  </div>
                </div>
              )}

              {s?.power && (
                <div className="stat hw-sensor">
                  <div className="stat-head"><Bolt size={15} /> Power use</div>
                  <div className="power-total">
                    <span className="stat-value"><NumberFlow value={Math.round(totalWatts(s))} /><small>W</small></span>
                    <span className="t-callout c-2">{s.battery?.discharging ? 'from the battery' : 'right now'}</span>
                  </div>
                  <div className="power-list">
                    {[
                      ['CPU cores', s.power.coresW],
                      ['Built-in GPU', s.power.igpuW],
                      ['RAM', s.power.ramW],
                      ['Other CPU parts', s.power.coresW != null ? Math.max(0, s.power.cpuW - s.power.coresW - (s.power.igpuW ?? 0)) : null],
                      [gpu ? gpu.name.replace(/NVIDIA GeForce |AMD Radeon /, '') : null, gpu?.watts ?? null],
                    ]
                      .filter((r): r is [string, number] => !!r[0] && r[1] != null)
                      .map(([name, w]) => (
                        <div key={name} className="power-row">
                          <span className="c-2">{name}</span>
                          <span className="power-bar" aria-hidden><span style={{ width: `${Math.min(100, (w / Math.max(1, totalWatts(s))) * 100)}%` }} /></span>
                          <strong className="num">{w.toFixed(1)} W</strong>
                        </div>
                      ))}
                  </div>
                  {s.brightness != null && <div className="t-callout c-3">Screen brightness {s.brightness}%</div>}
                </div>
              )}

              <div className="stat hw-sensor">
                <div className="stat-head"><MemoryStick size={15} /> Memory</div>
                <Gauge value={s ? Math.round(memPct * 100) : null} max={100} unit="% used" warn={0.8} hot={0.92} label="Memory in use" />
                <div className="t-callout c-2" style={{ textAlign: 'center' }}>
                  {s ? `${formatBytes(s.memUsedBytes)} of ${formatBytes(s.memTotalBytes, 0)}` : ' '}
                </div>
              </div>

              {s && s.fans.length > 0 ? (
                <div className="stat hw-sensor">
                  <div className="stat-head"><Fan size={15} /> Fans <span className="grow" /> <span className="t-caption c-3">from {inv.system.maker.split(' ')[0]} firmware</span></div>
                  <div className="fan-list">
                    {s.fans.map((f) => (
                      <div key={f.name} className="fan-row">
                        <Fan
                          size={30}
                          weight="duotone"
                          className={`fan-icon ${f.rpm === 0 ? 'stopped' : ''}`}
                          style={{ animationDuration: `${Math.max(0.25, 2.4 - (f.rpm / 6000) * 2)}s` }}
                          aria-hidden
                        />
                        <div className="fan-main">
                          <div className="fan-top">
                            <span className="t-callout c-2">{f.name}</span>
                            <strong className="num">
                              {f.rpm === 0 ? 'Stopped' : <><NumberFlow value={f.rpm} /> <small className="c-3">RPM</small></>}
                            </strong>
                          </div>
                          <Meter value={f.rpm / 6000} label={`${f.name} speed`} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="t-callout c-2">{fanTone(s.fans)}</div>
                </div>
              ) : (
              <div className="stat hw-sensor">
                <div className="stat-head"><Fan size={15} /> Fans</div>
                <div className="hw-fans">
                  {Array.from({ length: Math.max(1, Math.min(inv.fans, 4)) }, (_, i) => (
                    <Fan key={i} size={30} weight="duotone" className="fan-icon" style={{ animationDuration: `${1.6 - Math.min(1, (zone?.c ?? 40) / 100)}s` }} />
                  ))}
                </div>
                <div className="t-callout c-2" style={{ textAlign: 'center' }}>
                  {inv.fans
                    ? `${inv.fans} cooling device${inv.fans === 1 ? '' : 's'} found. Your PC's manufacturer doesn't report fan speed to Windows.`
                    : 'Fan information isn’t reported by this PC.'}
                </div>
              </div>
              )}
            </div>
          </section>

          {/* ------------------------------------------------ components */}
          <h2 className="group-title" style={{ margin: '0 2px -16px' }}>Components</h2>
          <div className="hw-grid">
            <Card icon={Chip} title="Processor" badge={<Badge tone="blue">{inv.cpu.cores} cores · {inv.cpu.threads} threads</Badge>}>
              <div className="t-title3">{inv.cpu.name.replace(/\s+/g, ' ')}</div>
              <KV
                rows={[
                  ['Base speed', ghz(inv.cpu.baseMhz)],
                  ['Speed now', ghz(s?.cpuMhz ?? null)],
                  ['Cache', `L2 ${(inv.cpu.l2 / 1024).toFixed(1)} MB · L3 ${(inv.cpu.l3 / 1024).toFixed(0)} MB`],
                  ['Voltage (firmware)', inv.cpu.voltage ? `${inv.cpu.voltage.toFixed(2)} V` : 'Not reported'],
                  ['Socket', inv.cpu.socket],
                  ['Virtualization', inv.cpu.virt ? 'On' : 'Off'],
                ]}
              />
            </Card>

            <Card
              icon={MemoryStick}
              title="Memory"
              badge={
                inv.memory.modules.length >= 2 && new Set(inv.memory.modules.map((m) => m.slot.replace(/DIMM.*/i, ''))).size >= 2 ? <Badge tone="green">Dual channel</Badge> : <Badge>Single channel</Badge>
              }
            >
              <div className="dimms">
                {inv.memory.modules.map((m) => (
                  <div className="dimm" key={m.slot}>
                    <div className="dimm-stick" aria-hidden>
                      {Array.from({ length: 8 }, (_, i) => <span key={i} />)}
                    </div>
                    <div className="t-headline">{formatBytes(m.size, 0)} {m.type}</div>
                    <div className="t-caption c-2">{m.maker} · {m.slot}</div>
                    <div className="t-caption c-3 mono">{m.part}</div>
                  </div>
                ))}
              </div>
              {(() => {
                const m = inv.memory.modules[0];
                if (!m) return null;
                return (
                  <KV
                    rows={[
                      ['Total', formatBytes(inv.memory.modules.reduce((a, x) => a + x.size, 0), 0)],
                      ['Speed', m.runningMts && m.ratedMts && m.runningMts < m.ratedMts ? `${m.runningMts} MT/s (rated ${m.ratedMts}, limited by the processor or board)` : `${m.runningMts || m.ratedMts} MT/s`],
                      ['Type', [m.type, m.form].filter(Boolean).join(' ')],
                      ['Voltage', m.volts ? `${m.volts.toFixed(2)} V` : ''],
                      ['Board supports up to', inv.memory.maxBytes ? formatBytes(inv.memory.maxBytes, 0) : ''],
                    ]}
                  />
                );
              })()}
            </Card>

            <Card
              icon={HardDrive}
              title="Storage"
              wide
              badge={
                !disks && (
                  <Button variant="plain" loading={diskBusy} onClick={readDisks}>
                    Read temperature and wear
                  </Button>
                )
              }
            >
              <div className="drives">
                {inv.disks.map((d) => {
                  const sens = disks?.find((x) => x.id === d.id);
                  return (
                    <div className="drive" key={d.id}>
                      <div className="drive-head">
                        <div style={{ minWidth: 0 }}>
                          <div className="t-headline truncate">{d.name}</div>
                          <div className="t-caption c-2">{[d.media !== 'Unspecified' ? d.media : null, d.bus, formatBytes(d.size, 0), d.firmware && `firmware ${d.firmware}`].filter(Boolean).join(' · ')}</div>
                        </div>
                        <Badge tone={/healthy/i.test(d.health) ? 'green' : 'orange'}>{d.health || 'Unknown'}</Badge>
                      </div>
                      {d.volumes.map((v) => (
                        <div key={v.letter} className="volume">
                          <span className="t-callout" style={{ width: 120 }}>{v.letter} {v.label}</span>
                          <div className="meter" style={{ flex: 1 }}>
                            <span style={{ width: `${((v.size - v.free) / v.size) * 100}%`, background: (v.size - v.free) / v.size > 0.9 ? 'var(--red-fill)' : 'var(--accent)' }} />
                          </div>
                          <span className="t-caption c-2 num" style={{ width: 150, textAlign: 'right' }}>{formatBytes(v.free)} free of {formatBytes(v.size, 0)}</span>
                        </div>
                      ))}
                      {sens && (
                        <div className="hw-sensor-foot" style={{ marginTop: 8 }}>
                          <div><span className="t-caption c-3">Temperature</span><strong className="num">{sens.tempC ? `${sens.tempC} °C` : 'Not reported'}</strong></div>
                          <div><span className="t-caption c-3">Wear</span><strong className="num">{sens.wear != null ? `${sens.wear}% used` : 'Not reported'}</strong></div>
                          <div><span className="t-caption c-3">Powered on</span><strong className="num">{sens.powerOnHours != null ? `${sens.powerOnHours.toLocaleString()} h` : 'Not reported'}</strong></div>
                          <div><span className="t-caption c-3">Read errors</span><strong className="num">{sens.readErrors ?? 0}</strong></div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>

            {inv.displays.map((d, i) => (
              <Card key={i} icon={Monitor} title={inv.displays.length > 1 ? `Display ${i + 1}` : 'Display'} badge={<Badge>{d.connection}</Badge>}>
                <div className="display-visual" style={{ aspectRatio: `${d.width} / ${d.height}` }} aria-hidden>
                  <span>{d.width} × {d.height}</span>
                </div>
                <KV
                  rows={[
                    ['Name', d.name],
                    ['Size', d.inches ? `${d.inches}" diagonal` : ''],
                    ['Resolution', `${d.width} × ${d.height}`],
                    ['Refresh rate', `${d.hz} Hz`],
                    ['Scaling', `${d.scale}%`],
                    ['Made in', d.year ? String(d.year) : ''],
                  ]}
                />
              </Card>
            ))}

            <Card icon={Circuitry} title="Motherboard and BIOS">
              <KV
                rows={[
                  ['Maker', inv.board.maker],
                  ['Model', `${inv.board.product}${inv.board.version ? ` (rev ${inv.board.version})` : ''}`],
                  ['BIOS', `${inv.board.bios} by ${inv.board.biosMaker}`],
                  ['BIOS date', inv.board.biosDate ? `${new Date(inv.board.biosDate).toLocaleDateString()} (${timeAgo(inv.board.biosDate)})` : ''],
                ]}
              />
              <p className="t-caption c-3" style={{ margin: 0 }}>BIOS updates come only from your PC maker's support site. Install one only if it fixes a problem you have.</p>
            </Card>

            {inv.battery && (
              <Card icon={BatteryCharging} title="Battery" badge={health != null && <Badge tone={health < 0.7 ? 'orange' : 'green'}>{Math.round(health * 100)}% health</Badge>}>
                <div className="capacity-bars">
                  <div><span className="t-caption c-3">When new</span><div className="meter"><span style={{ width: '100%', background: 'var(--fill-press)' }} /></div><span className="num t-caption">{(inv.battery.designMwh / 1000).toFixed(1)} Wh</span></div>
                  <div><span className="t-caption c-3">Today</span><div className="meter"><span style={{ width: `${(health ?? 0) * 100}%`, background: (health ?? 1) < 0.7 ? 'var(--orange-fill)' : 'var(--green-fill)' }} /></div><span className="num t-caption">{(inv.battery.fullMwh / 1000).toFixed(1)} Wh</span></div>
                </div>
                <KV rows={[['Model', inv.battery.name], ['Maker', inv.battery.maker], ['Chemistry', inv.battery.chemistry]]} />
              </Card>
            )}

            <Card icon={Keyboard} title="Keyboard and pointing">
              <KV rows={[...inv.keyboards.map((k, i) => [`Keyboard${inv.keyboards.length > 1 ? ` ${i + 1}` : ''}`, k] as [string, string]), ...inv.pointing.map((p, i) => [`Pointing${inv.pointing.length > 1 ? ` ${i + 1}` : ''}`, <span key={p}><Mouse size={12} /> {p}</span>] as [string, ReactNode])]} />
            </Card>

            <Card icon={Speaker} title="Audio and camera">
              <KV
                rows={[
                  ...inv.audio.filter((a) => !/microphone|mic/i.test(a)).map((a, i, l) => [`Output${l.length > 1 ? ` ${i + 1}` : ''}`, a] as [string, string]),
                  ...inv.audio.filter((a) => /microphone|mic/i.test(a)).map((a, i, l) => [`Input${l.length > 1 ? ` ${i + 1}` : ''}`, a] as [string, string]),
                  ...inv.cameras.map((c) => ['Camera', <span key={c}><Camera size={12} /> {c}</span>] as [string, ReactNode]),
                ]}
              />
            </Card>

            <Card icon={Network} title="Network and Bluetooth">
              <KV
                rows={[
                  ...inv.network.map((n) => [n.name, `${n.chip}${n.status === 'Up' ? ` · ${n.speed}` : ' · not connected'}`] as [string, string]),
                  ...inv.bluetooth.map((b) => ['Bluetooth', <span key={b}><Bluetooth size={12} /> {b}</span>] as [string, ReactNode]),
                ]}
              />
            </Card>

            {inv.usb.length > 0 && (
              <Card icon={Usb} title="USB devices" badge={<Badge>{inv.usb.length}</Badge>}>
                <KV rows={inv.usb.map((u, i) => [u.kind || `Device ${i + 1}`, u.name] as [string, string])} />
              </Card>
            )}

            <Card icon={WindowsLogo} title="Windows">
              <KV
                rows={[
                  ['Edition', inv.system.os.replace('Microsoft ', '')],
                  ['Version', inv.system.version],
                  ['Build', inv.system.build],
                  ['Installed', `${new Date(inv.system.installed).toLocaleDateString()} (${timeAgo(inv.system.installed)})`],
                  ['PC model', inv.system.model],
                ]}
              />
            </Card>
          </div>
        </>
      )}
    </PageShell>
  );
}
