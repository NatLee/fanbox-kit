import { count, fields, list, text } from '../core/fanbox/values.ts';
import { DEFAULT_NAMING } from '../core/naming/default-path.ts';
import type { Layout } from '../core/naming/render.ts';
import { parseTemplate, type Template } from '../core/naming/template.ts';
import { LIMITS, USUAL } from '../core/pacing/limits.ts';
import type { Contents, PlanOptions } from '../core/plan/files.ts';
import { FILE_TYPES } from '../core/select/file-type.ts';
import { NO_FILTER, startOfDay, type Filter, type TextCondition } from '../core/select/filter.ts';
import type { Platform } from './browser.ts';

export interface Settings {
  version: 1;
  contents: Contents;
  filter: Filter;
  naming: { images: string; others: string };
  /** Start saving as soon as a post was read. */
  autoStart: boolean;
  saving: {
    skipSaved: boolean;
    /** What happens when a file of that name exists already. */
    conflict: 'rename' | 'overwrite' | 'ask';
    dailyLimit: { on: boolean; gibibytes: number };
    /** Null preserves the platform choice in existing split-mode settings. */
    zip: boolean | null;
    /** Keep this batch together, switching to ZIP64 if necessary. */
    singleZip: boolean;
    zipGibibytes: number;
  };
  /** Waits between requests, in seconds. */
  protection: { apiSeconds: number; downloadSeconds: number };
  appearance: {
    language: 'auto' | 'en' | 'zh-TW';
    theme: 'auto' | 'light' | 'dark';
  };
  /** Tell through the system when jobs end or need the user. */
  notify: boolean;
}

export const API_SECONDS = {
  least: LIMITS.leastApiIntervalMs / 1_000,
  usual: USUAL.apiIntervalMs / 1_000,
  most: 60,
} as const;
export const DOWNLOAD_SECONDS = {
  least: LIMITS.leastDownloadIntervalMs / 1_000,
  usual: USUAL.downloadIntervalMs / 1_000,
  most: 60,
} as const;

export const USUAL_DAILY_GIB = 20;
const LEAST_DAILY_GIB = 0.1;
const MOST_DAILY_GIB = 10_000;
export const LEAST_ZIP_GIB = 0.1;
/** The common variant of the ZIP format ends at four. */
export const MOST_ZIP_GIB = 3.9;

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  contents: {
    images: 'original',
    attachments: true,
    cover: true,
    body: true,
    links: false,
    // Off, because comments take at least one more request per post.
    comments: false,
    textFormat: 'html',
  },
  filter: NO_FILTER,
  naming: DEFAULT_NAMING,
  autoStart: true,
  saving: {
    skipSaved: false,
    conflict: 'rename',
    dailyLimit: { on: true, gibibytes: USUAL_DAILY_GIB },
    zip: true,
    singleZip: true,
    zipGibibytes: 1,
  },
  protection: { apiSeconds: API_SECONDS.usual, downloadSeconds: DOWNLOAD_SECONDS.usual },
  appearance: { language: 'auto', theme: 'auto' },
  notify: false,
};

/** On Android an archive is the only way to keep folders. */
export function usesZip({ saving }: Settings, platform: Platform): boolean {
  return saving.zip ?? platform === 'firefox-android';
}

/** What the queue has to know about the settings. */
export interface SavingRules {
  skipSaved: boolean;
  /** In bytes; null without a limit. */
  dailyLimit: number | null;
  downloadIntervalMs: number;
}

export function savingRules({ saving, protection }: Settings): SavingRules {
  const { on, gibibytes } = saving.dailyLimit;
  return {
    skipSaved: saving.skipSaved,
    dailyLimit: on ? gibibytes * 1024 ** 3 : null,
    downloadIntervalMs: protection.downloadSeconds * 1_000,
  };
}

/** Which settings protect the account less than recommended. */
export function loosened({ saving, protection }: Settings) {
  const { on, gibibytes } = saving.dailyLimit;
  return {
    api: protection.apiSeconds < API_SECONDS.usual,
    download: protection.downloadSeconds < DOWNLOAD_SECONDS.usual,
    daily: !on || gibibytes > USUAL_DAILY_GIB,
  };
}

export function isLoosened(settings: Settings): boolean {
  return Object.values(loosened(settings)).includes(true);
}

const MOST_TEXTS = 100;
const LONGEST_TEXT = 200;

/**
 * Turns anything that was stored into valid settings. A value that makes no
 * sense is replaced by its default without giving up the others.
 */
