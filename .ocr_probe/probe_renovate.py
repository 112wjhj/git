# -*- coding: utf-8 -*-
"""细粒度检测 renovate 区域：按 x 分段看红色分布"""
from PIL import Image
import fitz, io
import numpy as np

p = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
doc = fitz.open(p)
page = doc[5]
info = doc.extract_image(page.get_images()[0][0])
img = Image.open(io.BytesIO(info['image'])).convert('RGB')
arr = np.array(img)

# renovate 大致区域 x 150-260, y 88-118，按每 10px 分段
region = arr[88:118, 150:270]
r = region[:,:,0].astype(int); g = region[:,:,1].astype(int); b = region[:,:,2].astype(int)
red_mask = (r > 140) & (r-g > 50) & (r-b > 50)
for x_off in range(0, 120, 10):
    seg = red_mask[:, x_off:x_off+10]
    cnt = seg.sum()
    if cnt > 0:
        print(f'x[{150+x_off}-{150+x_off+10}] 红色={cnt}')
print('--- renovate 区域红色总数:', red_mask.sum())
doc.close()
