const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g;
/** Invisible marks that could disguise a name, such as text direction changes. */
const INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
/** Names Windows keeps for itself, whatever extension follows. */
const RESERVED =
  /^((con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)|desktop\.ini$|thumbs\.db$)/i;

export interface NameLimit {
  characters: number;
  bytes: number;
}

/** Makes text safe inside a name. The ends may still need `trimName`. */
export function cleanText(text: string): string {
  return text
    .toWellFormed()
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, ' ')
    .replace(FORBIDDEN, '_');
}

/** No system likes names that begin or end like this. */
export function trimName(name: string): string {
  return name.replace(/^[\s.~]+/, '').replace(/[\s.]+$/, '');
}

export function avoidReserved(name: string): string {
  return RESERVED.test(name) ? `_${name}` : name;
}

export function exceeds(name: string, limit: NameLimit): boolean {
  return name.length > limit.characters || byteLength(name) > limit.bytes;
}

/** Cuts between characters, never inside one. */
export function shorten(name: string, limit: NameLimit): string {
  let kept = '';
  let bytes = 0;
  for (const character of name) {
    bytes += byteLength(character);
    if (kept.length + character.length > limit.characters || bytes > limit.bytes) break;
    kept += character;
  }
  return kept;
}

const encoder = new TextEncoder();

function byteLength(text: string): number {
  return encoder.encode(text).length;
}
