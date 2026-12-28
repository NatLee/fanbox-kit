/**
 * Templates for file names, as described in docs/architecture.md, section 6:
 * <variable> or <variable:format>, with / between folders. The angle brackets
 * cannot occur in file names, so nothing ever needs to be escaped.
 */

type FormatRule = 'none' | 'date' | 'digits' | 'separator';

export const VARIABLES = {
  'creator.name': 'none',
  'creator.id': 'none',
  'creator.number': 'none',
  'post.title': 'none',
  'post.id': 'none',
  'post.fee': 'none',
  'post.date': 'date',
  'post.tags': 'separator',
  'grab.date': 'date',
  'file.index': 'digits',
  'file.name': 'none',
  'file.ext': 'none',
} as const satisfies Record<string, FormatRule>;

export type Variable = keyof typeof VARIABLES;

export type Token = { literal: string } | { variable: Variable; format: string | null };

export interface Template {
  /** Folder names followed by the file name, without the automatic extension. */
  parts: Token[][];
}

export type ProblemKind =
  | 'unknownVariable'
  | 'badFormat'
  | 'noFormatAllowed'
  | 'unclosed'
  | 'unopened'
  | 'forbiddenCharacter'
  | 'emptyFolder'
  | 'noFileName'
  | 'tooLong';

export interface TemplateProblem {
  kind: ProblemKind;
  /** Position in the template, counted from zero. */
  at: number;
  /** The text that is wrong. */
  excerpt: string;
}

export type Parsed =
  | { ok: true; template: Template }
  | { ok: false; problems: [TemplateProblem, ...TemplateProblem[]] };

const MAX_LENGTH = 500;
const FORBIDDEN = /[\\:*?"|\u0000-\u001f\u007f]/;

export function parseTemplate(source: string): Parsed {
  const problems: TemplateProblem[] = [];
  const report = (kind: ProblemKind, at: number, excerpt: string) => {
    problems.push({ kind, at, excerpt });
  };
  if (source.length > MAX_LENGTH) report('tooLong', MAX_LENGTH, '');

  const parts: { at: number; tokens: Token[] }[] = [{ at: 0, tokens: [] }];
  const add = (token: Token) => {
    const { tokens } = parts.at(-1)!;
    const last = tokens.at(-1);
    if (last && 'literal' in last && 'literal' in token) last.literal += token.literal;
    else tokens.push(token);
  };

  let at = 0;
  while (at < source.length) {
    const character = source[at]!;
    if (character === '<') {
      const end = source.indexOf('>', at);
      const nested = source.indexOf('<', at + 1);
      if (end < 0 || (nested >= 0 && nested < end)) {
        const until = nested >= 0 ? nested : source.length;
        report('unclosed', at, source.slice(at, until));
        at = until;
        continue;
      }
      const inside = source.slice(at + 1, end);
      const variable = readVariable(inside);
      if (typeof variable === 'string') report(variable, at, `<${inside}>`);
      else add(variable);
      at = end + 1;
      continue;
    }
    if (character === '/') parts.push({ at: at + 1, tokens: [] });
    else if (character === '>') report('unopened', at, character);
    else if (FORBIDDEN.test(character)) report('forbiddenCharacter', at, character);
    else add({ literal: character });
    at++;
  }

  // Broken variables leave gaps, which would only add misleading problems.
  if (problems.length === 0) {
    parts.forEach((part, index) => {
      if (part.tokens.some((token) => 'variable' in token || /[^\s.]/.test(token.literal))) return;
      report(index === parts.length - 1 ? 'noFileName' : 'emptyFolder', part.at, '');
    });
  }

  const [first, ...others] = problems;
  if (first) return { ok: false, problems: [first, ...others] };
  return { ok: true, template: { parts: parts.map((part) => part.tokens) } };
}

function readVariable(inside: string): Token | ProblemKind {
  const colon = inside.indexOf(':');
  const name = colon < 0 ? inside : inside.slice(0, colon);
  const format = colon < 0 ? null : inside.slice(colon + 1);
  if (!Object.hasOwn(VARIABLES, name)) return 'unknownVariable';
  const variable = name as Variable;
  if (format === null) return { variable, format };

  switch (VARIABLES[variable]) {
    case 'none':
      return 'noFormatAllowed';
    case 'digits':
      return /^0{1,9}$/.test(format) ? { variable, format } : 'badFormat';
    case 'date':
      return isDateFormat(format) ? { variable, format } : 'badFormat';
    case 'separator':
      return format.includes('/') ? 'badFormat' : { variable, format };
  }
}

const DATE_PARTS = /YYYY|YY|MM|DD|hh|mm|ss/g;

/** Any letter that is not part of a unit is most likely a typing mistake. */
function isDateFormat(format: string): boolean {
  const rest = format.replace(DATE_PARTS, '');
  return rest.length < format.length && !/[A-Za-z/]/.test(rest);
}

export function formatDate(date: Date, format: string): string {
  if (Number.isNaN(date.getTime())) return '';
  const two = (value: number) => String(value).padStart(2, '0');
  const year = String(date.getFullYear()).padStart(4, '0');
  const units: Record<string, string> = {
    YYYY: year,
    YY: year.slice(-2),
    MM: two(date.getMonth() + 1),
    DD: two(date.getDate()),
    hh: two(date.getHours()),
    mm: two(date.getMinutes()),
    ss: two(date.getSeconds()),
  };
  return format.replace(DATE_PARTS, (unit) => units[unit]!);
}
