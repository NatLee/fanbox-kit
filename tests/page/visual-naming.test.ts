import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_NAMING } from '../../src/core/naming/default-path.ts';
import { parseTemplate } from '../../src/core/naming/template.ts';
import { translator } from '../../src/locales/index.ts';
import { editPart, movePart, sourceOf, usualToken } from '../../src/page/ui/name-parts.ts';
import { openPanel, redrawn } from '../support/panel.ts';

const en = translator('en');

function parsed(source: string) {
  const result = parseTemplate(source);
  assert.ok(result.ok);
  return result.template;
}

test('custom date formats, empty tag separators and spaces round trip through the editor', () => {
  const source = '語音 <post.tags:>/<grab.date:YY.MM.DD hh.mm>  <post.id>/[<file.index:00000>] <file.name>';
  const template = parsed(source);
  assert.equal(template.parts.map((row) => row.map(sourceOf).join('')).join('/'), source);
  assert.equal(editPart(template, { part: 2, index: 'folder' }, { literal: 'New' }),
    source.replace('/[', '/New/['));
  assert.equal(sourceOf(usualToken('post.date')), '<post.date:YYYY-MM-DD>');
});

test('moving and deleting labels preserves separators and never mutates the original', () => {
  const source = '<creator.id>/<file.index:000> <file.name> <post.id>';
  const template = parsed(source);
  assert.equal(movePart(template, 1, 2, -1), '<creator.id>/<file.name> <file.index:000> <post.id>');
  assert.equal(movePart(template, 1, 0, -1), null);
  assert.equal(editPart(template, { part: 1, index: 2 }, null), '<creator.id>/<file.index:000> <post.id>');
  assert.equal(editPart(template, { part: 1, index: 0 }, null), '<creator.id>/<file.name> <post.id>');
  assert.equal(editPart(template, { part: 0, index: 0 }, null), source.split('/')[1]);
  assert.equal(editPart(template, { part: 1, index: 'append' }, usualToken('post.title')), source + ' <post.title>');
  const name = parsed('<file.name>');
  assert.equal(parseTemplate(editPart(name, { part: 0, index: 0 }, null)).ok, false);
});

test('editing just the image counter applies to the preview and the matching source field', async () => {
  const { props, root, button } = openPanel({ tab: 'settings' });
  const original = props.settings!.naming;
  const editor = () => root.all((node) => node.get('class') === 'name-editor');
  button(en('naming.index')).fire('click');
  await redrawn();
  editor()[0]!.all((node) => node.localName === 'input')[0]!.enter('9');
  await redrawn();
  assert.notEqual(button(en('naming.apply')).get('disabled'), null);
  assert.deepEqual(props.settings!.naming, original);
  button(en('question.cancel')).fire('click');
  await redrawn();
  assert.equal(editor().length, 0);

  const [imageCard] = root.all((node) => node.get('data-kind') === 'images');
  const [index] = imageCard!.all((node) => node.get('aria-label') === en('naming.index'));
  index!.fire('click');
  await redrawn();
  button('0001').fire('click');
  await redrawn();
  assert.deepEqual(props.settings!.naming, original);
  button(en('naming.apply')).fire('click');
  await redrawn();
  assert.equal(props.settings!.naming.images, DEFAULT_NAMING.images.replace(':000>', ':0000>'));
  assert.equal(props.settings!.naming.others, original.others);
  assert.ok(imageCard!.textContent.includes('0000.jpeg'));
  assert.equal(root.ownerDocument.activeElement, index);
  button(en('naming.reset')).fire('click');
  await redrawn();
  assert.deepEqual(props.settings!.naming, original);
});
