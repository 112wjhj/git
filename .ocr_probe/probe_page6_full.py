# -*- coding: utf-8 -*-
"""看第6页完整 OCR 文本（含例句），理解版面结构"""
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
ocr = RapidOCR()
result, _ = ocr(arr)
# 按 y 坐标排序输出全部
lines = []
for line in result:
    box = line[0]
    xs = [pt[0] for pt in box]; ys = [pt[1] for pt in box]
    lines.append((int(min(ys)), int(min(xs)), int(max(ys)), line[1], line[2]))
lines.sort()
for y1, x1, y2, text, conf in lines:
    print(f'y[{y1}-{y2}] x[{x1}] conf={conf:.2f} {text}')
doc.close()
