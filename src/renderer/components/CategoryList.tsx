import { useState } from 'react';
import { ChevronDown, FolderOpen, RotateCcw, Wrench } from './icons';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { Badge, Button, Checkbox, Group, Row } from './ui';
import { formatBytes, formatCount, plural, timeAgo } from '../../shared/format';
import type { CategoryScan, LocationDetail } from '../../shared/types';

const ageRange = (newest: number | null, oldest: number | null) => {
  if (!newest || !oldest) return null;
  const n = timeAgo(newest);
  const o = timeAgo(oldest);
  return n === o ? `Written ${n}` : `Files from ${o} up to ${n}`;
};

/** Inset grouped list of scanned cleanup categories with checkboxes and expandable details. */
export function CategoryList({ title, items, footer, busy }: { title: string; items: CategoryScan[]; footer?: string; busy: boolean }) {
  const { junk, toggleJunk, setJunkSelection } = useStore();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const visible = items.filter((r) => r.present || (r.bytes ?? 0) > 0).sort((a, b) => (b.bytes ?? -1) - (a.bytes ?? -1));
  if (!visible.length) return null;
  const selectable = visible.filter((r) => r.bytes === null || r.bytes > 0);
  const allOn = selectable.length > 0 && selectable.every((r) => junk.selected.has(r.id));
  const groupBytes = visible.reduce((a, r) => a + (r.bytes ?? 0), 0);
  const toggleOpen = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Group
      title={title}
      footer={footer}
      aside={
        <>
          <span className="t-callout c-2 num">{formatBytes(groupBytes)}</span>
          {selectable.length > 0 && (
            <Button variant="plain" disabled={busy} onClick={() => setJunkSelection(selectable.map((r) => r.id), !allOn)}>
              {allOn ? 'Deselect all' : 'Select all'}
            </Button>
          )}
        </>
      }
    >
      {visible.map((r) => {
        const empty = r.bytes === 0;
        const isOpen = open.has(r.id);
        const age = ageRange(r.newest, r.oldest);
        return (
          <div key={r.id} className="row-block">
            <Row
              as="label"
              inset={42}
              leading={<Checkbox checked={junk.selected.has(r.id)} disabled={busy || empty} onChange={(v) => toggleJunk(r.id, v)} label={r.label} />}
              title={
                <>
                  <span className="truncate">{r.label}</span>
                  {r.risk === 'review' && <Badge tone="orange">Review</Badge>}
                  {r.requiresAdmin && <Badge tone="blue">Admin</Badge>}
                </>
              }
              sub={
                <>
                  {r.description}
                  {age && !empty && <span className="c-3"> · {age}</span>}
                </>
              }
              aside={
                <>
                  <span className="row-value" style={{ color: empty ? 'var(--text-3)' : undefined }}>
                    {r.bytes === null ? (
                      <span className="t-callout" title="This location can only be measured with administrator rights. It will be cleaned when you approve the prompt.">
                        Needs admin
                      </span>
                    ) : empty ? (
                      'Clean'
                    ) : (
                      formatBytes(r.bytes)
                    )}
                  </span>
                  <Button
                    variant="plain"
                    className="icon-btn disclosure"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? 'Hide' : 'Show'} details for ${r.label}`}
                    title="Details"
                    onClick={(e) => {
                      e.preventDefault();
                      toggleOpen(r.id);
                    }}
                  >
                    <ChevronDown size={15} />
                  </Button>
                </>
              }
            />
            {isOpen && <Details item={r} />}
          </div>
        );
      })}
    </Group>
  );
}

function Details({ item }: { item: CategoryScan }) {
  return (
    <div className="details fade-in">
      <div className="details-facts">
        <div>
          <div className="details-label">
            <Wrench size={12} aria-hidden /> What uses it
          </div>
          <p>{item.usedBy}</p>
        </div>
        <div>
          <div className="details-label">
            <RotateCcw size={12} aria-hidden /> Will you need it later?
          </div>
          <p>{item.afterClean}</p>
        </div>
      </div>
      {item.locations.length > 0 ? (
        <div className="details-locs">
          <div className="details-label">Where the space is used ({plural(item.files, 'file')})</div>
          {item.locations.map((l) => (
            <LocationRow key={l.path} loc={l} total={item.bytes ?? 0} />
          ))}
        </div>
      ) : (
        <p className="t-callout c-3" style={{ margin: 0 }}>
          {item.bytes === null
            ? 'This folder is protected. Its size is shown after cleaning with administrator permission.'
            : item.id === 'recycle-bin'
              ? 'Spread across the hidden $Recycle.Bin folder on each drive. Open the Recycle Bin on your desktop to see what is in it.'
              : 'Nothing is stored here right now.'}
        </p>
      )}
    </div>
  );
}

function LocationRow({ loc, total }: { loc: LocationDetail; total: number }) {
  const pct = total > 0 ? loc.bytes / total : 0;
  const age = ageRange(loc.newest, loc.oldest);
  return (
    <div className="loc">
      <div className="loc-main">
        <div className="loc-path truncate" title={loc.path}>
          {loc.path}
        </div>
        <div className="t-callout c-3">
          {formatCount(loc.files)} files{age ? ` · ${age}` : ''}
        </div>
      </div>
      <span className="bar-cell" aria-hidden>
        <span style={{ width: `${Math.max(3, pct * 100)}%` }} />
      </span>
      <span className="row-value">{formatBytes(loc.bytes)}</span>
      <Button variant="plain" className="icon-btn" aria-label={`Open ${loc.path} in File Explorer`} title="Open in File Explorer" onClick={() => void api.app.reveal(loc.path)}>
        <FolderOpen size={14} />
      </Button>
    </div>
  );
}
