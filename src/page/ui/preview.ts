import type { Asset, Post } from '../../core/fanbox/post.ts';
import { planFiles } from '../../core/plan/files.ts';
import { NO_FILTER } from '../../core/select/filter.ts';
import { outputWords, type Translate } from '../../locales/index.ts';
import type { Platform } from '../../shared/browser.ts';
import { layoutFor, parseNaming, type Settings } from '../../shared/settings.ts';

export interface Preview {
  /** Paths as they will appear below the download folder. */
  paths: string[];
  /** One actual output name from each rule, independent of the filename extension. */
  examples: Record<keyof Settings['naming'], string | undefined>;
  /** Some files would have had the same name. */
  clash: boolean;
}

/** Plans the files exactly as the worker does when saving begins. */
export function previewNames(
  post: Post,
  settings: Settings,
  platform: Platform,
  now: number,
  t: Translate,
): Preview {
  const files = planFiles(
    post,
    {
      contents: settings.contents,
      filter: settings.filter,
      naming: parseNaming(settings.naming),
      layout: layoutFor(settings, platform),
      words: outputWords(t),
      grabbedAt: now,
    },
    new Set(),
  );
  return {
    paths: files.map((file) => file.path.join('/')),
    examples: {
      images: files.find(({ kind }) => kind === 'image' || kind === 'cover')?.path.at(-1),
      others: files.find(({ kind }) => kind !== 'image' && kind !== 'cover')?.path.at(-1),
    },
    clash: files.some((file) => file.renamed),
  };
}

/** The example ignores the filter, which would only hide names from it. */
export function previewSample(
  settings: Settings,
  platform: Platform,
  now: number,
  t: Translate,
): Preview {
  return previewNames(samplePost(t, now), { ...settings, filter: NO_FILTER }, platform, now, t);
}

function samplePost(t: Translate, now: number): Post {
  const asset = (id: string, kind: Asset['kind'], name: string, extension: string): Asset => {
    const url = `https://downloads.fanbox.cc/sample/${id}.${extension}`;
    return { id, kind, url, reducedUrl: null, name, extension, size: null };
  };
  const cover = 'https://pixiv.pximg.net/sample/cover.jpeg';
  return {
    id: '1234567',
    title: t('sample.title'),
    creator: { id: 'sample-creator', name: t('sample.creator'), number: '7654321' },
    fee: 500,
    publishedAt: new Date(now).toISOString(),
    tags: [t('sample.tagOne'), t('sample.tagTwo')],
    accessible: true,
    cover: { original: cover, reduced: cover },
    blocks: [
      { kind: 'paragraph', runs: [{ text: t('sample.text') }] },
      { kind: 'link', url: 'https://example.com/', label: '' },
    ],
    commentCount: 1,
    comments: [
      { id: '1', parentId: '', author: '', createdAt: '', text: t('sample.text') },
    ],
    assets: [
      asset('aB3dE5', 'image', 'aB3dE5', 'png'),
      asset('fG7hI9', 'image', 'fG7hI9', 'png'),
      asset('jK1lM2', 'file', t('sample.file'), 'zip'),
    ],
  };
}
