import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, ChevronDown, Cpu, HardDrive, Info, MemoryStick, RefreshCw, Search, ShieldCheck } from '../components/icons';
import { api } from '../lib/api';
import { errorText, usePageActive } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { LockFinderGroup } from '../components/IssueGroups';
import { Badge, Button, Group, Meter, Note, Row, Segmented, SkeletonRows, Switch } from '../components/ui';
import { formatBytes, formatDuration, plural } from '../../shared/format';
import type { ActivitySnapshot, ProcessInfo } from '../../shared/types';

type Sort = 'memory' | 'cpu' | 'disk';

interface ProcGroup {
  key: string;
  label: string;
  company: string;
  note: string | null;
  icon: string | null;
  procs: ProcessInfo[];
  cpu: number;
  mem: number;
  disk: number;
  critical: boolean;
  self: boolean;
}

function groupProcesses(list: ProcessInfo[]): ProcGroup[] {
  const map = new Map<string, ProcGroup>();
  for (const p of list) {
    const key = p.name.toLowerCase();
    let g = map.get(key);
    if (!g) {
      g = { key, label: p.description || p.name, company: p.company, note: p.note, icon: p.icon, procs: [], cpu: 0, mem: 0, disk: 0, critical: false, self: false };
      map.set(key, g);
    }
    g.procs.push(p);
    g.cpu += p.cpuPct;
    g.mem += p.memBytes;
    g.disk += p.diskBps;
    g.critical ||= p.critical;
    g.self ||= p.self;
    g.icon ??= p.icon;
    if (!g.company && p.company) g.company = p.company;
  }
  return [...map.values()];
}

const pct = (v: number) => (v >= 10 ? `${Math.round(v)}%` : `${v.toFixed(1)}%`);
const elapsed = (ms: number | null) => (ms ? `${formatDuration(Math.max(60, (Date.now() - ms) / 1000))} ago` : 'unknown');

