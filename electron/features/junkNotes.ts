/**
 * Plain-language detail for every cleanup category: what writes these files
 * and what happens after they are removed (will they be needed again?).
 */
export interface CategoryNote {
  usedBy: string;
  afterClean: string;
}

export const NOTES: Record<string, CategoryNote> = {
  'user-temp': {
    usedBy: 'Installers, updaters, browsers, Office and most apps write scratch files here while they run and often forget to remove them.',
    afterClean: 'Not needed again. Apps create new temp files when they need them. Files an app is using right now are skipped automatically.',
  },
  'windows-temp': {
    usedBy: 'Windows services, Windows Update and setup programs running with system rights.',
    afterClean: 'Not needed again. Windows recreates anything it needs.',
  },
  'recycle-bin': {
    usedBy: 'Files you deleted in File Explorer. They still take up space until the bin is emptied.',
    afterClean: 'Gone for good. Only empty it when you are sure you will not want any of those files back.',
  },
  'windows-update': {
    usedBy: 'Windows Update downloads update packages here before installing them.',
    afterClean: 'Already-installed updates are not needed. If an update is still pending, Windows downloads it again.',
  },
  'delivery-optimization': {
    usedBy: 'Windows keeps pieces of downloaded updates to share with other PCs on your network or the internet.',
    afterClean: 'Not needed. Your own PC does not rely on it; updates still install normally.',
  },
  thumbnails: {
    usedBy: 'File Explorer saves small previews of photos, videos and documents so folders open faster.',
    afterClean: 'Rebuilt automatically the next time you open those folders. The first visit may be a bit slower.',
  },
  'shader-cache': {
    usedBy: 'Your graphics driver stores compiled shaders for games and apps so they load faster.',
    afterClean: 'Rebuilt automatically. Games may stutter briefly or load slower the first time after cleaning.',
  },
  'crash-dumps': {
    usedBy: 'Windows Error Reporting saves memory snapshots and reports when an app crashes.',
    afterClean: 'Only useful to developers diagnosing a crash. Safe to remove unless support asked you for them.',
  },
  'system-dumps': {
    usedBy: 'Windows writes these after a blue screen or serious driver problem.',
    afterClean: 'Only needed if you are investigating crashes with a technician. Otherwise not needed.',
  },
  'windows-logs': {
    usedBy: 'Windows setup, servicing (CBS/DISM) and Windows Update keep text and trace logs.',
    afterClean: 'Only logs older than 14 days are removed. Recent logs stay for troubleshooting.',
  },
  'old-installers': {
    usedBy: 'Setup files you downloaded. Once a program is installed, the installer is usually not needed.',
    afterClean: 'You would need to download the installer again to reinstall. Review the list; keep any you cannot easily download again.',
  },
  chrome: { usedBy: 'Google Chrome stores images, scripts and page data so sites load faster.', afterClean: 'Sites re-download what they need, so the first visit to each site is a little slower. You stay signed in.' },
  edge: { usedBy: 'Microsoft Edge stores images, scripts and page data so sites load faster.', afterClean: 'Sites re-download what they need, so the first visit to each site is a little slower. You stay signed in.' },
  brave: { usedBy: 'Brave stores images, scripts and page data so sites load faster.', afterClean: 'Sites re-download what they need, so the first visit to each site is a little slower. You stay signed in.' },
  vivaldi: { usedBy: 'Vivaldi stores images, scripts and page data so sites load faster.', afterClean: 'Sites re-download what they need. You stay signed in.' },
  opera: { usedBy: 'Opera and Opera GX store images, scripts and page data so sites load faster.', afterClean: 'Sites re-download what they need. You stay signed in.' },
  firefox: { usedBy: 'Firefox stores web content and a startup cache.', afterClean: 'Rebuilt as you browse; the first visit to each site is a little slower. You stay signed in.' },
  vscode: { usedBy: 'VS Code, Cursor and similar editors cache compiled code, downloaded extension packages and logs.', afterClean: 'Rebuilt on next launch. The editor may start a little slower once.' },
  discord: { usedBy: 'Discord caches images, videos, emoji and its own app code.', afterClean: 'Downloaded again as you scroll through chats.' },
  slack: { usedBy: 'Slack caches files, images and its app code.', afterClean: 'Downloaded again as needed. Your workspaces and messages are in the cloud.' },
  teams: { usedBy: 'Classic Microsoft Teams caches files and app data.', afterClean: 'Downloaded again on next launch. Chats and files live in the cloud.' },
  spotify: { usedBy: 'Spotify caches songs you stream so they play instantly next time, plus downloaded playlists.', afterClean: 'Songs stream again; downloaded (offline) playlists must be downloaded again.' },
  steam: { usedBy: "Steam's built-in browser caches store and community pages.", afterClean: 'Pages load again from the internet. Games and saves are not touched.' },
  'game-caches': { usedBy: 'Steam and Epic Games keep compiled shaders, store pages and logs. Steam’s shader cache alone can reach tens of GB across all your games.', afterClean: 'Games rebuild shaders the first time you play them again, so the first minutes may stutter. Close Steam and Epic first to clean everything.' },
  telegram: { usedBy: 'Telegram Desktop keeps every photo, video and sticker you have scrolled past.', afterClean: 'Your chats are in the cloud and stay. Media downloads again when you open it. Telegram > Settings > Advanced > Manage local storage does the same.' },
  whatsapp: { usedBy: 'WhatsApp Desktop saves the photos, videos and documents you receive.', afterClean: 'Chats stay, but files that exist only on this PC are deleted. Files still on your phone can be downloaded again from the chat if WhatsApp still has them.' },
  'iphone-backups': { usedBy: 'iTunes and Apple Devices store a full copy of your iPhone or iPad every time it is backed up to this PC.', afterClean: 'The backup is gone for good. Delete it only if the device is backed up to iCloud, or you no longer have that device. Old backups of phones you replaced are usually safe to remove.' },
  'store-apps': { usedBy: 'Microsoft Store apps (Photos, Mail, WhatsApp, etc.) keep temporary and web cache files.', afterClean: 'Recreated by each app as needed. App settings and data are kept.' },
  'inet-cache': { usedBy: 'Windows widgets, Office add-ins and apps that use the built-in web engine.', afterClean: 'Downloaded again when those features are used.' },
  npm: { usedBy: 'npm keeps every package tarball it has downloaded so installs can work offline and faster.', afterClean: 'The next npm install downloads packages again, so it takes longer once. Projects are not affected.' },
  yarn: { usedBy: 'Yarn keeps downloaded packages in a global cache.', afterClean: 'The next yarn install downloads them again.' },
  pnpm: { usedBy: 'pnpm stores every package once and links it into your projects.', afterClean: 'Existing node_modules keep working. The next install downloads packages again, which takes a while.' },
  bun: { usedBy: 'Bun caches downloaded packages.', afterClean: 'The next bun install downloads them again.' },
  pip: { usedBy: 'pip, uv and Poetry cache downloaded Python packages (wheels).', afterClean: 'The next install downloads packages again. Installed packages are not affected.' },
  nuget: { usedBy: '.NET restore keeps HTTP responses and plugin data.', afterClean: 'The next restore downloads metadata again.' },
  'nuget-packages': { usedBy: 'Every NuGet package version any project ever restored.', afterClean: 'The next build of each .NET project downloads its packages again.' },
  go: { usedBy: 'Go caches compiled packages to speed up builds.', afterClean: 'The next go build recompiles, so it is slower once.' },
  cargo: { usedBy: 'Cargo keeps downloaded crate archives.', afterClean: 'Downloaded again on the next build that needs them.' },
  gradle: { usedBy: 'Gradle and Maven keep downloaded libraries and build caches for Java/Android projects.', afterClean: 'The next build downloads everything again, which can take many minutes.' },
  'electron-caches': { usedBy: 'Electron and electron-builder downloads made during npm installs.', afterClean: 'Downloaded again when a project that needs them is installed or packaged.' },
  'browsers-testing': { usedBy: 'Playwright and Puppeteer download full browsers for automated testing.', afterClean: 'Run "npx playwright install" (or reinstall Puppeteer) before your next test run.' },
  typescript: { usedBy: 'Editors automatically download type definitions for JavaScript projects.', afterClean: 'Downloaded again automatically when you open a project.' },
  jetbrains: { usedBy: 'IntelliJ, PyCharm, WebStorm, Android Studio and others keep code indexes and logs.', afterClean: 'The IDE re-indexes each project on next open, which takes some minutes.' },
  android: { usedBy: 'Android SDK tools cache downloads.', afterClean: 'Downloaded again when needed.' },
  dart: { usedBy: 'Dart and Flutter keep every downloaded package.', afterClean: 'The next "pub get" downloads packages again.' },
  huggingface: { usedBy: 'AI libraries (transformers, diffusers) store downloaded models and datasets here. These are often several GB each.', afterClean: 'Any script or app that uses a model downloads it again on next run.' },
  composer: { usedBy: 'Composer caches downloaded PHP packages.', afterClean: 'The next composer install downloads them again.' },
};

export const DEFAULT_NOTE: CategoryNote = {
  usedBy: 'Cache files written by the program named above.',
  afterClean: 'The program recreates what it needs.',
};
