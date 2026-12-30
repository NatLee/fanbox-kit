# 商店說明

上架 Chrome 線上應用程式商店與 Firefox Add-ons 時使用的文字。功能或限制改變時要同步更新。

## 繁體中文

**FanboxKit** 儲存你在 Pixiv Fanbox 上有權限看到的投稿。這是非官方工具，與 pixiv 無關。

- 儲存單篇投稿，或某位創作者、某個標籤、所有贊助中或追蹤中創作者的投稿。
- 自動查詢創作者的首篇與最新投稿日期。可選不限日期、自訂期間，或截至今天或最新投稿的 1、7、30、90 或 365 天。
- 圖片、附件、封面、正文、連結與評論都可以個別選擇。
- 點選標籤自訂檔名，預覽資料夾結構。可依檔案類型、價格、日期、ID、標題與檔名篩選。
- 可接續中斷的工作。預設每批合成單一 ZIP，包含以前存過的檔案。可選擇略過已存檔案、分包或個別儲存。
- 投稿佇列可切換待讀或全部已找到的投稿，每頁 20 篇，可跳頁。完成或停止掃描後仍可展開查看。
- 從右側工具列開啟下載清單，依創作者與投稿查看檔案大小，每頁 10 筆，可跳頁或只看失敗項目。頁面有可辨認的公開封面或頭像時會一併顯示。
- 可立即下載單篇、依標題或投稿編號搜尋後只掃描所選投稿，或先掃描再依檔案統計挑選。可查看估時及匯出工作失敗清單。
- 收藏創作者、查看上次下載日期，從最新已存投稿當天開始更新。創作者清單中的更新與全期掃描一律略過已存檔案。
- 在 HTML 正文離線瀏覽目錄、前後篇和本機影音。可預覽會員卡、遮名，儲存單張 PNG 或將可讀取的卡面打包成 ZIP。
- 繁體中文與英文介面，亮色與暗色主題。

**不能做的事**：不會繞過付費限制。沒有權限的投稿最多只會儲存公開的封面。

**帳號安全**：短時間內大量請求可能導致帳號被封禁。FanboxKit 一次只送出一個請求、同時最多下載 3 個檔案，失敗後至少等待 5 分鐘，預設每日下載上限為 20 GiB。這能降低風險，但無法保證帳號不受影響。

**隱私**　FanboxKit 向 FANBOX 和圖片主機請求所需內容。設定、工作與下載記錄保存在本機。開發者不會收到你的投稿或下載記錄。使用右鍵選取會員卡時，會在本機擷取目前分頁的可見畫面並裁切選區。

**Firefox for Android 的限制**
- 檔案由另一個分頁儲存，過程中必須保持開啟，瀏覽器也可能逐一詢問是否下載。
- 只有 ZIP 裡面才能有資料夾，因此預設打包。不打包時，資料夾名稱會併入檔名。
- 無法確認檔案是否真的存好，請自行到下載項目確認。
- 已有同名檔案時，由瀏覽器決定如何處理。
- 沒有快捷鍵。

## English

**FanboxKit** saves the Pixiv Fanbox posts you have access to. It is an unofficial tool and not affiliated with pixiv.

- Save a single post, or the posts of a creator, a tag, or every creator you support or follow.
- Automatically find a creator’s first and latest post dates. Choose all dates, a custom range or 1, 7, 30, 90 or 365 days ending today or on the latest post.
- Choose between images, attachments, cover, text, links and comments.
- Edit file names with visual labels and preview the folder tree. Filter by file type, price, date, ID, title and file name.
- Resume interrupted jobs. By default, each batch saves one ZIP including previously saved files. You can skip saved files, split ZIPs by size or save individual files.
- Browse pending posts or all posts found, 20 per page. Jump to any page and review the queue even after a scan finishes or stops.
- Open Jobs from the right toolbar. Browse file sizes by creator and post, 10 files per page, or filter for failures. The panel shows public covers and avatars it can identify on the page.
- Save one post immediately, search by title or post ID and scan just your selection, or scan first to review file counts. See time estimates and export a list of failures.
- Pin creators, check the last download and get updates starting on the latest saved publication day. Updates and full scans from the Creators tab always skip saved files.
- Browse saved HTML offline using the contents and previous/next links. Play local media. Preview and mask Fan Cards, then save a PNG or a ZIP of readable cards.
- English and Traditional Chinese, light and dark.

**What it does not do**: It does not get around paid access. Of posts you have no access to, at most the public cover is saved.

**Your account**: Many requests within a short time can get an account blocked. FanboxKit sends one request at a time, downloads at most 3 files at once, waits at least 5 minutes after a failure, and sets a default daily download limit of 20 GiB. This lowers the risk but cannot rule it out.

**Privacy** — FanboxKit requests content from FANBOX and its image hosts. Settings, jobs and download records stay on your device. The developer does not receive your posts or download records. When you use the Fan Card context menu, the extension captures the visible part of the active tab and crops your selection locally.

**Limits on Firefox for Android**
- Files are saved through a separate tab that has to stay open, and the browser may ask about each file.
- Folders are only possible inside ZIP archives, so these are used by default. Without them, folder names become part of the file name.
- The browser does not tell whether a file was really saved. Please check your downloads.
- The browser decides what happens when a file of the same name exists.
- There are no keyboard shortcuts.

## 權限說明

| 權限 | 用途（中文） | Purpose (English) |
|---|---|---|
| `fanbox.cc`、`pximg.net` | 顯示面板、讀取投稿、下載檔案 | Show the panel, read posts, fetch files |
| `downloads` | 儲存檔案，並在重啟後接續 | Save files and continue after a restart |
| `contextMenus`、`activeTab` | 在 Fanbox 右鍵選取會員卡後，在本機擷取並裁切可見畫面供預覽 | After a Fanbox context menu selection, capture and crop the visible tab locally for a Fan Card preview |
| `storage`、`unlimitedStorage` | 保存設定、工作進度與存過的檔案記錄 | Keep settings, progress and the list of saved files |
| `alarms` | 等待結束後繼續下載 | Go on after a wait |
| `notifications` | 使用者啟用後，在工作結束或需要處理時通知 | Tell when jobs end or need attention, if switched on |
| `offscreen`（只有 Chrome） | 準備文字檔與 ZIP | Prepare text files and ZIP archives |
