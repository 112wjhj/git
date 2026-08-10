# 图标尺寸审计：找出 wxml 中没有宽高约束的 <image>（防 hero-emoji 类事故）——用完删除
import glob
import os
import re
from collections import defaultdict

# 1. 收集所有 wxss 中带 width/height 的类名
sized_classes = set()
wxss_files = glob.glob('miniprogram/**/*.wxss', recursive=True)
for f in wxss_files:
    src = open(f, encoding='utf-8').read()
    src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
    # 找出每个规则块的选择器和内容
    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', src):
        selector, body = m.group(1), m.group(2)
        if 'width' in body and 'height' in body:
            for cls in re.findall(r'\.([\w-]+)', selector):
                sized_classes.add(cls)

print('带尺寸约束的类:', len(sized_classes), '个')

# 2. 扫描所有 wxml 的 <image>，class 全部不在 sized_classes 里 → 报告
# 白名单：这些类/场景允许无尺寸（如 widthFix 全宽图、海报预览图等）
WHITELIST = {'ps-img', 'preview-img', 'tp-avatar'}
issues = []
for f in glob.glob('miniprogram/**/*.wxml', recursive=True):
    src = open(f, encoding='utf-8').read()
    for m in re.finditer(r'<image\s+([^>]*?)/?>', src):
        attrs = m.group(1)
        cls_m = re.search(r'class="([^"]*)"', attrs)
        src_m = re.search(r'src="([^"]*)"', attrs)
        style_m = re.search(r'style="([^"]*)"', attrs)
        classes = cls_m.group(1).split() if cls_m else []
        # 有内联 style 且含 width 的跳过
        if style_m and 'width' in style_m.group(1):
            continue
        # 白名单跳过
        if any(c in WHITELIST for c in classes):
            continue
        # 所有类都无尺寸 → 问题
        if not any(c in sized_classes for c in classes):
            line = src[:m.start()].count('\n') + 1
            issues.append('%s:%d  class="%s" src="%s"' % (
                f, line, cls_m.group(1) if cls_m else '(无)', (src_m.group(1) if src_m else '?')[:45]))

if issues:
    print('\n无尺寸约束的 <image>（%d 处）:' % len(issues))
    for i in issues:
        print(' ', i)
else:
    print('✅ 所有 <image> 均有尺寸约束')
