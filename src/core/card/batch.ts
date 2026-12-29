import { crc32, frameZip, type ZipEntry } from '../archive/zip.ts';

export function isCardPage(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return url.origin === 'https://www.fanbox.cc' && /^\/creators\/supporting\/?$/.test(url.pathname);
}

/** Match an entire action, never a substring of a payment or management action. */
export function cardAction(label: string): 'open' | 'close' | null {
  const name = label.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
  if (/^(?:(?:view|show|open|see)?(?:my|your)?fancard|ファンカード(?:を見る|を表示|を開く)?|(?:查看|顯示|显示|開啟|打开)?(?:贊助會員卡|會員卡|粉絲卡|粉丝卡)|팬카드(?:보기|확인)?)$/.test(name)) {
    return 'open';
  }
  if (/^(?:close(?:fancard)?|閉じる|關閉|关闭|닫기|×|✕|✖)$/.test(name)) return 'close';
  return null;
}

/** Keep the names anonymous. Only the approved final PNGs belong in the archive. */
export async function cardArchive(cards: readonly Blob[], signal: AbortSignal): Promise<Blob> {
  if (cards.length === 0) throw new RangeError('No cards selected');
  const entries: ZipEntry[] = [];
  const savedAt = Date.now();
  for (const [i, card] of cards.entries()) {
    signal.throwIfAborted();
    const path = ['FanCard-' + String(i + 1).padStart(3, '0') + '.png'];
    const crc = crc32(new Uint8Array(await card.arrayBuffer()));
    entries.push({ path, crc, size: card.size, savedAt });
  }
  signal.throwIfAborted();
  const { headers, end } = frameZip(entries);
  const parts = headers.flatMap<BlobPart>((header, i) => [header, cards[i]!]);
  return new Blob([...parts, end], { type: 'application/zip' });
}
