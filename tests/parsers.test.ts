import { describe, expect, it } from 'vitest';
import { parseNetshWlan, parsePing } from '../electron/features/network';
import { parsePowerPlans } from '../electron/features/system';
import { formatBytes, plural, splitBytes, timeAgo } from '../src/shared/format';
import { CATALOG } from '../electron/features/junkCatalog';

describe('parsePing', () => {
  it('reads English output', () => {
    const out = `
Pinging 1.1.1.1 with 32 bytes of data:
Reply from 1.1.1.1: bytes=32 time=12ms TTL=57
Reply from 1.1.1.1: bytes=32 time=14ms TTL=57
Reply from 1.1.1.1: bytes=32 time=10ms TTL=57
Request timed out.

Ping statistics for 1.1.1.1:
    Packets: Sent = 4, Received = 3, Lost = 1 (25% loss),
Approximate round trip times in milli-seconds:
    Minimum = 10ms, Maximum = 14ms, Average = 12ms`;
    expect(parsePing(out, 4)).toEqual({ avg: 12, jitter: 3, loss: 25 });
  });

  it('reads German output and sub-millisecond replies', () => {
    const out = `Antwort von 192.168.1.1: Bytes=32 Zeit<1ms TTL=64
Antwort von 192.168.1.1: Bytes=32 Zeit=2ms TTL=64
    Pakete: Gesendet = 2, Empfangen = 2, Verloren = 0 (0% Verlust),`;
    expect(parsePing(out, 2)).toEqual({ avg: 1.5, jitter: 1, loss: 0 });
  });

  it('reports total loss when nothing replies', () => {
    expect(parsePing('Request timed out.\nRequest timed out.', 2)).toEqual({ avg: null, jitter: null, loss: 100 });
  });
});

describe('parseNetshWlan', () => {
  it('maps keys case-insensitively and keeps the first SSID line', () => {
    const map = parseNetshWlan(`
    Name                   : Wi-Fi
    SSID                   : Home 5G
    BSSID                  : aa:bb:cc:dd:ee:ff
    Radio type             : 802.11ax
    Band                   : 5 GHz
    Channel                : 44
    Receive rate (Mbps)    : 866.7
    Signal                 : 82%`);
    expect(map['ssid']).toBe('Home 5G');
    expect(map['band']).toBe('5 GHz');
    expect(map['signal']).toBe('82%');
    expect(map['receive rate (mbps)']).toBe('866.7');
  });
});

describe('parsePowerPlans', () => {
  it('finds GUIDs, names and the active plan', () => {
    const plans = parsePowerPlans(`
Existing Power Schemes (* Active)
-----------------------------------
Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *
Power Scheme GUID: 8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  (High performance)
Power Scheme GUID: a1841308-3541-4fab-bc81-f71556f20b4a  (Power saver)`);
    expect(plans).toHaveLength(3);
    expect(plans[0]).toEqual({ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true });
    expect(plans[2].active).toBe(false);
  });
});

describe('format', () => {
  it('formats bytes with a non-breaking space', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5\u00a0KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0\u00a0GB');
    expect(formatBytes(250 * 1024 ** 2)).toBe('250\u00a0MB');
    expect(formatBytes(null)).toBe('-');
    expect(splitBytes(3 * 1024 ** 3)).toEqual({ value: '3.0', unit: 'GB' });
  });
  it('pluralises and describes ages', () => {
    expect(plural(1, 'file')).toBe('1 file');
    expect(plural(1200, 'file')).toBe('1,200 files');
    const now = Date.now();
    expect(timeAgo(now - 3 * 86_400_000, now)).toBe('3 days ago');
    expect(timeAgo(now - 400 * 86_400_000, now)).toBe('1 year ago');
  });
});

describe('catalog', () => {
  it('has unique ids and an admin flag on every Windows-folder location', async () => {
    const ids = CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const win = (process.env.SystemRoot ?? 'C:\\Windows').toLowerCase();
    for (const c of CATALOG) {
      const targets = await c.targets();
      if (targets.some((t) => t.dir.toLowerCase().startsWith(win))) expect(c.requiresAdmin, c.id).toBe(true);
    }
  });
});
