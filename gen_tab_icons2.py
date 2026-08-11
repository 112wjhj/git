# -*- coding: utf-8 -*-
"""
TabBar 图标细线条化 v2：
- home / article：改细（5px 线宽）
- sprout：保持原细线条（7px 线宽，接近原 18% 实心占比）
"""
from PIL import Image, ImageDraw
import os

OUT = '.tab_icons_new2'
os.makedirs(OUT, exist_ok=True)
S = 88
COLOR_INACTIVE = (156, 163, 175, 255)
COLOR_ACTIVE = (99, 102, 241, 255)
LW_FINE = 5     # home/article 细线
LW_SPROUT = 7   # sprout 保持适中


def save(img, name, color):
    px = img.load()
    w, h = img.size
    for x in range(w):
        for y in range(h):
            r, g, b, a = px[x, y]
            if a > 128:
                px[x, y] = (color[0], color[1], color[2], a)
    img.save(f'{OUT}/{name}.png')


def draw_home(color, lw):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.line([(16, 42), (44, 14), (72, 42)], fill=color, width=lw, joint='curve')
    d.rectangle([(22, 42), (66, 72)], outline=color, width=lw)
    d.rectangle([(39, 55), (49, 72)], outline=color, width=lw)
    return img


def draw_article(color, lw):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([(26, 12), (62, 76)], outline=color, width=lw)
    d.line([(62, 12), (62, 32), (42, 32)], fill=color, width=lw)
    d.line([(34, 44), (54, 44)], fill=color, width=lw)
    d.line([(34, 54), (54, 54)], fill=color, width=lw)
    d.line([(34, 64), (48, 64)], fill=color, width=lw)
    return img


def draw_sprout(color, lw):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.line([(44, 74), (44, 46)], fill=color, width=lw)
    d.arc([(20, 32), (46, 58)], 90, 270, fill=color, width=lw)
    d.arc([(42, 32), (68, 58)], 270, 90, fill=color, width=lw)
    return img


for name, color in [('inactive', COLOR_INACTIVE), ('active', COLOR_ACTIVE)]:
    save(draw_home(color, LW_FINE), f'home-{name}', color)
    save(draw_article(color, LW_FINE), f'article-{name}', color)
    save(draw_sprout(color, LW_SPROUT), f'sprout-{name}', color)

for f in sorted(os.listdir(OUT)):
    img = Image.open(f'{OUT}/{f}').convert('RGBA')
    px = img.load(); w, h = img.size
    solid = sum(1 for x in range(0, w, 2) for y in range(0, h, 2) if px[x, y][3] > 128)
    total = (w // 2) * (h // 2)
    print(f'{f}: 实心占比 {solid * 100 // total}%')

print('完成')
