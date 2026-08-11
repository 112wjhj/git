# -*- coding: utf-8 -*-
"""生成新的 icons-data.js（细线条 tab 图标 base64）"""
import base64, os, re

OUT = '.tab_icons_new2'

def b64(path):
    with open(path, 'rb') as f:
        return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()

home_in = b64(f'{OUT}/home-inactive.png')
home_ac = b64(f'{OUT}/home-active.png')
art_in = b64(f'{OUT}/article-inactive.png')
art_ac = b64(f'{OUT}/article-active.png')
spr_in = b64(f'{OUT}/sprout-inactive.png')
spr_ac = b64(f'{OUT}/sprout-active.png')

js = '''// ★ TabBar 图标（base64 内嵌，避免 iOS 端 PNG 文件渲染/缓存问题）
// ★ v2 细线条统一：home/article 由粗线(35%/50%)改为细线(15%/20%)，与 sprout 及全篇线性图标统一
module.exports = {
  "home": {
    "inactive": "''' + home_in + '''",
    "active": "''' + home_ac + '''"
  },
  "article": {
    "inactive": "''' + art_in + '''",
    "active": "''' + art_ac + '''"
  },
  "sprout": {
    "inactive": "''' + spr_in + '''",
    "active": "''' + spr_ac + '''"
  }
}
'''

with open('miniprogram/custom-tab-bar/icons-data.js', 'w', encoding='utf-8') as f:
    f.write(js)

print(f'新 icons-data.js: {os.path.getsize("miniprogram/custom-tab-bar/icons-data.js")} 字节')
print('home_in:', len(home_in), 'chars')
print('替换完成')
