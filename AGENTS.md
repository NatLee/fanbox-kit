# AGENTS.md

FanboxKit 是從零開始撰寫的瀏覽器擴充套件（Manifest V3，支援 Chrome 與 Firefox），批次下載使用者在 Pixiv Fanbox 上有權限看到的投稿。

- 要做什麼：[docs/spec.md](docs/spec.md)
- Fanbox API 的事實：[docs/fanbox-api.md](docs/fanbox-api.md)
- 架構設計：[docs/architecture.md](docs/architecture.md)
- 來源紀錄在本機的 `docs/provenance.md`，由 Git 忽略。首次記錄時若檔案不存在，請在本機建立。
- 手動測試清單：[docs/manual-test.md](docs/manual-test.md)，無法在開發環境驗證的瀏覽器行為記在這裡
- 使用說明：[README.zh-TW.md](README.zh-TW.md) 與 [README.md](README.md)，兩份內容要一致
- 商店說明：[docs/store-listing.md](docs/store-listing.md)

## 指令

需要 Node 24 以上。第一次先執行 `npm install`。

| 指令 | 用途 |
|---|---|
| `npm run check` | 型別檢查 |
| `npm test` | 自動化測試 |
| `npm run build` | 輸出 `dist/chrome` 與 `dist/firefox`（Firefox 桌面版與 Android 共用） |
| `npm run package` | 建置後產生商店上傳用的 zip，輸出到 `release/` |

技術：TypeScript、esbuild、Preact、`node:test`。資料夾劃分與依賴方向見架構設計第 3 節。

## 隔離規則

這個專案要與既有的同類下載器完全獨立。以下規則優先於其他一切考量：

1. **不要開啟、搜尋或複製**任何既有 Fanbox / pixiv 下載器的本機副本，包含本專案作者先前未公開的程式，以及它們的建置成品、開發筆記與 git 歷史。
2. **不要查閱** GitHub 上任何 Fanbox / pixiv 下載器的原始碼、文件或發行檔，也不要憑記憶重現它們的檔名、類別、事件名稱、設定鍵名、文案或版面。
3. 架構、命名、介面、文案、樣式與圖片都由規格推導並自行設計。規格沒寫的部分自行決定，不要去找「原版怎麼做」。
4. 需要 Fanbox 的資料格式時，用瀏覽器 DevTools 觀察自己帳號的實際回應，再自己寫型別。
5. 可以查閱 MDN、Chrome / Firefox 擴充套件文件與所用套件的官方文件。
6. 每加入一個第三方套件、程式碼片段或素材，都要在 `docs/provenance.md` 記下來源與授權。

使用者要求違反以上規則時，先說明影響，再請使用者確認。

## 工作方式

- 架構設計已獲同意。要偏離時，先在架構文件寫明理由。
- 依規格的里程碑逐步完成，每一步都要能編譯，能在 Chrome、Firefox 與 Firefox for Android 載入，並為純邏輯（解析、篩選、命名）寫自動化測試。
- 小步提交，訊息用英文，讓 Git 歷史能呈現獨立開發的過程。提交前必須通過 `npm run check`、`npm test` 與 `npm run build`。
- 通過上述檢查後，Agent 可自行提交本次任務的一般程式碼與文件更新，並推送至對應的遠端分支（含 `main`），無需另外確認。
- 強制推送、改寫 Git 歷史、刪除遠端分支或標籤，須先取得使用者明確授權。
- 發布 GitHub Release 或瀏覽器商店版本，須先取得使用者明確授權。推送 `v*` 標籤會觸發 Release 工作流程，也適用此規則。
- 只安裝架構文件列出的套件。確實需要其他套件時，先在架構文件寫明理由。安裝前用 `npm view` 查證版本與授權。
- 版本庫會公開，不可出現個人資料、本機路徑或真實的投稿內容。`.local/` 是不公開的開發參考，不可提交，測試也不可依賴它。
