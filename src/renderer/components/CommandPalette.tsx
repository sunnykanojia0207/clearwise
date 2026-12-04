import { useEffect, useState } from 'react';
import { Command } from 'cmdk';
import { AnimatePresence, motion } from 'motion/react';
import { SPRING_POP } from './Overlays';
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
  { label: 'Recover deleted files', hint: 'Recover files', page: 'recover', keys: 'recover restore undelete deleted lost files recycle bin photos undo' },
  { label: 'Restore from the Recycle Bin', hint: 'Recover files', page: 'recover', keys: 'recycle bin restore trash' },
  { label: 'Privacy and ads', hint: 'Privacy', page: 'privacy', keys: 'privacy ads tracking telemetry bing recall' },
  { label: 'Browser pop-ups and extensions', hint: 'Privacy', page: 'privacy', keys: 'browser notifications popup virus extension chrome edge hijack' },
  { label: 'Settings', hint: 'Settings', page: 'settings', keys: 'settings theme dark light tray alerts start with windows history' },
  { label: 'Cleanup history', hint: 'Settings', page: 'settings', keys: 'history freed log past' },
];

export function CommandPalette({ open, onClose, go }: { open: boolean; onClose: () => void; go: (p: PageId, action?: string) => void }) {
  const { advanced } = useStore();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) setQ('');
  }, [open]);

  const pool = ENTRIES.filter((e) => advanced || !e.advanced);
  // Group by destination page, in the order pages first appear.
  const groups = [...new Set(pool.map((e) => e.hint))].map((hint) => ({ hint, items: pool.filter((e) => e.hint === hint) }));
  const pick = (e: (typeof ENTRIES)[number]) => {
    onClose();
    go(e.page, e.action);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="palette"
          className="backdrop palette-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Search Clearwise"
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4, transition: { duration: 0.12 } }}
            transition={SPRING_POP}
          >
            <Command label="Search Clearwise" loop onKeyDown={(e) => e.key === 'Escape' && onClose()}>
              <div className="palette-input">
                <Search size={17} aria-hidden />
                <Command.Input autoFocus value={q} onValueChange={setQ} placeholder="What do you want to do? Try “battery”, “slow”, “uninstall”" />
                <kbd>Esc</kbd>
              </div>
              <Command.List className="palette-list">
                <Command.Empty className="palette-empty">No matches. Try different words.</Command.Empty>
                {groups.map((g) => (
                  <Command.Group key={g.hint} heading={g.hint}>
                    {g.items.map((e) => (
                      <Command.Item key={e.label} value={e.label} keywords={[e.hint, ...e.keys.split(' ')]} onSelect={() => pick(e)}>
                        <span>{e.label}</span>
                        {e.action && <span className="c-3 t-callout">Runs now</span>}
                      </Command.Item>
                    ))}
                  </Command.Group>
                ))}
              </Command.List>
              <div className="palette-foot">
                <span><kbd>↑</kbd> <kbd>↓</kbd> to move</span>
                <span><kbd>Enter</kbd> to open</span>
              </div>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
