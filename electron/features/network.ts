import { Resolver } from 'node:dns/promises';
import { runCmd, runElevated, runPS, runPSJson } from '../lib/ps';
import type { ActionResult, DnsBenchmarkRow, DnsPresetId, NetworkStatus, PingResult, SpeedResult } from '../../src/shared/types';

/**
 * Network tools. None of these can raise the speed your internet plan
 * allows; they remove common causes of slowness: a slow DNS resolver, a stale
 * DNS cache, a broken IP lease or network stack, or disabled TCP auto-tuning.
 */

export const DNS_PRESETS: Record<DnsPresetId, { label: string; servers: string[] }> = {
  cloudflare: { label: 'Cloudflare', servers: ['1.1.1.1', '1.0.0.1'] },
  google: { label: 'Google', servers: ['8.8.8.8', '8.8.4.4'] },
  quad9: { label: 'Quad9', servers: ['9.9.9.9', '149.112.112.112'] },
  opendns: { label: 'OpenDNS', servers: ['208.67.222.222', '208.67.220.220'] },
  adguard: { label: 'AdGuard (blocks ads)', servers: ['94.140.14.14', '94.140.15.15'] },
};

/** Parses `netsh wlan show interfaces` "Key : Value" lines into a map. */
export function parseNetshWlan(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:]+?)\s*:\s(.*)$/);
    const key = m?.[1].trim().toLowerCase();
    if (m && key && !(key in map)) map[key] = m[2].trim();
  }
  return map;
}

/**
 * Parses ping output in any language. Reply lines always contain "TTL=" and a
 * time such as "=12ms" or "<1ms"; summary lines do not contain TTL.
 */
export function parsePing(text: string, sent: number): { avg: number | null; jitter: number | null; loss: number } {
  const replies = text
    .split(/\r?\n/)
    .filter((l) => /TTL=/i.test(l))
    .map((l) => l.match(/[=<]\s?(\d+)\s?ms/i))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => Number(m[1]));
  const lostMatch = text.match(/\((\d+)%/);
  if (!replies.length) return { avg: null, jitter: null, loss: 100 };
  const avg = replies.reduce((a, b) => a + b, 0) / replies.length;
  let jitter = 0;
  for (let i = 1; i < replies.length; i++) jitter += Math.abs(replies[i] - replies[i - 1]);
  jitter = replies.length > 1 ? jitter / (replies.length - 1) : 0;
  const loss = lostMatch ? Number(lostMatch[1]) : Math.round(((sent - replies.length) / sent) * 100);
  return { avg: Math.round(avg * 10) / 10, jitter: Math.round(jitter * 10) / 10, loss };
}

export async function networkStatus(): Promise<NetworkStatus> {
  const [cfg] = await runPSJson<{
    alias: string;
    index: number;
    description: string;
    media: string;
    speed: string;
    ipv4: string;
    gateway: string;
    dns: string[];
  }>(String.raw`
    # .NET's network API answers in milliseconds; Get-NetIPConfiguration (WMI) took seconds.
    $ni = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
      $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' -and
      @($_.GetIPProperties().GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -ne '0.0.0.0' }).Count -gt 0
    } | Select-Object -First 1
    if ($ni) {
      $ip = $ni.GetIPProperties()
      $bps = [double]$ni.Speed
      $speed = if ($bps -ge 1e9) { '{0:0.#} Gbps' -f ($bps / 1e9) } elseif ($bps -gt 0) { '{0:0} Mbps' -f ($bps / 1e6) } else { '' }
      [pscustomobject]@{
        alias = $ni.Name; index = [int]$ip.GetIPv4Properties().Index; description = $ni.Description
        media = $(if ($ni.NetworkInterfaceType -eq 'Wireless80211') { 'Native 802.11' } else { [string]$ni.NetworkInterfaceType })
        speed = $speed
        ipv4 = [string](@($ip.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })[0].Address)
        gateway = [string](@($ip.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })[0].Address)
        dns = @($ip.DnsAddresses | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.ToString() })
      }
    }`);

  const tcp = await runCmd('netsh', ['int', 'tcp', 'show', 'global']);
  const tuning = tcp.out.match(/Auto-Tuning Level\s*:\s*(\S+)/i)?.[1] ?? null;

  if (!cfg) {
    return { connected: false, interfaceAlias: '', interfaceIndex: 0, description: '', type: 'other', linkSpeed: '', ipv4: '', gateway: '', dnsServers: [], wifi: null, tcpAutoTuning: tuning, wifiPowerSaving: null };
  }
  const isWifi = /802\.11|wireless|wi-?fi/i.test(`${cfg.media} ${cfg.description} ${cfg.alias}`);
  let wifi: NetworkStatus['wifi'] = null;
  if (isWifi) {
    const w = parseNetshWlan((await runCmd('netsh', ['wlan', 'show', 'interfaces'])).out);
    const channel = w['channel'] ?? '';
    const band = w['band'] ?? (Number(channel) > 14 ? '5 GHz' : channel ? '2.4 GHz' : '');
    wifi = {
      ssid: w['ssid'] ?? '',
      signal: parseInt(w['signal'] ?? '0', 10) || 0,
      band,
      channel,
      radio: w['radio type'] ?? '',
      rxMbps: parseFloat(w['receive rate (mbps)'] ?? '') || null,
      txMbps: parseFloat(w['transmit rate (mbps)'] ?? '') || null,
    };
  }
  let wifiPowerSaving: boolean | null = null;
  if (isWifi) {
    const out = await runPS(`[string](Get-NetAdapterPowerManagement -Name $Data.alias -ErrorAction Stop).AllowComputerToTurnOffDevice`, { alias: cfg.alias }).catch(() => '');
    if (/enabled/i.test(out)) wifiPowerSaving = true;
    else if (/disabled/i.test(out)) wifiPowerSaving = false;
  }
  return {
    connected: true,
    wifiPowerSaving,
    interfaceAlias: cfg.alias,
    interfaceIndex: Number(cfg.index),
    description: cfg.description,
    type: isWifi ? 'wifi' : /802\.3|ethernet/i.test(`${cfg.media} ${cfg.description}`) ? 'ethernet' : 'other',
    linkSpeed: cfg.speed,
    ipv4: cfg.ipv4,
    gateway: cfg.gateway,
    dnsServers: (cfg.dns ?? []).filter(Boolean),
    wifi,
    tcpAutoTuning: tuning,
  };
}

