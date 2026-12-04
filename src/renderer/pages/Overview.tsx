import { useEffect, useState } from 'react';
import { buildReport } from '../lib/report';
import { DrivesCard, HardwareTiles, QuickActions, RecentCard, TopMemoryCard, useSensors } from '../components/HomeWidgets';
import { LaptopControls } from '../components/LaptopControls';
import NumberFlow from '@number-flow/react';
import { CheckCircle2, ChevronRight, Lightbulb, Cpu, HardDrive, Info, MemoryStick, ShieldCheck, Sparkles, Wifi } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAfterPaint, useAsync, useInterval } from '../lib/hooks';
import { useStore } from '../lib/store';
import { runCheckup, STEPS, type Finding } from '../lib/checkup';
import { PageShell, type PageId } from '../components/Shell';
import { Badge, Button, Group, Meter, Ring, Row, Skel, Sparkline, Spinner } from '../components/ui';
import { formatBytes, plural, timeAgo } from '../../shared/format';
import type { SystemStats } from '../../shared/types';

interface CheckState {
  findings: Finding[];
  at: number;
  fixed: string[];
}

/** Splits "12.3 GB" into a number NumberFlow can animate and its unit. */
function bytesParts(bytes: number, digits: number): { value: number; unit: string } {
  const [v = '0', unit = ''] = formatBytes(bytes, digits).split(/[\s ]+/);
  return { value: Number(v.replace(/,/g, '')) || 0, unit };
}

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function Overview({ go }: { go: (p: PageId) => void }) {
  const { scanJunk, cleanJunk, confirm, report, toast, memo, setMemo } = useStore();
  const check = memo.checkup as CheckState | undefined;
  const [running, setRunning] = useState(false);
  const [stepId, setStepId] = useState<string | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);

  // Startup timing marker (read by the dev tour's Perf step).
  useEffect(() => {
    const w = window as unknown as { __cwHomeReady?: number };
    requestAnimationFrame(() => { w.__cwHomeReady ??= performance.now(); });
  }, []);

  const [stats, setStats] = useState<SystemStats | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  useInterval(() => {
    api.system.stats().then((s) => {
      setStats(s);
      setCpuHistory((h) => [...h.slice(-39), s.cpuPct]);
    }, () => undefined);
  }, 2000);
  const [net] = useAsync(() => api.network.status(), []);
  const [history, reloadHistory] = useAsync(() => api.history.list(), []);
  const [saving, setSaving] = useState(false);
  const [cleanedAt, setCleanedAt] = useState(0);
  const sensors = useSensors();
  // Secondary cards (drives, memory list, activity, quick controls) start just after the first paint.
  const later = useAfterPaint(350);
  const freedTotal = (history.data ?? []).reduce((a, h) => a + h.freedBytes, 0);

  const saveReport = async () => {
    setSaving(true);
    try {
      const { html, fileName } = await buildReport(check?.findings);
      const where = await api.app.saveReport(html, fileName);
      if (where) toast('Report saved. It opens in any web browser.');
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setSaving(false);
  };

  // "Check my PC" from the tray or search.
  const autoCheck = memo.autoCheck as number | undefined;
  useEffect(() => {
    if (autoCheck && !running) {
      setMemo('autoCheck', undefined);
      void start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck]);

  const start = async () => {
    setRunning(true);
    try {
      const findings = await runCheckup(() => scanJunk('main'), (ids) => cleanJunk(ids, 'main'), setStepId);
      setMemo('checkup', { findings, at: Date.now(), fixed: [] } satisfies CheckState);
      void reloadHistory();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setStepId(null);
    setRunning(false);
  };

  const markFixed = (id: string) => {
    const cur = memo.checkup as CheckState;
    setMemo('checkup', { ...cur, fixed: [...cur.fixed, id] });
  };

  const fixOne = async (f: Finding, ask = true) => {
    if (!f.fix) return false;
    if (ask && f.fix.confirm) {
      const ok = await confirm({ title: `${f.fix.label}?`, message: f.fix.confirm, confirmLabel: f.fix.label });
      if (!ok) return false;
    }
    setFixing(f.id);
    try {
      const r = await f.fix.run();
      report(r);
      if (r.ok) markFixed(f.id);
      return r.ok;
    } catch (e) {
      toast(errorText(e), 'error');
      return false;
    } finally {
      setFixing(null);
    }
  };

  const open = check ? check.findings.filter((f) => !check.fixed.includes(f.id)) : [];
  const autoFixes = open.filter((f) => f.fix?.auto);
  const problems = open.filter((f) => f.level === 'problem').length;

  const fixRecommended = async () => {
    const ok = await confirm({
      title: `Fix ${plural(autoFixes.length, 'thing')}?`,
      message: (
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          {autoFixes.map((f) => (
            <li key={f.id}>{f.fix!.label}</li>
          ))}
        </ul>
      ),
      confirmLabel: 'Fix now',
    });
    if (!ok) return;
    for (const f of autoFixes) await fixOne(f, false);
  };

  const diskUsed = stats ? 1 - stats.diskFree / stats.diskTotal : 0;
  const memPct = stats ? stats.memUsed / stats.memTotal : 0;
  const stepIndex = STEPS.findIndex((s) => s.id === stepId);
  const delay = (i: number) => ({ '--i': i }) as React.CSSProperties;

  return (
    <PageShell title="Home" largeTitle={greeting()}>
      <section className="card hero check-hero" aria-label="Check my PC">
        {!running && !check && (
          <>
            <div className="hero-mark" aria-hidden>
              <Sparkles size={34} weight="duotone" />
            </div>
            <div className="hero-body">
              <h2 className="t-title1" style={{ margin: 0 }}>Is your PC running well?</h2>
              <p>One check looks at storage, memory, startup, internet, battery, updates and privacy, then explains anything worth fixing in plain words. Nothing changes until you say so.</p>
              <div className="hero-actions">
                <Button variant="primary" size="lg" onClick={start}>
                  Check my PC
                </Button>
              </div>
            </div>
          </>
        )}

        {running && (
          <>
            <Ring value={(stepIndex + 0.5) / STEPS.length} size={120} stroke={8} label="Check progress">
              <span className="t-title3 num">{Math.max(1, stepIndex + 1)}/{STEPS.length}</span>
            </Ring>
            <div className="hero-body">
              <h2 className="t-title2" style={{ margin: 0 }}>Checking your PC</h2>
              <ol className="steps">
                {STEPS.map((s, i) => (
                  <li key={s.id} data-state={i < stepIndex ? 'done' : i === stepIndex ? 'active' : 'todo'}>
                    {i < stepIndex ? <CheckCircle2 size={16} weight="fill" /> : i === stepIndex ? <Spinner label={s.label} /> : <span className="step-dot" />}
                    {s.label}
                  </li>
                ))}
              </ol>
            </div>
          </>
        )}

        {!running && check && (
          <>
            <div className={`hero-mark ${problems ? 'warn' : open.length ? '' : 'good'}`} aria-hidden>
              {problems ? <Info size={34} weight="duotone" /> : <ShieldCheck size={34} weight="duotone" />}
            </div>
            <div className="hero-body">
              <h2 className="t-title1" style={{ margin: 0 }}>
                {problems ? `${plural(problems, 'thing')} slowing your PC down` : open.length ? 'Your PC is in good shape' : 'All done. Your PC is in good shape'}
              </h2>
              <p>
                {open.length
                  ? `${problems ? 'Fix the problems first. ' : ''}${open.length - problems > 0 ? `${plural(open.length - problems, 'suggestion')} below can help too.` : ''}`
                  : 'Nothing needs your attention right now.'}{' '}
                <span className="c-3">Checked {timeAgo(check.at) === 'today' ? 'just now' : timeAgo(check.at)}.</span>
              </p>
              <div className="hero-actions">
                {autoFixes.length > 0 && (
                  <Button variant="primary" size="lg" disabled={!!fixing} onClick={fixRecommended}>
                    Fix recommended ({autoFixes.length})
                  </Button>
                )}
                <Button size="md" variant={autoFixes.length ? 'secondary' : 'primary'} onClick={start} disabled={!!fixing}>
                  Check again
                </Button>
                <Button size="md" variant="plain" loading={saving} onClick={saveReport}>
                  Save report
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      <QuickActions
        go={go}
        saving={saving}
        onSaveReport={() => void saveReport()}
        onCleaned={() => {
          void reloadHistory();
          setCleanedAt(Date.now());
        }}
      />

      {!running && check && check.findings.length > 0 && (
        <Group title="What we found" footer="“Fix recommended” only applies the safe fixes. Everything else waits for your choice.">
          {check.findings.map((f) => {
            const done = check.fixed.includes(f.id);
            return (
              <div key={f.id} className="row-block finding">
                <Row
                  inset={62}
                  leading={
                    <span className={`tile ${done ? 'green' : f.level === 'problem' ? 'orange' : ''}`} aria-hidden>
                      {done ? <CheckCircle2 size={17} weight="fill" /> : f.level === 'problem' ? <Info size={17} weight="bold" /> : <Lightbulb size={17} />}
                    </span>
                  }
                  title={
                    <>
                      <span className={done ? 'c-2' : ''}>{f.title}</span>
                      {done ? <Badge tone="green">Fixed</Badge> : f.level === 'problem' ? <Badge tone="orange">Fix this</Badge> : <Badge>Suggestion</Badge>}
                    </>
                  }
                  sub={done ? undefined : f.explain}
                  aside={
                    done ? undefined : (
                      <>
                        {f.go && (
                          <Button variant="plain" onClick={() => go(f.go!.page)}>
                            {f.go.label} <ChevronRight size={13} />
                          </Button>
                        )}
                        {f.fix && (
                          <Button variant={f.level === 'problem' ? 'primary' : 'secondary'} loading={fixing === f.id} disabled={!!fixing && fixing !== f.id} onClick={() => void fixOne(f)}>
                            {f.fix.label}
                          </Button>
                        )}
                      </>
                    )
                  }
                />
              </div>
            );
          })}
        </Group>
      )}

      <section aria-label="Right now">
        <h2 className="group-title" style={{ margin: '0 2px 10px' }}>Right now</h2>
        <div className="bento bento-live">
          <button className="stat" style={delay(0)} onClick={() => go('activity')}>
            <div className="stat-head">
              <Cpu size={15} aria-hidden /> <span className="grow">Processor</span>
              <span className="num" style={{ color: 'var(--text)', fontWeight: 600 }}>{stats ? <NumberFlow value={stats.cpuPct} suffix="%" /> : ''}</span>
            </div>
            <div className="spacer" />
            <Sparkline values={cpuHistory} label={`Processor use over the last ${cpuHistory.length * 2} seconds`} />
            <div className="t-callout c-3">{stats ? (stats.cpuPct > 80 ? 'Working very hard' : stats.cpuPct > 40 ? 'Busy' : 'Mostly idle') : ' '}</div>
          </button>
          <button className="stat" style={delay(1)} onClick={() => go('activity')}>
            <div className="stat-head">
              <MemoryStick size={15} aria-hidden /> Memory
            </div>
            <div className="stat-value">
              {stats ? <NumberFlow value={Math.round(memPct * 100)} suffix="%" /> : <Skel w={50} h={22} />}
              {stats && <small>in use</small>}
            </div>
            <Meter value={memPct} label="Memory in use" />
            <div className="t-callout c-3">{stats ? (memPct > 0.85 ? 'Almost full' : memPct > 0.65 ? 'Getting busy' : 'Plenty left') : ' '}</div>
          </button>
          <button className="stat" style={delay(2)} onClick={() => go('large')}>
            <div className="stat-head">
              <HardDrive size={15} aria-hidden /> Free space on {stats?.systemDrive ?? 'C:'}
            </div>
            <div className="stat-value">
              {stats ? <NumberFlow value={bytesParts(stats.diskFree, 0).value} /> : <Skel w={50} h={22} />}
              {stats && <small>{bytesParts(stats.diskFree, 0).unit} free</small>}
            </div>
            <Meter value={diskUsed} label="Drive used" />
            <div className="t-callout c-3">{stats ? (diskUsed > 0.9 ? 'Almost full' : diskUsed > 0.75 ? 'Getting full' : 'Enough room') : ' '}</div>
          </button>
          <button className="stat" style={delay(3)} onClick={() => go('settings')}>
            <div className="stat-head">
              <Sparkles size={15} aria-hidden /> Freed so far
            </div>
            <div className="stat-value">
              {history.data ? <NumberFlow value={bytesParts(freedTotal, 1).value} /> : <Skel w={50} h={22} />}
              {history.data && <small>{bytesParts(freedTotal, 1).unit}</small>}
            </div>
            <div className="spacer" />
            <div className="t-callout c-3">{history.data?.length ? `${plural(history.data.length, 'cleanup')}, last ${timeAgo(history.data[0].at)}` : 'No cleanups yet'}</div>
          </button>
          <button className="stat" style={delay(4)} onClick={() => go('network')}>
            <div className="stat-head">
              <Wifi size={15} aria-hidden /> Internet
            </div>
            <div className="stat-value" style={{ fontSize: 19 }}>
              {net.data ? <span className="truncate" style={{ display: 'block' }}>{net.data.connected ? net.data.wifi?.ssid || 'Wired' : 'Not connected'}</span> : <Skel w={120} h={20} />}
            </div>
            <div className="spacer" />
            <div className="t-callout c-3 truncate">
              {net.data?.wifi ? (net.data.wifi.signal >= 70 ? 'Strong Wi-Fi signal' : net.data.wifi.signal >= 45 ? 'OK Wi-Fi signal' : 'Weak Wi-Fi signal') : net.data?.connected ? `Speed ${net.data.linkSpeed}` : ' '}
            </div>
          </button>
          <HardwareTiles go={go} sensors={sensors} start={5} />
        </div>
      </section>

      {later && (
        <section aria-label="At a glance" className="home-grid">
          <DrivesCard go={go} />
          <TopMemoryCard go={go} />
          <RecentCard go={go} uptimeSec={stats?.uptimeSec ?? null} refreshKey={cleanedAt} />
          <LaptopControls compact />
        </section>
      )}
    </PageShell>
  );
}
