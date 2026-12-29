import type { Template, Token, Variable } from '../../core/naming/template.ts';

export type Target =
  | { part: number; index: number }
  | { part: number; index: 'append' | 'folder' };

export function usualToken(variable: Variable): Token {
  const format = variable === 'post.date' || variable === 'grab.date'
    ? 'YYYY-MM-DD' : variable === 'file.index' ? '000' : null;
  return { variable, format };
}

/** Preserve a deliberately empty tag separator, as well as literal whitespace. */
export function sourceOf(token: Token): string {
  if ('literal' in token) return token.literal;
  const suffix = token.format === null ? '' : ':' + token.format;
  return `<${token.variable}${suffix}>`;
}

function serialize(parts: Template['parts']): string {
  return parts.map((tokens) => tokens.map(sourceOf).join('')).join('/');
}

function blank(token: Token): boolean {
  return 'literal' in token && !token.literal.trim();
}

/** Work on a copy. The caller checks every result with the regular template parser. */
export function editPart({ parts }: Template, { part, index }: Target, item: Token | null): string {
  const next = parts.map((row) => [...row]);
  const tokens = next[part]!;
  if (index === 'folder') {
    if (item) next.splice(part, 0, [item]);
  } else if (index === 'append') {
    if (item) {
      if ('variable' in item && 'variable' in tokens.at(-1)!) tokens.push({ literal: ' ' });
      tokens.push(item);
    }
  } else if (item) {
    tokens[index] = item;
  } else {
    tokens.splice(index, 1);
    const before = tokens[index - 1];
    const after = tokens[index];
    if (index === 0 && tokens[0] && blank(tokens[0])) tokens.shift();
    else if (index === tokens.length && tokens.length && blank(tokens.at(-1)!)) tokens.pop();
    else if (before && after && blank(before) && blank(after)) tokens.splice(index, 1);
    if (!tokens.length && part < next.length - 1) next.splice(part, 1);
  }
  return serialize(next);
}

/** Move labels past a separating space in one step. */
export function movePart({ parts }: Template, part: number, index: number, by: -1 | 1): string | null {
  const tokens = [...parts[part]!];
  let other = index + by;
  const neighbor = tokens[other];
  if (neighbor && blank(neighbor) && tokens[other + by]) other += by;
  const destination = tokens[other];
  if (!destination) return null;
  [tokens[index], tokens[other]] = [destination, tokens[index]!];
  return serialize(parts.with(part, tokens));
}
