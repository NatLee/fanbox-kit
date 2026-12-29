# FanboxKit

![FanboxKit 依照命名樣板，把投稿存成資料夾與檔案](docs/cover.zh-TW.png)

[English](README.md) | 繁體中文

FanboxKit 是瀏覽器擴充套件，用來儲存你在 Pixiv Fanbox 上有權限看到的投稿。支援 Chrome 與 Firefox，包含 Firefox for Android。

這是非官方工具，與 pixiv 無關。它不會繞過付費限制：你在 Fanbox 上看不到的內容，FanboxKit 也無法儲存。

> **早期版本。** 目前只在 Windows 的 Chrome 和 Chromium 上、未登入 Fanbox 的狀態下試用過。需要登入的內容，以及 Firefox 的所有功能，都**還沒有在真正的瀏覽器上測試過**。詳見[測試範圍](#測試範圍)。

## 功能

- 儲存單篇投稿，或一次儲存多篇：某位創作者、某個標籤、所有贊助中或追蹤中的創作者。
- 圖片、附件、封面、正文（HTML 或純文字）、連結與評論都可以個別選擇。
- 用樣板決定資料夾與檔名，並即時預覽。
- 依檔案類型、價格、日期、投稿 ID、標題與附件檔名篩選。
- 略過以前存過的檔案，關閉分頁或瀏覽器後可以接續。
- 打包成 ZIP。
- 繁體中文與英文，亮色與暗色主題。

## 安裝

FanboxKit 還沒有在任何擴充套件商店上架。

### Chrome

需要 Chrome 120 以上。

1. 從 [Releases](https://github.com/NatLee/FanboxKit/releases) 下載 `fanboxkit-<版本>-chrome.zip`。
2. 解壓縮到一個會保留的資料夾。Chrome 每次都從那裡載入擴充套件。
3. 開啟 `chrome://extensions`，啟用**開發人員模式**。
4. 選擇**載入未封裝項目**，指定含有 `manifest.json` 的資料夾。
5. 重新整理已經開啟的 Fanbox 頁面。

更新時，替換資料夾的內容，再到 `chrome://extensions` 按重新載入。

### Firefox

需要 Firefox 140 以上，Android 則是 142 以上。這個 ZIP 沒有 Mozilla 的簽署，因此一般版本的 Firefox 只能暫時載入，關閉瀏覽器後就會移除：

1. 從 [Releases](https://github.com/NatLee/FanboxKit/releases) 下載 `fanboxkit-<版本>-firefox.zip` 並解壓縮。
2. 開啟 `about:debugging#/runtime/this-firefox`。
3. 選擇**載入暫用附加元件**，指定 `manifest.json`。

Firefox for Android 請依照 [Mozilla 的說明](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/)，用 USB 載入解壓縮後的資料夾。

### 自行建置

需要 [Node.js](https://nodejs.org/) 24 以上。

```sh
git clone https://github.com/NatLee/FanboxKit.git
cd FanboxKit
npm ci
npm run build
```

再依上面的方式載入 `dist/chrome` 或 `dist/firefox`。

## 使用方式

1. 在 Fanbox 開啟投稿、創作者、標籤或首頁。右下角的按鈕會顯示這一頁可以儲存的內容。
2. 按下按鈕開啟面板，在**這一頁**選擇要儲存的範圍。
3. 在**工作**查看進度。可以暫停、繼續與停止，也能看到失敗的檔案與原因。
4. 在**設定**調整命名、篩選、限制與外觀。

按**這一頁**底部的儲存方式，就能切換個別檔案或 ZIP，並調整是否略過以前存過的檔案。回來時會保留剛選的日期。

右下角按鈕顯示進度時，點一下就會直接開啟**工作**。也可以點面板標題下方的進度。讀取批次時，佇列會顯示待查列表數、已找到和待讀的投稿篇數。即使還沒有檔案就緒，也會預覽接下來要讀的最多三篇投稿。讀取過程中可能會發現更多列表。

在**工作**中，**已處理**包含失敗、略過和已停止的項目，ZIP 也會單獨計數。請看**已儲存**和**失敗**確認結果。每項工作先列出三個檔案，優先顯示傳輸中和失敗的檔案。批次下載時，可用檔名旁的投稿編號分辨同名檔案。你可以**展開檔案清單**（最多顯示 100 個）、選**只看失敗**，或一次重試所有失敗的檔案。

每個批次可單獨**暫停掃描**，用**繼續掃描**從原處接續。已發出的請求會完成。若那是最後一篇，檔案會留在待儲存狀態，按**開始儲存**即可下載。**停止掃描**會捨棄剩餘的掃描進度，保留已讀取的結果。上方的**暫停下載**只控制檔案傳輸。

讀取投稿時，請讓一個 Fanbox 分頁保持開啟。下載則不需要。

| 快捷鍵 | 功能 |
|---|---|
| `Alt+Shift+K` | 開啟或關閉面板 |
| `Alt+Shift+S` | 儲存目前的投稿 |

兩者都可以在瀏覽器的快捷鍵設定中修改。點擊擴充套件圖示也能開啟面板。

建議先用投稿較少的創作者試試看。「所有追蹤中的創作者」可能需要數千次請求與許多小時。

### 依發布日期儲存一位創作者的投稿

1. 在創作者頁、投稿列表、單篇或標籤頁開啟**這一頁**，找到**創作者批次下載**和創作者名稱。在標籤頁選這項也會包含其他標籤的投稿。
2. 選**不限日期**、**最近 30 天**（含今天），或自行輸入日期。起訖日都算，依裝置時區計算。只填起日就從那天開始，只填迄日就儲存截至當天的投稿。
3. 想把日期內所有可見內容存下來，勾選**這次儲存所有內容**。這會略過其他篩選，包含原圖、附件、封面、正文、連結和評論。評論會增加讀取時間。不勾選就沿用設定中的內容和其他篩選。
4. 核對按鈕上的日期再按**儲存投稿**。在**工作**可以查看這次的日期範圍，也可以把同一位創作者的不同期間分開排隊。

按**查首篇日期**會查詢 Fanbox 目前列出的最早一篇投稿，包含列表中有發布時間的受限投稿。它會讀取分頁索引、最後一頁和有置頂文的頁面，不會下載檔案。日期可點開原投稿。按**設為起日**只會填入本次的起日，保留結束日期。選**不限日期**即可直接儲存全部期間，無須先查首篇。

面板會預填設定中已啟用的日期。這裡的調整不會改寫設定，工作中斷後接續仍會沿用本次選擇。略過已存檔案、每日上限和請求間隔照常生效。

## 命名樣板

圖片與其他檔案各有一個樣板。斜線代表新的資料夾，副檔名會自動加上。圖片的預設樣板是：

```
<creator.name>/<post.date:YYYY-MM-DD> <post.title>/<file.index:000>
```

| 變數 | 內容 |
|---|---|
| `<creator.name>`、`<creator.id>`、`<creator.number>` | 創作者的名稱、ID、數字 ID |
| `<post.title>`、`<post.id>`、`<post.fee>` | 投稿的標題、ID、價格 |
| `<post.date:YYYY-MM-DD>`、`<grab.date:YYYY-MM-DD>` | 發布日期、抓取日期。可用 `YYYY` `YY` `MM` `DD` `hh` `mm` `ss` |
| `<post.tags:_>` | 標籤，以冒號後面的文字分隔 |
| `<file.index:000>` | 在投稿中的序號，這裡補零到三位 |
| `<file.name>`、`<file.ext>` | 原始檔名、副檔名 |

檔名不允許的字元會自動替換。內容為空時，周圍的括號與分隔符號也會一併移除。

## 帳號保護

短時間內大量請求可能導致帳號被封禁。FanboxKit 能降低風險，但無法保證不會發生。

| 規則 | 預設 | 能否調整 |
|---|---|---|
| Fanbox API 請求 | 一次一個，間隔 3 秒再加隨機時間 | 1 到 60 秒 |
| 同時下載 | 最多 3 個檔案 | 不能 |
| 下載間隔 | 1 秒再加隨機時間 | 0.5 到 60 秒 |
| 失敗後 | 至少等 5 分鐘，最多嘗試 5 次 | 不能 |
| 每日下載量 | 10 GiB | 可以調整或關閉 |

設定低於建議值時，面板會顯示風險。你自己瀏覽 Fanbox 產生的請求，FanboxKit 無法控制。

## 限制

### 測試範圍

2026 年 12 月 28 日在 Windows 的 Chrome 159 上、**未登入**的狀態下，對實際的 Fanbox 網站測試過：

- 創作者、投稿與標籤頁面的面板。
- 儲存一篇公開投稿的圖片、封面與正文。
- 含有 6 個檔案的 ZIP。
- 讀取一個有 15 篇投稿的標籤，測試結束前讀取了 11 篇。

2026 年 12 月 29 日另以 Windows 的 Chromium 151 未登入測試創作者單日批次。35 頁列表只讀取 2 頁，包含置頂投稿，找到 2 篇符合的投稿，列出 4 個檔案。這次實站測試在下載前結束。

**沒有在真正的瀏覽器上測試過**：任何需要登入的內容、贊助中與追蹤中的創作者、某位創作者的全部投稿、評論、重啟後接續、每日上限、桌面版與 Android 版 Firefox、macOS 與 Linux。這些部分只有用模擬的瀏覽器與模擬的 Fanbox 做過自動化測試。完整清單在 [docs/manual-test.md](docs/manual-test.md)。

### 已知限制

- 儲存某位創作者的全部投稿時，沒有權限的投稿不會存到公開的封面，因為 Fanbox 的列表沒有提供。
- 在無痕視窗中，需要登入的檔案可能會失敗。
- Fanbox 沒有官方 API。對方一有變動，FanboxKit 就可能失效。

### Firefox for Android

- 檔案由另一個分頁儲存，過程中必須保持開啟，瀏覽器也可能逐一詢問是否下載。
- 只有 ZIP 裡面才能有資料夾，因此預設打包。不打包時，資料夾名稱會併入檔名。
- 無法確認檔案是否真的存好，請自行到下載項目確認。
- 已有同名檔案時，由瀏覽器決定如何處理。
- 沒有快捷鍵。

## 隱私

FanboxKit 不收集任何資料，也不連線到 Fanbox（`fanbox.cc` 與 `pximg.net`）以外的伺服器。設定、進度與存過的檔案記錄都只存在你的裝置上。這份記錄只有識別碼、大小與時間，不含標題與網址，可以匯出或清除。

請尊重創作者：儲存的內容只供自己使用，不要散布。

## 開發

| 指令 | 用途 |
|---|---|
| `npm run check` | 型別檢查 |
| `npm test` | 自動化測試 |
| `npm run build` | 輸出 `dist/chrome` 與 `dist/firefox` |
| `npm run package` | 建置，並把商店用的 ZIP 輸出到 `release/` |

使用 TypeScript、esbuild 與 Preact。開發文件：

- [docs/spec.md](docs/spec.md)：功能規格
- [docs/architecture.md](docs/architecture.md)：架構與理由
- [docs/fanbox-api.md](docs/fanbox-api.md)：已知的 Fanbox API 事實
- [docs/provenance.md](docs/provenance.md)：程式碼與套件的來源
- [AGENTS.md](AGENTS.md)：參與開發的規則，人與 AI 都適用。FanboxKit 是獨立撰寫的，請不要引入其他 Fanbox 下載器的程式碼。

### 發布

1. 更新 `package.json` 與 `package-lock.json` 的版本，提交，並建立 `v` 開頭的標籤。一個指令就能完成：

   ```sh
   npm version 1.2.3
   ```

2. 推送提交與標籤：

   ```sh
   git push --follow-tags
   ```

GitHub Actions 會執行所有檢查，並發布含有 ZIP 的 Release，這些 ZIP 可以直接上傳商店。標籤必須與 `package.json` 的版本相同。

## 授權

[GPL-3.0-only](LICENSE)。擴充套件內含 [Preact](https://preactjs.com/)，採用 MIT 授權。
