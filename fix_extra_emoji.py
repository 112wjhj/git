# -*- coding: utf-8 -*-
"""补充替换漏网的功能 emoji → PNG 图标"""
import re, io, os

# 补充映射（漏网的）
EXTRA_MAP = {
    '🔄': ('refresh', 'btn-icon'),      # 刷新/重新生成
    '📚': ('library', 'section-icon'),  # 词库/书本堆
    '📮': ('mail', 'btn-icon'),         # 打卡海报
    '📅': ('calendar', 'section-icon'), # 日历
    '🎓': ('graduate', 'icon-repl'),    # 成就
    '🔬': ('lab', 'btn-icon'),          # 测试
    '🚫': ('ban', 'btn-icon'),          # 禁止
    '👤': ('person', 'icon-repl'),      # 主语/单人
    '🏃': ('run', 'icon-repl'),         # 谓语/动作
    '📍': ('location', 'icon-repl'),    # 地点
    '🎁': ('gift', 'section-icon'),     # 礼包
    '📭': ('mailbox', 'empty-icon'),    # 空状态
}

FILES = [
    'miniprogram/pages/ai-reader/ai-reader.wxml',
    'miniprogram/pages/banks/banks.wxml',
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/practice/practice.wxml',
    'miniprogram/pages/practice-dialogue/practice-dialogue.wxml',
    'miniprogram/pages/practice-sentence/practice-sentence.wxml',
    'miniprogram/pages/profile/profile.wxml',
    'miniprogram/pages/quicktest/quicktest.wxml',
    'miniprogram/pages/report/report.wxml',
]

def replace_emoji_in_text(m, cls):
    emoji = m.group(0)
    icon, default_cls = EXTRA_MAP.get(emoji, (None, None))
    if not icon:
        return emoji
    c = cls or default_cls
    return f'<image class="{c}" src="/images/icons/{icon}.png" mode="aspectFit" />'

for fp in FILES:
    with open(fp, encoding='utf-8') as f:
        content = f.read()
    orig = content
    # 模式1：<text class="xxx">📚</text> → <image class="xxx" .../>
    content = re.sub(
        r'<text\s+class="([^"]*)"\s*>([📚📮📅🎓🔬🚫👤🏃📍🎁📭🔄])</text>',
        lambda m: f'<image class="{m.group(1)}" src="/images/icons/{EXTRA_MAP[m.group(2)][0]}.png" mode="aspectFit" />',
        content)
    # 模式2：纯 emoji 在文字前（如 🔄 重新生成）→ 图标 + 空格 + 文字
    content = re.sub(
        r'([📚📮📅🎓🔬🚫👤🏃📍🎁📭🔄])\s*(?=[^\n<>]*[<>])',
        lambda m: f'<image class="btn-icon" src="/images/icons/{EXTRA_MAP[m.group(1)][0]}.png" mode="aspectFit" />',
        content)
    if content != orig:
        with open(fp, 'w', encoding='utf-8', newline='') as f:
            f.write(content)
        # 统计
        cnt = orig.count('<text') - content.count('<text') + len(re.findall(r'images/icons/(?!.*images/icons)', content)) - len(re.findall(r'images/icons/', orig))
        print(f'✅ {fp}')
    else:
        print(f'— {fp} 无匹配（可能已处理或格式不同）')
