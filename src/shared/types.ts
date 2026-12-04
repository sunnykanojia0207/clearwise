// Contract between the renderer (UI) and the main process (system access).
// The renderer never sends file paths to delete: it sends IDs of items the
// main process itself found during a scan.

export type CategoryGroup = 'system' | 'browsers' | 'apps' | 'developer';
export type Risk = 'safe' | 'review';

export interface CategoryInfo {
  id: string;
  group: CategoryGroup;
  label: string;
  description: string;
  risk: Risk;
  defaultSelected: boolean;
  requiresAdmin: boolean;
  /** Which program writes these files. */
  usedBy: string;
  /** What happens after cleaning: will it be needed or recreated? */
  afterClean: string;
}

export interface LocationDetail {
  path: string;
  bytes: number;
  files: number;
  /** Epoch ms of the newest / oldest file, null when unknown. */
  newest: number | null;
  oldest: number | null;
}

export interface CategoryScan extends CategoryInfo {
  /** Bytes found. null when the location could not be read without admin rights. */
  bytes: number | null;
  files: number;
  /** False when nothing exists at any of the category's locations. */
  present: boolean;
  locations: LocationDetail[];
  newest: number | null;
  oldest: number | null;
}

export interface CleanSummary {
  freedBytes: number;
  deletedFiles: number;
  skippedFiles: number;
  /** True when an administrator step was needed and the user declined the prompt. */
  adminDeclined: boolean;
  perItem: Record<string, { freedBytes: number; skippedFiles: number }>;
}

export interface ProgressEvent {
  task: 'junk' | 'projects' | 'large' | 'clean' | 'tidy' | 'recover';
  scope?: 'main' | 'dev';
  message: string;
  /** 0..1 when known. */
  fraction?: number;
}

export interface ProjectItem {
  id: string;
  /** Folder that owns the junk (e.g. the project root containing package.json). */
  project: string;
  kind: string;
  risk: Risk;
  paths: string[];
  bytes: number;
  files: number;
  /** Epoch ms of the newest matched folder's modification time. */
  modified: number;
}

export interface LargeFileItem {
  id: string;
  path: string;
  name: string;
  bytes: number;
  modified: number;
  kind: 'video' | 'disk-image' | 'archive' | 'installer' | 'audio' | 'image' | 'document' | 'other';
}

export interface StartupItem {
  id: string;
  name: string;
  command: string;
  publisher: string;
  description: string;
  location: string;
  scope: 'user' | 'machine';
  enabled: boolean;
  requiresAdmin: boolean;
  /** data: URL of the program's icon, when Windows could provide one. */
  icon: string | null;
}

export interface NetworkStatus {
  connected: boolean;
  interfaceAlias: string;
  interfaceIndex: number;
  description: string;
  type: 'wifi' | 'ethernet' | 'other';
  linkSpeed: string;
  ipv4: string;
  gateway: string;
  dnsServers: string[];
  wifi: null | {
    ssid: string;
    signal: number;
    band: string;
    channel: string;
    radio: string;
    rxMbps: number | null;
    txMbps: number | null;
  };
  tcpAutoTuning: string | null;
  /** Windows may switch the Wi-Fi adapter off to save power (a common cause of drops). */
  wifiPowerSaving: boolean | null;
}

export interface PingResult {
  target: string;
  label: string;
  avgMs: number | null;
  jitterMs: number | null;
  lossPct: number;
}

export interface DnsBenchmarkRow {
  id: string;
  label: string;
  servers: string[];
  medianMs: number | null;
  failures: number;
  isCurrent: boolean;
}

export interface SpeedResult {
  downloadMbps: number | null;
  uploadMbps: number | null;
  error?: string;
}

export interface SystemStats {
  cpuPct: number;
  memUsed: number;
  memTotal: number;
  diskFree: number;
  diskTotal: number;
  systemDrive: string;
  uptimeSec: number;
  cpuModel: string;
}

export interface ProcessRow {
  name: string;
  count: number;
  memBytes: number;
}

