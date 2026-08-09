# -*- coding: utf-8 -*-
"""补充生成第三批图标 + 替换漏网 emoji"""
from PIL import Image, ImageDraw
import os, math

OUT = 'miniprogram/images/icons'
os.makedirs(OUT, exist_ok=True)
S = 96
COLOR = '#6366F1'
W = 5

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

def draw_swap():
    """🔀 换一批/交换：左右箭头"""
    img, d = canvas()
    d.polygon([(24, 28), (48, 28), (48, 14), (80, 42), (48, 70), (48, 56), (24, 56)], outline=COLOR, width=W)
    line(d, (24, 28), (24, 56), w=W)
    save(img, 'swap')

def draw_trend():
    """📈 趋势/日均：上升折线"""
    img, d = canvas()
    line(d, (12, 84), (12, 12))
    line(d, (12, 84), (88, 84))
    d.polygon([(20, 68), (40, 48), (52, 56), (72, 30), (78, 36), (52, 66), (40, 58), (26, 72)], outline=COLOR, width=W)
    save(img, 'trend')

def draw_share():
    """📤 分享：向上箭头出盒子"""
    img, d = canvas()
    line(d, (14, 40), (14, 84))
    line(d, (14, 84), (84, 84))
    line(d, (84, 84), (84, 40))
    line(d, (48, 12), (48, 62))
    line(d, (30, 30), (48, 12))
    line(d, (66, 30), (48, 12))
    save(img, 'share')

def draw_tag():
    """🏷 标签/标记：价格签"""
    img, d = canvas()
    d.polygon([(14, 14), (52, 14), (84, 46), (46, 84), (14, 52)], outline=COLOR, width=W)
    circle(d, (30, 32), 5)
    save(img, 'tag')

def draw_write():
    """✍ 造句/书写：笔尖"""
    img, d = canvas()
    d.polygon([(16, 80), (30, 74), (72, 32), (64, 24), (22, 66)], outline=COLOR, width=W)
    line(d, (64, 24), (72, 32))
    line(d, (70, 28), (78, 36))
    line(d, (26, 74), (34, 82))
    save(img, 'write')

def draw_music():
    """🎵 音乐/发音：音符"""
    img, d = canvas()
    line(d, (34, 20), (34, 72), w=4)
    line(d, (34, 20), (66, 12), w=4)
    line(d, (66, 12), (66, 64), w=4)
    circle(d, (28, 74), 8)
    circle(d, (60, 66), 8)
    save(img, 'music')

def draw_recycle():
    """♻ 重置：循环三角"""
    img, d = canvas()
    arc(d, (24, 24, 72, 72), 40, 300, w=W)
    d.polygon([(68, 60), (84, 68), (72, 80)], outline=COLOR, width=W)
    line(d, (70, 66), (82, 72), w=W)
    save(img, 'recycle')

def draw_eye2():
    """👀 占位/查看"""
    img, d = canvas()
    arc(d, (10, 30, 86, 66), 180, 360)
    arc(d, (10, 30, 86, 66), 0, 180)
    circle(d, (48, 48), 12)
    line(d, (48, 48), (58, 38))
    save(img, 'eye2')

def draw_heart():
    """❤ 收藏：心形"""
    img, d = canvas()
    d.polygon([(48, 82), (12, 48), (20, 18), (48, 30), (76, 18), (84, 48)], outline=COLOR, width=W)
    save(img, 'heart')

def draw_phone():
    """📱 手机/本地"""
    img, d = canvas()
    rect(d, (30, 10, 66, 86))
    line(d, (42, 74), (54, 74))
    save(img, 'phone')

def draw_box():
    """📦 数据包"""
    img, d = canvas()
    d.polygon([(14, 28), (48, 12), (82, 28), (82, 72), (48, 88), (14, 72)], outline=COLOR, width=W)
    line(d, (14, 28), (48, 44))
    line(d, (82, 28), (48, 44))
    line(d, (48, 44), (48, 88))
    save(img, 'box')

def draw_money():
    """💰 金额"""
    img, d = canvas()
    circle(d, (48, 48), 36)
    circle(d, (48, 48), 22)
    circle(d, (48, 48), 8)
    save(img, 'money')

def draw_link():
    """🔗 链接"""
    img, d = canvas()
    d.polygon([(20, 48), (42, 26), (52, 36), (30, 58)], outline=COLOR, width=W)
    d.polygon([(76, 48), (54, 70), (44, 60), (66, 38)], outline=COLOR, width=W)
    save(img, 'link')

def draw_bookmark():
    """🔖 书签"""
    img, d = canvas()
    d.polygon([(26, 10), (70, 10), (70, 86), (48, 68), (26, 86)], outline=COLOR, width=W)
    save(img, 'bookmark')

def draw_art():
    """🎨 美术/风格"""
    img, d = canvas()
    circle(d, (44, 44), 30)
    circle(d, (66, 62), 18)
    circle(d, (48, 48), 8)
    save(img, 'art')

icons = {
    'swap': draw_swap, 'trend': draw_trend, 'share': draw_share, 'tag': draw_tag,
    'write': draw_write, 'music': draw_music, 'recycle': draw_recycle, 'eye2': draw_eye2,
    'heart': draw_heart, 'phone': draw_phone, 'box': draw_box, 'money': draw_money,
    'link': draw_link, 'bookmark': draw_bookmark, 'art': draw_art,
}
print('补充图标:')
for name, fn in icons.items():
    fn()
import glob
total = sum(os.path.getsize(f) for f in glob.glob(OUT + '/*.png'))
print(f'\n图标总数: {len(glob.glob(OUT + "/*.png"))}, 总计 {total // 1024}KB')
