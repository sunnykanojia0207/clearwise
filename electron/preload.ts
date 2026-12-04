import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ClearwiseApi, ProgressEvent } from '../src/shared/types';

const call = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

const api: ClearwiseApi = {
  platform: process.platform,
  onProgress(cb) {
    const listener = (_e: IpcRendererEvent, data: ProgressEvent) => cb(data);
    ipcRenderer.on('progress', listener);
    return () => ipcRenderer.removeListener('progress', listener);
  },
  onNavigate(cb) {
    const listener = (_e: IpcRendererEvent, data: { page: string; action?: string }) => cb(data);
    ipcRenderer.on('navigate', listener);
    return () => ipcRenderer.removeListener('navigate', listener);
  },
  settings: {
    get: () => call('settings:get'),
    set: (patch) => call('settings:set', patch),
  },
  history: {
    list: () => call('history:list'),
    clear: () => call('history:clear'),
  },
  updates: {
    pending: () => call('wu:pending'),
    history: () => call('wu:history'),
    install: (ids) => call('wu:install', ids),
    openSettings: () => call('wu:openSettings'),
  },
  app: {
    isAdmin: () => call('app:isAdmin'),
    drives: () => call('app:drives'),
    quickClean: () => call('app:quickClean'),
    pickFolder: () => call('app:pickFolder'),
    reveal: (p) => call('app:reveal', p),
    defaultRoots: () => call('app:defaultRoots'),
    saveReport: (html, fileName) => call('app:saveReport', html, fileName),
  },
  junk: {
    list: () => call('junk:list'),
    scan: (ids, scope) => call('junk:scan', ids, scope),
    clean: (ids, scope) => call('junk:clean', ids, scope),
  },
  projects: {
    scan: (roots) => call('projects:scan', roots),
    clean: (ids) => call('projects:clean', ids),
    cancel: () => call('projects:cancel'),
  },
  large: {
    scan: (roots, minBytes) => call('large:scan', roots, minBytes),
    remove: (ids) => call('large:remove', ids),
    cancel: () => call('large:cancel'),
  },
  startup: {
    list: () => call('startup:list'),
    setEnabled: (id, enabled) => call('startup:set', id, enabled),
  },
  network: {
    status: () => call('net:status'),
    ping: () => call('net:ping'),
    dnsBenchmark: () => call('net:dns'),
    setDns: (preset) => call('net:setDns', preset),
    flushDns: () => call('net:flushDns'),
    repair: () => call('net:repair'),
    resetStack: () => call('net:resetStack'),
    fixAutoTuning: () => call('net:fixAutoTuning'),
    safetyCheck: () => call('net:safety'),
    stopWifiPowerSaving: () => call('net:wifiPower'),
    turnOffProxy: () => call('net:proxyOff'),
    speedTest: () => call('net:speed'),
  },
  recovery: {
    recycleBin: () => call('rec:recycle'),
    restore: (ids) => call('rec:restore', ids),
    scan: (drive, mode, options) => call('rec:scan', drive, mode, options),
    live: (have) => call('rec:live', have),
    stop: () => call('rec:stop'),
    recover: (ids, dest) => call('rec:recover', ids, dest),
  },
  hardware: {
    inventory: () => call('hw:inventory'),
    sensors: () => call('hw:sensors'),
    diskSensors: () => call('hw:disks'),
    laptopStatus: () => call('hw:laptop'),
    setMode: (mode) => call('hw:mode', mode),
    setChargeLimit: (limit) => call('hw:charge', limit),
    setKeyboard: (level) => call('hw:keyboard', level),
    setRefreshRate: (hz) => call('hw:refresh', hz),
    setBatteryRefresh: (on) => call('hw:batteryRefresh', on),
  },
  gpu: {
    snapshot: () => call('gpu:snapshot'),
    setPreference: (exePath, pref) => call('gpu:pref', exePath, pref),
    pickApp: () => call('gpu:pickApp'),
    setHardwareScheduling: (on) => call('gpu:hags', on),
    openDriverPage: (vendor) => call('gpu:driverPage', vendor),
  },
  storage: {
    overview: () => call('storage:overview'),
    system: () => call('storage:system'),
    appData: () => call('storage:appData'),
    limitRestorePoints: (percent) => call('storage:limitRestore', percent),
    automaticPagefile: () => call('storage:pagefile'),
    freeUpOneDrive: (folder) => call('storage:onedrive', folder),
    folder: (p) => call('storage:folder', p),
    cancel: () => call('storage:cancel'),
  },
  locks: {
    pick: (folder) => call('locks:pick', folder),
    find: (p) => call('locks:find', p),
    end: (pids) => call('locks:end', pids),
  },
  browsers: {
    report: () => call('browsers:report'),
    open: (id, page) => call('browsers:open', id, page),
  },
  apps: {
    list: () => call('apps:list'),
    uninstall: (id) => call('apps:uninstall', id),
    updates: () => call('apps:updates'),
    update: (id) => call('apps:update', id),
  },
  tidy: {
    duplicates: (roots, minBytes) => call('tidy:duplicates', roots, minBytes),
    emptyFolders: (roots) => call('tidy:empty', roots),
    brokenShortcuts: () => call('tidy:shortcuts'),
    recycle: (ids) => call('tidy:recycle', ids),
    removeEmpty: (ids) => call('tidy:removeEmpty', ids),
    cancel: () => call('tidy:cancel'),
  },
  privacy: {
    list: () => call('privacy:list'),
    set: (id, on) => call('privacy:set', id, on),
    clearTraces: (kind) => call('privacy:traces', kind),
  },
  system: {
    stats: () => call('sys:stats'),
    health: (elevated) => call('sys:health', elevated),
    gentleScans: () => call('sys:gentleScans'),
    processes: () => call('sys:processes'),
    activity: () => call('sys:activity'),
    endProcesses: (pids) => call('sys:endProcesses', pids),
    powerPlans: () => call('sys:powerPlans'),
    setPowerPlan: (guid) => call('sys:setPowerPlan', guid),
    addUltimatePlan: () => call('sys:addUltimate'),
    recycleBinSize: () => call('sys:recycleSize'),
    emptyRecycleBin: () => call('sys:emptyRecycle'),
    hibernation: () => call('sys:hibernation'),
    runMaintenance: (task) => call('sys:maintenance', task),
    visualEffects: () => call('sys:visual'),
    setVisualEffects: (reduced) => call('sys:setVisual', reduced),
    autoClean: () => call('sys:autoClean'),
    setAutoClean: (on) => call('sys:setAutoClean', on),
  },
};

contextBridge.exposeInMainWorld('clearwise', api);
