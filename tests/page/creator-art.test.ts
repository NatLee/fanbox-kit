import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCreatorArt } from '../../src/page/creator-art.ts';

const cdn = 'https://pixiv.pximg.net/c/';
const cover = cdn + '1620x580_90_a2_g5/fanbox/public/images/creator/321/cover/studio.jpeg';
const icon = cdn + '160x160_90_a2_g5/fanbox/public/images/user/321/icon/star.jpeg';
const otherIcon = icon.replace('/321/', '/3210/');
const otherCover = cover.replace('/321/', '/3210/');

function image(backgroundImage: string, visible = true) {
  return { style: { backgroundImage }, checkVisibility: () => visible };
}

/** Supply the CSSOM values the browser exposes after parsing the HTML. */
function page(...nodes: ReturnType<typeof image>[]): Document {
  return Object.create(null, { querySelectorAll: { value: () => nodes } });
}

test('matches the cover to its own avatar even if other users appear first', () => {
  const doc = page(
    image(`url("${otherIcon}")`),
    image(`url( '${icon}' )`),
    image(`url(${cover})`),
    image(`url("${cover}")`),
  );
  assert.deepEqual(readCreatorArt(doc), { number: '321', cover, icon });
  assert.deepEqual(readCreatorArt(doc, '3210'), { number: '3210', icon: otherIcon });
  assert.equal(readCreatorArt(doc, '32'), null);
});

test('requires an unambiguous cover or a known creator number', () => {
  const doc = page(image(`url("${cover}")`), image(`url("${otherCover}")`), image(`url("${otherIcon}")`));
  assert.equal(readCreatorArt(doc), null);
  assert.deepEqual(readCreatorArt(doc, '321'), { number: '321', cover });
  assert.deepEqual(readCreatorArt(doc, '3210'), { number: '3210', cover: otherCover, icon: otherIcon });
  assert.equal(readCreatorArt(page(image(`url("${icon}")`))), null);
});

test('a later call discovers lazy artwork and ignores hidden or removed backgrounds', () => {
  const photo = image('none');
  const banner = image('');
  const doc = page(photo, banner, image(`url("${otherCover}")`, false));
  assert.equal(readCreatorArt(doc), null);
  banner.style.backgroundImage = `url("${cover}")`;
  assert.deepEqual(readCreatorArt(doc), { number: '321', cover });
  photo.style.backgroundImage = `url("${icon}")`;
  assert.deepEqual(readCreatorArt(doc), { number: '321', cover, icon });
  banner.style.backgroundImage = 'none';
  assert.equal(readCreatorArt(doc), null);
  assert.deepEqual(readCreatorArt(doc, '321'), { number: '321', icon });
});

test('only accepts an observed creator cover or user icon path as the sole background', () => {
  const invalid = [
    cover.replace('https:', 'http:'),
    cover.replace('.net/', '.net.invalid/'),
    cover.replace('.net/', '.net@example.com/'),
    cover.replace('/creator/', '/post/'),
    cover.replace('/creator/', '/user/'),
    icon.replace('/user/', '/creator/'),
    icon.replace('/public/', '/private/'),
    icon.replace('/icon/', '/icon/../'),
    icon.replace('star.jpeg', 'star.svg'),
    cover + '?query=value',
  ];
  for (const url of invalid) {
    assert.equal(readCreatorArt(page(image(`url("${url}")`)), '321'), null);
  }
  const multiple = image(`url("${cover}"), url("${otherCover}")`);
  assert.equal(readCreatorArt(page(multiple)), null);
});
