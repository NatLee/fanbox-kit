import type { Catalog } from './index.ts';

export const zhTw: Catalog = {
  'place.post': '這篇投稿',
  'place.creator': '{creator} 的投稿',
  'place.tag': '標籤「{tag}」',
  'place.home': '你的動態',
  'place.supporting': '贊助中的創作者',
  'place.following': '追蹤中的創作者',
  'place.elsewhere': '這裡沒有可儲存的內容',

  'scope.post': '投稿 {post}',
  'scope.creator': '{creator} 的全部投稿',
  'scope.tag': '{creator} 標有「{tag}」的投稿',
  'scope.supporting': '所有贊助中創作者的投稿',
  'scope.following': '所有追蹤中創作者的投稿',

  'panel.title': 'FanboxKit',
  'panel.open': '開啟 FanboxKit',
  'panel.close': '關閉',
  'panel.here': '這一頁',
  'panel.nothingHere': '前往投稿、創作者頁面或首頁，就能看到可以儲存的內容。',
  'panel.notYet': '目前的開發版本還不能儲存。',

  'status.title': '擴充套件狀態',
  'status.check': '檢查運作狀態',
  'status.checking': '檢查中…',
  'status.good': '各部分都有回應。版本 {version}，{platform}。',
  'status.workshopBad': '後台有回應，但無法準備檔案。',
  'status.failed': '檢查失敗：{reason}',
  'status.stale': '擴充套件已更新，請重新整理這個頁面。',

  'workshop.title': 'FanboxKit – 存檔',
  'workshop.idle': '這個分頁負責準備要存檔的檔案。目前沒有工作，可以關閉。',
};