export function readSettings(stored: unknown): Settings {
  const all = fields(stored) ?? {};
  const usual = DEFAULT_SETTINGS;
  const contents = fields(all['contents']);
  const naming = fields(all['naming']);
  const filter = fields(all['filter']);
  const fileType = fields(filter?.['fileType']);
  const fee = fields(filter?.['fee']);
  const published = fields(filter?.['published']);
  const postId = fields(filter?.['postId']);
  const images = contents?.['images'];
  const saving = fields(all['saving']);
  const conflict = saving?.['conflict'];
  const zip = saving?.['zip'];
  const zipGibibytes = count(saving?.['zipGibibytes']);
  // Older settings stored a size limit before the separate ZIP mode existed.
  const splitBySize =
    zipGibibytes !== null && zipGibibytes >= LEAST_ZIP_GIB && zipGibibytes <= MOST_ZIP_GIB;
  const singleZip = flag(saving?.['singleZip'], splitBySize ? false : usual.saving.singleZip);
  const dailyLimit = fields(saving?.['dailyLimit']);
  const gibibytes = count(dailyLimit?.['gibibytes']);
  const protection = fields(all['protection']);
  const appearance = fields(all['appearance']);
  const language = appearance?.['language'];
  const theme = appearance?.['theme'];

  return {
    version: 1,
    contents: {
      images:
        images === 'original' || images === 'reduced' || images === 'none'
          ? images
          : usual.contents.images,
      attachments: flag(contents?.['attachments'], usual.contents.attachments),
      cover: flag(contents?.['cover'], usual.contents.cover),
      body: flag(contents?.['body'], usual.contents.body),
      links: flag(contents?.['links'], usual.contents.links),
      comments: flag(contents?.['comments'], usual.contents.comments),
      textFormat: contents?.['textFormat'] === 'text' ? 'text' : 'html',
    },
    naming: {
      images: template(naming?.['images'], usual.naming.images),
      others: template(naming?.['others'], usual.naming.others),
    },
    filter: {
      fileType: {
        on: flag(fileType?.['on'], false),
        allowed: Array.isArray(fileType?.['allowed'])
          ? FILE_TYPES.filter((type) => list(fileType['allowed']).includes(type))
          : usual.filter.fileType.allowed,
      },
      fee: {
        on: flag(fee?.['on'], false),
        free: flag(fee?.['free'], true),
        paid: flag(fee?.['paid'], true),
        min: count(fee?.['min']),
        max: count(fee?.['max']),
      },
      published: {
        on: flag(published?.['on'], false),
        from: day(published?.['from']),
        until: day(published?.['until']),
      },
      postId: {
        on: flag(postId?.['on'], false),
        from: digits(postId?.['from']),
        until: digits(postId?.['until']),
      },
      title: textCondition(filter?.['title']),
      attachmentName: textCondition(filter?.['attachmentName']),
    },
    autoStart: flag(all['autoStart'], usual.autoStart),
    saving: {
      skipSaved: flag(saving?.['skipSaved'], usual.saving.skipSaved),
      conflict:
        conflict === 'rename' || conflict === 'overwrite' || conflict === 'ask'
          ? conflict
          : usual.saving.conflict,
      dailyLimit: {
        // Only an explicit no switches the protection off.
        on: dailyLimit?.['on'] !== false,
        gibibytes:
          gibibytes === null || gibibytes === 0
            ? USUAL_DAILY_GIB
            : Math.min(Math.max(gibibytes, LEAST_DAILY_GIB), MOST_DAILY_GIB),
      },
      zip: typeof zip === 'boolean' || (zip === null && !singleZip) ? zip : usual.saving.zip,
      singleZip,
      zipGibibytes: Math.min(
        Math.max(zipGibibytes ?? usual.saving.zipGibibytes, LEAST_ZIP_GIB),
        MOST_ZIP_GIB,
      ),
    },
    protection: {
      apiSeconds: seconds(protection?.['apiSeconds'], API_SECONDS),
      downloadSeconds: seconds(protection?.['downloadSeconds'], DOWNLOAD_SECONDS),
    },
    appearance: {
      language: language === 'en' || language === 'zh-TW' ? language : 'auto',
      theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
    },
    notify: flag(all['notify'], usual.notify),
  };
}

/** A value below the floor is no wish we can follow, so the usual one is used. */
function seconds(value: unknown, range: { least: number; usual: number; most: number }): number {
  const wanted = count(value);
  if (wanted === null || wanted < range.least) return range.usual;
  return Math.min(wanted, range.most);
}

export function layoutFor(settings: Settings, platform: Platform): Layout {
  return platform === 'firefox-android' && !usesZip(settings, platform) ? 'flat' : 'folders';
}

export function parseNaming(naming: Settings['naming']): PlanOptions['naming'] {
  return {
    images: parsed(naming.images, DEFAULT_NAMING.images),
    others: parsed(naming.others, DEFAULT_NAMING.others),
  };
}

function parsed(source: string, fallback: string): Template {
  for (const candidate of [source, fallback]) {
    const result = parseTemplate(candidate);
    if (result.ok) return result.template;
  }
  throw new Error('the default template is invalid');
}

function template(value: unknown, fallback: string): string {
  return typeof value === 'string' && parseTemplate(value).ok ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function day(value: unknown): string {
  return typeof value === 'string' && startOfDay(value, 0) !== null ? value : '';
}

function digits(value: unknown): string {
  return /^\d{1,20}$/.test(text(value)) ? text(value) : '';
}

function textCondition(value: unknown): TextCondition {
  const condition = fields(value);
  const texts = (part: unknown) =>
    list(part)
      .map((item) => text(item).slice(0, LONGEST_TEXT))
      .filter((item) => item.trim() !== '')
      .slice(0, MOST_TEXTS);
  return {
    on: flag(condition?.['on'], false),
    include: texts(condition?.['include']),
    exclude: texts(condition?.['exclude']),
  };
}
