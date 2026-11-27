// Bundles the Electron main process and preload script as two separate
// CommonJS builds. They are built separately so the sandboxed preload never
// ends up depending on a shared chunk it cannot require.
import { build } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function buildMain({ mode = 'production' } = {}) {
  for (const [name, entry] of [
    ['main', 'electron/main.ts'],
    ['preload', 'electron/preload.ts'],
  ]) {
    await build({
      root,
      configFile: false,
      logLevel: 'warn',
      mode,
      build: {
        ssr: entry,
        outDir: 'dist-electron',
        emptyOutDir: name === 'main',
        target: 'node22',
        minify: false,
        sourcemap: mode !== 'production',
        rolldownOptions: {
          external: ['electron'],
          output: { format: 'cjs', entryFileNames: `${name}.js` },
        },
      },
    });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await buildMain();
  console.log('Built dist-electron/main.js and dist-electron/preload.js');
}
