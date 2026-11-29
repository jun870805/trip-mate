# GitHub Pages 與驗證

部署、路由與 CI 檢查範圍。

## GitHub Pages 與驗證

- 使用 History 路由、站內 URL 無 `#`，支援站內導覽、上一頁／下一頁及舊 hash 網址轉換；`/trip/T001` 預設總覽，`/demo/...` 須導遊登入。
- 建置產生 `404.html`／`.nojekyll`；有效深層網址導回入口並以 replaceState 還原路徑、query、fragment，不用瀏覽器暫存。不接受跨站／專案外還原，無效路徑停留 404、不循環；初次仍是 HTTP 404，非伺服器 rewrite。
- `VITE_BASE_PATH` 支援 `/` 或 `/repository-name/`；預設本機 `/`、Actions 依 repo 名推算，username.github.io 為 `/`，自訂網域明確設 `/`。所有素材、下載與站內連結使用同一 base。
- `.github/workflows/pages.yml` 由 main 推送或手動觸發，npm ci＋npm run check 後部署 frontend/dist。API Key 用 repository secret，其餘目錄 ID／OAuth Client ID／email 清單／base 用同名 variables；email 清單填 JSON、不加 shell 外層單引號，本機 env 不自動帶入 Actions。
- Pages Source 用 GitHub Actions；正式網址須加入 API Key referrers／OAuth origins，origins 不含專案路徑。
- `npm run check` 包含資料／AI 覆蓋率、AI 可移植邊界與打包、畫面渲染、Excel／Apps Script、型別／正式建置及 Pages 資源／404 無循環檢查。真實 OAuth／Drive、手機觸控及 PDF 排版需實際環境驗證，不以靜態渲染代替。

## 加入主畫面與公開唯讀離線快取

本節是「不做離線模式」的唯一明確、有限例外；不擴大成完整離線模式。

- 加入主畫面只使用瀏覽器原生選單（iPhone Safari「加入主畫面」、Android Chrome「安裝應用程式／加入主畫面」），網站任何裝置都不加按鈕、橫幅或彈窗。已加入的舊捷徑不會自動更新，若點底部分頁仍跳出帶 X 的視窗，須刪除後在新版網站重新加入；無法由程式替使用者重加。
- `index.html` 的 `<head>` 內嵌腳本在解析期就依網址（含 GitHub Pages 404 轉址後的 `?__trip_route=` 及舊 `#/` hash，採與 `initialRouteUrl` 相同的同源／base 規則）插入 `<link rel="manifest">`（瀏覽器首次選取 manifest 前即決定，不依賴目錄讀取或事後替換）；`/trip/<ID>/...` 為該旅程的 data URL manifest：`start_url`＝`<base>trip/<ID>/overview`（無 token、無 query）、`id` 依旅程區分、`scope`＝部署 base（涵蓋總覽／行程／公積金／支出／待辦及入口，同源站內路由不離開 standalone）。其他路由為預設 manifest（`start_url`＝base）。旅程名稱於載入後才由 React 補入（僅影響名稱）。入口列表與旅程之間、旅程與旅程之間的站內連結改為完整載入，使每頁都由瀏覽器重新選取自己的 manifest；同旅程分頁切換仍是站內路由。不使用不分旅程的 last-trip 儲存。外部連結行為不變。
- Cache Storage 名稱含部署 base（`trip-mate-shell:<base>:<版本>`），升版只清同 base 的舊快取，同來源的 `/` 與 `/repo/` 部署互不影響；`localStorage` 快照鍵含由「目錄 ID＋base」算出的單向 namespace，不寫入目錄或旅程的原始 Spreadsheet ID。
- `sw.js`、`manifest.webmanifest` 與 `icon.png` 位於 base 根目錄，Service Worker 以 `scope=base` 註冊，不控制 package root／base 之外。Worker 只處理同源、base 底下的 GET：預快取 `index.html`、入口 chunk 的 JS／CSS、圖示與 manifest（懶載入的 AI chunk 與範本檔不預快取），並讓有效 App 路由（含 `/trip/T001/<分頁>`）直接取用快取的 `index.html`，因此離線深層連結不經 404 轉址。Google／Sheets／OAuth／AI／字型等跨站請求與所有非 GET 請求一律不攔截、不快取。新版 Worker 啟動後清掉舊版快取；舊頁面不強制換版。
- 資料快照存在瀏覽器 `localStorage`（鍵 `trip-mate:offline:v1:<namespace>:<旅程ID>`；namespace 與快照內的 `source` 皆為單向雜湊，分別由「目錄 ID＋base」與「namespace＋該旅程試算表 ID」算出，不寫入原始 Spreadsheet ID），只在該趟旅程以訪客公開讀取完整成功（行程區段無錯誤）時寫入，欄位為 `data/offline-snapshot.ts` 的 allowlist：旅程名稱／目的地／日期／狀態、時區、幣別、匯率，以及每日行程（不含旅程設定的自由文字「旅程說明」、歷史備註欄「說明」與 Markdown「內文」，這些內容邊界無法確認，離線不顯示；地圖網址只接受 https 的 Google Maps 網域並依允許的 query 名稱重建、去除 fragment 與帳密，其他網址離線不提供）、航班（不含備註）、住宿（不含電話、價格、備註、訂房網址、圖片）。載入時會再次投影，多出的欄位一律丟棄。不存原始 Sheets 回應、整份 TripData、試算表 ID、帳務、團員、待辦、登入憑證、導遊 Auth、AI 或任何寫入。
- 離線顯示：網路失敗（fetch `TypeError`）或頁面開啟中收到瀏覽器 `offline` 事件時，離開記憶體中的帳務／待辦／編輯畫面並改用快照（不論之前是否已載入）；頁首標示「離線中」與上次成功更新時間（裝置當地時間）並說明離線無法確認是否已停止公開，不宣稱即時撤權；只提供總覽與行程唯讀，公積金／支出／進度提示需連網；未曾成功載入的旅程提示先連網；旅程清單離線時提示需連網。不做離線編輯、不排隊寫入。
- 連網後重新讀取：成功就覆寫快照；確認不可公開（標準 403 `PERMISSION_DENIED`）、試算表已不存在（404 `NOT_FOUND`）或旅程已不在目錄時清除該快照且不退回；一般伺服器錯誤（5xx、429、無法辨識的 404）不顯示舊快照。目錄讀取成功或導遊儲存目錄成功後共用同一個比對：不在目錄中，或同一旅程 ID 改對應到別的試算表（`source` 不符）的快照即清除；目錄被拒絕或確認不存在時清除全部快照。確定的 `NOT_FOUND`／權限拒絕會由整批與分組讀取直接傳出，不經重試。「重新連線」（含旅程讀取網路失敗後的離線畫面）一律先重驗目錄。`online` 事件（或按「重新連線」）會先重新驗證目錄、確認前顯示「正在確認…」，再以訪客方式重讀旅程。
- 驗證：`npm run check:pages` 對 `/` 與 `/trip-mate/` 兩種 base 的正式建置檢查 manifest scope／start_url、icon、SW precache 皆在 base 內且含入口資源。SW 行為（離線深層連結、跨站與寫入不攔截、舊快取清除）、快照 allowlist／隔離／撤回由 `pwa.test.ts`、`offline-snapshot.test.ts` 測試。`scripts/offline_browser_smoke.py` 為冷啟動／離線的瀏覽器 smoke，不在 `npm run check`。
