# 臺北信義區路口監視器地圖（iOS PWA + 補幀與畫質修復骨架）

以 `BOT134`（134-松仁松壽）為起點的互動式路口監視器地圖專案，包含：

- **`index.html` / `styles.css` / `app.js` / `manifest.json`**：使用 Leaflet + OpenStreetMap（CARTO Dark）的響應式地圖網頁，支援 iOS Safari「加入主畫面」當成 App 使用。
- **`cameras.json`**：信義區 23 支路口監視器（座標依路口幾何與 `tw.live` 鄰近距離估算）。
- **`import_taipei_csv.py`**：可將[臺北市資料大平臺「臺北市CCTV設施」](https://data.taipei/dataset/detail?id=50a5c4ec-9515-4c30-b83f-30b66e37053d)的官方 CSV 轉成 `cameras.json`，取得官方精確 WGS84 座標。
- **`enhance_server.py`**：FastAPI + OpenCV 代理後端骨架，支援即時畫質強化（CLAHE 夜間提亮 + 銳化）與補幀（並預留 RIFE / Real-ESRGAN 模型接點）。

## 本機啟動前端

```bash
cd taipei-cctv-map
python3 -m http.server 8080
```

在同一個 Wi-Fi 下的 iPhone Safari 開啟 `http://<電腦區網IP>:8080`，點選「分享 → 加入主畫面」即可像 App 一樣使用。

## 匯入官方精確座標

```bash
python3 import_taipei_csv.py 臺北市CCTV設施.csv cameras.json
```

## 啟動補幀與畫質修復代理後端

```bash
pip install fastapi uvicorn opencv-python numpy
uvicorn enhance_server:app --host 0.0.0.0 --port 8000
```

在網頁中的「即時影像與畫質修復」欄位貼上：

```
http://<電腦區網IP>:8000/stream?src=<授權串流網址>&enhance=true&interp=true
```

> **提示**：外部 `tw.live` 網站通常不提供 CORS 標頭，瀏覽器前端無法直接對其影像像素做補幀或超解析修復；若要正式對外提供 AI 修復影像，建議先向[臺北市交通管制工程處](https://bote.gov.taipei/cp.aspx?n=8B8FFEA8353857B5)申請合法串流介接，再由後端 GPU 執行 **RIFE + Real-ESRGAN** 並轉成 **HLS (`.m3u8`)** 給 iOS Safari 原生硬解播放。
