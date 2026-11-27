import { useState } from 'react';
import { Cpu, HardDrive, Info, Power, RotateCcw, ShieldCheck, Timer } from './icons';
import { useStore } from '../lib/store';
import { UPDATE_ERRORS_UI } from '../lib/updateErrors';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { Badge, Button, Group, Row, SkeletonRows } from './ui';
import { formatBytes, timeAgo } from '../../shared/format';
import type { HealthInfo } from '../../shared/types';

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Read-only PC health: boot time, drives, battery, pending restart, reliability. */
export function HealthGroup() {
  const [state, , setState] = useAsync(() => api.system.health(false), []);
  const [elevating, setElevating] = useState(false);
  const { report } = useStore();
  const [gentle, setGentle] = useState(false);
  const h = state.data;

  const deeper = async () => {
    setElevating(true);
    try {
      const r = await api.system.health(true);
      setState({ status: 'success', data: r });
    } catch {
      /* keep the basic result */
    }
    setElevating(false);
  };

  const lastBoot = h?.boots?.[0];
  const avgBoot = h?.boots?.length ? h.boots.reduce((a, b) => a + b.ms, 0) / h.boots.length : null;
  const needsAdmin = h && (h.boots === null || h.disks.some((d) => d.wear === null));

  return (
    <Group
      title="Health"
      aside={
        needsAdmin ? (
          <Button variant="plain" loading={elevating} onClick={deeper}>
            Check boot time and drive wear
          </Button>
        ) : undefined
      }
      footer="Boot time comes from Windows' own boot performance log. Drive wear and temperature are reported by the drive itself, when it supports it."
    >
      {state.status === 'loading' && !h && <SkeletonRows rows={4} label="Checking health" />}
      {state.status === 'error' && <Row title="Couldn't run the health check" sub={state.error} />}
      {h && (
        <>
          <Row
            inset={62}
            leading={
              <span className="tile" aria-hidden>
                <Timer size={16} />
              </span>
            }
            title="Boot time"
            sub={
              h.boots === null
                ? 'Reading the boot log needs administrator permission.'
                : lastBoot
                  ? `Last boot ${timeAgo(lastBoot.t)}. Average of the last ${h.boots.length}: ${secs(avgBoot!)}. Fewer startup apps make it shorter.`
                  : 'No boots recorded yet.'
            }
            aside={lastBoot ? <span className="row-value">{secs(lastBoot.ms)}</span> : undefined}
          />
          {h.disks.map((d) => {
            const bad = !/healthy/i.test(d.health);
            return (
              <Row
                key={d.name}
                inset={62}
                leading={
                  <span className={`tile ${bad ? 'orange' : ''}`} aria-hidden>
                    <HardDrive size={16} />
                  </span>
                }
                title={
                  <>
                    <span className="truncate">{d.name}</span>
                    <Badge tone={bad ? 'orange' : 'green'}>{d.health || 'Unknown'}</Badge>
                  </>
                }
                sub={[d.media && d.media !== 'Unspecified' ? d.media : null, d.bus, formatBytes(d.size, 0), d.wear != null ? `${d.wear}% worn` : null, d.temp ? `${d.temp} °C` : null].filter(Boolean).join(' · ')}
              />
            );
          })}
          {h.battery && (
            <Row
              inset={62}
              leading={
                <span className={`tile ${h.battery.full / h.battery.design < 0.7 ? 'orange' : ''}`} aria-hidden>
                  <Power size={16} />
                </span>
              }
              title="Battery"
              sub={`Holds ${Math.round((h.battery.full / h.battery.design) * 100)}% of its original capacity${h.battery.cycles ? ` after ${h.battery.cycles} charge cycles` : ''}. Below 70% it is worth replacing.`}
              aside={<span className="row-value">{Math.round((h.battery.full / h.battery.design) * 100)}%</span>}
            />
          )}
          <Row
            inset={62}
            leading={
              <span className={`tile ${h.pendingReboot.length ? 'orange' : 'green'}`} aria-hidden>
                <RotateCcw size={16} />
              </span>
            }
            title={h.pendingReboot.length ? 'A restart is waiting' : 'No restart pending'}
            sub={h.pendingReboot.length ? `${h.pendingReboot.join(', ')}. Restart to finish installing and free the files being replaced.` : 'Windows has nothing waiting on a restart.'}
          />
          {h.antivirus.length > 0 && (() => {
            const active = h.antivirus.filter((a) => a.active);
            const two = active.length > 1;
            const defender = active.some((a) => /defender/i.test(a.name));
            return (
              <Row
                inset={62}
                leading={
                  <span className={`tile ${two || !active.length ? 'orange' : 'green'}`} aria-hidden>
                    <ShieldCheck size={16} />
                  </span>
                }
                title={two ? 'Two antivirus programs are running' : active.length ? `Protected by ${active[0].name}` : 'No antivirus is switched on'}
                sub={
                  two
                    ? `${active.map((a) => a.name).join(' and ')} are both scanning, which slows everything down. Keep one; Windows Security alone is enough for most people.`
                    : defender
                      ? `Scans can make the PC busy (“Antimalware Service Executable”). ${h.defenderCpuLimit && h.defenderCpuLimit <= 30 ? 'Scans are already limited.' : 'You can make them gentler.'}`
                      : active.length
                        ? 'Third-party antivirus is active.'
                        : 'Turn on Windows Security in Settings.'
                }
                aside={
                  defender && !two && !(h.defenderCpuLimit && h.defenderCpuLimit <= 30) ? (
                    <Button loading={gentle} disabled={gentle} onClick={async () => { setGentle(true); report(await api.system.gentleScans()); setGentle(false); }}>
                      Make scans gentler
                    </Button>
                  ) : undefined
                }
              />
            );
          })()}
          <Row
            inset={62}
            leading={
              <span className={`tile ${h.ramBytes && h.ramBytes < 8.5 * 1024 ** 3 ? 'orange' : ''}`} aria-hidden>
                <Cpu size={16} />
              </span>
            }
            title={`${Math.round(h.ramBytes / 1024 ** 3)} GB of memory${h.systemDriveMedia ? `, Windows on ${/ssd/i.test(h.systemDriveMedia) ? 'an SSD' : /hdd/i.test(h.systemDriveMedia) ? 'a hard disk (HDD)' : 'a drive'}` : ''}`}
            sub={
              /hdd/i.test(h.systemDriveMedia ?? '')
                ? 'A hard disk is the most common reason an otherwise fine PC feels slow. Moving Windows to an SSD is the single biggest speed-up; no software can match it.'
                : h.ramBytes < 8.5 * 1024 ** 3
                  ? '8 GB or less fills up quickly with a browser and a few apps. More memory, or fewer apps open at once, helps most.'
                  : 'Your hardware is not what is holding the PC back.'
            }
          />
          {h.problemDevices.length > 0 && (
            <Row
              inset={62}
              leading={
                <span className="tile orange" aria-hidden>
                  <Info size={16} />
                </span>
              }
              title={`${h.problemDevices.length} device${h.problemDevices.length === 1 ? ' has' : 's have'} a driver problem`}
              sub={`${h.problemDevices.map((d) => d.name).join(', ')}. Check Settings > Windows Update > Advanced options > Optional updates, or the manufacturer's website.`}
            />
          )}
          {h.failedUpdates.length > 0 ? (
            <Row
              inset={62}
              leading={
                <span className="tile orange" aria-hidden>
                  <RotateCcw size={16} />
                </span>
              }
              title={`${h.failedUpdates.length} Windows update${h.failedUpdates.length === 1 ? '' : 's'} failed recently`}
              sub={(() => {
                const f = h.failedUpdates[0];
                const why = UPDATE_ERRORS_UI[f.code.toUpperCase().replace('0X', '0x')] ?? 'Try “Windows Update is stuck or failing” below.';
                return `${f.title || 'An update'}${f.code ? ` (error ${f.code})` : ''}: ${why}`;
              })()}
            />
          ) : h.recentUpdates.length > 0 ? (
            <Row
              inset={62}
              leading={
                <span className="tile" aria-hidden>
                  <RotateCcw size={16} />
                </span>
              }
              title="Windows updates are installing fine"
              sub={`Latest: ${h.recentUpdates[0].id}${h.recentUpdates[0].installed ? `, ${timeAgo(h.recentUpdates[0].installed)}` : ''}. If the PC got slow right after an update, you can remove it in Settings > Windows Update > Update history.`}
            />
          ) : null}
          {h.stability != null && (
            <Row
              inset={62}
              leading={
                <span className={`tile ${h.stability < 5 ? 'orange' : ''}`} aria-hidden>
                  <ShieldCheck size={16} />
                </span>
              }
              title="Reliability"
              sub="Windows' own stability score from recent crashes, failed updates and app errors. 10 is best."
              aside={<span className="row-value">{h.stability.toFixed(1)} / 10</span>}
            />
          )}
        </>
      )}
    </Group>
  );
}

export type { HealthInfo };