export interface ProcessInfo {
  pid: number;
  ppid: number;
  name: string;
  description: string;
  company: string;
  path: string;
  /** Share of total CPU (all cores) over the last second, 0-100. */
  cpuPct: number;
  /** Private memory (what Task Manager shows as Memory). */
  memBytes: number;
  threads: number;
  started: number | null;
  /** Windows cannot run without it; ending is blocked. */
  critical: boolean;
  /** Part of Clearwise itself. */
  self: boolean;
  /** Plain explanation of what the process does, for well-known ones. */
  note: string | null;
  /** Disk read + write, bytes per second. */
  diskBps: number;
  icon: string | null;
}

export interface MemoryInfo {
  total: number;
  available: number;
  committed: number;
  commitLimit: number;
  cached: number;
  compressed: number;
}

export interface ActivitySnapshot {
  processes: ProcessInfo[];
  memory: MemoryInfo;
  cpuPct: number;
  cores: number;
  /** How busy the disks are, 0-100. */
  diskBusyPct: number;
}

export interface PowerPlan {
  guid: string;
  name: string;
  active: boolean;
}

export interface DriveInfo {
  letter: string;
  label: string;
  size: number;
  free: number;
}

export type MaintenanceTask =
  | 'trim'
  | 'component-cleanup'
  | 'repair-system'
  | 'restore-point'
  | 'disk-cleanup'
  | 'windows-update-reset'
  | 'store-reset'
  | 'print-queue'
  | 'check-disk'
  | 'search-rebuild'
  | 'hibernate-off'
  | 'hibernate-on';

export interface InstalledApp {
  id: string;
  name: string;
  publisher: string;
  version: string;
  sizeBytes: number | null;
  installDate: number | null;
  kind: 'desktop' | 'store';
  icon: string | null;
  location: string;
  /** Installed for all users (uninstall needs admin). */
  machineWide: boolean;
  /** Why people usually remove it (trialware, promoted app), or null. */
  unwanted: string | null;
}

export interface AppUpdate {
  id: string;
  name: string;
  current: string;
  available: string;
  source: string;
}

export interface DuplicateGroup {
  id: string;
  /** Size of each copy. */
  bytes: number;
  /** Newest first. */
  files: { id: string; path: string; modified: number }[];
}

export interface EmptyFolder {
  id: string;
  path: string;
}

export interface BrokenShortcut {
  id: string;
  path: string;
  target: string;
}

export interface PrivacySetting {
  id: string;
  label: string;
  description: string;
  group: string;
  requiresAdmin: boolean;
  /** Protection is on (tracking / ads turned off). */
  on: boolean;
}

export type TraceKind = 'recent' | 'run' | 'clipboard';

export interface HealthInfo {
  /** Recent boot durations, newest first; null when the log needs admin rights. */
  boots: { t: number; ms: number }[] | null;
  disks: { name: string; media: string; bus: string; health: string; size: number; wear: number | null; temp: number | null }[];
  battery: { design: number; full: number; cycles: number } | null;
  pendingReboot: string[];
  /** Windows reliability index 1-10. */
  stability: number | null;
  windowsOld: boolean;
  /** Antivirus products registered with Windows Security. */
  antivirus: { name: string; active: boolean }[];
  defenderCpuLimit: number | null;
  ramBytes: number;
  /** Media type of the drive Windows is installed on. */
  systemDriveMedia: string | null;
  problemDevices: { name: string; code: number }[];
  recentUpdates: { id: string; installed: number | null }[];
  failedUpdates: { title: string; code: string; at: number }[];
  pagefileAutomatic: boolean;
  pagefileBytes: number;
}

export interface SafetyCheck {
  /** Non-comment lines in the hosts file (besides localhost). */
  hostsEntries: string[];
  proxyEnabled: boolean;
  proxyServer: string | null;
  autoConfigUrl: string | null;
}

export type GpuPreference = 'auto' | 'saving' | 'high';

