# -*- coding: utf-8 -*-
"""生成红色蜘蛛图标（扁平风格，透明底，96x96）"""
from PIL import Image, ImageDraw

S = 96
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

RED = (226, 54, 54, 255)        # 蜘蛛侠红
DARK = (153, 27, 27, 255)       # 暗红描边/腿

cx, cy = S // 2, S // 2 + 6

# 腿（8 条，左右各 4）：用弧线感的折线
leg_w = 4
legs = [
    # (起点相对x, 起点相对y, 膝x, 膝y, 末x, 末y)
    (-8, -10, -26, -22, -38, -16),   # 左上1
    (-10, -2, -30, -6, -42, 4),      # 左中1
    (-10, 6, -30, 12, -40, 24),      # 左中2
    (-8, 14, -24, 28, -30, 40),      # 左下
]
for sx, sy, kx, ky, ex, ey in legs:
    for sign in (1, -1):
        pts = [(cx + sign * sx, cy + sy), (cx + sign * kx, cy + ky), (cx + sign * ex, cy + ey)]
        d.line(pts, fill=DARK, width=leg_w, joint='curve')

# 身体（椭圆）+ 头（小圆）
d.ellipse([cx - 14, cy - 8, cx + 14, cy + 20], fill=RED)          # 腹部
d.ellipse([cx - 9, cy - 20, cx + 9, cy - 4], fill=RED)            # 头胸部
# 腹部高光点
d.ellipse([cx - 5, cy - 2, cx + 5, cy + 8], fill=(248, 113, 113, 255))

img.save(r'd:\七遍词\miniprogram\images\icons\spider_red.png')
print('saved spider_red.png')
