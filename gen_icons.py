# -*- coding: utf-8 -*-
"""生成 Light Design 风格线性图标 PNG（蓝紫 #6366F1 描边，2x 高清 96px）"""
from PIL import Image, ImageDraw
import os

OUT = 'miniprogram/images/icons'
os.makedirs(OUT, exist_ok=True)

# 高清 2x：逻辑 48px → 输出 96px
S = 96
COLOR = '#6366F1'
W = 5  # 描边宽度(2x)

def canvas():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)

def save(img, name):
    path = os.path.join(OUT, name + '.png')
    img.save(path, 'PNG', optimize=True)
    print(f'  {name}.png  {os.path.getsize(path) // 1024}KB')

def line(d, p1, p2, w=W):
    d.line([p1, p2], fill=COLOR, width=w)

def circle(d, c, r, w=W):
    d.ellipse([c[0]-r, c[1]-r, c[0]+r, c[1]+r], outline=COLOR, width=w)

def arc(d, box, start, end, w=W):
    d.arc(box, start, end, fill=COLOR, width=w)

def rect(d, box, w=W):
    d.rectangle(box, outline=COLOR, width=w)

# ============ 图标绘制（24x24 逻辑坐标 → 2x 96px） ============
def draw_gear():
    img, d = canvas()
    # 齿轮：外圈 + 8 齿
    circle(d, (48, 48), 22)
    circle(d, (48, 48), 10)
    for i in range(8):
        a = i * 45
        import math
        x1 = 48 + 22 * math.cos(math.radians(a))
        y1 = 48 + 22 * math.sin(math.radians(a))
        x2 = 48 + 30 * math.cos(math.radians(a))
        y2 = 48 + 30 * math.sin(math.radians(a))
        line(d, (x1, y1), (x2, y2), w=4)
    save(img, 'gear')

def draw_bolt():
    img, d = canvas()
    d.polygon([(56, 8), (22, 56), (46, 56), (40, 88), (74, 40), (50, 40)], outline=COLOR, width=W)
    save(img, 'bolt')

def draw_pen():
    img, d = canvas()
    # 铅笔
    d.polygon([(14, 82), (24, 78), (72, 30), (66, 24), (18, 72)], outline=COLOR, width=W)
    line(d, (66, 24), (72, 30))
    line(d, (60, 30), (66, 24))
    save(img, 'pen')

def draw_book():
    img, d = canvas()
    rect(d, (16, 20, 46, 76))
    line(d, (46, 20), (46, 76))
    d.polygon([(46, 20), (80, 14), (80, 70), (46, 76)], outline=COLOR, width=W)
    save(img, 'book')

def draw_lock():
    img, d = canvas()
    rect(d, (20, 44, 76, 84))
    d.arc([20, 44, 76, 84], 180, 360, fill=COLOR, width=W)
    d.arc([20, 44, 76, 84], 0, 180, fill=COLOR, width=W)
    arc(d, (36, 16, 60, 44), 180, 360)
    circle(d, (48, 64), 5)
    save(img, 'lock')

def draw_target():
    img, d = canvas()
    circle(d, (48, 48), 32)
    circle(d, (48, 48), 20)
    circle(d, (48, 48), 8)
    save(img, 'target')

def draw_chat():
    img, d = canvas()
    d.polygon([(16, 20), (80, 20), (80, 64), (48, 64), (28, 80), (34, 64), (16, 64)], outline=COLOR, width=W)
    save(img, 'chat')

def draw_team():
    img, d = canvas()
    circle(d, (32, 32), 14)
    arc(d, (12, 44, 52, 88), 180, 360)
    circle(d, (66, 32), 14)
    arc(d, (46, 44, 86, 88), 180, 360)
    save(img, 'team')

def draw_chart():
    img, d = canvas()
    line(d, (16, 80), (16, 16))
    line(d, (16, 80), (84, 80))
    rect(d, (26, 44, 42, 80), w=3)
    rect(d, (46, 28, 62, 80), w=3)
    rect(d, (66, 52, 82, 80), w=3)
    save(img, 'chart')

def draw_disk():
    img, d = canvas()
    rect(d, (14, 14, 82, 82))
    rect(d, (26, 26, 70, 56))
    circle(d, (56, 66), 10)
    save(img, 'disk')

def draw_bell():
    img, d = canvas()
    d.polygon([(28, 60), (68, 60), (60, 28), (36, 28)], outline=COLOR, width=W)
    arc(d, (40, 12, 56, 30), 180, 360)
    circle(d, (48, 70), 6)
    save(img, 'bell')

def draw_speaker():
    img, d = canvas()
    d.polygon([(20, 40), (36, 40), (56, 22), (56, 74), (36, 56), (20, 56)], outline=COLOR, width=W)
    arc(d, (56, 34, 76, 62), 270, 90)
    save(img, 'speaker')

def draw_trash():
    img, d = canvas()
    line(d, (28, 26), (68, 26))
    line(d, (36, 26), (36, 18))
    line(d, (60, 26), (60, 18))
    d.polygon([(28, 26), (68, 26), (64, 82), (32, 82)], outline=COLOR, width=W)
    line(d, (42, 40), (42, 68))
    line(d, (54, 40), (54, 68))
    save(img, 'trash')

