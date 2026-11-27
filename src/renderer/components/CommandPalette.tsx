import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from './icons';
import { useStore } from '../lib/store';
import type { PageId } from './Shell';

/** Things a person might type, mapped to where the answer lives. */
const ENTRIES: { label: string; hint: string; page: PageId; keys: string; action?: string; advanced?: boolean }[] = [
  { label: 'Check my PC', hint: 'Home', page: 'overview', keys: 'scan check slow problems health fix', action: 'check' },
  { label: 'Where is my space going', hint: 'Storage', page: 'storage', keys: 'disk full space storage c drive system reserved' },
  { label: 'Page file', hint: 'Storage', page: 'storage', keys: 'pagefile virtual memory swap' },
  { label: 'OneDrive free up space', hint: 'Storage', page: 'storage', keys: 'onedrive cloud sync' },
  { label: 'Restore points size', hint: 'Storage', page: 'storage', keys: 'system volume information shadow restore' },
  { label: 'Delete junk files', hint: 'Junk files', page: 'junk', keys: 'temp cache clean junk browser cache recycle bin' },
  { label: 'iPhone backups', hint: 'Junk files', page: 'junk', keys: 'iphone ipad itunes backup apple' },
  { label: 'WhatsApp and Telegram files', hint: 'Junk files', page: 'junk', keys: 'whatsapp telegram media' },
  { label: 'Steam shader cache', hint: 'Junk files', page: 'junk', keys: 'steam epic games shader' },
  { label: 'Weekly automatic cleaning', hint: 'Junk files', page: 'junk', keys: 'automatic schedule weekly auto clean' },
  { label: 'Find big files', hint: 'Big files', page: 'large', keys: 'large big video iso files' },
  { label: 'Duplicate files', hint: 'Duplicate files', page: 'tidy', keys: 'duplicate copies same file empty folder shortcut' },
  { label: 'Uninstall apps', hint: 'Apps', page: 'apps', keys: 'uninstall remove program app bloatware mcafee norton' },
  { label: 'Update apps', hint: 'Apps', page: 'apps', keys: 'update upgrade winget app updates' },
  { label: 'Windows updates and drivers', hint: 'Windows updates', page: 'updates', keys: 'windows update driver security patch kb' },
  { label: 'What is using my memory', hint: "What's running", page: 'activity', keys: 'ram memory cpu process task manager end task slow' },
  { label: 'File won’t delete', hint: "What's running", page: 'activity', keys: 'locked in use open in another program cannot delete' },
  { label: 'Graphics card', hint: 'Graphics', page: 'gpu', keys: 'gpu nvidia intel amd graphics driver game' },
  { label: 'Startup apps', hint: 'Startup apps', page: 'startup', keys: 'startup boot sign in launch' },
  { label: 'Fix internet problems', hint: 'Internet', page: 'network', keys: 'wifi internet slow network dns speed test' },
  { label: 'DNS server', hint: 'Internet (advanced)', page: 'network', keys: 'dns cloudflare google', advanced: true },
  { label: 'Battery health', hint: 'Hardware', page: 'hardware', keys: 'battery wear capacity charge voltage' },
  { label: 'Temperature and fans', hint: 'Hardware', page: 'hardware', keys: 'temperature heat hot fan cooling' },
  { label: 'RAM, SSD and motherboard details', hint: 'Hardware', page: 'hardware', keys: 'hardware ram ssd motherboard bios specs components display keyboard' },
  { label: 'Power mode', hint: 'Speed & health', page: 'performance', keys: 'power plan performance battery saver ultimate' },
  { label: 'Hibernation', hint: 'Speed & health', page: 'performance', keys: 'hibernate hiberfil' },
  { label: 'Create a restore point', hint: 'Speed & health', page: 'performance', keys: 'restore point backup undo' },
  { label: 'Windows Update is stuck', hint: 'Speed & health', page: 'performance', keys: 'update stuck failing error repair' },
  { label: 'Boot time and health', hint: 'Speed & health', page: 'performance', keys: 'boot time reliability health antivirus defender' },
  { label: 'Privacy and ads', hint: 'Privacy', page: 'privacy', keys: 'privacy ads tracking telemetry bing recall' },
  { label: 'Browser pop-ups and extensions', hint: 'Privacy', page: 'privacy', keys: 'browser notifications popup virus extension chrome edge hijack' },
  { label: 'Settings', hint: 'Settings', page: 'settings', keys: 'settings theme dark light tray alerts start with windows history' },
  { label: 'Cleanup history', hint: 'Settings', page: 'settings', keys: 'history freed log past' },
];

export function CommandPalette({ open, onClose, go }: { open: boolean; onClose: () => void; go: (p: PageId, action?: string) => void }) {
  const { advanced } = useStore();
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const pool = ENTRIES.filter((e) => advanced || !e.advanced);
    if (!terms.length) return pool.slice(0, 8);
    return pool
      .map((e) => {
        const hay = `${e.label} ${e.hint} ${e.keys}`.toLowerCase();
        const score = terms.reduce((a, t) => a + (e.label.toLowerCase().includes(t) ? 3 : hay.includes(t) ? 1 : -100), 0);
        return { e, score };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.e)
      .slice(0, 9);
  }, [q, advanced]);

  useEffect(() => {
    if (open) {
      setQ('');
      setIndex(0);
      setTimeout(() => input.current?.focus(), 10);
    }
  }, [open]);
  useEffect(() => setIndex(0), [q]);

  if (!open) return null;
  const pick = (i: number) => {
    const r = results[i];
    if (!r) return;
    onClose();
    go(r.page, r.action);
  };

  return (
    <div className="backdrop palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search Clearwise">
        <div className="palette-input">
          <Search size={17} aria-hidden />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="What do you want to do? Try “battery”, “slow”, “uninstall”"
            aria-label="Search"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') pick(index);
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-list" role="listbox">
          {results.length === 0 && <li className="palette-empty">No matches. Try different words.</li>}
          {results.map((r, i) => (
            <li key={r.label} role="option" aria-selected={i === index} className={i === index ? 'active' : ''} onMouseEnter={() => setIndex(i)} onMouseDown={() => pick(i)}>
              <span>{r.label}</span>
              <span className="c-3 t-callout">{r.hint}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