export function ActivityPage() {
  const { confirm, report, toast } = useStore();
  const [snap, setSnap] = useState<ActivitySnapshot | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(true);
  const [sort, setSort] = useState<Sort>('memory');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [ending, setEnding] = useState<string | null>(null);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      setSnap(await api.system.activity());
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
    inFlight.current = false;
    setLoading(false);
  }, []);

  const active = usePageActive();
  useEffect(() => {
    if (!active) return;
    void refresh();
    if (!live) return;
    const id = setInterval(() => void refresh(), 4000);
    return () => clearInterval(id);
  }, [live, refresh, active]);

  const groups = useMemo(() => {
    if (!snap) return [];
    const q = query.trim().toLowerCase();
    return groupProcesses(snap.processes)
      .filter((g) => !q || g.key.includes(q) || g.label.toLowerCase().includes(q) || g.company.toLowerCase().includes(q) || g.procs.some((p) => String(p.pid) === q))
      .sort((a, b) => (sort === 'memory' ? b.mem - a.mem : sort === 'disk' ? b.disk - a.disk : b.cpu - a.cpu || b.mem - a.mem));
  }, [snap, sort, query]);

  const m = snap?.memory;
  const inUse = m ? m.total - m.available : 0;
  const memPressure = m ? inUse / m.total : 0;
  const free = m ? Math.max(0, m.available - m.cached) : 0;
  const allGroups = useMemo(() => (snap ? groupProcesses(snap.processes) : []), [snap]);
  const topMem = [...allGroups].sort((a, b) => b.mem - a.mem).filter((g) => !g.critical || g.key === 'memory compression').slice(0, 3);
  const topCpu = [...allGroups].sort((a, b) => b.cpu - a.cpu).filter((g) => g.cpu >= 3).slice(0, 3);

  const end = async (label: string, procs: ProcessInfo[]) => {
    const ok = await confirm({
      title: procs.length > 1 ? `End ${label} (${procs.length} processes)?` : `End ${label}?`,
      message: (
        <>
          The program is closed immediately. <strong>Anything unsaved in it will be lost.</strong> If it is a background service, it may start again on its own.
        </>
      ),
      confirmLabel: 'End process',
      destructive: true,
    });
    if (!ok) return;
    setEnding(label);
    try {
      const r = await api.system.endProcesses(procs.map((p) => p.pid));
      report(r);
      await refresh();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setEnding(null);
  };

  const toggle = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <PageShell
      title="What’s running"
      actions={
        <>
          <label className="search-wrap">
            <Search size={13} aria-hidden />
            <input className="search" type="search" placeholder="Search processes" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search processes" />
          </label>
          <span className="t-callout c-2" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            Live <Switch checked={live} onChange={setLive} label="Refresh automatically" />
          </span>
          {!live && (
            <Button size="md" className="icon-btn" aria-label="Refresh" onClick={() => void refresh()} loading={loading}>
              {!loading && <RefreshCw size={14} />}
            </Button>
          )}
        </>
      }
    >
      <section className="tiles" aria-label="Usage summary">
        <div className="stat">
          <div className="stat-head"><Cpu size={14} aria-hidden /> Processor</div>
          <div className="stat-value">{snap ? snap.cpuPct : '-'}<small>%</small></div>
          <Meter value={(snap?.cpuPct ?? 0) / 100} label="Processor usage" />
        </div>
        <div className="stat">
          <div className="stat-head"><MemoryStick size={14} aria-hidden /> Memory in use</div>
          <div className="stat-value">{m ? formatBytes(inUse).split(' ')[0] : '-'}<small>of {m ? formatBytes(m.total, 0) : '-'}</small></div>
          <Meter value={memPressure} label="Memory in use" />
        </div>
        <div className="stat">
          <div className="stat-head"><HardDrive size={14} aria-hidden /> Disk</div>
          <div className="stat-value">{snap ? Math.round(snap.diskBusyPct) : '-'}<small>% busy</small></div>
          <Meter value={(snap?.diskBusyPct ?? 0) / 100} label="Disk activity" />
        </div>
        <div className="stat">
          <div className="stat-head"><AppWindow size={14} aria-hidden /> Processes</div>
          <div className="stat-value">{snap ? snap.processes.length : '-'}</div>
          <div className="t-callout c-3">{snap ? `${allGroups.length} programs · ${snap.cores} CPU threads` : 'Loading…'}</div>
        </div>
      </section>

      {error && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read running processes: {error}
        </Note>
      )}

      {m && (
        <Group title="Where your memory is going" footer={`Committed ${formatBytes(m.committed)} of ${formatBytes(m.commitLimit)}: memory apps have reserved, including what Windows has moved to the page file on disk.`}>
          <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12, padding: '14px 16px' }}>
            <div className="stack-bar" role="img" aria-label={`In use ${formatBytes(inUse)}, cached ${formatBytes(m.cached)}, free ${formatBytes(free)}`}>
              <span style={{ width: `${(inUse / m.total) * 100}%`, background: memPressure > 0.85 ? 'var(--orange-fill)' : 'var(--accent)' }} />
              <span style={{ width: `${(m.cached / m.total) * 100}%`, background: 'var(--fill-press)' }} />
            </div>
            <div className="legend t-callout">
              <span><i style={{ background: memPressure > 0.85 ? 'var(--orange-fill)' : 'var(--accent)' }} /> In use by apps and Windows · <strong className="num">{formatBytes(inUse)}</strong></span>
              <span><i style={{ background: 'var(--fill-press)' }} /> Cached, freed instantly when needed · <strong className="num">{formatBytes(m.cached)}</strong></span>
              <span><i style={{ background: 'var(--track)' }} /> Free · <strong className="num">{formatBytes(free)}</strong></span>
            </div>
            <div className="t-callout" style={{ lineHeight: '18px' }}>
              {memPressure > 0.85 ? (
                <>
                  <strong className="c-orange">Your RAM is nearly full.</strong> Windows is compressing {formatBytes(m.compressed)} and moving data to disk, which makes switching apps feel slow.{' '}
                </>
              ) : (
                <>Memory use is healthy. Windows deliberately keeps memory busy with cache to make apps open faster, so 60-80% in use is normal. </>
              )}
              {topMem.length > 0 && (
                <>
                  The biggest users are {topMem.map((g, i) => (
                    <span key={g.key}>
                      {i > 0 && (i === topMem.length - 1 ? ' and ' : ', ')}
                      <strong>{g.label}</strong> ({formatBytes(g.mem)}{g.procs.length > 1 ? ` in ${g.procs.length} processes` : ''})
                    </span>
                  ))}
                  .
                </>
              )}
              {topCpu.length > 0 && (
                <>
                  {' '}Busiest right now: {topCpu.map((g) => `${g.label} ${pct(g.cpu)}`).join(', ')}.
                </>
              )}
            </div>
          </div>
        </Group>
      )}

      {snap && snap.diskBusyPct > 90 && (
        <Note tone="warn" icon={<Info size={16} />}>
          <strong>Your disk is almost always busy.</strong> Sort by Disk below to see which program is using it. On a PC with a hard disk (HDD) this is common after startup and during updates; an SSD fixes it for good.
        </Note>
      )}

      <Group
        title={snap ? `${plural(groups.length, 'program')}${query ? ` matching “${query}”` : ''}` : 'Programs'}
        aside={<Segmented<Sort> label="Sort by" value={sort} onChange={setSort} options={[{ value: 'memory', label: 'Memory' }, { value: 'cpu', label: 'CPU' }, { value: 'disk', label: 'Disk' }]} />}
        footer="Memory is private memory, the same number Task Manager shows. Programs marked Windows are needed by the system and cannot be ended here. Expand a row to see each process, its file location and when it started."
      >
        {!snap && !error && <SkeletonRows rows={8} label="Reading running processes" />}
        {groups.slice(0, 80).map((g) => {
          const isOpen = open.has(g.key);
          const blocked = g.critical || g.self;
          return (
            <div key={g.key} className="row-block">
              <Row
                inset={54}
                onClick={() => toggle(g.key)}
                leading={
                  g.icon ? (
                    <img className="app-icon" src={g.icon} alt="" />
                  ) : (
                    <span className="app-icon-fallback" aria-hidden>
                      {g.critical ? <ShieldCheck size={15} /> : <AppWindow size={15} />}
                    </span>
                  )
                }
                title={
                  <>
                    <span className="truncate">{g.label}</span>
                    {g.critical && <Badge>Windows</Badge>}
                    {g.self && <Badge tone="blue">This app</Badge>}
                  </>
                }
                sub={
                  <span className="truncate" style={{ display: 'block' }}>
                    {[g.procs.length > 1 ? plural(g.procs.length, 'process', 'processes') : `${g.procs[0].name}.exe`, g.company].filter(Boolean).join(' · ')}
                    {g.note ? ` · ${g.note}` : ''}
                  </span>
                }
                aside={
                  <>
                    {g.disk > 512 * 1024 && <span className={`metric t-callout ${g.disk > 20 * 1024 * 1024 ? 'hot' : ''}`} title="Disk">{formatBytes(g.disk)}/s</span>}
                    <span className={`metric t-callout ${g.cpu >= 20 ? 'hot' : ''}`} title="CPU">{pct(g.cpu)}</span>
                    <span className={`metric ${g.mem > 1024 ** 3 ? 'hot' : ''}`} title="Memory" style={{ minWidth: 76 }}>{formatBytes(g.mem)}</span>
                    <Button
                      variant="danger-text"
                      disabled={blocked || ending !== null}
                      loading={ending === g.label}
                      title={g.critical ? 'Windows needs this to run' : g.self ? 'This is Clearwise' : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        void end(g.label, g.procs);
                      }}
                    >
                      {g.procs.length > 1 ? 'End all' : 'End'}
                    </Button>
                    <ChevronDown size={15} className="c-3" style={{ transform: isOpen ? 'rotate(180deg)' : undefined, transition: 'transform 200ms' }} aria-hidden />
                  </>
                }
              />
              {isOpen && (
                <div className="proc-children fade-in">
                  <div className="proc-note">
                    {g.note ?? (g.critical ? 'Part of Windows.' : 'No description is known for this program. Check its file location below to see what installed it.')}
                  </div>
                  {[...g.procs]
                    .sort((a, b) => (sort === 'memory' ? b.memBytes - a.memBytes : b.cpuPct - a.cpuPct))
                    .slice(0, 60)
                    .map((p) => (
                      <div key={p.pid} className="proc-child">
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="t-callout num" style={{ fontWeight: 500 }}>PID {p.pid}</div>
                          <div className="t-callout c-3 truncate" title={p.path}>
                            {p.path || 'Location hidden (runs as another user or the system)'} · started {elapsed(p.started)} · {p.threads} threads
                          </div>
                        </div>
                        <span className="metric t-callout">{pct(p.cpuPct)}</span>
                        <span className="metric t-callout" style={{ minWidth: 76 }}>{formatBytes(p.memBytes)}</span>
                        <Button variant="plain" disabled={blocked || ending !== null} onClick={() => void end(`${p.name} (PID ${p.pid})`, [p])}>
                          End
                        </Button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
      </Group>

      <LockFinderGroup />
    </PageShell>
  );
}
