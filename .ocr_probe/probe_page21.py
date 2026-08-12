# -*- coding: utf-8 -*-
"""快速查看已 OCR 页面的标红词，校准阈值"""
import json, re

with open(r'D:\七遍词\.ocr_probe\ocr_all.json', encoding='utf-8') as f:
    items = json.load(f)

items.sort(key=lambda r: (r['page'], r['y'], r['x']))
WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'\- ]*$")

# 打印 21 页全部文本块（含 red 值），观察标红规律
for r in items:
    if r['page'] == 21:
        t = r['text'].strip()
        marker = '🔴' if r['red'] >= 0.015 else '  '
        print(f"{marker} y{r['y']:4d} x{r['x']:4d} red={r['red']:.3f} {t[:60]}")
