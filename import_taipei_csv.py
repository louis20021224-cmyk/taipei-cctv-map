"""
將臺北市資料大平臺「臺北市CCTV設施」CSV 轉成 cameras.json。
資料集來源：https://data.taipei/dataset/detail?id=50a5c4ec-9515-4c30-b83f-30b66e37053d

用法：
  python3 import_taipei_csv.py taipei_cctv.csv cameras.json
"""
import csv
import json
import re
import sys
from pathlib import Path


def infer_zone(name: str) -> str:
    if any(k in name for k in ("松壽", "松高", "松智", "松仁", "市府", "101")):
        return "core"
    if "基隆" in name:
        return "keelung"
    if "信義" in name:
        return "xinyi"
    if "光復" in name:
        return "guangfu"
    return "zhongxiao"


def convert(csv_path: Path, out_path: Path) -> None:
    items = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            raw_name = (row.get("攝影機編號位置") or "").strip()
            lng_str = (row.get("WGSX(WGS84經度座標)") or row.get("WGSX") or "").strip()
            lat_str = (row.get("WGSY(WGS84緯度座標)") or row.get("WGSY") or "").strip()
            if not raw_name or not lng_str or not lat_str:
                continue

            m = re.search(r"(\d{3})", raw_name)
            cam_id = f"BOT{m.group(1)}" if m else raw_name
            items.append({
                "id": cam_id,
                "name": raw_name,
                "zone": infer_zone(raw_name),
                "corridor": "臺北市交通管制工程處",
                "lat": float(lat_str),
                "lng": float(lng_str),
                "note": "官方 CSV 匯入座標"
            })

    out_path.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"已匯出 {len(items)} 支監視器至 {out_path}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("用法：python3 import_taipei_csv.py <input.csv> <output.json>")
        sys.exit(1)
    convert(Path(sys.argv[1]), Path(sys.argv[2]))
