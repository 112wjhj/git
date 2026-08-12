# -*- coding: utf-8 -*-
"""
生成"去你的岛"全屏阅读器背景图 v3（750x1334）
★ 温暖治愈日落风：暖橙→蜜桃→淡紫渐变天空 + 落日 + 远山剪影 + 海面波光 + 飞鸟
★ 顶部/底部深色处理：文字区（中上部）白字可读，底部金句区暗化
★ 太阳/飞鸟避开中央文字区
"""
from PIL import Image, ImageDraw, ImageFilter
import math

W, H = 750, 1334
OUT = 'miniprogram/images/fs_bg_qunidao.png'

# 1. 日落渐变天空（暖橙 → 蜜桃 → 淡紫）
img = Image.new('RGB', (W, H))
d = ImageDraw.Draw(img)
top = (120, 168, 210)     # 顶部淡蓝 #78A8D2（天空留白，清爽）
mid = (240, 180, 150)     # 蜜桃 #F0B496
bot = (250, 210, 170)     # 暖杏 #FAD2AA
for y in range(H):
    t = y / H
    if t < 0.35:
        k = t / 0.35
        r = top[0] + (mid[0] - top[0]) * k
        g = top[1] + (mid[1] - top[1]) * k
        b = top[2] + (mid[2] - top[2]) * k
    else:
        k = (t - 0.35) / 0.65
        r = mid[0] + (bot[0] - mid[0]) * k
        g = mid[1] + (bot[1] - mid[1]) * k
        b = mid[2] + (bot[2] - mid[2]) * k
    d.line([(0, y), (W, y)], fill=(int(r), int(g), int(b)))

# 2. 云朵（柔和，低透明度，避开中央文字区——文字在 x 60-690, y 300-900）
def draw_cloud(dr, cx, cy, scale, alpha):
    for ox, oy, orr in [(-50, 0, 30), (0, -15, 36), (40, 0, 28), (15, 12, 30)]:
        dr.ellipse([cx + ox * scale - orr * scale, cy + oy * scale - orr * scale,
                    cx + ox * scale + orr * scale, cy + oy * scale + orr * scale],
                   fill=(255, 255, 255, alpha))
clouds = Image.new('RGBA', (W, H), (0, 0, 0, 0))
cd = ImageDraw.Draw(clouds)
draw_cloud(cd, 110, 180, 1.0, 60)
draw_cloud(cd, 340, 120, 0.7, 45)
draw_cloud(cd, 620, 220, 0.9, 55)
draw_cloud(cd, 190, 260, 0.8, 40)
draw_cloud(cd, 560, 420, 0.6, 35)
clouds = clouds.filter(ImageFilter.GaussianBlur(2))
img.paste(clouds, (0, 0), clouds)

# 3. 落日（右上偏中，光晕柔和，避开标题区）
sx, sy, sr = W - 160, 460, 60
sun = Image.new('RGBA', (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(sun)
for i in range(5):
    a = 70 - i * 13
    sd.ellipse([sx - sr - i * 16, sy - sr - i * 16, sx + sr + i * 16, sy + sr + i * 16],
               fill=(255, 220, 160, a))
sd.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(255, 205, 130, 250))
sun = sun.filter(ImageFilter.GaussianBlur(1))
img.paste(sun, (0, 0), sun)

# 4. 远山剪影（底部深色，两三层增加层次感）
mountains = Image.new('RGBA', (W, H), (0, 0, 0, 0))
md = ImageDraw.Draw(mountains)
# 远山（浅紫灰）
md.polygon([(0, 1050), (120, 940), (260, 1020), (400, 900), (540, 1030), (750, 950), (750, 1334), (0, 1334)],
           fill=(90, 100, 130, 200))
# 近岛（深蓝灰，中央是"岛"）
md.polygon([(0, 1150), (180, 1040), (375, 1010), (570, 1050), (750, 1120), (750, 1334), (0, 1334)],
           fill=(60, 70, 95, 230))
mountains = mountains.filter(ImageFilter.GaussianBlur(1))
img.paste(mountains, (0, 0), mountains)

# 5. 海面（深色渐变，从远山到底部越来越深——文字区下方）
sea_y = 1000
sea = Image.new('RGBA', (W, H - sea_y), (0, 0, 0, 0))
sdd = ImageDraw.Draw(sea)
for i in range(H - sea_y):
    t = i / (H - sea_y)
    r = int(120 - 70 * t)
    g = int(130 - 75 * t)
    b = int(165 - 90 * t)
    sdd.line([(0, i), (W, i)], fill=(r, g, b, 255))
sea = sea.filter(ImageFilter.GaussianBlur(2))
img.paste(sea, (0, sea_y), sea)

# 6. 海面波光（落日下的光柱，右下方）
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for i in range(50):
    y = sea_y + 15 + i * 5
    wdt = 60 - i * 0.8
    a = 50 - i * 0.7
    if wdt > 4 and a > 5:
        gd.ellipse([sx - wdt / 2, y - 3, sx + wdt / 2, y + 3], fill=(255, 220, 150, int(a)))
glow = glow.filter(ImageFilter.GaussianBlur(2))
img.paste(glow, (0, 0), glow)

# 7. 飞鸟（右上天空，三点剪影，避开文字）
birds = Image.new('RGBA', (W, H), (0, 0, 0, 0))
bd = ImageDraw.Draw(birds)
def draw_bird(dr, bx, by, s):
    dr.arc([bx - 18 * s, by - 8 * s, bx, by + 8 * s], 200, 340, fill=(50, 55, 70, 200), width=3)
    dr.arc([bx, by - 8 * s, bx + 18 * s, by + 8 * s], 200, 340, fill=(50, 55, 70, 200), width=3)
draw_bird(bd, 130, 420, 1.0)
draw_bird(bd, 175, 400, 0.7)
draw_bird(bd, 100, 450, 0.6)
img.paste(birds, (0, 0), birds)

# 8. 整体文字区暗化（保证白字可读：中上部 y 300-950 加深，底部金句区 y 1050+ 深）
overlay = Image.new('RGBA', (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(overlay)
# 顶部标题区（y 280-380）加深
od.rectangle([40, 280, 710, 380], fill=(30, 40, 60, 90))
# 正文区（y 400-950）加深——白字可读（背景太亮，需压到 ~120 亮度）
od.rectangle([40, 380, 710, 960], fill=(25, 35, 55, 130))
# 底部金句区（y 1150-1334）加深
od.rectangle([30, 1150, 720, 1334], fill=(20, 25, 40, 140))
overlay = overlay.filter(ImageFilter.GaussianBlur(3))
img.paste(overlay, (0, 0), overlay)

img.save(OUT, 'PNG')
print('✅ 已生成 v3 日落风背景图:', OUT)

# 亮度检查
import numpy as np
arr = np.array(img.convert('L'))
print('整体平均亮度:', round(arr.mean(), 1))
print('正文区(y400-950)亮度:', round(arr[400:950].mean(), 1))
print('金句区(y1150+)亮度:', round(arr[1150:].mean(), 1))