async function pingHost(target: string, label: string, count = 6): Promise<PingResult> {
  const r = await runCmd('ping', ['-n', String(count), '-w', '1500', target], 30_000);
  const p = parsePing(r.out, count);
  return { target, label, avgMs: p.avg, jitterMs: p.jitter, lossPct: p.loss };
}

export async function pingTests(gateway: string): Promise<PingResult[]> {
  const jobs = [pingHost('1.1.1.1', 'Internet (Cloudflare)'), pingHost('8.8.8.8', 'Internet (Google)')];
  if (gateway) jobs.unshift(pingHost(gateway, 'Your router'));
  return Promise.all(jobs);
}

const BENCH_DOMAINS = ['google.com', 'youtube.com', 'microsoft.com', 'github.com', 'wikipedia.org', 'amazon.com', 'whatsapp.com', 'netflix.com', 'instagram.com', 'apple.com'];

async function benchServer(server: string): Promise<{ median: number | null; failures: number }> {
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers([server]);
  const times: number[] = [];
  let failures = 0;
  for (const d of BENCH_DOMAINS) {
    const t0 = performance.now();
    try {
      await resolver.resolve4(d);
      times.push(performance.now() - t0);
    } catch {
      failures++;
    }
  }
  if (!times.length) return { median: null, failures };
  times.sort((a, b) => a - b);
  return { median: Math.round(times[Math.floor(times.length / 2)]), failures };
}

export async function dnsBenchmark(currentServers: string[]): Promise<DnsBenchmarkRow[]> {
  const rows: DnsBenchmarkRow[] = [];
  const current = currentServers.filter((s) => /^\d+\.\d+\.\d+\.\d+$/.test(s));
  const presetMatch = (Object.keys(DNS_PRESETS) as DnsPresetId[]).find((id) => DNS_PRESETS[id].servers[0] === current[0]);
  if (current.length && !presetMatch) {
    const r = await benchServer(current[0]);
    rows.push({ id: 'current', label: 'Your current DNS', servers: current, medianMs: r.median, failures: r.failures, isCurrent: true });
  }
  const presetRows = await Promise.all(
    (Object.keys(DNS_PRESETS) as DnsPresetId[]).map(async (id) => {
      const r = await benchServer(DNS_PRESETS[id].servers[0]);
      return { id, label: DNS_PRESETS[id].label, servers: DNS_PRESETS[id].servers, medianMs: r.median, failures: r.failures, isCurrent: id === presetMatch };
    }),
  );
  return [...rows, ...presetRows];
}

const elevatedResult = (res: { ok: boolean; cancelled: boolean; error?: string }, okMsg: string): ActionResult =>
  res.cancelled
    ? { ok: false, cancelled: true, message: 'Administrator permission was declined.' }
    : res.ok
      ? { ok: true, message: okMsg }
      : { ok: false, message: res.error ?? 'The command failed.' };

