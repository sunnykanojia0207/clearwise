import { useState } from 'react';
import { AppWindow, File, FolderOpen, Info, ShieldAlert } from './icons';
import { api } from '../lib/api';
import { errorText, useAsync } from '../lib/hooks';
import { useStore } from '../lib/store';
import { Badge, Button, Group, Row, SkeletonRows } from './ui';
import type { LockingProcess } from '../../shared/types';

/** "This file is open in another program": find and close the app holding it. */
export function LockFinderGroup() {
  const { confirm, report, toast } = useStore();
  const [target, setTarget] = useState<string | null>(null);
  const [list, setList] = useState<LockingProcess[] | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (folder: boolean) => {
    const p = await api.locks.pick(folder);
    if (!p) return;
    setTarget(p);
    setList(null);
    setBusy(true);
    try {
      setList(await api.locks.find(p));
    } catch (e) {
      toast(errorText(e), 'error');
    }
    setBusy(false);
  };

  const end = async (l: LockingProcess) => {
    if (!(await confirm({ title: `Close ${l.name}?`, message: `${l.name} is closed immediately so the file is released. Save your work in it first if you can.`, confirmLabel: 'Close it', destructive: true }))) return;
    try {
      report(await api.locks.end([l.pid]));
      if (target) setList(await api.locks.find(target));
    } catch (e) {
      toast(errorText(e), 'error');
    }
  };

  return (
    <Group
      title="A file won't delete?"
      aside={
        <>
          <Button variant="plain" onClick={() => pick(false)}>
            <File size={14} /> Choose file
          </Button>
          <Button variant="plain" onClick={() => pick(true)}>
            <FolderOpen size={14} /> Choose folder
          </Button>
        </>
      }
      footer="When Windows says a file is “open in another program”, this shows which program. Closing it releases the file."
    >
      {!target && <Row title="Find out which app is using a file" sub="Choose the file or folder that Windows won't let you delete, move or rename." />}
      {target && (
        <Row
          title={<span className="truncate mono">{target}</span>}
          sub={busy ? 'Checking…' : list && list.length === 0 ? 'No program is holding it right now. Try deleting it again.' : list ? `Held by ${list.length} program${list.length === 1 ? '' : 's'}` : ''}
        />
      )}
      {busy && <SkeletonRows rows={2} label="Checking which apps hold the file" />}
      {list?.map((l) => (
        <Row
          key={l.pid}
          inset={54}
          leading={
            <span className="app-icon-fallback" aria-hidden>
              <AppWindow size={15} />
            </span>
          }
          title={
            <>
              <span className="truncate">{l.name}</span>
              {l.service && <Badge>Service</Badge>}
            </>
          }
          sub={<span className="truncate mono" style={{ display: 'block' }}>{l.path || `${l.exe}.exe`} · PID {l.pid}</span>}
          aside={
            <Button variant="danger-text" onClick={() => end(l)}>
              Close
            </Button>
          }
        />
      ))}
    </Group>
  );
}

/** Extensions, notification sites and policy hijacks per browser. */
export function BrowserCheckGroup() {
  const [state] = useAsync(() => api.browsers.report(), []);
  const [open, setOpen] = useState<string | null>(null);
  const r = state.data;
  return (
    <Group
      title="Browser check"
      footer="Fake “virus found” pop-ups usually come from a website you once allowed to send notifications. Remove sites and extensions you don't recognise from the browser's own settings."
    >
      {state.status === 'loading' && !r && <SkeletonRows rows={2} label="Checking browsers" />}
      {r && r.length === 0 && <Row title="No supported browsers found" />}
      {r?.map((b) => {
        const hijack = b.forcedExtensions > 0 || b.searchLocked;
        const isOpen = open === b.id;
        return (
          <div key={b.id} className="row-block">
            <Row
              inset={62}
              onClick={() => setOpen(isOpen ? null : b.id)}
              leading={
                <span className={`tile ${hijack ? 'orange' : b.notificationSites.length ? 'orange' : ''}`} aria-hidden>
                  {hijack ? <ShieldAlert size={16} /> : <Info size={16} />}
                </span>
              }
              title={
                <>
                  {b.name}
                  {hijack && <Badge tone="orange">Settings locked by a policy</Badge>}
                </>
              }
              sub={[
                `${b.extensions.length} extension${b.extensions.length === 1 ? '' : 's'}`,
                b.id !== 'firefox' ? `${b.notificationSites.length} site${b.notificationSites.length === 1 ? '' : 's'} can send notifications` : null,
                hijack ? `${b.forcedExtensions ? `${b.forcedExtensions} extension(s) forced on` : ''}${b.searchLocked ? ' search engine locked' : ''}. If this isn't a work PC, this is a common sign of adware.` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            />
            {isOpen && (
              <div className="details fade-in">
                <div className="details-facts">
                  <div>
                    <div className="details-label">Extensions</div>
                    <p>{b.extensions.length ? b.extensions.join(', ') : 'None'}</p>
                    {b.canOpen && (
                      <Button variant="plain" onClick={() => void api.browsers.open(b.id, 'extensions')}>
                        Open extensions page
                      </Button>
                    )}
                  </div>
                  {b.id !== 'firefox' && (
                    <div>
                      <div className="details-label">Sites allowed to send notifications</div>
                      <p className="mono">{b.notificationSites.length ? b.notificationSites.join('  ') : 'None'}</p>
                      {b.canOpen && b.notificationSites.length > 0 && (
                        <Button variant="plain" onClick={() => void api.browsers.open(b.id, 'notifications')}>
                          Open notification settings
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </Group>
  );
}
