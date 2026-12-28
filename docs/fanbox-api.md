# Fanbox API 事實

非官方文件，格式可能改變。**每一項都要先用 DevTools 以自己的帳號確認**，再依實際回應自己寫型別，並把結果更新到這裡。

主機為 `https://api.fanbox.cc`，都是 GET，回傳 JSON，資料在 `body` 裡。請求必須帶上登入 cookie，並從 fanbox.cc 的頁面發出。

| 端點 | 參數 | 用途 | 已驗證 |
|---|---|---|---|
| `post.info` | `postId` | 單篇投稿，在 `body.post` | 否 |
| `post.paginateCreator` | `creatorId` | 創作者投稿列表各頁的網址，在 `body.pageUrls` | 否 |
| `post.listCreator` | 使用上一項給的網址 | 一頁投稿 | 否 |
| `post.listTagged` | `userId`、`tag` | 標籤的投稿 | 否 |
| `post.listSupporting` | `limit` | 贊助中創作者的投稿 | 否 |
| `post.getComments` | `postId`、`offset`、`limit` | 評論，在 `body.commentList` | 否 |
| `creator.get` | `creatorId` | 創作者資料，含數字 `userId` | 否 |
| `creator.listFollowing` | 無 | 追蹤中的創作者，在 `body.creators` | 否 |

## 網頁網址

以下路徑尚未對照實際網站確認，目前的頁面判斷依此撰寫。

| 頁面 | 路徑 |
|---|---|
| 創作者 | `www.fanbox.cc/@id` 或 `id.fanbox.cc`，以及其下未列出的頁面 |
| 單篇投稿 | 創作者網址加 `/posts/數字` |
| 標籤 | 創作者網址加 `/tags/標籤` |
| 首頁 | `www.fanbox.cc/` 或 `/home` |
| 贊助中、追蹤中 | `/home` 或 `/creators` 之下的 `/supporting`、`/following` |

## 列表

- `listTagged` 與 `listSupporting` 的項目在 `body.items`，下一頁的完整網址在 `body.nextUrl`，沒有下一頁時為 `null`。`listCreator` 的項目在 `body.posts`。
- `paginateCreator` 給的網址每頁 10 篇，列表的 `limit` 最大可到 300，因此可以大幅減少請求數。
- 分頁網址裡的 `maxPublishedDatetime` 沒有時區，是日本時間。本專案假設它與 `maxId` 指向該頁最新的一篇，且頁面由新到舊排列。
- 列表項目的 `isRestricted` 為 `true` 時表示沒有權限，本專案據此不再請求 `post.info`。
- 列表項目沒有完整正文，需要再請求 `post.info`。

## 投稿

- 共通資料包含 `id`、`title`、`feeRequired`、`publishedDatetime`、`tags`、`creatorId`、`user`、`coverImageUrl`、`isRestricted`、`type`、`body`。
- 沒有權限時 `body` 為 `null`。
- `coverImageUrl` 是縮小後的版本，去掉路徑裡的尺寸片段（例如 `/c/1200x630_90_a2_g5`）就是原圖。

| `type` | `body` 的內容 |
|---|---|
| `image` | 文字與 `images` |
| `file` | 文字與 `files` |
| `text` | 文字 |
| `video` | 文字與外部影音服務的名稱、ID |
| `article` | 依序排列的 `blocks`，以 ID 指向 `imageMap`、`fileMap`、`embedMap`、`urlEmbedMap` |
| `entry` | 舊格式，內容是 `html` |

- 圖片有 `originalUrl` 與 `thumbnailUrl`，附件有 `name`、`extension`、`size`、`url`。
- `article` 的區塊類型有段落、標題、圖片、檔案、嵌入內容與網址嵌入。粗體與連結以文字的位移和長度表示。
- ID 對應的資料可能不存在，解析時要容許。
- 網址嵌入有數種形式：直接給 `url`、給一段含 `iframe` 的 `html`，或以 `postInfo` 指向另一篇投稿。
- 本專案的解析不看 `type`，只看 `body` 裡有哪些內容，因此新類型只要沿用既有欄位就能解讀。

## 評論

- 每則有自己的 ID、上層與根評論的 ID，以及 `replies`。使用者已刪除時 `user` 為 `null`。
- 評論在 `body.commentList.items`，下一頁的完整網址在 `body.commentList.nextUrl`。
- 頂層評論的 `parentCommentId` 推測為 `"0"`。本專案也接受空白或缺少。
- 本專案每次請求 10 則。是否能用更大的 `limit` 減少請求，尚未確認。
- 投稿的 `commentCount` 為 0 時，本專案不請求評論。

## 錯誤

- 被限流（429）時，`fetch` 可能直接拋出網路錯誤，而不是回傳狀態碼。
- 投稿檔案在 `downloads.fanbox.cc`，需要登入 cookie。封面在 `pximg.net`。
