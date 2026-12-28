/** The only servers files may be downloaded from. */
export function isFanboxFile(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, username, port } = new URL(address);
  if (protocol !== 'https:' || username !== '' || port !== '') return false;
  return hostname === 'downloads.fanbox.cc' || hostname.endsWith('.pximg.net');
}

export function isWebLink(address: string): boolean {
  return URL.canParse(address) && /^https?:$/.test(new URL(address).protocol);
}

/** Cover addresses carry a size such as /c/1200x630_90_a2_g5/ at the front. */
export function fullSizeCover(address: string): string {
  const url = new URL(address);
  url.pathname = url.pathname.replace(/^\/c\/[^/]+\//, '/');
  return url.href;
}

/** Images inside old posts carry their width as /w/1200/. */
export function fullSizeImage(address: string): string {
  const url = new URL(address);
  url.pathname = url.pathname.replace(/\/w\/\d+\//, '/');
  return url.href;
}

/** The last part of the path, split into name and extension. */
export function fileNameOf(address: string): { name: string; extension: string } {
  const last = new URL(address).pathname.split('/').at(-1) ?? '';
  const dot = last.lastIndexOf('.');
  return dot > 0
    ? { name: last.slice(0, dot), extension: plainExtension(last.slice(dot + 1)) }
    : { name: last, extension: '' };
}

export function plainExtension(extension: string): string {
  const plain = extension.replace(/^\./, '').toLowerCase();
  return /^[a-z0-9_-]{1,16}$/.test(plain) ? plain : '';
}