export interface GpuInfo {
  luid: string;
  name: string;
  vendor: 'nvidia' | 'intel' | 'amd' | 'other';
  integrated: boolean;
  vramBytes: number;
  sharedBytes: number;
  /** Busiest engine, like Task Manager. 0-100. */
  usagePct: number;
  dedicatedUsed: number;
  sharedUsed: number;
  driverVersion: string;
  driverDate: number | null;
  refreshRate: number | null;
  resolution: string | null;
  /** NVIDIA only (from nvidia-smi). */
  tempC: number | null;
  powerW: number | null;
  clockMhz: number | null;
  fanPct: number | null;
}

export interface GpuApp {
  path: string;
  name: string;
  usagePct: number;
  /** LUIDs of the GPUs this app is using right now. */
  gpus: string[];
  preference: GpuPreference;
  icon: string | null;
}

export interface GpuSnapshot {
  gpus: GpuInfo[];
  apps: GpuApp[];
  hardwareScheduling: 'on' | 'off' | 'unsupported';
}

export interface StorageOverview {
  drive: string;
  total: number;
  free: number;
  used: number;
  folders: { id: string; label: string; path: string; bytes: number }[];
  appsBytes: number;
  pagefileBytes: number;
  pagefileAutomatic: boolean;
  hibernationBytes: number;
  /** Used space not explained by the parts above (Windows, app data, other folders). */
  otherBytes: number;
  oneDrive: OneDriveInfo[];
}

export interface OneDriveInfo {
  folder: string;
  account: string;
  /** Bytes actually stored on this PC. */
  localBytes: number;
  totalBytes: number;
  files: number;
}

export interface SystemStorage {
  restoreUsed: number | null;
  restoreMax: number | null;
  reservedStorage: string | null;
  searchIndexBytes: number | null;
}

export interface FolderSize {
  id: string;
  name: string;
  path: string;
  bytes: number;
  files: number;
  isDir: boolean;
  denied: boolean;
}

export interface LockingProcess {
  pid: number;
  name: string;
  exe: string;
  path: string;
  service: string | null;
}

export interface BrowserReport {
  id: string;
  name: string;
  extensions: string[];
  notificationSites: string[];
  /** Extensions force-installed by policy. */
  forcedExtensions: number;
  /** Search engine locked by policy. */
  searchLocked: boolean;
  canOpen: boolean;
}

export interface HardwareInventory {
  system: { maker: string; model: string; family: string; laptop: boolean; os: string; version: string; build: string; installed: number };
  board: { maker: string; product: string; version: string; biosMaker: string; bios: string; biosDate: number | null };
  cpu: { name: string; maker: string; cores: number; threads: number; baseMhz: number; l2: number; l3: number; socket: string; voltage: number | null; virt: boolean };
  memory: {
    slots: number;
    maxBytes: number;
    modules: { slot: string; size: number; ratedMts: number; runningMts: number; maker: string; part: string; type: string; form: string; volts: number | null }[];
  };
  disks: {
    id: string;
    name: string;
    media: string;
    bus: string;
    size: number;
    health: string;
    firmware: string;
    volumes: { letter: string; label: string; size: number; free: number }[];
  }[];
  displays: { name: string; maker: string; width: number; height: number; hz: number; scale: number; inches: number | null; connection: string; year: number | null }[];
  battery: { name: string; maker: string; chemistry: string; designMwh: number; fullMwh: number } | null;
  keyboards: string[];
  pointing: string[];
  audio: string[];
  cameras: string[];
  bluetooth: string[];
  network: { name: string; chip: string; status: string; speed: string; media: string }[];
  usb: { kind: string; name: string }[];
  /** Cooling devices registered with Windows (speed is rarely reported). */
  fans: number;
}

