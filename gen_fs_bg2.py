# -*- coding: utf-8 -*-
"""
生成"去你的岛"全屏阅读器背景图 v2（750x1334）
★ 明亮梦幻风：浅蓝紫渐变天空 + 太阳/月亮（右上角，避开文字） + 云朵 + 海面 + 千纸鹤
★ 文字区（中上部）保持深色底，保证白字可读
★ 底部金句区暗化处理
"""
from PIL import Image, ImageDraw, ImageFilter
import random

W, H = 750, 1334
OUT = 'miniprogram/images/fs_bg_qunidao.png'

# 1. 明亮渐变天空（浅蓝 → 淡紫 → 暖橙）
img = Image.new('RGB', (W, H))
d = ImageDraw.Draw(img)
top = (92, 124, 190)     # 浅蓝 #5C7CBE
mid = (156, 158, 210)    # 淡紫 #9C9ED2
bot = (230, 190, 200)    # 暖粉 #E6BEC8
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

# 2. 云朵（柔和白色）
def draw_cloud(d, cx, cy, scale, alpha):
    for ox, oy, orr in [(-50, 0, 30), (0, -15, 36), (40, 0, 28), (15, 12, 30)]:
        d.ellipse([cx + ox * scale - orr * scale, cy + oy * scale - orr * scale,
                   cx + ox * scale + orr * scale, cy + oy * scale + orr * scale],
                  fill=(255, 255, 255, alpha))
clouds = Image.new('RGBA', (W, H), (0, 0, 0, 0))
cd = ImageDraw.Draw(clouds)
draw_cloud(cd, 120, 260, 1.0, 70)
draw_cloud(cd, 320, 180, 0.7, 55)
draw_cloud(cd, 600, 320, 1.2, 60)
draw_cloud(cd, 200, 500, 0.9, 50)
draw_cloud(cd, 480, 560, 0.8, 45)
clouds = clouds.filter(ImageFilter.GaussianBlur(2))
img.paste(clouds, (0, 0), clouds)

# 3. 暖阳/月亮（右上角，避开中央文字区）
sx, sy, sr = W - 110, 200, 52
sun = Image.new('RGBA', (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(sun)
# 光晕
for i in range(4):
    a = 60 - i * 12
    sd.ellipse([sx - sr - i * 14, sy - sr - i * 14, sx + sr + i * 14, sy + sr + i * 14],
               fill=(255, 236, 190, a))
sd.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(255, 235, 180, 240))
sun = sun.filter(ImageFilter.GaussianBlur(1))
img.paste(sun, (0, 0), sun)

# 4. 海面（浅色，波光）
sea_y = int(H * 0.60)
sea = Image.new('RGBA', (W, H - sea_y), (0, 0, 0, 0))
sdd = ImageDraw.Draw(sea)
for i in range(H - sea_y):
    t = i / (H - sea_y)
    r = int(180 - 90 * t)
    g = int(190 - 100 * t)
    b = int(220 - 120 * t)
    sdd.line([(0, i), (W, i)], fill=(r, g, b, 255))
sea = sea.filter(ImageFilter.GaussianBlur(2))
img.paste(sea, (0, sea_y), sea)

# 5. 波光（右上角光柱，但保持在文字区下方，避免遮字）
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
for i in range(60):
    y = sea_y + 10 + i * 4
    wdt = 50 - i * 0.6
    if wdt <= 5: break
    alpha = int(50 - i * 0.6)
    if alpha <= 0: break
    gd.ellipse([sx - wdt, y - 2, sx + wdt, y + 2], fill=(255, 240, 200, alpha))
glow = glow.filter(ImageFilter.GaussianBlur(4))
img.paste(glow, (0, 0), glow)

# 6. 远山小岛（中景，柔和的深蓝紫色剪影）
isle = Image.new('RGBA', (W, H), (0, 0, 0, 0))
idd = ImageDraw.Draw(isle)
base_y = sea_y + 8
island_x = W * 0.3
idd.polygon([
    (island_x - 170, base_y + 55),
    (island_x - 60, base_y - 25),
    (island_x - 8, base_y - 55),
    (island_x + 35, base_y - 15),
    (island_x + 95, base_y - 35),
    (island_x + 170, base_y + 55)
], fill=(70, 85, 130, 255))
# 树
idd.polygon([(island_x + 15, base_y - 55), (island_x + 15, base_y - 100), (island_x + 42, base_y - 55)],
            fill=(70, 85, 130, 255))
img.paste(isle, (0, 0), isle)

# 7. 千纸鹤（白色，海面上方）
for hx, hy, hs in [(W*0.72, sea_y-20, 1.0), (W*0.8, sea_y+20, 0.7), (W*0.62, sea_y+50, 0.55)]:
    crane = Image.new('RGBA', (60, 40), (0, 0, 0, 0))
    cd2 = ImageDraw.Draw(crane)
    cx, cy = 30, 20
    cd2.polygon([(cx, cy-14), (cx+10, cy), (cx, cy+14), (cx-10, cy)], fill=(255, 255, 255, 200))
    cd2.polygon([(cx, cy-4), (cx+18, cy-12), (cx+10, cy)], fill=(255, 255, 255, 170))
    cd2.polygon([(cx, cy-4), (cx-18, cy-12), (cx-10, cy)], fill=(255, 255, 255, 170))
    crane = crane.filter(ImageFilter.GaussianBlur(1))
    img.paste(crane, (int(hx - 30), int(hy - 20)), crane)

# 8. 中上部文字区暗化（保证白字可读）：从标题到正文区
dark = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dd = ImageDraw.Draw(dark)
# 渐变暗化：从 y=100 到 y=H，越往下越暗（但底部保持一点亮）
for i in range(H - 100):
    y = 100 + i
    t = i / (H - 100)
    alpha = int(120 + 120 * t)  # 120 → 240（文字区更深，白字更清晰）
    dd.line([(0, y), (W, y)], fill=(20, 25, 50, alpha))
img.paste(dark, (0, 0), dark)

# 9. 顶部轻微暗化（状态栏）
topdark = Image.new('RGBA', (W, H), (0, 0, 0, 0))
td = ImageDraw.Draw(topdark)
for i in range(100):
    alpha = int(100 * (1 - i / 100))
    td.line([(0, i), (W, i)], fill=(0, 0, 0, alpha))
img.paste(topdark, (0, 0), topdark)

img.save(OUT)
# 亮度验证
import numpy as np
arr = np.array(img.convert('L'))
print(f'✅ 背景图已生成: {OUT}')
print(f'平均亮度: {arr.mean():.1f} (改前 35)')
print(f'文字区亮度: {arr[200:900, 100:650].mean():.1f}')
