import { en } from './en.ts';
import { zhTw } from './zh-tw.ts';

export type Phrase = keyof typeof en;
export type Catalog = Record<Phrase, string>;
export type Language = 'en' | 'zh-TW';
export type Translate = (phrase: Phrase, values?: Record<string, string>) => string;

export const catalogs: Record<Language, Catalog> = { en, 'zh-TW': zhTw };

/** Any Chinese variant gets Traditional Chinese, which is closer than English. */
export function pickLanguage(browserLanguage: string): Language {
  return /^zh\b/i.test(browserLanguage) ? 'zh-TW' : 'en';
}

export function translator(language: Language): Translate {
  const catalog = catalogs[language];
  return (phrase, values = {}) =>
    catalog[phrase].replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}
