import {
  avoidReserved,
  cleanText,
  exceeds,
  shorten,
  trimName,
  type NameLimit,
} from './clean.ts';
import { formatDate, type Template, type Token, type Variable } from './template.ts';

/** What a template can talk about. */
export interface Facts {
  creator: { name: string; id: string; number: string };
  post: { title: string; id: string; fee: number; date: Date; tags: string[] };
  grabbedAt: Date;
  file: { index: number; name: string; extension: string };
}

/** flat: for browsers that cannot create folders, everything becomes the file name. */
export type Layout = 'folders' | 'flat';

/** Below the usual 255 bytes, which leaves room for numbers added later. */
const NAME_LIMIT: NameLimit = { characters: 200, bytes: 200 };
/** Windows allows 260 for the whole path, including the download folder. */
const PATH_LIMIT = 180;
const FLAT_JOINT = ' - ';
const DEFAULT_DATE = 'YYYY-MM-DD';
const DEFAULT_TAG_JOINT = ',';

/** Texts of any length. Everything else identifies the file and is never cut. */
const FLEXIBLE = new Set<Variable>(['creator.name', 'post.title', 'post.tags', 'file.name']);

interface Piece {
  text: string;
  kind: 'literal' | 'value';
  flexible: boolean;
}

/** Folder names followed by the file name. */
export function renderPath(template: Template, facts: Facts, layout: Layout): string[] {
  const parts = template.parts.map((tokens) => [...tokens]);
  dropWrittenExtension(parts.at(-1)!);

  let rendered = parts.map((tokens) => withoutGaps(tokens.map((token) => toPiece(token, facts))));
  const last = rendered.length - 1;
  const isEmpty = (pieces: Piece[]) => trimName(joined(pieces)) === '';
  if (isEmpty(rendered[last]!)) {
    const text = `${facts.post.id}_${facts.file.index}`;
    rendered[last] = [{ text, kind: 'value', flexible: false }];
  }
  rendered = rendered.filter((pieces) => !isEmpty(pieces));
  if (layout === 'flat') rendered = [flatten(rendered)];

  const suffix = facts.file.extension === '' ? '' : `.${facts.file.extension}`;
  fit(rendered, suffix);
  return finish(rendered, suffix);
}

/** Joins folders and name for a browser without folders, keeping the name whole. */
export function flatName(path: string[]): string {
  const name = path.at(-1) ?? '';
  if (path.length < 2) return name;
  const joint = FLAT_JOINT + name;
  const room = {
    characters: Math.max(PATH_LIMIT - joint.length, 0),
    bytes: Math.max(NAME_LIMIT.bytes - new TextEncoder().encode(joint).length, 0),
  };
  const folders = trimName(shorten(path.slice(0, -1).join(FLAT_JOINT), room));
  return folders === '' ? name : folders + joint;
}

/** The name of an archive, without its extension. */
export function archiveName(label: string, date: string): string {
  const name = trimName(shorten(cleanText(label), { characters: 80, bytes: 160 }));
  return avoidReserved(name === '' ? date : `${name} ${date}`);
}

/** Adds a number when another file already has this path. */
export function makeUnique(path: string[], extension: string, taken: Set<string>): string[] {
  const suffix = extension === '' ? '' : `.${extension}`;
  const name = path.at(-1)!;
  const stem = name.slice(0, name.length - suffix.length);
  let unique = path;
  for (let number = 2; taken.has(comparable(unique)); number++) {
    unique = [...path.slice(0, -1), `${stem} (${number})${suffix}`];
  }
  taken.add(comparable(unique));
  return unique;
}

/** The form in which paths are remembered for `makeUnique`. */
export function takenPaths(paths: string[][]): Set<string> {
  return new Set(paths.map(comparable));
}

/** Windows and macOS do not distinguish upper and lower case. */
function comparable(path: string[]): string {
  return path.join('/').normalize('NFC').toLowerCase();
}

/** The extension is always added, so one written at the end is left out. */
function dropWrittenExtension(tokens: Token[]): void {
  const last = tokens.at(-1);
  const before = tokens.at(-2);
  if (!last || !('variable' in last) || last.variable !== 'file.ext') return;
  if (!before || !('literal' in before) || !before.literal.endsWith('.')) return;
  tokens.splice(-2, 2, { literal: before.literal.slice(0, -1) });
}

function toPiece(token: Token, facts: Facts): Piece {
  if ('literal' in token) {
    return { text: cleanText(token.literal), kind: 'literal', flexible: false };
  }
  const text = cleanText(valueOf(token.variable, token.format, facts)).trim();
  return { text, kind: 'value', flexible: FLEXIBLE.has(token.variable) };
}

