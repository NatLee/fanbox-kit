import { en } from './en.ts';
import { zhTw } from './zh-tw.ts';

export type Phrase = keyof typeof en;
export type Catalog = Record<Phrase, string>;
export type Language = 'en' | 'zh-TW';
export type Translate = (phrase: Phrase, values?: Record<string, string>) => string;

export const catalogs: Record<Language, Catalog> = { en, 'zh-TW': zhTw };

/**
 * Follows the browser unless the user chose a language. Any Chinese variant
 * gets Traditional Chinese, which is closer than English.
 */
export function pickLanguage(
  browserLanguage: string,
  choice: 'auto' | Language = 'auto',
): Language {
  if (choice !== 'auto') return choice;
  return /^zh\b/i.test(browserLanguage) ? 'zh-TW' : 'en';
}

/** The words that saved texts and their names contain. */
export function outputWords(t: Translate) {
  return {
    body: t('output.body'),
    contents: t('output.contents'),
    previous: t('output.previous'),
    next: t('output.next'),
    closeContents: t('output.closeContents'),
    online: t('output.online'),
    playback: t('output.playback'),
    externalPlayer: t('output.externalPlayer'),
    missingFiles: t('output.missingFiles'),
    links: t('output.links'),
    comments: t('output.comments'),
    image: t('output.image'),
    file: t('output.file'),
    notSaved: t('output.notSaved'),
    missing: t('output.missing'),
    originalPost: t('output.originalPost'),
    deletedUser: t('output.deletedUser'),
    supporting: t('output.supporting'),
    following: t('output.following'),
  };
}

export function translator(language: Language): Translate {
  const catalog = catalogs[language];
  return (phrase, values = {}) =>
    catalog[phrase].replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}
