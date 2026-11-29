# 台灣鐵路轉乘查詢 V12：Google 地圖選點

GitHub Pages 靜態查詢工具。預設為「Google 地圖查詢」；原來的竹南 ↔ 二水三段查詢仍可從頁首切換。

## 地圖查詢

1. **先確認位置。** 有設定瀏覽器金鑰時，輸入兩端地名、地址或地標，選 Google 建議，再各自在 Google 地圖點一下確切位置。未設定金鑰時，使用兩個「在 Google 地圖找…」連結，於 Google 地圖右鍵點位置、複製第一行座標，貼回出發地及抵達地。
2. 選擇搭乘日期（台灣時間今天至第 7 天，依已發布資料），可選最早上車時間，預設 00:00。按 **查詢班次** 才會讀取班次。
3. 出發、抵達各自獨立篩選直線 5 公里以內且有當日班次的台鐵、高鐵站。可比較所有候選站，也可指定一站，再按「查詢班次」。車站接駁時間和費用不納入排名。
4. 直達為單一台鐵或高鐵班次，不換車；轉乘方案至少各搭一段台鐵和高鐵。提供綜合、直達、轉乘的最快抵達及最低票價 TOP 3，並可套用及複製行程。

每次只讀選定日期的全站班次檔，不搜尋次日接駁。當天上車、原車跨午夜的方案仍可顯示隔日抵達。轉乘同站預留 5 分鐘；指定的台鐵／高鐵步行連接預留 10–15 分鐘，參考[台灣高鐵轉乘服務](https://www.thsrc.com.tw/ArticleContent/99e64de4-a5eb-4081-ad3c-c3596b4f307f)。步行後候車最多 90 分鐘，不含公車、捷運或即時誤點。

最低票價只比較全程成人票價均已知的方案。高鐵採標準車廂對號座；台鐵採 TDX 起訖成人票價，自強 3000、普悠瑪及太魯閣採定期自強票種。專開列車不列入一般方案。票價未知的方案仍出現在時間排序。

## 資料與發布

- 保留原有 GitHub Pages 網址與 `Update Taiwan rail timetables` 工作流程，沿用原有 `TDX_CLIENT_ID` / `TDX_CLIENT_SECRET`。每天仍預產多天的日期檔供選擇，網頁一次只讀所選日期。
- `data/station-locations.json` 的起始座標取自[臺鐵車站基本資料集](https://data.gov.tw/dataset/33425)（政府資料開放授權條款第 1 版）及[台灣高鐵各站官方站址地圖](https://www.thsrc.com.tw/ArticleContent/99e64de4-a5eb-4081-ad3c-c3596b4f307f)。往後由 TDX 車站 API 更新緯度和經度。無有效座標的車站不納入半徑篩選。
- Google 地圖外開查詢使用[官方 Maps URLs](https://developers.google.com/maps/documentation/urls/get-started)，不需金鑰。座標輸入及鐵路計算在瀏覽器內執行，不抓取 Google 地圖網頁或貼上的分享網址。

### 選用：啟用站內 Google 地圖和地名建議

1. 在 Google Cloud 建立或選擇專案，連結計費帳戶，啟用 **Maps JavaScript API** 與 **Places API (New)**。詳見[Google 官方設定](https://developers.google.com/maps/documentation/javascript/place-get-started)及[計費說明](https://developers.google.com/maps/documentation/javascript/usage-and-billing)。
2. 建立專用**瀏覽器 API 金鑰**。先套用「網站」限制（正式網站使用 `https://colan3.github.io/*`；本機測試另列 `http://localhost:8000/*`，避免任意網域）。再把 API 限制於上面兩項。請勿使用伺服器金鑰，勿在聊天傳送金鑰。
3. 在 GitHub 儲存庫的 **Settings → Secrets and variables → Actions** 新增 Repository secret `GOOGLE_MAPS_BROWSER_KEY`。在 **Settings → Pages** 將來源選為 **GitHub Actions**，再執行 **Deploy Taiwan rail website**。瀏覽器金鑰只會寫入發布產物，訪客仍可在瀏覽器看到，因此須先設定網站與 API 限制。
4. 地點建議僅用於在 Google 地圖上導引視角，使用者確認的地圖位置或手動填入的座標才用於篩選本站班次。詳見[位置資料及隱私](location-privacy.html)。

## 本機與合併

- 執行 `node --test tests/*.test.mjs` 測試半徑、路線、轉乘門檻、跨日及實際日期資料。
- 安裝 `requests` 後，用 `python -m unittest discover -s tests` 測試資料轉換。
- 在此目錄執行 `python -m http.server 8000`，以瀏覽器開啟 `http://localhost:8000`。請勿直接雙擊 `index.html`，因瀏覽器會阻擋本機檔案讀取 JSON 及背景計算模組。班次須有對應日期檔，Google 地圖需網路。
- 部署從 `main` 讀取最新版，原有的時刻表工作成功後會重新部署。請在正式網址驗證地名建議、地圖選點及班次結果。地圖載入失敗時仍可外開 Google 地圖並貼上座標。
