import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react';

type BtnVariant = 'primary' | 'secondary' | 'plain' | 'destructive' | 'danger-text';

export function Button({
  variant = 'secondary',
  size = 'sm',
  loading,
  children,
  className = '',
  ref,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      className={`btn btn-${variant} ${size !== 'sm' ? `btn-${size}` : ''} ${className}`}
      disabled={rest.disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <span className="spinner" aria-hidden />}
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!checked)} />
  );
}

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

export function Badge({ tone, children }: { tone?: 'orange' | 'blue' | 'green' | 'red'; children: ReactNode }) {
  return <span className={`badge ${tone ?? ''}`}>{children}</span>;
}

export function Progress({ value, label }: { value?: number; label: string }) {
  const indeterminate = value == null;
  return (
    <div
      className={`progress ${indeterminate ? 'indeterminate' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(value * 100)}
    >
      <span style={{ width: `${Math.round((value ?? 0.3) * 100)}%` }} />
    </div>
  );
}

/** `fuller="bad"` (default): disk, memory, heat. `fuller="good"`: battery charge. */
export function Meter({ value, label, fuller = 'bad' }: { value: number; label: string; fuller?: 'bad' | 'good' }) {
  const pct = Math.max(0, Math.min(1, value));
  const color =
    fuller === 'good'
      ? pct < 0.15 ? 'var(--red-fill)' : pct < 0.3 ? 'var(--orange-fill)' : 'var(--green-fill)'
      : pct > 0.9 ? 'var(--red-fill)' : pct > 0.75 ? 'var(--orange-fill)' : 'var(--accent)';
  return (
    <div className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <span style={{ width: `${pct * 100}%`, background: color }} />
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  // One thumb that glides to the selected option (CSS transform; measured after layout).
  const ref = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
  }, [value, options.map((o) => o.label).join('|')]);
  return (
    <div className="segmented" role="group" aria-label={label} ref={ref}>
      {thumb && <span className="segmented-thumb" aria-hidden style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} />}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          <span className="segmented-label">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Group({ title, aside, footer, children }: { title?: ReactNode; aside?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="group-wrap">
      {(title || aside) && (
        <div className="group-head">
          {title && <h2 className="group-title">{title}</h2>}
          {aside && <div className="group-head-aside">{aside}</div>}
        </div>
      )}
      <div className="group">{children}</div>
      {footer && <div className="group-foot">{footer}</div>}
    </section>
  );
}

export function Row({
  leading,
  title,
  sub,
  aside,
  inset,
  onClick,
  as = 'div',
  className = '',
}: {
  leading?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  aside?: ReactNode;
  inset?: number;
  onClick?: () => void;
  as?: 'div' | 'label';
  className?: string;
}) {
  const Tag = as;
  return (
    <Tag className={`row ${onClick || as === 'label' ? 'clickable' : ''} ${className}`} style={inset ? ({ '--inset': `${inset}px` } as React.CSSProperties) : undefined} onClick={onClick}>
      {leading}
      <div className="row-main">
        <div className="row-title">{title}</div>
        {sub && <div className="row-sub">{sub}</div>}
      </div>
      {aside && <div className="row-aside">{aside}</div>}
    </Tag>
  );
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden>
        {icon}
      </div>
      <div className="t-title3">{title}</div>
      {children && <p className="c-2">{children}</p>}
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}

/** Skeleton block matching the final layout's shape. */
export function Skel({ w = '100%', h = 12, r }: { w?: number | string; h?: number; r?: number }) {
  return <span className="skel" style={{ width: w, height: h, borderRadius: r }} aria-hidden />;
}

/** Skeleton rows for a grouped list while it loads. */
export function SkeletonRows({ rows = 5, icon = true, label = 'Loading' }: { rows?: number; icon?: boolean; label?: string }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div className="row" key={i} style={{ opacity: 1 - i * 0.12 }}>
          {icon && <Skel w={28} h={28} r={8} />}
          <div className="row-main" style={{ gap: 7 }}>
            <Skel w={`${38 + ((i * 17) % 30)}%`} h={11} />
            <Skel w={`${55 + ((i * 11) % 25)}%`} h={9} />
          </div>
          <Skel w={56} h={11} />
        </div>
      ))}
    </div>
  );
}

/** Tiny line chart of recent values (0..100). */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const w = 200;
  const h = 44;
  const pts = values.length > 1 ? values : [0, 0];
  const step = w / Math.max(1, pts.length - 1);
  const y = (v: number) => h - 2 - (Math.max(0, Math.min(100, v)) / 100) * (h - 4);
  const line = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill="url(#spark-fill)" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Ring({ value, size = 132, stroke = 12, children, label }: { value: number; size?: number; stroke?: number; children?: ReactNode; label: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  const color = pct > 0.9 ? 'var(--orange-fill)' : 'var(--accent)';
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }} role="img" aria-label={label}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 800ms var(--ease)' }}
        />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}

export function SignalBars({ percent }: { percent: number }) {
  const bars = percent >= 80 ? 4 : percent >= 60 ? 3 : percent >= 35 ? 2 : percent > 0 ? 1 : 0;
  return (
    <span className="signal" role="img" aria-label={`Signal ${percent}%`}>
      {[5, 8, 11, 14].map((h, i) => (
        <span key={h} className={i < bars ? 'on' : ''} style={{ height: h }} />
      ))}
    </span>
  );
}

export function Note({ tone, icon, children }: { tone?: 'warn'; icon: ReactNode; children: ReactNode }) {
  return (
    <div className={`inline-note ${tone ?? ''}`}>
      {icon}
      <div>{children}</div>
    </div>
  );
}

/** "1:24 so far": ticks while a long search runs, so it never looks stuck. */
export function Elapsed() {
  const [start] = useState(() => Date.now());
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((now - start) / 1000);
  return <span className="num c-3">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} so far`}</span>;
}
