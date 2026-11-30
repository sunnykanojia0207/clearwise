import { useState } from 'react';
import { api } from '../lib/api';
import { useEffect } from 'react';
import { errorText, useAsync, usePageActive } from '../lib/hooks';
import { useStore } from '../lib/store';
import { Group, Row, Segmented, Skel, Switch } from './ui';
import type { LaptopStatus, PerfMode } from '../../shared/types';

const MODES: { value: PerfMode; label: string; tip: string }[] = [
  { value: 'silent', label: 'Silent', tip: 'Quiet fans and lower power. Best for reading, video and battery life.' },
  { value: 'balanced', label: 'Balanced', tip: 'Everyday speed with moderate fan noise.' },
  { value: 'turbo', label: 'Turbo', tip: 'Highest speed for games and heavy work. Loud fans and more heat.' },
];

/**
 * Laptop controls: performance mode, battery charge limit, keyboard light
 * (ASUS firmware) and screen refresh rate (any PC). Every change is one
 * click and can be undone the same way.
 */
export function LaptopControls({ compact = false }: { compact?: boolean }) {
  const { report, toast } = useStore();
  const [state, reload, setState] = useAsync(() => api.hardware.laptopStatus(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const st = state.data;
  // Home and Hardware both show these; re-read when a page comes back on screen.
  const active = usePageActive();
  useEffect(() => {
    if (active && st) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; message: string }>, patch?: (s: LaptopStatus) => LaptopStatus) => {
    setBusy(key);
    try {
      const r = await fn();
      report(r);
      if (r.ok && st && patch) setState({ status: 'success', data: patch(st) });
      else if (r.ok) await reload();
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(null);
  };

  if (!st) {
    return (
      <Group title={compact ? 'Quick controls' : 'Laptop controls'}>
        <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
          <Skel w="40%" h={14} />
          <Skel w="70%" h={12} />
        </div>
      </Group>
    );
  }

  const { support, display, saved } = st;
  const withSaved = (p: Partial<LaptopStatus['saved']>) => (s: LaptopStatus) => ({ ...s, saved: { ...s.saved, ...p } });
  const mode = saved.mode;
  const multiRate = display.rates.length > 1;
  if (!support.asus && !multiRate) return null;

  return (
    <Group
      title={compact ? 'Quick controls' : 'Laptop controls'}
      footer={
        !compact && support.asus
          ? 'Modes, charge limit and keyboard light use the same firmware settings as Armoury Crate. If Armoury Crate or MyASUS is running, it may change them back.'
          : undefined
      }
    >
      {support.perfMode && (
        <Row
          title="Performance mode"
          sub={compact ? undefined : mode ? MODES.find((m) => m.value === mode)?.tip : 'Built into your laptop, with its own fan and power settings. Pick one to switch.'}
          aside={
            <Segmented<PerfMode | ''>
              label="Performance mode"
              value={mode ?? ''}
              onChange={(v) => v && run('mode', () => api.hardware.setMode(v), withSaved({ mode: v }))}
              options={MODES.map((m) => ({ value: m.value, label: m.label }))}
            />
          }
        />
      )}
      {support.chargeLimit && (
        <Row
          title="Battery charge limit"
          sub={
            compact
              ? undefined
              : saved.chargeLimit && saved.chargeLimit < 100
              ? `Stops charging at ${saved.chargeLimit}%. Keeping a laptop that is usually plugged in below full slows battery wear. Choose 100% before a trip.`
              : 'Charging to 100% all the time wears the battery faster. 80% is a good choice if you are mostly plugged in.'
          }
          aside={
            <Segmented<string>
              label="Battery charge limit"
              value={String(saved.chargeLimit ?? 100)}
              onChange={(v) => {
                const n = Number(v) as 60 | 80 | 100;
                void run('charge', () => api.hardware.setChargeLimit(n), withSaved({ chargeLimit: n }));
              }}
              options={[
                { value: '60', label: '60%' },
                { value: '80', label: '80%' },
                { value: '100', label: '100%' },
              ]}
            />
          }
        />
      )}
      {support.keyboard && !compact && (
        <Row
          title="Keyboard light"
          sub="Backlight brightness. Turning it off saves a little battery."
          aside={
            <Segmented<string>
              label="Keyboard light"
              value={saved.keyboard != null ? String(saved.keyboard) : ''}
              onChange={(v) => {
                const n = Number(v) as 0 | 1 | 2 | 3;
                void run('kbd', () => api.hardware.setKeyboard(n), withSaved({ keyboard: n }));
              }}
              options={[
                { value: '0', label: 'Off' },
                { value: '1', label: 'Low' },
                { value: '2', label: 'Medium' },
                { value: '3', label: 'High' },
              ]}
            />
          }
        />
      )}
      {multiRate && (
        <>
          <Row
            title="Screen refresh rate"
            sub={compact ? undefined : `Higher is smoother; ${display.rates[0]} Hz uses noticeably less battery.`}
            aside={
              <Segmented<string>
                label="Screen refresh rate"
                value={String(display.current)}
                onChange={(v) => {
                  const hz = Number(v);
                  void run('rate', () => api.hardware.setRefreshRate(hz), (s) => ({ ...s, display: { ...s.display, current: hz } }));
                }}
                options={display.rates.map((r) => ({ value: String(r), label: `${r} Hz` }))}
              />
            }
          />
          {!compact && <Row
            title="Lower refresh rate on battery"
            sub={`Switches to ${display.rates[0]} Hz when you unplug and back to ${display.rates[display.rates.length - 1]} Hz when you plug in, while Clearwise is running.`}
            aside={
              <Switch
                checked={!!saved.batteryRefresh}
                disabled={busy === 'auto'}
                onChange={(on) => void run('auto', () => api.hardware.setBatteryRefresh(on), withSaved({ batteryRefresh: on }))}
                label="Lower refresh rate on battery"
              />
            }
          />}
        </>
      )}
    </Group>
  );
}
