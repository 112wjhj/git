# -*- coding: utf-8 -*-
"""第四批：精确替换剩余功能 emoji（注释里的不换）"""
import re, glob

MAP = {
    '🖊': ('write', 'icon-repl'),
    '📮': ('mail', 'btn-icon'),
    '📰': ('news', 'section-icon'),
    '📄': ('doc', 'section-icon'),
    '🔬': ('lab', 'btn-icon'),
    '📚': ('library', 'btn-icon'),
    '🚫': ('ban', 'btn-icon'),
    '🔄': ('refresh', 'btn-icon'),
    '🎁': ('gift', 'section-icon'),
    '💾': ('disk', 'btn-icon'),
    '📤': ('share', 'btn-icon'),
    '📊': ('chart', 'section-icon'),
    '👥': ('team', 'section-icon'),
    '🚀': ('rocket', 'btn-icon'),
    '💡': ('bulb', 'icon-repl'),
    '🔔': ('bell', 'icon-repl'),
    '🔒': ('lock', 'icon-repl'),
}

FILES = glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml')
total = 0
for fp in FILES:
    with open(fp, encoding='utf-8') as f:
        content = f.read()
    orig = content
    # 处理非注释行：替换 <text>emoji 文字</text> / <view>emoji 文字</view> / <button>emoji 文字</button>
    lines = content.split('\n')
    new_lines = []
    for ln in lines:
        if '<!--' in ln or '-->' in ln:
            new_lines.append(ln)
            continue
        def repl(m):
            global total
            emoji = m.group(1)
            rest = m.group(2) or ''
            icon, cls = MAP.get(emoji, (None, None))
            if not icon:
                return m.group(0)
            total += 1
            return f'<image class="{cls}" src="/images/icons/{icon}.png" mode="aspectFit" />{rest}'
        new_ln = re.sub(r'([🖊📮📰📄🔬📚🚫🔄🎁💾📤📊👥🚀💡🔔🔒])([^\n<]*?)</(text|view|button)>', repl, ln)
        # 纯图标在标签内 <text class="nt-icon">👥</text>
        new_ln = re.sub(r'<text\s+class="([^"]*)"\s*>([🖊📮📰📄🔬📚🚫🔄🎁💾📤📊👥🚀💡🔔🔒])</text>',
            lambda m: f'<image class="{m.group(1)}" src="/images/icons/{MAP[m.group(2)][0]}.png" mode="aspectFit" />', new_ln)
        new_lines.append(new_ln)
    content = '\n'.join(new_lines)
    if content != orig:
        with open(fp, 'w', encoding='utf-8', newline='') as f:
            f.write(content)
        print(f'✅ {fp}')
print(f'\n共替换 {total} 处')
