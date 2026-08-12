# -*- coding: utf-8 -*-
"""分析例句结构：看"考/例"标记后的英文例句和中文翻译如何配对"""
import json

with open(r'D:\七遍词\.ocr_probe\ocr_all.json', encoding='utf-8') as f:
    items = json.load(f)

items.sort(key=lambda r: (r['page'], r['y'], r['x']))
# 看 21 页 y 340-440 区域（fluctuate 词条的例句区）
print('=== 第21页 y340-450 区域（fluctuate 例句）===')
for r in items:
    if r['page'] == 21 and 330 <= r['y'] <= 450:
        print(f"y{r['y']} x{r['x']} red={r['red']:.3f} [{r['text'][:70]}]")
print('\n=== 第21页 y640-720（enforce 例句区）===')
for r in items:
    if r['page'] == 21 and 640 <= r['y'] <= 720:
        print(f"y{r['y']} x{r['x']} red={r['red']:.3f} [{r['text'][:70]}]")