def draw_bulb():
    img, d = canvas()
    arc(d, (30, 12, 66, 52), 180, 360)
    line(d, (34, 56), (62, 56))
    line(d, (38, 66), (58, 66))
    line(d, (42, 76), (54, 76))
    line(d, (48, 56), (48, 82))
    save(img, 'bulb')

def draw_eye():
    img, d = canvas()
    arc(d, (10, 30, 86, 66), 180, 360)
    arc(d, (10, 30, 86, 66), 0, 180)
    circle(d, (48, 48), 12)
    save(img, 'eye')

def draw_image():
    img, d = canvas()
    rect(d, (14, 18, 82, 82))
    circle(d, (30, 36), 7)
    d.polygon([(14, 76), (40, 52), (56, 68), (66, 58), (82, 74)], outline=COLOR, width=W)
    save(img, 'image')

def draw_rocket():
    img, d = canvas()
    d.polygon([(48, 8), (68, 32), (68, 50), (80, 62), (72, 70), (56, 62), (40, 62), (24, 70), (16, 62), (28, 50), (28, 32)], outline=COLOR, width=W)
    circle(d, (48, 34), 8)
    line(d, (40, 62), (34, 84))
    line(d, (56, 62), (62, 84))
    save(img, 'rocket')

def draw_list():
    img, d = canvas()
    for y in (22, 48, 74):
        line(d, (18, y), (26, y))
        line(d, (36, y), (80, y))
    save(img, 'list')

def draw_ruler():
    img, d = canvas()
    d.polygon([(16, 70), (82, 26), (88, 38), (32, 80)], outline=COLOR, width=W)
    for y in (42, 50, 58, 66):
        line(d, (38, y), (46, y), w=2)
    save(img, 'ruler')

def draw_pin():
    img, d = canvas()
    d.polygon([(48, 10), (68, 52), (60, 56), (56, 66), (62, 84), (48, 78), (34, 84), (40, 66), (36, 56), (28, 52)], outline=COLOR, width=W)
    circle(d, (48, 40), 6)
    save(img, 'pin')

def draw_diamond():
    img, d = canvas()
    d.polygon([(48, 8), (80, 40), (48, 88), (16, 40)], outline=COLOR, width=W)
    line(d, (16, 40), (80, 40))
    line(d, (48, 8), (48, 88))
    line(d, (32, 24), (48, 40))
    save(img, 'diamond')

def draw_brain():
    img, d = canvas()
    arc(d, (10, 18, 44, 52), 180, 360)
    arc(d, (52, 18, 86, 52), 180, 360)
    arc(d, (10, 18, 44, 52), 0, 180)
    arc(d, (52, 18, 86, 52), 0, 180)
    arc(d, (20, 30, 76, 70), 180, 360)
    line(d, (48, 30), (48, 70))
    save(img, 'brain')

def draw_mark():
    img, d = canvas()
    d.polygon([(16, 20), (76, 34), (64, 84), (24, 66)], outline=COLOR, width=W)
    line(d, (24, 66), (64, 84))
    save(img, 'mark')

def draw_search():
    img, d = canvas()
    circle(d, (42, 42), 26)
    line(d, (62, 62), (82, 82), w=6)
    save(img, 'search')

def draw_brush():
    img, d = canvas()
    line(d, (18, 78), (62, 34))
    line(d, (54, 26), (70, 42))
    d.polygon([(62, 34), (70, 42), (66, 82), (52, 76)], outline=COLOR, width=W)
    save(img, 'brush')

def draw_fire():
    img, d = canvas()
    d.polygon([(48, 8), (62, 32), (70, 46), (70, 62), (60, 82), (36, 82), (26, 62), (26, 46), (36, 30)], outline=COLOR, width=W)
    arc(d, (34, 40, 62, 74), 180, 360)
    save(img, 'fire')

def draw_clock():
    img, d = canvas()
    circle(d, (48, 48), 34)
    line(d, (48, 48), (48, 30))
    line(d, (48, 48), (62, 56))
    save(img, 'clock')

def draw_backup():
    img, d = canvas()
    d.polygon([(48, 12), (80, 56), (60, 56), (60, 84), (36, 84), (36, 56), (16, 56)], outline=COLOR, width=W)
    save(img, 'backup')

icons = {
    'gear': draw_gear, 'bolt': draw_bolt, 'pen': draw_pen, 'book': draw_book,
    'lock': draw_lock, 'target': draw_target, 'chat': draw_chat, 'team': draw_team,
    'chart': draw_chart, 'disk': draw_disk, 'bell': draw_bell, 'speaker': draw_speaker,
    'trash': draw_trash, 'bulb': draw_bulb, 'eye': draw_eye, 'image': draw_image,
    'rocket': draw_rocket, 'list': draw_list, 'ruler': draw_ruler, 'pin': draw_pin,
    'diamond': draw_diamond, 'brain': draw_brain, 'mark': draw_mark, 'search': draw_search,
    'brush': draw_brush, 'fire': draw_fire, 'clock': draw_clock, 'backup': draw_backup,
}
print('生成图标:')
for name, fn in icons.items():
    fn()
import glob
total = sum(os.path.getsize(f) for f in glob.glob(OUT + '/*.png'))
print(f'\n总计: {len(icons)} 个图标, {total // 1024}KB')