export interface HardwareSensors {
  cpuUsage: number;
  /** Real current clock from the processor performance counter. */
  cpuMhz: number | null;
  /** ACPI thermal zones, in °C. */
  thermalZones: { name: string; c: number }[];
  battery: { volts: number; watts: number; amps: number; remainingMwh: number; pluggedIn: boolean; charging: boolean; discharging: boolean } | null;
  memUsedBytes: number;
  memTotalBytes: number;
  gpus: {
    name: string;
    tempC: number | null;
    usage: number | null;
    watts: number | null;
    clockMhz: number | null;
    fanPct: number | null;
    memUsedMb: number | null;
    memTotalMb: number | null;
    memClockMhz: number | null;
    maxClockMhz: number | null;
    /** Power state: P0 = full speed ... P8 = idle. */
    pstate: string | null;
  }[];
  /** Fan speeds from the PC maker's firmware (ASUS laptops), empty when not available. */
  fans: { name: string; rpm: number }[];
  /** Current clock of each processor thread, MHz. */
  coreMhz: number[];
  /** Whether the processor is held back (by heat or power limits). */
  throttle: { limitPct: number | null; passivePct: number | null; byHeat: boolean; limited: boolean };
  /** Processor power from its built-in meters (RAPL), watts; null where not exposed. */
  power: { cpuW: number; coresW: number | null; igpuW: number | null; ramW: number | null } | null;
  /** Built-in screen brightness, %. */
  brightness: number | null;
}

export interface DiskSensor {
  id: string;
  tempC: number | null;
  tempMax: number | null;
  wear: number | null;
  powerOnHours: number | null;
  readErrors: number | null;
  writeErrors: number | null;
  startStops: number | null;
}

/** A page id in the renderer (kept as a string so the main process does not depend on UI code). */
export type NavPage = string;

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  /** Keep running in the tray when the window is closed. */
  tray: boolean;
  alerts: { disk: boolean; heat: boolean; memory: boolean };
  /** Laptop controls chosen in Clearwise (re-applied at start where the firmware forgets them). */
  laptop?: {
    mode?: PerfMode;
    chargeLimit?: 60 | 80 | 100;
    keyboard?: 0 | 1 | 2 | 3;
    /** Lowest refresh rate on battery, highest when plugged in. */
    batteryRefresh?: boolean;
  };
}

export type PerfMode = 'silent' | 'balanced' | 'turbo';

export type RecoveryCategory = 'pictures' | 'videos' | 'documents' | 'music' | 'archives' | 'other';

/** Something in the Recycle Bin. */
export interface RecycledItem {
  id: string;
  name: string;
  originalPath: string;
  folder: string;
  bytes: number;
  deleted: number;
  isFolder: boolean;
  category: RecoveryCategory;
}

/** A deleted file found in a drive's file table by a deep scan. */
export interface DeletedFile {
  id: string;
  name: string;
  folder: string;
  bytes: number;
  modified: number;
  /**
   * good: its space is unused and the data looks right; partial: some reused; overwritten: reused
   * or the data is something else now; erased: blank (SSDs wipe deleted data); unsupported:
   * compressed or encrypted.
   */
  chance: 'good' | 'partial' | 'overwritten' | 'unsupported' | 'erased';
  category: RecoveryCategory;
  /** table: from the file table (real name); snapshot: from a restore point; carved: found by file signature. */
  source: 'table' | 'snapshot' | 'carved';
  /** When the restore point holding it was made (snapshot only). */
  snapshot?: number;
}

/** What a deep scan looks for; empty lists and null dates mean everything. */
export interface RecoveryScanOptions {
  categories: Exclude<RecoveryCategory, 'other'>[];
  extensions: string[];
  since: number | null;
  until: number | null;
  name: string;
}

export interface DeepScanResult {
  files: DeletedFile[];
  cancelled?: boolean;
  ssd: boolean;
  ntfs: boolean;
  snapshots: number;
  stopped: boolean;
}

export interface LaptopStatus {
  /** Firmware controls this laptop offers (ASUS only for now). */
  support: { asus: boolean; perfMode: boolean; chargeLimit: boolean; keyboard: boolean };
  display: { current: number; rates: number[] };
  onBattery: boolean;
  saved: NonNullable<AppSettings['laptop']>;
}

export interface CleanupRecord {
  at: number;
  kind: 'junk' | 'dev' | 'projects' | 'large' | 'duplicates' | 'auto' | 'quick';
  label: string;
  freedBytes: number;
  items: number;
}

