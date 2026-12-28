const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g;
/** Invisible marks that could disguise a name, such as text direction changes. */
const INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
const DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

export interface NameLimit {
  characters: number;
  bytes: number;
}

/**
 * Makes one folder or file name that Windows, macOS, Linux and the download API
 * accept. May return an empty string when nothing usable is left.
 */
export function cleanName(name: string, limit: NameLimit): string {
  const safe = name
    .toWellFormed()
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .replace(FORBIDDEN, '_')
    .replace(/^[\s.~]+/, '');
  const short = shorten(safe, limit).replace(/[\s.]+$/, '');
  return DEVICE.test(short) ? shorten(`_${short}`, limit) : short;
}

/** Cuts between characters, never inside one. */
function shorten(name: string, limit: NameLimit): string {
  const encoder = new TextEncoder();
  let kept = '';
  let bytes = 0;
  for (const character of name) {
    bytes += encoder.encode(character).length;
    if (kept.length + character.length > limit.characters || bytes > limit.bytes) break;
    kept += character;
  }
  return kept;
}
