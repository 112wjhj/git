# -*- coding: utf-8 -*-
"""生成学习页底部按钮线性图标：check / arrow-left / arrow-right"""
from PIL import Image, ImageDraw
import os

OUT = 'miniprogram/images/icons'
os.makedirs(OUT, exist_ok=True)
S = 96
COLOR = '#6366F1'
W = 6

def canvas():
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)

def save(img, name):
    path = os.path.join(OUT, name + '.png')
    img.save(path, 'PNG', optimize=True)
    print(f'  {name}.png  {os.path.getsize(path) // 1024}KB')

def draw_check():
    """✓ 记得了：对勾"""
    img, d = canvas()
    d.line([(18, 50), (40, 72), (78, 24)], fill=COLOR, width=W)
    d.line([(18, 50), (40, 72)], fill=COLOR, width=W)
    # 圆角端点
    save(img, 'check')

def draw_arrow_left():
    """← 上一个：左箭头"""
    img, d = canvas()
    d.line([(78, 48), (20, 48)], fill=COLOR, width=W)
    d.polygon([(20, 48), (44, 26), (44, 70)], outline=COLOR, width=W)
    save(img, 'arrow-left')

def draw_arrow_right():
    """→ 右箭头"""
    img, d = canvas()
    d.line([(18, 48), (76, 48)], fill=COLOR, width=W)
    d.polygon([(76, 48), (52, 26), (52, 70)], outline=COLOR, width=W)
    save(img, 'arrow-right')

draw_check()
draw_arrow_left()
draw_arrow_right()
print('完成')
