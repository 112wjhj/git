# -*- coding: utf-8 -*-
"""
重新生成 TabBar 细线条图标（与 sprout 18% 实心占比统一）
- home: 房子轮廓（细线条）
- article: 文档带折角（细线条）
- sprout: 嫩芽（保持原样，只是重画统一风格）
风格：蓝紫 #6366F1 线性，5px 线宽（原 8px 太粗），88x88
"""
from PIL import Image, ImageDraw
import os

OUT = '.tab_icons_new'
os.makedirs(OUT, exist_ok=True)
S = 88
COLOR_INACTIVE = (156, 163, 175, 255)   # 灰 #9CA3AF
COLOR_ACTIVE = (99, 102, 241, 255)      # 蓝紫 #6366F1
LW = 5  # 细线条（原图标约 8-10px）


def save(img, name, color):
    # 上色：原图是单色，把非透明像素替换为目标色
    px = img.load()
    w, h = img.size
    for x in range(w):
        for y in range(h):
            r, g, b, a = px[x, y]
            if a > 128:
                px[x, y] = (color[0], color[1], color[2], a)
    img.save(f'{OUT}/{name}.png')


# ===== home: 房子（屋顶 + 墙体，细线） =====
def draw_home(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 屋顶（尖顶）
    d.line([(16, 40), (44, 14), (72, 40)], fill=color, width=LW, joint='curve')
    # 墙体
    d.rectangle([(22, 40), (66, 72)], outline=color, width=LW)
    # 门
    d.rectangle([(39, 55), (49, 72)], outline=color, width=LW)
    return img


# ===== article: 文档带折角（细线） =====
def draw_article(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 纸面
    d.rectangle([(26, 12), (62, 76)], outline=color, width=LW)
    # 折角（右上）
    d.line([(62, 12), (62, 32), (42, 32)], fill=color, width=LW)
    # 文字线
    d.line([(34, 42), (54, 42)], fill=color, width=LW)
    d.line([(34, 52), (54, 52)], fill=color, width=LW)
    d.line([(34, 62), (48, 62)], fill=color, width=LW)
    return img


# ===== sprout: 嫩芽（细线，保持原形状） =====
def draw_sprout(color):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 茎
    d.line([(44, 74), (44, 44)], fill=color, width=LW)
    # 左叶
    d.arc([(18, 30), (46, 56)], 90, 270, fill=color, width=LW)
    # 右叶
    d.arc([(42, 30), (70, 56)], 270, 90, fill=color, width=LW)
    return img


for name, color in [('inactive', COLOR_INACTIVE), ('active', COLOR_ACTIVE)]:
    save(draw_home(color), f'home-{name}', color)
    save(draw_article(color), f'article-{name}', color)
    save(draw_sprout(color), f'sprout-{name}', color)

# 输出实心占比（验证细线条）
for f in sorted(os.listdir(OUT)):
    img = Image.open(f'{OUT}/{f}').convert('RGBA')
    px = img.load(); w, h = img.size
    solid = sum(1 for x in range(0, w, 2) for y in range(0, h, 2) if px[x, y][3] > 128)
    total = (w // 2) * (h // 2)
    print(f'{f}: 实心占比 {solid * 100 // total}%')

print('完成')
