import { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, Info, Monitor, Plus, Thermometer } from '../components/icons';
import { api } from '../lib/api';
import { errorText, usePageActive } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { Badge, Button, Group, Meter, Note, Row, Segmented, Skel, SkeletonRows, Sparkline, Spinner, Switch } from '../components/ui';
import { formatBytes, timeAgo } from '../../shared/format';
import type { GpuApp, GpuInfo, GpuPreference, GpuSnapshot } from '../../shared/types';

const OLD_DRIVER_MS = 365 * 86_400_000;
const vendorName = (v: GpuInfo['vendor']) => (v === 'nvidia' ? 'NVIDIA' : v === 'intel' ? 'Intel' : v === 'amd' ? 'AMD' : 'GPU');

function GpuCard({ g, history }: { g: GpuInfo; history: number[] }) {
  const old = g.driverDate != null && Date.now() - g.driverDate > OLD_DRIVER_MS;
  const memUsed = g.integrated ? g.sharedUsed + g.dedicatedUsed : g.dedicatedUsed;
  const memTotal = g.integrated ? g.sharedBytes + g.vramBytes : g.vramBytes;
  const hot = g.tempC != null && g.tempC >= 85;
  return (
    <section className="card gpu-card" aria-label={g.name}>
      <div className="gpu-head">
        <span className="tile accent" aria-hidden>
          <Monitor size={17} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="t-headline truncate">{g.name}</div>
          <div className="t-callout c-2">{g.integrated ? 'Built into the processor: saves battery' : 'Dedicated graphics card: for games and heavy apps'}</div>
        </div>
        <Badge tone={g.integrated ? undefined : 'blue'}>{g.integrated ? 'Integrated' : 'Dedicated'}</Badge>
      </div>

      <div className="gpu-usage">
        <div>
          <div className="stat-value">
            {Math.round(g.usagePct)}
            <small>% busy</small>
          </div>
          <div className="t-callout c-3">{g.usagePct > 80 ? 'Working very hard' : g.usagePct > 25 ? 'In use' : 'Mostly idle'}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Sparkline values={history} label={`${g.name} usage over the last ${history.length * 3} seconds`} />
        </div>
      </div>

      <div className="gpu-facts">
        <div>
          <span className="t-caption c-3">{g.integrated ? 'Memory (shared with the PC)' : 'Video memory'}</span>
          <span className="num">
            {formatBytes(memUsed)} <span className="c-3">of {formatBytes(memTotal, 0)}</span>
          </span>
          <Meter value={memTotal ? memUsed / memTotal : 0} label="Video memory used" />
        </div>
        {g.tempC != null && (
          <div>
            <span className="t-caption c-3">Temperature</span>
            <span className={`num ${hot ? 'c-orange' : ''}`} style={{ fontWeight: hot ? 600 : undefined }}>
              <Thermometer size={13} aria-hidden /> {Math.round(g.tempC)} °C
            </span>
            <span className="t-caption c-3">{hot ? 'Hot: check the vents for dust' : g.tempC >= 75 ? 'Warm, normal under load' : 'Cool'}</span>
          </div>
        )}
        {g.powerW != null && (
          <div>
            <span className="t-caption c-3">Power</span>
            <span className="num">{g.powerW.toFixed(0)} W</span>
            <span className="t-caption c-3">{g.clockMhz ? `${g.clockMhz} MHz` : ''}{g.fanPct != null ? ` · fan ${g.fanPct}%` : ''}</span>
          </div>
        )}
        {g.refreshRate && (
          <div>
            <span className="t-caption c-3">Display</span>
            <span className="num">{g.refreshRate} Hz</span>
            <span className="t-caption c-3">{g.resolution}</span>
          </div>
        )}
      </div>

      <div className={`gpu-driver ${old ? 'warn' : ''}`}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="t-callout" style={{ fontWeight: 540 }}>
            Driver {g.driverVersion}
            {old && <Badge tone="orange">Outdated</Badge>}
          </div>
          <div className="t-caption c-2">
            {g.driverDate ? `Released ${timeAgo(g.driverDate)}. ` : ''}
            {old ? 'Newer drivers fix bugs and often make games and video run better.' : 'Recent enough.'}
          </div>
        </div>
        {g.vendor !== 'other' && (
          <Button variant={old ? 'primary' : 'plain'} onClick={() => void api.gpu.openDriverPage(g.vendor)}>
            Get latest driver
          </Button>
        )}
      </div>
    </section>
  );
}