function valueOf(variable: Variable, format: string | null, facts: Facts): string {
  const { creator, post, file } = facts;
  switch (variable) {
    case 'creator.name':
      return creator.name;
    case 'creator.id':
      return creator.id;
    case 'creator.number':
      return creator.number;
    case 'post.title':
      return post.title;
    case 'post.id':
      return post.id;
    case 'post.fee':
      return String(post.fee);
    case 'post.date':
      return formatDate(post.date, format ?? DEFAULT_DATE);
    case 'post.tags':
      return post.tags.join(format ?? DEFAULT_TAG_JOINT);
    case 'grab.date':
      return formatDate(facts.grabbedAt, format ?? DEFAULT_DATE);
    case 'file.index':
      return String(file.index).padStart(format?.length ?? 0, '0');
    case 'file.name':
      return file.name;
    case 'file.ext':
      return file.extension;
  }
}

const OPENING = '([{（［｛「『【《〈';
const CLOSING = ')]}）］｝」』】》〉';
const SEPARATOR = String.raw`[\s\-_.,+~&#@=;!–—、。，．・·･｜／～]`;
const SEPARATORS_AT_END = new RegExp(`${SEPARATOR}+$`);
const SEPARATORS_AT_START = new RegExp(`^${SEPARATOR}+`);

/**
 * Removes what only made sense around a value that is empty: the brackets that
 * enclose it and the separators on one side of it.
 */
function withoutGaps(pieces: Piece[]): Piece[] {
  const kept = [...pieces];
  for (;;) {
    const gap = kept.findIndex((piece) => piece.kind === 'value' && piece.text === '');
    if (gap < 0) return kept;

    const from = kept[gap - 1]?.kind === 'literal' ? gap - 1 : gap;
    const until = kept[gap + 1]?.kind === 'literal' ? gap + 2 : gap + 1;
    let left = joined(kept.slice(from, gap));
    let right = joined(kept.slice(gap, until));
    while (left !== '' && right !== '') {
      const bracket = OPENING.indexOf(left.at(-1)!);
      if (bracket < 0 || right[0] !== CLOSING[bracket]) break;
      left = left.slice(0, -1);
      right = right.slice(1);
    }

    left = left.replace(SEPARATORS_AT_END, '');
    const rest = right.replace(SEPARATORS_AT_START, '');
    const nothingBefore = joined(kept.slice(0, from)) + left === '';
    const nothingAfter = rest + joined(kept.slice(until)) === '';
    // With a value on only one side, there is nothing left to separate.
    if (nothingBefore || nothingAfter) right = rest;

    const text = left + right;
    const literal: Piece = { text, kind: 'literal', flexible: false };
    kept.splice(from, until - from, ...(text === '' ? [] : [literal]));
  }
}

function flatten(parts: Piece[][]): Piece[] {
  const joint: Piece = { text: FLAT_JOINT, kind: 'literal', flexible: false };
  return parts.flatMap((pieces, index) => (index === 0 ? pieces : [joint, ...pieces]));
}

/** Shortens the longest flexible value, one character at a time, until all fits. */
function fit(parts: Piece[][], suffix: string): void {
  for (const piece of parts.flat()) {
    if (piece.flexible) piece.text = shorten(piece.text, NAME_LIMIT);
  }
  for (;;) {
    const names = finish(parts, suffix);
    const tooLong = names.findIndex((name) => exceeds(name, NAME_LIMIT));
    if (tooLong < 0 && names.join('/').length <= PATH_LIMIT) return;

    const candidates = (tooLong < 0 ? parts.flat() : parts[tooLong]!).filter(
      (piece) => piece.flexible && [...piece.text].length > 1,
    );
    const longest = candidates.reduce<Piece | null>(
      (best, piece) => (best && best.text.length >= piece.text.length ? best : piece),
      null,
    );
    if (!longest) {
      cutHard(parts, suffix);
      return;
    }
    longest.text = [...longest.text].slice(0, -1).join('').trimEnd();
  }
}

/** Only for templates whose fixed text is too long by itself. */
function cutHard(parts: Piece[][], suffix: string): void {
  const share = Math.floor((PATH_LIMIT - suffix.length) / parts.length) - 1;
  for (const pieces of parts) {
    const limit = { characters: share, bytes: NAME_LIMIT.bytes - suffix.length - 1 };
    const text = shorten(trimName(joined(pieces)), limit);
    pieces.splice(0, pieces.length, { text, kind: 'value', flexible: false });
  }
}

/** Keeps the number of names, so that they still correspond to the parts. */
function finish(parts: Piece[][], suffix: string): string[] {
  return parts.map((pieces, index) => {
    const name = trimName(joined(pieces)) || '_';
    return avoidReserved(index === parts.length - 1 ? name + suffix : name);
  });
}

function joined(pieces: Piece[]): string {
  return pieces.map((piece) => piece.text).join('');
}