export async function setDns(interfaceIndex: number, preset: DnsPresetId | 'auto'): Promise<ActionResult> {
  if (!Number.isInteger(interfaceIndex) || interfaceIndex <= 0) return { ok: false, message: 'No active network connection.' };
  const servers = preset === 'auto' ? null : DNS_PRESETS[preset]?.servers;
  if (preset !== 'auto' && !servers) return { ok: false, message: 'Unknown DNS provider.' };
  const res = await runElevated(
    String.raw`
      if ($Data.servers) { Set-DnsClientServerAddress -InterfaceIndex $Data.index -ServerAddresses $Data.servers }
      else { Set-DnsClientServerAddress -InterfaceIndex $Data.index -ResetServerAddresses }
      Clear-DnsClientCache
      @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    { index: interfaceIndex, servers },
    60_000,
  );
  return elevatedResult(res, preset === 'auto' ? 'DNS set back to automatic' : `Now using ${DNS_PRESETS[preset as DnsPresetId].label} DNS`);
}

export async function flushDns(): Promise<ActionResult> {
  const r = await runCmd('ipconfig', ['/flushdns']);
  if (r.code === 0) return { ok: true, message: 'DNS cache cleared' };
  await runPS('Clear-DnsClientCache').catch(() => undefined);
  return { ok: true, message: 'DNS cache cleared' };
}

export async function repairConnection(): Promise<ActionResult> {
  const res = await runElevated(
    String.raw`
      ipconfig /flushdns | Out-Null
      netsh interface ip delete arpcache | Out-Null
      ipconfig /release | Out-Null
      ipconfig /renew | Out-Null
      @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    undefined,
    120_000,
  );
  return elevatedResult(res, 'Connection renewed: new IP lease, fresh DNS and ARP caches');
}

export async function resetNetworkStack(): Promise<ActionResult> {
  const res = await runElevated(
    String.raw`
      netsh winsock reset | Out-Null
      netsh int ip reset | Out-Null
      netsh int ipv6 reset | Out-Null
      ipconfig /flushdns | Out-Null
      @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    undefined,
    120_000,
  );
  return elevatedResult(res, 'Network stack reset. Restart your PC to finish.');
}

export async function stopWifiPowerSaving(alias: string): Promise<ActionResult> {
  if (!alias) return { ok: false, message: 'No Wi-Fi adapter found.' };
  const res = await runElevated(
    String.raw`
      Set-NetAdapterPowerManagement -Name $Data.alias -AllowComputerToTurnOffDevice Disabled -ErrorAction Stop
      @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    { alias },
    60_000,
  );
  return elevatedResult(res, 'Windows will no longer switch off the Wi-Fi adapter to save power');
}

export async function fixAutoTuning(): Promise<ActionResult> {
  const res = await runElevated(
    String.raw`
      netsh int tcp set global autotuninglevel=normal | Out-Null
      @{ ok = $true } | ConvertTo-Json | Set-Content -LiteralPath $OutFile`,
    undefined,
    60_000,
  );
  return elevatedResult(res, 'TCP auto-tuning set to normal');
}

/**
 * Measures throughput against Cloudflare's public speed test endpoints.
 * Only anonymous test bytes are sent; no personal data.
 */
export async function speedTest(): Promise<SpeedResult> {
  try {
    const downloadMbps = await measureDownload();
    const uploadMbps = await measureUpload().catch(() => null);
    return { downloadMbps, uploadMbps };
  } catch (e) {
    return { downloadMbps: null, uploadMbps: null, error: (e as Error).message };
  }
}

async function measureDownload(): Promise<number> {
  const streams = 4;
  const deadline = 8000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), deadline);
  let bytes = 0;
  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: streams }, async () => {
      try {
        const res = await fetch('https://speed.cloudflare.com/__down?bytes=50000000', { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
        }
      } catch (e) {
        if ((e as Error).name !== 'AbortError') throw e;
      }
    }),
  );
  clearTimeout(timer);
  const secs = (performance.now() - t0) / 1000;
  if (bytes < 100_000) throw new Error('Could not reach the speed test server.');
  return Math.round(((bytes * 8) / secs / 1e6) * 10) / 10;
}

async function measureUpload(): Promise<number> {
  const chunk = new Uint8Array(8_000_000);
  const t0 = performance.now();
  let sent = 0;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        const res = await fetch('https://speed.cloudflare.com/__up', { method: 'POST', body: chunk, signal: ctrl.signal });
        if (res.ok) sent += chunk.byteLength;
      }),
    );
  } finally {
    clearTimeout(timer);
  }
  const secs = (performance.now() - t0) / 1000;
  return Math.round(((sent * 8) / secs / 1e6) * 10) / 10;
}
