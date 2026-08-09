# -*- coding: utf-8 -*-
"""修复子代理替换造成的未闭合标签（精确人工修复）"""
import re

FIXES = [
    # (文件, 旧串, 新串)
    ('miniprogram/components/ai-article-entry/index.wxml',
     '<text class="ai-entry-badge"><image class="section-icon" src="/images/icons/gift.png" mode="aspectFit" />AI 今日盲盒',
     '<text class="ai-entry-badge"><image class="section-icon" src="/images/icons/gift.png" mode="aspectFit" />AI 今日盲盒</text>'),
    ('miniprogram/components/study-chart/index.wxml',
     '<text class="chart-title"><image class="section-icon" src="/images/icons/chart.png" mode="aspectFit" />学习趋势',
     '<text class="chart-title"><image class="section-icon" src="/images/icons/chart.png" mode="aspectFit" />学习趋势</text>'),
    ('miniprogram/components/paywall/index.wxml',
     '<text class="saving-text"><image class="icon-repl" src="/images/icons/money.png" mode="aspectFit" />',
     '<text class="saving-text"><image class="icon-repl" src="/images/icons/money.png" mode="aspectFit" /></text>'),
    ('miniprogram/pages/wordPicker/wordPicker.wxml',
     '<text class="empty-icon"><image class="icon-repl" src="/images/icons/box.png" mode="aspectFit" />',
     '<text class="empty-icon"><image class="icon-repl" src="/images/icons/box.png" mode="aspectFit" /></text>'),
]

for fp, old, new in FIXES:
    c = open(fp, encoding='utf-8').read()
    if old in c:
        c = c.replace(old, new)
        open(fp, 'w', encoding='utf-8', newline='').write(c)
        print(f'✅ {fp}')
    else:
        print(f'⚠️ 未找到: {fp} | {old[:40]}')

# wordPicker 51 行：三元表达式内嵌 image —— 单独处理（查实际内容）
fp = 'miniprogram/pages/wordPicker/wordPicker.wxml'
c = open(fp, encoding='utf-8').read()
m = re.search(r'<text class="word-text">.*?</text>', c, re.S)
if m:
    print('\nwordPicker word-text 原始:', m.group(0)[:150])
