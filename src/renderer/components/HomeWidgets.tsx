import { useEffect, useState, type CSSProperties } from 'react';
import NumberFlow from '@number-flow/react';
import { BatteryCharging, ChevronRight, Fan, FileText, Gauge, HardDrive, History, Monitor, RefreshCw, Sparkles, Thermometer } from './icons';
import { api } from '../lib/api';
import { errorText, useAfterPaint, useAsync, useInterval } from '../lib/hooks';
import { useStore } from '../lib/store';
import { Button, Meter, Skel } from './ui';
import type { PageId } from './Shell';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { HardwareSensors } from '../../shared/types';

const delay = (i: number) => ({ '--i': i }) as CSSProperties;

/* ------------------------------------------------------------ quick actions */

/** One-click jobs people do most, so they don't have to hunt for them. */
export function QuickActions({ go, onSaveReport, saving, onCleaned }: { go: (p: PageId) => void; onSaveReport: () => void; saving: boolean; onCleaned: () => void }) {
  const { confirm, report, toast } = useStore();
  const [cleaning, setCleaning] = useState(false);

  const quickClean = async () => {
    const ok = await confirm({
      title: 'Quick clean?',
      message: 'Deletes temporary files and app caches that are safe to remove. The Recycle Bin, Downloads and anything needing administrator permission are left alone.',
      confirmLabel: 'Clean',
    });
    if (!ok) return;
    setCleaning(true);
    try {
      report(await api.app.quickClean());
      onCleaned();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setCleaning(false);
  };

  const items = [
    { icon: Sparkles, title: 'Quick clean', sub: 'Safe junk, one click', onClick: quickClean, busy: cleaning },
    { icon: Gauge, title: 'Internet speed', sub: 'Test your connection', onClick: () => go('network') },
    { icon: RefreshCw, title: 'Windows updates', sub: 'Updates and drivers', onClick: () => go('updates') },
    { icon: FileText, title: 'Save a PC report', sub: 'To share for help', onClick: onSaveReport, busy: saving },
  ];
  return (
    <section aria-label="Quick actions" className="quick-actions">
      {items.map((it, i) => (
        <button key={it.title} className="quick-action" style={delay(i)} onClick={it.onClick} disabled={it.busy}>
          <span className="quick-icon" aria-hidden>
            {it.busy ? <span className="spinner" /> : <it.icon size={18} weight="duotone" />}
          </span>
          <span className="quick-text">
            <strong>{it.title}</strong>
            <span className="t-callout c-3">{it.busy ? 'Working…' : it.sub}</span>
          </span>
        </button>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------ live hardware tiles */

/** Temperature + fans, battery and graphics tiles (refreshed every 5 s while Home is open). */
export function useSensors(): HardwareSensors | null {
  const [s, setS] = useState<HardwareSensors | null>(null);
  // Sensors take a PowerShell round trip: start just after the first paint, then every 5 s.
  const ready = useAfterPaint(500);
  useInterval(() => void api.hardware.sensors().then(setS, () => undefined), ready ? 5000 : null);
  return s;
}

const heat = (c: number) => (c >= 90 ? 'Very hot' : c >= 80 ? 'Hot' : c >= 65 ? 'Warm' : 'Cool');

export function HardwareTiles({ go, sensors, start }: { go: (p: PageId) => void; sensors: HardwareSensors | null; start: number }) {
  const [inv] = useAsync(() => api.hardware.inventory(), []);
  const s = sensors;
  const zone = s?.thermalZones.length ? Math.max(...s.thermalZones.map((z) => z.c)) : null;
  const fan = s?.fans.length ? Math.max(...s.fans.map((f) => f.rpm)) : null;
  const gpu = s?.gpus[0];
  const bat = s?.battery;
  const battery = inv.data?.battery;
  const batPct = battery && bat ? Math.min(100, Math.round((bat.remainingMwh / battery.fullMwh) * 100)) : null;
  const health = battery ? Math.round((battery.fullMwh / battery.designMwh) * 100) : null;

  return (
    <>
      <button className="stat" style={delay(start)} onClick={() => go('hardware')}>
        <div className="stat-head">
          <Thermometer size={15} aria-hidden /> Temperature
        </div>
        <div className="stat-value">{zone != null ? <NumberFlow value={Math.round(zone)} suffix="°C" /> : s ? '-' : <Skel w={50} h={22} />}</div>
        <Meter value={zone != null ? zone / 105 : 0} label="Temperature" />
        <div className="t-callout c-3 truncate">
          {zone != null ? heat(zone) : ' '}
          {fan != null ? ` · fans ${fan ? `${fan.toLocaleString()} RPM` : 'off'}` : ''}
        </div>
      </button>
      {battery && (
        <button className="stat" style={delay(start + 1)} onClick={() => go('hardware')}>
          <div className="stat-head">
            <BatteryCharging size={15} aria-hidden /> Battery
          </div>
          <div className="stat-value">
            {batPct != null ? <NumberFlow value={batPct} suffix="%" /> : <Skel w={50} h={22} />}
            {bat && <small>{bat.charging ? 'charging' : bat.discharging ? 'on battery' : 'plugged in'}</small>}
          </div>
          <Meter value={(batPct ?? 0) / 100} label="Battery charge" fuller="good" />
          <div className="t-callout c-3">{health != null ? `Health ${health}%${health < 70 ? ': worn' : ''}` : ' '}</div>
        </button>
      )}
      {gpu && (
        <button className="stat" style={delay(start + 2)} onClick={() => go('gpu')}>
          <div className="stat-head">
            <Monitor size={15} aria-hidden /> <span className="grow truncate">{gpu.name.replace(/NVIDIA GeForce |AMD Radeon /, '')}</span>
          </div>
          <div className="stat-value">
            {gpu.tempC != null ? <NumberFlow value={Math.round(gpu.tempC)} suffix="°C" /> : '-'}
            {gpu.usage != null && <small>{gpu.usage}% busy</small>}
          </div>
          <Meter value={(gpu.usage ?? 0) / 100} label="Graphics card usage" />
          <div className="t-callout c-3">{gpu.watts != null ? `${gpu.watts.toFixed(0)} W` : ' '}{gpu.clockMhz ? ` · ${gpu.clockMhz} MHz` : ''}</div>
        </button>
      )}
      {!gpu && s && s.fans.length > 0 && (
        <button className="stat" style={delay(start + 2)} onClick={() => go('hardware')}>
          <div className="stat-head">
            <Fan size={15} aria-hidden /> Fans
          </div>
          <div className="stat-value">
            <NumberFlow value={fan ?? 0} />
            <small>RPM</small>
          </div>
          <div className="spacer" />
          <div className="t-callout c-3">{plural(s.fans.length, 'fan')}</div>
        </button>
      )}
    </>
  );
}

/* ------------------------------------------------------------ drives */

export function DrivesCard({ go }: { go: (p: PageId) => void }) {
  const [drives] = useAsync(() => api.app.drives(), []);
  return (
    <section className="card home-card" aria-label="Drives">
      <header className="home-card-head">
        <HardDrive size={16} aria-hidden /> <h2>Drives</h2>
        <Button variant="plain" onClick={() => go('storage')}>
          Details <ChevronRight size={13} />
        </Button>
      </header>
      {!drives.data && <Skel h={40} />}
      {drives.data?.map((d) => {
        const used = d.size ? 1 - d.free / d.size : 0;
        return (
          <div key={d.letter} className="drive-row">
            <div className="drive-top">
              <strong>
                {d.letter} {d.label && <span className="c-3">{d.label}</span>}
              </strong>
              <span className="num c-2">{formatBytes(d.free)} free of {formatBytes(d.size, 0)}</span>
            </div>
            <Meter value={used} label={`${d.letter} used`} />
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------------------------------------ memory users */

export function TopMemoryCard({ go }: { go: (p: PageId) => void }) {
  const [rows, reload] = useAsync(() => api.system.processes(), []);
  useInterval(() => void reload(), 10_000, false);
  const top = (rows.data ?? []).slice(0, 5);
  const max = Math.max(1, ...top.map((r) => r.memBytes));
  return (
    <section className="card home-card" aria-label="Using the most memory">
      <header className="home-card-head">
        <Gauge size={16} aria-hidden /> <h2>Using the most memory</h2>
        <Button variant="plain" onClick={() => go('activity')}>
          See all <ChevronRight size={13} />
        </Button>
      </header>
      {!rows.data && <Skel h={60} />}
      {top.map((r) => (
        <div key={r.name} className="mem-row">
          <span className="truncate">
            {r.name}
            {r.count > 1 && <span className="c-3"> ×{r.count}</span>}
          </span>
          <span className="mem-bar" aria-hidden>
            <span style={{ width: `${(r.memBytes / max) * 100}%` }} />
          </span>
          <span className="num c-2">{formatBytes(r.memBytes)}</span>
        </div>
      ))}
    </section>
  );
}

/* ------------------------------------------------------------ recent activity */

export function RecentCard({ go, uptimeSec, refreshKey }: { go: (p: PageId) => void; uptimeSec: number | null; refreshKey: number }) {
  const [history, reload] = useAsync(() => api.history.list(), []);
  useEffect(() => {
    if (refreshKey) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  const days = uptimeSec != null ? uptimeSec / 86400 : null;
  return (
    <section className="card home-card" aria-label="Recent activity">
      <header className="home-card-head">
        <History size={16} aria-hidden /> <h2>Recent activity</h2>
        <Button variant="plain" onClick={() => go('settings')}>
          History <ChevronRight size={13} />
        </Button>
      </header>
      {days != null && (
        <div className={`recent-row ${days >= 7 ? 'warn' : ''}`}>
          <span>{days >= 1 ? `Last restart ${Math.floor(days)} ${Math.floor(days) === 1 ? 'day' : 'days'} ago` : `Last restart ${Math.max(1, Math.round(days * 24))} h ago`}</span>
          <span className="c-3 t-callout">{days >= 7 ? 'A restart clears memory and finishes updates' : 'Fine'}</span>
        </div>
      )}
      {history.data?.length === 0 && <div className="recent-row c-3">No cleanups yet. Try Quick clean above.</div>}
      {history.data?.slice(0, 4).map((h) => (
        <div key={h.at} className="recent-row">
          <span className="truncate">{h.label}</span>
          <span className="c-3 t-callout num">
            {formatBytes(h.freedBytes)} · {timeAgo(h.at)}
          </span>
        </div>
      ))}
    </section>
  );
}
