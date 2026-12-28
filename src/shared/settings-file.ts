import { fields } from '../core/fanbox/values.ts';
import { readSettings, type Settings } from './settings.ts';

const FORMAT = 'fanboxkit-settings';
/** Far more than settings can need. */
export const LARGEST_SETTINGS_FILE = 1024 ** 2;

export class UnreadableSettings extends Error {
  override name = 'UnreadableSettings';
}

export function writeSettingsFile(settings: Settings): string {
  return `${JSON.stringify({ format: FORMAT, settings }, null, 2)}\n`;
}

/**
 * Accepts only what is valid. `unusable` counts the values that were replaced
 * or not understood. Throws when the file is something else entirely.
 */
export function readSettingsFile(source: string): { settings: Settings; unusable: number } {
  let content: unknown;
  try {
    content = JSON.parse(source);
  } catch {
    throw new UnreadableSettings('not JSON');
  }
  const file = fields(content);
  if (file?.['format'] !== FORMAT) throw new UnreadableSettings('not FanboxKit settings');
  const given = fields(file['settings']);
  // The version says how the values have to be read.
  if (given?.['version'] !== 1) throw new UnreadableSettings('unknown version');
  const settings = readSettings(given);
  return { settings, unusable: countDifferences(given, settings) };
}

/** Values the file does not mention are no difference. */
function countDifferences(given: unknown, used: unknown): number {
  const after = fields(used);
  if (!after) return JSON.stringify(given) === JSON.stringify(used) ? 0 : 1;
  const before = fields(given);
  if (!before) return 1;
  return Object.entries(before).reduce(
    (total, [key, value]) =>
      total + (Object.hasOwn(after, key) ? countDifferences(value, after[key]) : 1),
    0,
  );
}
