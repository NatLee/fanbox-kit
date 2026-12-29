import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build as bundle } from 'esbuild';
import { drawIcon } from './icon.ts';
import { ICON_SIZES, manifestFor, MINIMUM, TARGETS, type Target } from './manifest.ts';

export const PROJECT = join(import.meta.dirname, '..');

const ENGINE: Record<Target, string> = {
  chrome: `chrome${MINIMUM.chrome}`,
  firefox: `firefox${MINIMUM.firefox}`,
};

export async function readVersion(): Promise<string> {
  const text = await readFile(join(PROJECT, 'package.json'), 'utf8');
  return (JSON.parse(text) as { version: string }).version;
}

export async function buildTarget(target: Target, outDir: string): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'icons'), { recursive: true });

  await Promise.all([
    bundle({
      absWorkingDir: PROJECT,
      entryPoints: ['page', 'worker', 'workshop', 'options'].map((name) => `src/entry/${name}.ts`),
      outdir: outDir,
      bundle: true,
      format: 'iife',
      target: ENGINE[target],
      charset: 'utf8',
      jsx: 'automatic',
      jsxImportSource: 'preact',
      loader: { '.css': 'text', '.webp': 'dataurl' },
      define: { BUILD_TARGET: JSON.stringify(target) },
      logLevel: 'warning',
    }),
    cp(join(PROJECT, 'static'), outDir, { recursive: true }),
    cp(join(PROJECT, 'src/shared/theme.css'), join(outDir, 'theme.css')),
    cp(join(PROJECT, 'LICENSE'), join(outDir, 'LICENSE')),
    writeManifest(target, outDir),
    writeThirdPartyNotice(outDir),
    ...ICON_SIZES.map((size) => writeFile(join(outDir, 'icons', `${size}.png`), drawIcon(size))),
  ]);
}

export async function buildAll(): Promise<void> {
  await Promise.all(TARGETS.map((target) => buildTarget(target, join(PROJECT, 'dist', target))));
}

async function writeManifest(target: Target, outDir: string): Promise<void> {
  const manifest = manifestFor(target, await readVersion());
  await writeFile(join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

/** The MIT license requires its text to accompany copies of Preact. */
async function writeThirdPartyNotice(outDir: string): Promise<void> {
  const license = await readFile(join(PROJECT, 'node_modules/preact/LICENSE'), 'utf8');
  await writeFile(join(outDir, 'THIRD-PARTY.txt'), `Preact\n\n${license}`);
}

if (import.meta.main) {
  const start = performance.now();
  await buildAll();
  console.log(`Built ${TARGETS.join(' and ')} in ${Math.round(performance.now() - start)} ms`);
}
