# -*- coding: utf-8 -*-
"""分析整页红色像素分布，找所有红色文字块的坐标"""
from PIL import Image
import fitz, io
import numpy as np

p = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
doc = fitz.open(p)
page = doc[5]
info = doc.extract_image(page.get_images()[0][0])
img = Image.open(io.BytesIO(info['image'])).convert('RGB')
arr = np.array(img)
h, w = arr.shape[:2]

r = arr[:,:,0].astype(int); g = arr[:,:,1].astype(int); b = arr[:,:,2].astype(int)
red_mask = (r > 140) & (r - g > 50) & (r - b > 50)

# 按行找红色像素的 y 分布（聚成行）
ys = np.where(red_mask.sum(axis=1) > 3)[0]
print(f'红色像素总行数: {len(ys)}')
# 聚类成文本行
if len(ys) > 0:
    rows = []
    start = ys[0]; prev = ys[0]
    for y in ys[1:]:
        if y - prev > 8:
            rows.append((start, prev))
            start = y
        prev = y
    rows.append((start, prev))
    print(f'红色文本行数: {len(rows)}')
    for (y1, y2) in rows[:20]:
        # 该行的 x 范围
        xs = np.where(red_mask[y1:y2+1].sum(axis=0) > 0)[0]
        x1, x2 = xs[0], xs[-1] if len(xs) > 0 else 0
        print(f'  y[{y1}-{y2}] x[{x1}-{x2}] 高度{y2-y1}')
doc.close()
