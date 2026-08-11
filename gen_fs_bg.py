# -*- coding: utf-8 -*-
"""
生成"去你的岛"全屏阅读器背景图（750x1334 小程序全屏尺寸）
唯美夜景：深蓝紫渐变天空 + 月亮 + 海面 + 千纸鹤剪影 + 远山
纯程序绘制，稳定可靠（不依赖 AI 生图）
"""
from PIL import Image, ImageDraw, ImageFilter
import math, os

W, H = 750, 1334
OUT = 'miniprogram/images/fs_bg_qunidao.png'

# 1. 深蓝紫渐变天空
img = Image.new('RGB', (W, H))
d = ImageDraw.Draw(img)
top = (15, 23, 42)      # 深蓝 #0F172A
mid = (46, 34, 88)      # 紫 #2E2258
bot = (88, 52, 120)     # 暗紫红 #583478
for y in range(H):
    t = y / H
    if t < 0.55:
        r = top[0] + (mid[0] - top[0]) * (t / 0.55)
        g = top[1] + (mid[1] - top[1]) * (t / 0.55)
        b = top[2] + (mid[2] - top[2]) * (t / 0.55)
    else:
        tt = (t - 0.55) / 0.45
        r = mid[0] + (bot[0] - mid[0]) * tt
        g = mid[1] + (bot[1] - mid[1]) * tt
        b = mid[2] + (bot[2] - mid[2]) * tt
    d.line([(0, y), (W, y)], fill=(int(r), int(g), int(b)))

# 2. 星星
import random
random.seed(42)
for _ in range(80):
    x = random.randint(0, W)
    y = random.randint(0, int(H * 0.4))
    r = random.choice([1, 1, 1, 2])
    alpha = random.randint(100, 220)
    d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, alpha))

# 3. 月亮（暖黄色）
mx, my, mr = W - 120, 200, 46
moon = Image.new('RGBA', (W, H), (0, 0, 0, 0))
md = ImageDraw.Draw(moon)
md.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=(255, 224, 178, 220))
md.ellipse([mx - mr * 0.85, my - mr * 0.8, mx + mr * 0.85, my + mr * 0.8], fill=(255, 236, 200, 200))
moon = moon.filter(ImageFilter.GaussianBlur(3))
img.paste(moon, (0, 0), moon)

# 4. 海面（下半部，深色带月光倒影）
sea_y = int(H * 0.62)
sea = Image.new('RGBA', (W, H - sea_y), (0, 0, 0, 0))
sd = ImageDraw.Draw(sea)
for i in range(H - sea_y):
    t = i / (H - sea_y)
    # 从暗紫红到更深的蓝
    r = int(70 - 30 * t)
    g = int(40 - 15 * t)
    b = int(100 - 25 * t)
    sd.line([(0, i), (W, i)], fill=(r, g, b, 255))
sea = sea.filter(ImageFilter.GaussianBlur(2))
img.paste(sea, (0, sea_y), sea)

# 5. 月亮在海面的光柱倒影
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for i in range(80):
    y = sea_y + 10 + i * 4
    wdt = 40 - i * 0.4
    if wdt <= 4: break
    alpha = 60 - i
    if alpha <= 0: break
    gd.ellipse([mx - wdt, y - 2, mx + wdt, y + 2], fill=(255, 224, 178, alpha))
glow = glow.filter(ImageFilter.GaussianBlur(4))
img.paste(glow, (0, 0), glow)

# 6. 远山剪影（左侧小岛）
isle = Image.new('RGBA', (W, H), (0, 0, 0, 0))
idd = ImageDraw.Draw(isle)
# 小岛轮廓
island_x = W * 0.28
base_y = sea_y + 10
idd.polygon([
    (island_x - 160, base_y + 60),
    (island_x - 60, base_y - 30),
    (island_x - 10, base_y - 60),
    (island_x + 30, base_y - 20),
    (island_x + 90, base_y - 40),
    (island_x + 160, base_y + 60)
], fill=(10, 14, 30, 255))
# 岛上小树剪影
idd.polygon([(island_x + 10, base_y - 60), (island_x + 10, base_y - 110), (island_x + 40, base_y - 60)], fill=(10, 14, 30, 255))
img.paste(isle, (0, 0), isle)

# 7. 千纸鹤剪影（海面远处，白色小点）
for hx, hy, hs in [(W*0.7, sea_y+40, 1.0), (W*0.78, sea_y+70, 0.7), (W*0.64, sea_y+90, 0.55)]:
    # 简化千纸鹤：三角+翅膀
    crane = Image.new('RGBA', (60, 40), (0, 0, 0, 0))
    cd = ImageDraw.Draw(crane)
    cx, cy = 30, 20
    # 身体（菱形）
    cd.polygon([(cx, cy-14), (cx+10, cy), (cx, cy+14), (cx-10, cy)], fill=(200, 210, 230, 160))
    # 翅膀
    cd.polygon([(cx, cy-4), (cx+18, cy-12), (cx+10, cy)], fill=(200, 210, 230, 130))
    cd.polygon([(cx, cy-4), (cx-18, cy-12), (cx-10, cy)], fill=(200, 210, 230, 130))
    crane = crane.filter(ImageFilter.GaussianBlur(1))
    img.paste(crane, (int(hx - 30), int(hy - 20)), crane)

# 8. 底部暗化（文字可读）
dark = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dd = ImageDraw.Draw(dark)
for i in range(300):
    y = H - i
    alpha = int(180 * (i / 300))
    dd.line([(0, y), (W, y)], fill=(0, 0, 0, alpha))
img.paste(dark, (0, 0), dark)

# 顶部也轻微暗化（状态栏区域）
topdark = Image.new('RGBA', (W, H), (0, 0, 0, 0))
td = ImageDraw.Draw(topdark)
for i in range(120):
    alpha = int(120 * (1 - i / 120))
    td.line([(0, i), (W, i)], fill=(0, 0, 0, alpha))
img.paste(topdark, (0, 0), topdark)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
img.save(OUT)
print(f'✅ 背景图已生成: {OUT} ({W}x{H})')
