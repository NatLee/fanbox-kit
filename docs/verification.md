# 瀏覽器驗證紀錄

自動化測試無法涵蓋的項目記在這裡。沒有實際做過的一律標為「未驗證」，驗證後填上日期與瀏覽器版本。

## 載入方式

先執行 `npm run build`。

- **Chrome**：開啟 `chrome://extensions`，啟用開發人員模式，選「載入未封裝項目」，指定 `dist/chrome`。
- **Firefox**：開啟 `about:debugging#/runtime/this-firefox`，選「載入暫用附加元件」，指定 `dist/firefox/manifest.json`。
- **Firefox for Android**：依 [官方說明](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/) 用 USB 連接裝置，再以 `web-ext run -t firefox-android` 載入 `dist/firefox`。`web-ext` 只是載入工具，不是本專案的依賴。

## 里程碑 1

| 項目 | Chrome | Firefox | Android |
|---|---|---|---|
| 載入時沒有錯誤 | 未驗證 | 未驗證 | 未驗證 |
| Fanbox 頁面右下角出現膠囊，樣式正常，沒有被內容安全政策擋下 | 未驗證 | 未驗證 | 未驗證 |
| 原網頁的樣式與操作不受影響 | 未驗證 | 未驗證 | 未驗證 |
| 在站內換頁後，膠囊文字在一秒內更新 | 未驗證 | 未驗證 | 未驗證 |
| 首頁、贊助中、追蹤中、創作者（兩種網址）、標籤、單篇都判斷正確 | 未驗證 | 未驗證 | 未驗證 |
| 「檢查運作狀態」顯示各部分都有回應 | 未驗證 | 未驗證 | 未驗證（會開啟存檔分頁） |
| 後台休眠後，再次檢查仍有回應 | 未驗證 | 未驗證 | 未驗證 |
| 點擊擴充套件圖示能開關面板；在其他網站點擊則開啟 Fanbox | 未驗證 | 未驗證 | 未驗證 |
| `Alt+Shift+K` 能開關面板 | 未驗證 | 未驗證 | 不適用 |
| 視窗寬度 360 px 時，面板改為底部抽屜 | 未驗證 | 未驗證 | 未驗證 |
