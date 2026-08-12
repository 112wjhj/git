# -*- coding: utf-8 -*-
"""
全量 OCR 刘晓艳《你还在背单词吗？》333 页
输出: .ocr_probe/ocr_all.json — [{page, y, x, text, conf, red_ratio}]
用法: python ocr_all.py [起始页] [结束页]（支持断点续跑）
"""
import sys, os, json, time
from rapidocr_onnxruntime import RapidOCR
from PIL import Image
import fitz, io
import numpy as np

PDF = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
OUT = r'D:\七遍词\.ocr_probe\ocr_all.json'
CHUNK = 10  # 每 10 页存一次盘（防崩丢数据）

start = int(sys.argv[1]) if len(sys.argv) > 1 else 0
end = int(sys.argv[2]) if len(sys.argv) > 2 else 333

# 断点续跑：已有结果则加载
all_results = []
if os.path.exists(OUT):
    with open(OUT, encoding='utf-8') as f:
        all_results = json.load(f)
    existing_pages = set(r['page'] for r in all_results)
else:
    existing_pages = set()
print(f'已有 {len(existing_pages)} 页结果，从第 {start} 页开始')

doc = fitz.open(PDF)
ocr = RapidOCR()
t_all = time.time()
buf = []

def flush():
    global buf, all_results
    # ★ 修复：flush 时把 buf 并入 all_results（之前只写 buf 导致前面批次丢失）
    all_results.extend(buf)
    buf = []
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(all_results, f, ensure_ascii=False)
    print(f'  💾 已保存 {len(all_results)} 条文本块', end='\r')

for i in range(start, end):
    if i in existing_pages:
        continue
    try:
        page = doc[i]
        imgs = page.get_images()
        if not imgs:
            continue
        info = doc.extract_image(imgs[0][0])
        img = Image.open(io.BytesIO(info['image'])).convert('RGB')
        arr = np.array(img)
        result, _ = ocr(arr)
        if not result:
            continue
        # 计算每块红占比
        for line in result:
            box = line[0]
            text = line[1]
            conf = line[2]
            xs = [pt[0] for pt in box]; ys = [pt[1] for pt in box]
            x1, y1, x2, y2 = int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))
            # 红占比
            region = arr[y1:y2, x1:x2]
            red = 0.0
            if region.size > 0:
                r = region[:,:,0].astype(int); g = region[:,:,1].astype(int); b = region[:,:,2].astype(int)
                red = float(((r > 140) & (r-g > 50) & (r-b > 50)).sum()) / (region.shape[0]*region.shape[1])
            buf.append({
                'page': i + 1,  # 1-based
                'y': y1, 'x': x1, 'y2': y2, 'x2': x2,
                'text': text, 'conf': round(float(conf), 3),
                'red': round(red, 4)
            })
        if (i + 1) % CHUNK == 0:
            flush()
    except Exception as e:
        print(f'\n⚠️ 第{i+1}页错误: {e}')
    if (i + 1) % 20 == 0:
        print(f'⏱ 已处理 {i+1}/{end} 页，耗时 {time.time()-t_all:.0f}s')

flush()
doc.close()
print(f'\n✅ 全部完成: {len(all_results)+len(buf)} 条文本块，总耗时 {time.time()-t_all:.0f}s')
