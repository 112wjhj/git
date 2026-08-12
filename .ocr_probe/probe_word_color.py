# -*- coding: utf-8 -*-
"""精确检测 renovate vs recur 单词区域的颜色"""
from PIL import Image
import fitz, io
import numpy as np

p = r'D:\BaiduNetdiskDownload\27刘晓艳《你还在背单词吗？》.pdf'
doc = fitz.open(p)
page = doc[5]
info = doc.extract_image(page.get_images()[0][0])
img = Image.open(io.BytesIO(info['image'])).convert('RGB')
arr = np.array(img)

def analyze_region(x1, y1, x2, y2, label):
    region = arr[y1:y2, x1:x2]
    r = region[:,:,0].astype(int); g = region[:,:,1].astype(int); b = region[:,:,2].astype(int)
    red = ((r > 140) & (r-g > 50) & (r-b > 50)).sum()
    dark = ((r < 100) & (g < 100) & (b < 100)).sum()
    total = region.shape[0]*region.shape[1]
    print(f'{label}: 红色={red} 黑色={dark} 总={total}')

# renovate 单词 [152,91]-[260,115]
analyze_region(150, 88, 265, 118, 'renovate(左栏词)')
# recur 单词 [643,92]-[720,118]
analyze_region(640, 88, 725, 118, 'recur(右栏词)')
# 下一行 innovate [152,426]-[240,458]
analyze_region(148, 422, 245, 460, 'innovate(左栏词)')
# incur [644,465]-[710,498]
analyze_region(640, 460, 715, 500, 'incur(右栏词)')
doc.close()