export interface WindowsUpdateItem {
  id: string;
  title: string;
  kind: 'software' | 'driver';
  /** Largest possible download; the real one is often much smaller. */
  size: number;
  downloaded: boolean;
  mandatory: boolean;
  reboot: boolean;
  kb: string;
  categories: string;
  description: string;
}

export interface UpdateHistoryItem {
  title: string;
  at: number;
  /** 2 succeeded, 3 succeeded with errors, 4 failed, 5 aborted. */
  result: number;
  code: string;
}

export interface ActionResult {
  ok: boolean;
  cancelled?: boolean;
  message: string;
}

export type DnsPresetId = 'cloudflare' | 'google' | 'quad9' | 'opendns' | 'adguard';

export interface ClearwiseApi {
  platform: string;
  onProgress(cb: (e: ProgressEvent) => void): () => void;
  /** The tray or a notification asks the window to open a page (and optionally run an action). */
  onNavigate(cb: (e: { page: NavPage; action?: string }) => void): () => void;
  settings: {
    get(): Promise<AppSettings & { startWithWindows: boolean; canStartWithWindows: boolean; version: string }>;
    set(patch: Partial<AppSettings> & { startWithWindows?: boolean }): Promise<AppSettings>;
  };
  history: {
    list(): Promise<CleanupRecord[]>;
    clear(): Promise<void>;
  };
  updates: {
    pending(): Promise<WindowsUpdateItem[]>;
    history(): Promise<UpdateHistoryItem[]>;
    install(ids: string[]): Promise<ActionResult & { reboot?: boolean }>;
    openSettings(): Promise<void>;
  };
  app: {
    isAdmin(): Promise<boolean>;
    drives(): Promise<DriveInfo[]>;
    /** Cleans the safe junk categories (no admin, no Recycle Bin, no Downloads). */
    quickClean(): Promise<ActionResult & { freedBytes: number }>;
    pickFolder(): Promise<string | null>;
    reveal(path: string): Promise<void>;
    defaultRoots(): Promise<string[]>;
    saveReport(html: string, fileName: string): Promise<string | null>;
  };
  junk: {
    list(): Promise<CategoryInfo[]>;
    scan(ids: string[], scope?: 'main' | 'dev'): Promise<CategoryScan[]>;
    clean(ids: string[], scope?: 'main' | 'dev'): Promise<CleanSummary>;
  };
  projects: {
    scan(roots: string[]): Promise<ProjectItem[]>;
    clean(ids: string[]): Promise<CleanSummary>;
    cancel(): Promise<void>;
  };
  large: {
    scan(roots: string[], minBytes: number): Promise<LargeFileItem[]>;
    remove(ids: string[]): Promise<CleanSummary>;
    cancel(): Promise<void>;
  };
  startup: {
    list(): Promise<StartupItem[]>;
    setEnabled(id: string, enabled: boolean): Promise<ActionResult>;
  };
  network: {
    status(): Promise<NetworkStatus>;
    ping(): Promise<PingResult[]>;
    dnsBenchmark(): Promise<DnsBenchmarkRow[]>;
    setDns(preset: DnsPresetId | 'auto'): Promise<ActionResult>;
    flushDns(): Promise<ActionResult>;
    repair(): Promise<ActionResult>;
    resetStack(): Promise<ActionResult>;
    fixAutoTuning(): Promise<ActionResult>;
    safetyCheck(): Promise<SafetyCheck>;
    stopWifiPowerSaving(): Promise<ActionResult>;
    turnOffProxy(): Promise<ActionResult>;
    speedTest(): Promise<SpeedResult>;
  };
  recovery: {
    recycleBin(): Promise<RecycledItem[]>;
    restore(ids: string[]): Promise<ActionResult & { restored: number; failed: number }>;
    scan(drive: string, mode: 'full' | 'quick', options: RecoveryScanOptions): Promise<DeepScanResult>;
    live(have: number): Promise<{ files: DeletedFile[]; phase: 'starting' | 'table' | 'snapshots' | 'carving' | 'done'; message: string; fraction: number | null; total: number }>;
    stop(): Promise<void>;
    recover(ids: string[], dest: string): Promise<ActionResult & { recovered: number; failed: number; cancelled?: boolean; folder?: string }>;
  };
  hardware: {
    inventory(): Promise<HardwareInventory>;
    sensors(): Promise<HardwareSensors>;
    diskSensors(): Promise<{ disks: DiskSensor[]; cancelled?: boolean }>;
    laptopStatus(): Promise<LaptopStatus>;
    setMode(mode: PerfMode): Promise<ActionResult>;
    setChargeLimit(limit: 60 | 80 | 100): Promise<ActionResult>;
    setKeyboard(level: 0 | 1 | 2 | 3): Promise<ActionResult>;
    setRefreshRate(hz: number): Promise<ActionResult>;
    setBatteryRefresh(on: boolean): Promise<ActionResult>;
  };
  gpu: {
    snapshot(): Promise<GpuSnapshot>;
    setPreference(exePath: string, pref: GpuPreference): Promise<ActionResult>;
    pickApp(): Promise<string | null>;
    setHardwareScheduling(on: boolean): Promise<ActionResult>;
    openDriverPage(vendor: GpuInfo['vendor']): Promise<void>;
  };
  storage: {
    overview(): Promise<StorageOverview>;
    system(): Promise<SystemStorage & { cancelled?: boolean }>;
    appData(): Promise<number>;
    limitRestorePoints(percent: number): Promise<ActionResult>;
    automaticPagefile(): Promise<ActionResult>;
    freeUpOneDrive(folder: string): Promise<ActionResult>;
    folder(path: string): Promise<FolderSize[]>;
    cancel(): Promise<void>;
  };
  locks: {
    pick(folder: boolean): Promise<string | null>;
    find(path: string): Promise<LockingProcess[]>;
    end(pids: number[]): Promise<ActionResult>;
  };
  browsers: {
    report(): Promise<BrowserReport[]>;
    open(id: string, page: 'extensions' | 'notifications'): Promise<boolean>;
  };
  apps: {
    list(): Promise<InstalledApp[]>;
    uninstall(id: string): Promise<ActionResult>;
    updates(): Promise<{ available: boolean; updates: AppUpdate[] }>;
    update(id: string): Promise<ActionResult>;
  };
  tidy: {
    duplicates(roots: string[], minBytes: number): Promise<DuplicateGroup[]>;
    emptyFolders(roots: string[]): Promise<EmptyFolder[]>;
    brokenShortcuts(): Promise<BrokenShortcut[]>;
    /** Sends files or shortcuts found by the last scan to the Recycle Bin. */
    recycle(ids: string[]): Promise<CleanSummary>;
    removeEmpty(ids: string[]): Promise<ActionResult>;
    cancel(): Promise<void>;
  };
  privacy: {
    list(): Promise<PrivacySetting[]>;
    set(id: string, on: boolean): Promise<ActionResult>;
    clearTraces(kind: TraceKind): Promise<ActionResult>;
  };
  system: {
    stats(): Promise<SystemStats>;
    health(elevated?: boolean): Promise<HealthInfo & { cancelled?: boolean }>;
    gentleScans(): Promise<ActionResult>;
    processes(): Promise<ProcessRow[]>;
    activity(): Promise<ActivitySnapshot>;
    endProcesses(pids: number[]): Promise<ActionResult>;
    powerPlans(): Promise<PowerPlan[]>;
    setPowerPlan(guid: string): Promise<ActionResult>;
    addUltimatePlan(): Promise<ActionResult>;
    recycleBinSize(): Promise<number>;
    emptyRecycleBin(): Promise<ActionResult>;
    hibernation(): Promise<{ enabled: boolean; bytes: number }>;
    runMaintenance(task: MaintenanceTask): Promise<ActionResult>;
    visualEffects(): Promise<boolean>;
    setVisualEffects(reduced: boolean): Promise<ActionResult>;
    autoClean(): Promise<boolean>;
    setAutoClean(on: boolean): Promise<ActionResult>;
  };
}
