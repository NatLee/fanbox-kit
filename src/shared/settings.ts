import { count, fields, list, text } from '../core/fanbox/values.ts';
import { DEFAULT_NAMING } from '../core/naming/default-path.ts';
import type { Layout } from '../core/naming/render.ts';
import { parseTemplate, type Template } from '../core/naming/template.ts';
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
}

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
};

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
  };
}

export function layoutFor(platform: Platform): Layout {
  return platform === 'firefox-android' ? 'flat' : 'folders';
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
