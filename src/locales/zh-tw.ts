import type { Catalog } from './index.ts';

export const zhTw: Catalog = {
  'place.post': '儲存這篇投稿',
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

  'summary.collecting': '正在讀取投稿…',
  'summary.saving': '儲存中 {settled} / {total}',
  'summary.paused': '暫停中，{time} 後繼續',
  'summary.attention': '有項目需要你留意',

  'panel.title': 'FanboxKit',
  'panel.open': '開啟 FanboxKit',
  'panel.close': '關閉',
  'panel.here': '這一頁',
  'panel.jobs': '工作',
  'panel.nothingHere': '前往投稿、創作者頁面或首頁，就能看到可以儲存的內容。',
  'panel.notYet': '這個版本還不能一次儲存多篇投稿。',

  'post.save': '儲存圖片、附件與封面',

  'job.collecting': '正在從 Fanbox 讀取投稿，請保持這個分頁開啟。',
  'job.interrupted': '讀取這篇投稿的分頁已經關閉。再儲存一次即可重新開始。',
  'job.stopped': '已停止。',
  'job.paused': 'Fanbox 沒有正常回應。為了保護你的帳號，{time} 後才會再試。',
  'job.privateWindow':
    '這項工作從無痕視窗開始，需要登入的檔案可能會失敗。若失敗，請改用一般視窗。',
  'job.alreadyRunning': '這篇投稿已經在儲存中。',
  'job.stop': '停止',
  'job.retry': '重試失敗的檔案',
  'job.dismiss': '從清單移除',

  'note.locked': '你沒有這篇投稿的觀看權限（{fee} 日圓起的方案），只會儲存公開的封面（如果有）。',
  'note.empty': '這篇投稿沒有圖片或附件。',
  'note.gone': 'Fanbox 表示這篇投稿不存在。',
  'note.login': 'Fanbox 要求登入。請登入後再儲存一次。',
  'note.unreadable': '這個版本無法解讀這篇投稿的格式，已略過。',
  'note.gaveUp': '試了 5 次 Fanbox 都沒有正常回應，已略過這篇投稿。',

  'file.waiting': '等待中',
  'file.retrying': '{time} 後再試。',
  'file.done': '已儲存',
  'file.handed': '已交給瀏覽器',
  'file.canceled': '已停止',

  'trouble.network': '連線失敗。',
  'trouble.server': '伺服器回報錯誤。',
  'trouble.forbidden': '伺服器拒絕存取，可能是登入已失效，或請求過於頻繁。',
  'trouble.login': '伺服器要求登入。',
  'trouble.missing': '伺服器上沒有這個檔案。',
  'trouble.disk': '無法寫入檔案。',
  'trouble.refused': '瀏覽器拒絕儲存這個檔案。',
  'trouble.lost': '儲存過程中斷太多次。',

  'android.limits':
    'Firefox for Android 無法建立資料夾，因此資料夾名稱會併入檔名。檔案由另一個分頁儲存，過程中必須保持開啟，瀏覽器也可能逐一詢問是否下載。',
  'android.unconfirmed':
    'Firefox for Android 不會告訴擴充套件檔案是否真的存好，請自行到下載項目確認。',
  'android.openTab': '開啟存檔分頁',

  'status.title': '擴充套件狀態',
  'status.check': '檢查運作狀態',
  'status.checking': '檢查中…',
  'status.good': '各部分都有回應。版本 {version}，{platform}。',
  'status.workshopBad': '後台有回應，但無法準備檔案。',
  'status.failed': '檢查失敗：{reason}',
  'status.stale': '擴充套件已更新，請重新整理這個頁面。',

  'workshop.title': 'FanboxKit – 存檔',
  'workshop.idle': '目前沒有等待中的檔案，可以關閉這個分頁。',
  'workshop.busy': '所有檔案交給瀏覽器之前，請保持這個分頁開啟並停留在前景。',
  'workshop.unused': '這個頁面只供 Firefox for Android 使用，可以關閉。',
  'workshop.paused': '暫停中，{time} 開始下一個檔案。',
  'workshop.ended': '沒有儲存，原因請看 FanboxKit 面板。',
  'workshop.again': '再存一次',
  'workshop.againHint':
    '如果瀏覽器沒有存到檔案，請在 10 分鐘內按「再存一次」，之後這個分頁裡的副本就會移除。',
};