export function GpuPage() {
  const { report, toast, advanced, confirm } = useStore();
  const [snap, setSnap] = useState<GpuSnapshot | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const s = await api.gpu.snapshot();
      setSnap(s);
      setError('');
      setHistory((h) => {
        const n = { ...h };
        for (const g of s.gpus) n[g.luid] = [...(h[g.luid] ?? []).slice(-29), g.usagePct];
        return n;
      });
    } catch (e) {
      setError(errorText(e));
    }
    inFlight.current = false;
  }, []);

  const active = usePageActive();
  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [refresh, active]);

  const hybrid = (snap?.gpus.length ?? 0) > 1;
  const gpuName = (luid: string) => {
    const g = snap?.gpus.find((x) => x.luid === luid);
    return g ? vendorName(g.vendor) : '';
  };

  const setPref = async (a: Pick<GpuApp, 'path' | 'name'>, pref: GpuPreference) => {
    setBusy(a.path);
    try {
      report(await api.gpu.setPreference(a.path, pref));
      setSnap((s) => (s ? { ...s, apps: s.apps.some((x) => x.path === a.path) ? s.apps.map((x) => (x.path === a.path ? { ...x, preference: pref } : x)) : [...s.apps, { path: a.path, name: a.name, usagePct: 0, gpus: [], preference: pref, icon: null }] } : s));
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  const addApp = async () => {
    const p = await api.gpu.pickApp();
    if (p) await setPref({ path: p, name: p.split('\\').pop()!.replace(/\.exe$/i, '') }, 'high');
  };

  const highName = snap?.gpus.find((g) => !g.integrated)?.name;
  const savingName = snap?.gpus.find((g) => g.integrated)?.name;

  return (
    <PageShell title="Graphics">
      <p className="page-intro">
        {hybrid
          ? 'Your PC has two graphics chips: a power-saving one built into the processor, and a faster dedicated card. Windows switches between them; here you can see which apps use which, and choose.'
          : 'How hard your graphics chip is working, how much video memory is in use, and whether its driver is up to date.'}
      </p>

      {error && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read graphics information: {error}
        </Note>
      )}

      {!snap && !error && (
        <div className="gpu-grid">
          {[0, 1].map((i) => (
            <div key={i} className="card gpu-card">
              <Skel w="60%" h={14} />
              <Skel w="40%" h={30} />
              <Skel h={44} />
              <Skel w="80%" h={12} />
            </div>
          ))}
        </div>
      )}

      {snap && snap.gpus.length === 0 && (
        <Note icon={<Info size={16} />}>No graphics adapters were reported by Windows.</Note>
      )}

      {snap && snap.gpus.length > 0 && (
        <div className="gpu-grid">
          {[...snap.gpus]
            .sort((a, b) => Number(a.integrated) - Number(b.integrated))
            .map((g) => (
              <GpuCard key={g.luid} g={g} history={history[g.luid] ?? []} />
            ))}
        </div>
      )}

      {snap && (
        <Group
          title="Apps using graphics"
          aside={
            hybrid ? (
              <Button variant="plain" onClick={addApp}>
                <Plus size={14} /> Choose for another app
              </Button>
            ) : undefined
          }
          footer={
            hybrid
              ? `High performance uses ${highName ?? 'the dedicated card'}: smoother in games and video editors, but uses more battery. Power saving uses ${savingName ?? 'the built-in chip'}. Restart an app after changing it.`
              : 'Apps that are using the graphics chip right now.'
          }
        >
          {snap.apps.length === 0 && <Row title="No apps are using graphics heavily right now" sub="Open a game or video to see it here." />}
          {snap.apps.map((a) => (
            <Row
              key={a.path || a.name}
              inset={54}
              leading={
                a.icon ? (
                  <img className="app-icon" src={a.icon} alt="" />
                ) : (
                  <span className="app-icon-fallback" aria-hidden>
                    <AppWindow size={15} />
                  </span>
                )
              }
              title={
                <>
                  <span className="truncate">{a.name}</span>
                  {hybrid && a.gpus.map((l) => <Badge key={l} tone={snap.gpus.find((g) => g.luid === l)?.integrated ? undefined : 'blue'}>{gpuName(l)}</Badge>)}
                </>
              }
              sub={a.usagePct > 0 ? `Using ${a.usagePct.toFixed(1)}% of graphics` : 'Not running'}
              aside={
                hybrid && a.path ? (
                  <>
                    {busy === a.path && <Spinner label="Saving" />}
                    <Segmented<GpuPreference>
                      label={`Graphics for ${a.name}`}
                      value={a.preference}
                      onChange={(v) => setPref(a, v)}
                      options={[
                        { value: 'auto', label: 'Auto' },
                        { value: 'saving', label: 'Power saving' },
                        { value: 'high', label: 'High performance' },
                      ]}
                    />
                  </>
                ) : (
                  <span className="row-value">{a.usagePct.toFixed(1)}%</span>
                )
              }
            />
          ))}
        </Group>
      )}

      {snap && advanced && snap.hardwareScheduling !== 'unsupported' && (
        <Group title="Advanced" footer="Needs a restart. Some games and capture tools run better with it on, others with it off.">
          <Row
            title="Hardware-accelerated GPU scheduling"
            sub="Lets the graphics card manage its own memory, which can lower latency in games."
            aside={
              <Switch
                checked={snap.hardwareScheduling === 'on'}
                disabled={!!busy}
                label="Hardware-accelerated GPU scheduling"
                onChange={async (v) => {
                  if (!(await confirm({ title: `Turn ${v ? 'on' : 'off'} GPU scheduling?`, message: 'Windows asks for permission, and the change applies after you restart your PC.', confirmLabel: v ? 'Turn on' : 'Turn off' }))) return;
                  setBusy('hags');
                  report(await api.gpu.setHardwareScheduling(v));
                  setBusy(null);
                  void refresh();
                }}
              />
            }
          />
        </Group>
      )}
      {!snap && !error && <SkeletonRows rows={3} label="Reading graphics apps" />}
    </PageShell>
  );
}
