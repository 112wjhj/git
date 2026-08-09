# -*- coding: utf-8 -*-
"""补充生成漏网的功能图标"""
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

def draw_refresh():
    """🔄 刷新/重新生成：循环箭头"""
    img, d = canvas()
    arc(d, (20, 20, 76, 76), 30, 300, w=W+1)
    # 箭头头部
    d.polygon([(76, 26), (86, 40), (66, 40)], outline=COLOR, width=W)
    line(d, (66, 40), (84, 38), w=W)
    save(img, 'refresh')

def draw_library():
    """📚 书本堆/词库"""
    img, d = canvas()
    rect(d, (14, 18, 62, 78))
    d.polygon([(62, 18), (84, 12), (84, 72), (62, 78)], outline=COLOR, width=W)
    line(d, (14, 40), (62, 40))
    line(d, (62, 40), (84, 34))
    save(img, 'library')

def draw_mail():
    """📮 打卡海报/邮件"""
    img, d = canvas()
    rect(d, (14, 26, 82, 70))
    line(d, (14, 30), (48, 54))
    line(d, (82, 30), (48, 54))
    save(img, 'mail')

def draw_calendar():
    """📅 日历"""
    img, d = canvas()
    rect(d, (16, 22, 80, 82))
    line(d, (16, 40), (80, 40))
    line(d, (32, 12), (32, 30))
    line(d, (64, 12), (64, 30))
    circle(d, (36, 54), 5)
    circle(d, (60, 54), 5)
    circle(d, (48, 54), 5)
    save(img, 'calendar')

def draw_graduate():
    """🎓 毕业/成就"""
    img, d = canvas()
    d.polygon([(48, 14), (88, 40), (48, 66), (8, 40)], outline=COLOR, width=W)
    line(d, (24, 48), (24, 68))
    arc(d, (14, 62, 34, 84), 0, 180)
    line(d, (48, 64), (48, 78))
    save(img, 'graduate')

def draw_lab():
    """🔬 测试/实验"""
    img, d = canvas()
    line(d, (28, 14), (68, 14))
    line(d, (38, 14), (38, 40))
    d.polygon([(38, 40), (58, 74), (58, 84), (30, 84), (30, 74)], outline=COLOR, width=W)
    line(d, (22, 84), (66, 84))
    circle(d, (44, 56), 6)
    circle(d, (44, 56), 12)
    save(img, 'lab')

def draw_ban():
    """🚫 禁止"""
    img, d = canvas()
    circle(d, (48, 48), 34)
    line(d, (30, 30), (66, 66), w=W+1)
    save(img, 'ban')

def draw_person():
    """👤 单人"""
    img, d = canvas()
    circle(d, (48, 28), 14)
    arc(d, (28, 42, 68, 88), 180, 360)
    save(img, 'person')

def draw_run():
    """🏃 谓语/动作"""
    img, d = canvas()
    circle(d, (56, 18), 9)
    line(d, (52, 30), (48, 52), w=4)
    line(d, (48, 52), (36, 78), w=4)
    line(d, (48, 52), (62, 72), w=4)
    line(d, (40, 40), (66, 38), w=4)
    line(d, (62, 72), (56, 84), w=3)
    save(img, 'run')

def draw_location():
    """📍 地点"""
    img, d = canvas()
    d.polygon([(48, 10), (72, 42), (60, 42), (64, 70), (32, 70), (36, 42), (24, 42)], outline=COLOR, width=W)
    circle(d, (48, 40), 7)
    save(img, 'location')

def draw_gift():
    """🎁 礼包"""
    img, d = canvas()
    rect(d, (16, 38, 80, 82))
    line(d, (48, 38), (48, 82))
    arc(d, (16, 22, 48, 56), 0, 180)
    arc(d, (48, 22, 80, 56), 0, 180)
    save(img, 'gift')

def draw_mailbox():
    """📭 空邮箱/空状态"""
    img, d = canvas()
    rect(d, (14, 34, 82, 76))
    d.polygon([(14, 34), (48, 56), (82, 34)], outline=COLOR, width=W)
    line(d, (30, 76), (30, 88))
    line(d, (66, 76), (66, 88))
    line(d, (20, 88), (76, 88))
    save(img, 'mailbox')

icons = {
    'refresh': draw_refresh, 'library': draw_library, 'mail': draw_mail,
    'calendar': draw_calendar, 'graduate': draw_graduate, 'lab': draw_lab,
    'ban': draw_ban, 'person': draw_person, 'run': draw_run,
    'location': draw_location, 'gift': draw_gift, 'mailbox': draw_mailbox,
}
print('补充图标:')
for name, fn in icons.items():
    fn()
import glob
total = sum(os.path.getsize(f) for f in glob.glob(OUT + '/*.png'))
print(f'\n图标总数: {len(glob.glob(OUT + "/*.png"))}, 总计 {total // 1024}KB')
