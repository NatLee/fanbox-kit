import type { ComponentChildren } from 'preact';
import { fileTypeOf } from '../../core/select/file-type.ts';
import { Icon } from './icon.tsx';

interface Entry {
  name: string;
  path: string;
  children?: Entry[];
}

/** Keep the first appearance of each folder, including when its files are interleaved. */
function groupPaths(paths: string[]): Entry[] {
  const roots: Entry[] = [];
  const folders = new Map<string, Entry[]>();
  for (const path of paths) {
    const parts = path.split('/');
    const name = parts.pop()!;
    let parent = roots;
    let prefix = '';
    for (const folder of parts) {
      prefix = prefix ? `${prefix}/${folder}` : folder;
      let children = folders.get(prefix);
      if (!children) {
        children = [];
        folders.set(prefix, children);
        parent.push({ name: folder, path: prefix, children });
      }
      parent = children;
    }
    parent.push({ name, path });
  }
  return roots;
}

const fileIcons = {
  image: 'image', video: 'play', audio: 'audio', archive: 'archive', design: 'naming', other: 'post',
} as const;

function fileIcon(name: string) {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? 'file' : fileIcons[fileTypeOf(name.slice(dot + 1))];
}

function rows(entries: Entry[]): ComponentChildren {
  return entries.map(({ name, path, children }) => (
    <li key={path}>
      <div class={children ? 'name-folder' : 'name-file'} title={path}>
        <Icon name={children ? 'creator' : fileIcon(name)} />
        <bdi>{name}</bdi>
      </div>
      {children && <ul>{rows(children)}</ul>}
    </li>
  ));
}

export function NamePreview({ paths }: { paths: string[] }) {
  if (!paths.length) return null;
  return <ul class="name-preview">{rows(groupPaths(paths))}</ul>;
}
