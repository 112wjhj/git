# -*- coding: utf-8 -*-
"""探测红字检测：验证 OCR 坐标区域是否对应红色文字"""
from rapidocr_onnxruntime import RapidOCR
from PIL import Image
import fitz, io
import numpy as np

p = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
doc = fitz.open(p)
page = doc[5]
info = doc.extract_image(page.get_images()[0][0])
img = Image.open(io.BytesIO(info['image'])).convert('RGB')
arr = np.array(img)

def red_ratio(x1, y1, x2, y2):
    region = arr[y1:y2, x1:x2]
    if region.size == 0: return 0.0
    r = region[:,:,0].astype(int)
    g = region[:,:,1].astype(int)
    b = region[:,:,2].astype(int)
    red_mask = (r > 140) & (r - g > 50) & (r - b > 50)
    return round(float(red_mask.sum()) / max(1, region.shape[0]*region.shape[1]), 3)

# 用 OCR 拿准确坐标
ocr = RapidOCR()
result, _ = ocr(arr)
for line in result[:12]:
    box = line[0]
    text = line[1]
    xs = [pt[0] for pt in box]; ys = [pt[1] for pt in box]
    x1, y1, x2, y2 = int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))
    ratio = red_ratio(x1, y1, x2, y2)
    print(f'[{x1},{y1}] 红占比={ratio:.3f} "{text}"')
doc.close()
