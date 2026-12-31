"""
即時監視器「補幀 + 畫質修復」後端骨架（FastAPI + OpenCV）

功能：
1. 解決瀏覽器直接讀取外部監視器串流時的 CORS 問題
2. 即時做基礎畫質修復（CLAHE 夜間對比強化 + Unsharp Mask 銳化）
3. 即時做基礎補幀（相鄰影格內插），並預留 RIFE / Real-ESRGAN 模型接點
4. 輸出 MJPEG（可直接給 Canvas / 瀏覽器）或搭配 FFmpeg 轉成 HLS (.m3u8) 供 iOS Safari 原生硬解

安裝：
  pip install fastapi uvicorn opencv-python numpy

啟動：
  uvicorn enhance_server:app --host 0.0.0.0 --port 8000

使用範例：
  http://你的主機:8000/stream?src=<授權串流網址>&enhance=1&interp=1
"""
import time
from typing import Generator

import cv2
import numpy as np
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

app = FastAPI(title="Taipei CCTV Enhancer Proxy")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


def enhance_frame(frame: np.ndarray) -> np.ndarray:
    """
    基礎即時畫質修復：
    - LAB 色彩空間 CLAHE（夜間提亮、去霧、增強車道線與車牌輪廓）
    - Unsharp Mask（適度銳化）
    若你有 GPU，可在此處替換成 Real-ESRGAN (NCNN/ONNX/PyTorch)。
    """
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l, a, b = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
    cl = clahe.apply(l)
    merged = cv2.merge((cl, a, b))
    enhanced = cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)

    blur = cv2.GaussianBlur(enhanced, (0, 0), sigmaX=1.2)
    sharpened = cv2.addWeighted(enhanced, 1.35, blur, -0.35, 0)
    return sharpened


def interpolate_frames(prev_f: np.ndarray, curr_f: np.ndarray, steps: int = 2):
    """
    基礎補幀（線性混合）。
    若你有 GPU，可在此處替換成 RIFE (Real-Time Intermediate Flow Estimation)。
    """
    for i in range(1, steps):
        alpha = i / steps
        yield cv2.addWeighted(prev_f, 1.0 - alpha, curr_f, alpha, 0)


def mjpeg_generator(src: str, enhance: bool, interp: bool) -> Generator[bytes, None, None]:
    cap = cv2.VideoCapture(src)
    prev_frame = None

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                time.sleep(0.2)
                continue

            if enhance:
                frame = enhance_frame(frame)

            if interp and prev_frame is not None and prev_frame.shape == frame.shape:
                for mid in interpolate_frames(prev_frame, frame, steps=2):
                    _, buf = cv2.imencode(".jpg", mid, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
                    yield (
                        b"--frame\r\n"
                        b"Content-Type: image/jpeg\r\n\r\n" + buf.tobytes() + b"\r\n"
                    )

            _, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
            yield (
                b"--frame\r\n"
                b"Content-Type: image/jpeg\r\n\r\n" + buf.tobytes() + b"\r\n"
            )
            prev_frame = frame
    finally:
        cap.release()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/stream")
def stream(
    src: str = Query(..., description="已取得授權的 CCTV 串流網址（RTSP / HTTP MJPEG / HLS）"),
    enhance: bool = Query(True, description="是否啟用畫質修復（CLAHE + 銳化）"),
    interp: bool = Query(True, description="是否啟用補幀"),
):
    return StreamingResponse(
        mjpeg_generator(src, enhance=enhance, interp=interp),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
