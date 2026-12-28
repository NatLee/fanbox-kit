import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { buildAll, PROJECT, readVersion } from './build.ts';
import { TARGETS } from './manifest.ts';

// A fixed time makes the same source produce the same archive.
const FILE_TIME = new Date(2020, 0, 1);

async function collect(folder: string): Promise<Zippable> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  const files: Zippable = {};
  for (const path of paths) {
    files[relative(folder, path).split(sep).join('/')] = await readFile(path);
  }
  return files;
}

await buildAll();
const version = await readVersion();
const release = join(PROJECT, 'release');
await rm(release, { recursive: true, force: true });
await mkdir(release, { recursive: true });
for (const target of TARGETS) {
  const name = `fanboxkit-${version}-${target}.zip`;
  const archive = zipSync(await collect(join(PROJECT, 'dist', target)), {
    level: 9,
    mtime: FILE_TIME,
  });
  await writeFile(join(release, name), archive);
  console.log(`release/${name}  ${(archive.length / 1024).toFixed(1)} KiB`);
}
