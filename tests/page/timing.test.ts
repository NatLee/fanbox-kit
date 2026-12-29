import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileView, ReadyFiles } from '../../src/shared/jobs.ts';
import {
  estimateLive, estimateScan, estimateTransfer, REFERENCE_RATE, sampleProgress,
} from '../../src/page/ui/timing.ts';

test('scan times follow request pacing once all lists have been read', () => {
  const progress = { read: 6, found: 10, lists: 0 };
  const job = { progress, collect: 'collecting', queued: false } as const;
  assert.equal(estimateScan(job), 15_000);
  assert.equal(estimateScan(job, 0), 5_000);
  assert.equal(estimateScan({ ...job, progress: { ...progress, lists: 2 } }), 0);
  assert.equal(estimateScan({ ...job, queued: true }), 0);
  assert.equal(estimateScan({ ...job, collect: 'paused' }), 0);
  assert.equal(estimateScan({ ...job, progress: { ...progress, read: 10 } }), 0);
});

test('time to save respects the slower of transfer and pacing, excluding local documents', () => {
  const files: ReadyFiles = {
    groups: { archive: 1, cover: 1, image: 3, text: 20 }, bytes: 10 * REFERENCE_RATE, known: 1,
  };
  assert.equal(estimateTransfer(files, 0), 10_000);
  assert.equal(estimateTransfer(files, 4 * REFERENCE_RATE), 5_000);
  assert.equal(estimateTransfer(files, REFERENCE_RATE, 5), 25_000);
  const unknown = { ...files, bytes: 0, known: 0 };
  assert.equal(estimateTransfer(unknown, 0), 5_000);
  assert.equal(estimateTransfer({ ...unknown, groups: { text: 200 } }, 0), 0);
  assert.equal(estimateTransfer({ ...unknown, groups: { video: 1 } }, 0), 0);
});

test('cadence ignores fast refreshes and resets after interruption or adding work', () => {
  const first = sampleProgress(null, 10, 0);
  assert.deepEqual(sampleProgress(first, 9, 400), first);
  const second = sampleProgress(first, 8, 3_000);
  assert.equal(second.cadence, 1500);
  assert.equal(sampleProgress(second, 7, 4_000).cadence, 1275);
  assert.equal(sampleProgress(second, 9, 8_000).cadence, undefined);
  assert.equal(sampleProgress(second, 7, 130_000).cadence, undefined);
  assert.equal(sampleProgress(second, 7, 1_000).cadence, undefined);
});

test('live estimates count only outstanding bytes and use the observed file cadence', () => {
  const image: FileView = {
    id: 1, name: 'image.png', postId: null, kind: 'image', state: 'moving',
    received: REFERENCE_RATE, total: 5 * REFERENCE_RATE, retryAt: 0, trouble: null,
  };
  const archive = { ...image, kind: 'archive' } as const;
  const files: FileView[] = [image, archive, { ...image, state: 'done' }];
  const sample = { pending: 2, at: 5000 };
  assert.equal(estimateLive({ files }, sample, 0), 4000);
  assert.equal(estimateLive({ files }, { ...sample, cadence: 3500 }, 0), 7000);
  const local = Array.from({ length: 100 }, () => archive);
  assert.equal(estimateLive({ files: local }, { ...sample, pending: 330 }, 0), 0);
  assert.equal(estimateLive({ files: [image] }, { ...sample, pending: 101 }, 0), 125_000);
});
