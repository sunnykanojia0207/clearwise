import { useState } from 'react';
import { Activity, Info, Network as NetIcon, RefreshCw, RotateCcw, ShieldAlert, SlidersHorizontal, Wifi, Zap } from '../components/icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { PageShell } from '../components/Shell';
import { SafetyCheckGroup } from '../components/ExtraGroups';
import { Badge, Button, Group, Note, Row, SignalBars, SkeletonRows, Spinner } from '../components/ui';
import type { ActionResult, DnsBenchmarkRow, DnsPresetId, PingResult, SpeedResult } from '../../shared/types';

const ms = (v: number | null) => (v == null ? '-' : `${Math.round(v)} ms`);

export function NetworkPage() {
  const { report, confirm, toast, advanced } = useStore();
  const [status, reloadStatus] = useAsync(() => api.network.status(), []);
  const s = status.data;

  const [testing, setTesting] = useState(false);
  const [pings, setPings] = useState<PingResult[] | null>(null);
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const [dns, setDns] = useState<DnsBenchmarkRow[] | null>(null);
  const [dnsBusy, setDnsBusy] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const runTest = async () => {
    setTesting(true);
    setSpeed(null);
    try {
      setPings(await api.network.ping());
      setSpeed(await api.network.speedTest());
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setTesting(false);
  };

  const runDns = async () => {
    setDnsBusy(true);
    try {
      setDns(await api.network.dnsBenchmark());
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setDnsBusy(false);
  };

  const act = async (key: string, fn: () => Promise<ActionResult>, after?: () => void) => {
    setBusy(key);
    try {
      const r = await fn();
      report(r);
      if (r.ok) after?.();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  const fastest = dns?.filter((d) => d.medianMs != null && d.failures < 3).sort((a, b) => a.medianMs! - b.medianMs!)[0];
  const maxDns = Math.max(1, ...(dns ?? []).map((d) => d.medianMs ?? 0));
  const tuningOk = !s?.tcpAutoTuning || /normal/i.test(s.tcpAutoTuning);
  const weak = s?.wifi && s.wifi.signal < 50;
  const on24 = s?.wifi && /2\.4/.test(s.wifi.band);

  return (
    <PageShell
      title="Internet"
      actions={
        <Button size="md" onClick={reloadStatus} disabled={status.status === 'loading'}>
          <RefreshCw size={14} aria-hidden /> Refresh
        </Button>
      }
    >
      <p className="c-2 page-intro">
        No app can make your internet plan faster. These tools find and fix what commonly slows a connection down: a weak signal, a slow DNS server, a stale cache or a broken network setting.
      </p>

      {status.status === 'loading' && !s && (
        <Group title="Connection">
          <SkeletonRows rows={2} label="Reading your connection" />
        </Group>
      )}
      {status.status === 'error' && (
        <Note tone="warn" icon={<Info size={16} />}>
          Couldn't read network status: {status.error}
        </Note>
      )}

      {s && (
        <Group title="Connection">
          <Row
            inset={58}
            leading={
              <span className="tile tile-lg teal" aria-hidden>
                {s.type === 'wifi' ? <Wifi size={16} /> : <NetIcon size={16} />}
              </span>
            }
            title={s.connected ? (s.wifi?.ssid || s.interfaceAlias) : 'Not connected'}
            sub={s.connected ? s.description : 'Connect to Wi-Fi or Ethernet to use the network tools.'}
            aside={
              s.wifi ? (
                <>
                  <SignalBars percent={s.wifi.signal} />
                  <span className="num">{s.wifi.signal}%</span>
                </>
              ) : (
                s.connected && <Badge tone="green">Connected</Badge>
              )
            }
          />
          {s.connected && (
            <div className="kv" style={{ borderTop: '0.5px solid var(--separator)' }}>
              <div>
                <span className="t-caption c-3">{s.wifi ? 'Band' : 'Type'}</span>
                <span className="num">{s.wifi ? `${s.wifi.band || '-'}${s.wifi.channel ? ` · ch ${s.wifi.channel}` : ''}` : s.type === 'ethernet' ? 'Ethernet' : 'Other'}</span>
              </div>
              <div>
                <span className="t-caption c-3">Link speed</span>
                <span className="num">{s.wifi?.rxMbps ? `${s.wifi.rxMbps} Mbps` : s.linkSpeed || '-'}</span>
              </div>
              <div>
                <span className="t-caption c-3">IP address</span>
                <span className="num truncate">{s.ipv4 || '-'}</span>
              </div>
              <div>
                <span className="t-caption c-3">DNS</span>
                <span className="num truncate" title={s.dnsServers.join(', ')}>
                  {s.dnsServers[0] ?? 'Automatic'}
                </span>
              </div>
            </div>
          )}
        </Group>
      )}

      {s?.wifi && (weak || on24) && (
        <Note tone="warn" icon={<Info size={16} />}>
          {weak && (
            <>
              <strong>Weak signal.</strong> Signal is the biggest factor in Wi-Fi speed. Move closer to the router, keep it off the floor and away from walls and metal, or add a mesh point.{' '}
            </>
          )}
          {on24 && (
            <>
              <strong>On 2.4 GHz.</strong> If your router also has a 5 GHz network, connecting to it is usually much faster at short range.
            </>
          )}
        </Note>
      )}

      <Group
        title="Connection quality"
        aside={
          <Button variant="primary" onClick={runTest} loading={testing} disabled={!s?.connected}>
            <Activity size={13} aria-hidden /> {pings ? 'Test again' : 'Run test'}
          </Button>
        }
        footer="Speed is measured against Cloudflare's public speed test servers using anonymous test data."
      >
        {!pings && !testing && <Row title="Measure latency, jitter, packet loss and speed" sub="Takes about 20 seconds." />}
        {testing && !pings && <Row leading={<Spinner />} title="Pinging your router and the internet…" />}
        {pings?.map((p) => (
          <Row
            key={p.target}
            title={p.label}
            sub={<span className="num">{p.target}</span>}
            aside={
              <>
                <span className="t-callout c-3 num">{p.jitterMs != null ? `±${Math.round(p.jitterMs)} ms jitter` : ''}</span>
                {p.lossPct > 0 && <Badge tone={p.lossPct > 10 ? 'red' : 'orange'}>{p.lossPct}% loss</Badge>}
                <span className="row-value" style={{ color: 'var(--text)' }}>
                  {ms(p.avgMs)}
                </span>
              </>
            }
          />
        ))}
        {pings && (
          <Row
            title="Download"
            aside={
              testing && !speed ? (
                <Spinner label="Measuring download" />
              ) : (
                <span className="row-value t-headline" style={{ color: 'var(--text)' }}>
                  {speed?.downloadMbps != null ? `${speed.downloadMbps} Mbps` : speed?.error ? 'Failed' : '-'}
                </span>
              )
            }
            sub={speed?.error}
          />
        )}
        {pings && (
          <Row
            title="Upload"
            aside={
              testing && !speed ? (
                <Spinner label="Measuring upload" />
              ) : (
                <span className="row-value t-headline" style={{ color: 'var(--text)' }}>
                  {speed?.uploadMbps != null ? `${speed.uploadMbps} Mbps` : '-'}
                </span>
              )
            }
          />
        )}
      </Group>

      {s?.wifiPowerSaving && (
        <Group footer="This is one of the most common causes of Wi-Fi that drops out for a few seconds. Windows asks for permission once.">
          <Row
            inset={62}
            leading={
              <span className="tile orange" aria-hidden>
                <Wifi size={16} />
              </span>
            }
            title="Windows can switch off your Wi-Fi to save power"
            sub="When it does, the connection drops for a moment and has to reconnect."
            aside={
              <Button variant="primary" loading={busy === 'wifi-power'} disabled={!!busy} onClick={() => act('wifi-power', api.network.stopWifiPowerSaving, reloadStatus)}>
                Keep Wi-Fi on
              </Button>
            }
          />
        </Group>
      )}

      <SafetyCheckGroup />

      {!advanced && (
        <Group title="Something not working?" footer="Turn on Advanced tools in the sidebar for DNS servers, network settings and a full network reset.">
          <Row
            inset={62}
            leading={
              <span className="tile accent" aria-hidden>
                <RotateCcw size={16} />
              </span>
            }
            title="Fix internet problems"
            sub="Use this when websites won't load or the connection keeps dropping. It refreshes your connection in a few seconds. Windows asks for permission once."
            aside={
              <Button
                variant="primary"
                loading={busy === 'fix-all'}
                disabled={!!busy || !s?.connected}
                onClick={() =>
                  act(
                    'fix-all',
                    async () => {
                      await api.network.flushDns();
                      return api.network.repair();
                    },
                    reloadStatus,
                  )
                }
              >
                Fix
              </Button>
            }
          />
        </Group>
      )}

      {advanced && (
      <Group
        title="DNS server"
        aside={
          <>
            <Button variant="plain" disabled={!!busy || !s?.connected} onClick={() => act('dns-auto', () => api.network.setDns('auto'), reloadStatus)}>
              Use automatic
            </Button>
            <Button variant="primary" onClick={runDns} loading={dnsBusy} disabled={!s?.connected}>
              <Zap size={13} aria-hidden /> {dns ? 'Test again' : 'Find fastest'}
            </Button>
          </>
        }
        footer="DNS turns website names into addresses. A faster DNS server makes pages start loading sooner; it doesn't change download speed. Changing it asks for administrator permission."
      >
        {!dns && !dnsBusy && <Row title="Compare DNS servers" sub="Times how quickly each one answers for popular websites from your connection." />}
        {dnsBusy && !dns && <Row leading={<Spinner />} title="Testing DNS servers…" />}
        {dns?.map((d) => (
          <Row
            key={d.id}
            title={
              <>
                <span className="truncate">{d.label}</span>
                {d.isCurrent && <Badge>Current</Badge>}
                {fastest?.id === d.id && <Badge tone="green">Fastest</Badge>}
              </>
            }
            sub={<span className="num">{d.servers.join(', ')}</span>}
            aside={
              <>
                <span className="bar-cell" aria-hidden>
                  <span style={{ width: `${d.medianMs != null ? Math.max(4, (d.medianMs / maxDns) * 100) : 0}%`, background: fastest?.id === d.id ? 'var(--green-fill)' : undefined }} />
                </span>
                <span className="row-value">{d.failures >= 5 ? 'Unreachable' : ms(d.medianMs)}</span>
                {d.id !== 'current' && !d.isCurrent ? (
                  <Button size="sm" disabled={!!busy} loading={busy === `dns-${d.id}`} onClick={() => act(`dns-${d.id}`, () => api.network.setDns(d.id as DnsPresetId), () => { reloadStatus(); setDns((rows) => rows?.map((r) => ({ ...r, isCurrent: r.id === d.id })) ?? null); })}>
                    Use
                  </Button>
                ) : (
                  <span style={{ width: 44 }} />
                )}
              </>
            }
          />
        ))}
      </Group>
      )}

      {advanced && (
      <Group title="Fixes" footer="Repair and reset ask for administrator permission. Use them when pages fail to load, the connection keeps dropping, or after removing a VPN.">
        <Row
          inset={58}
          leading={<span className="tile tile-lg blue" aria-hidden><RefreshCw size={15} /></span>}
          title="Clear DNS cache"
          sub="Forgets stored website addresses. Fixes sites that moved or won't load."
          aside={<Button loading={busy === 'flush'} disabled={!!busy} onClick={() => act('flush', api.network.flushDns)}>Clear</Button>}
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg teal" aria-hidden><RotateCcw size={15} /></span>}
          title="Repair connection"
          sub="Gets a fresh IP address from your router and clears the DNS and ARP caches. Drops the connection for a few seconds."
          aside={<Button loading={busy === 'repair'} disabled={!!busy || !s?.connected} onClick={() => act('repair', api.network.repair, reloadStatus)}>Repair</Button>}
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg indigo" aria-hidden><SlidersHorizontal size={15} /></span>}
          title="TCP auto-tuning"
          sub={tuningOk ? `Set to “${s?.tcpAutoTuning ?? 'normal'}”, the recommended setting.` : `Set to “${s?.tcpAutoTuning}”, which limits how much data Windows can receive at once and can cap fast connections.`}
          aside={
            tuningOk ? (
              <Badge tone="green">Optimal</Badge>
            ) : (
              <Button variant="primary" loading={busy === 'tcp'} disabled={!!busy} onClick={() => act('tcp', api.network.fixAutoTuning, reloadStatus)}>
                Set to normal
              </Button>
            )
          }
        />
        <Row
          inset={58}
          leading={<span className="tile tile-lg red" aria-hidden><ShieldAlert size={15} /></span>}
          title="Reset network settings"
          sub="Resets Winsock and TCP/IP to Windows defaults. Clears static IPs and some VPN adapters. Requires a restart."
          aside={
            <Button
              variant="danger-text"
              loading={busy === 'reset'}
              disabled={!!busy}
              onClick={async () => {
                const ok = await confirm({
                  title: 'Reset network settings?',
                  message: 'Winsock and TCP/IP go back to Windows defaults. Static IP addresses and some VPN or virtual adapters may need to be set up again. You need to restart afterwards.',
                  confirmLabel: 'Reset',
                  destructive: true,
                });
                if (ok) void act('reset', api.network.resetStack);
              }}
            >
              Reset…
            </Button>
          }
        />
      </Group>
      )}
    </PageShell>
  );
}
