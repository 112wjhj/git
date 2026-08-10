# 审计：emoji 替换残留损伤 —— 用完删除
# A. 闭合标签后的残留文本
# B. 孤立的 emoji 变体选择符（U+FE0F）文本节点
# C. class 名暗示有文字（title/label/text/desc/name/btn）但内容只剩 image 的元素
import glob
import re

stray = []
vs16 = []
empty_label = []

for f in glob.glob('miniprogram/**/*.wxml', recursive=True):
    lines = open(f, encoding='utf-8').read().split('\n')
    for i, line in enumerate(lines, 1):
        # A. 闭合标签后残留文本
        for m in re.finditer(r'</(?:view|text|block|scroll-view)>(\s*[^<\s{][^<{]*)', line):
            tail = m.group(1).strip()
            if tail and not tail.startswith('{{') and len(tail) > 2:
                stray.append('%s:%d: %s' % (f, i, tail[:40]))
        # B. 孤立变体选择符（标签外或标签内单独存在）
        stripped = re.sub(r'<[^>]+>', '', line).strip()
        if stripped and all(ord(c) in (0xFE0F, 0x200D, 0x20, 0xA0) for c in stripped):
            vs16.append('%s:%d: 孤立变体符 %s' % (f, i, repr(stripped)))
        # C. 只剩图标的"文字类"元素
        m2 = re.search(r'<(?:text|view)\s+class="([^"]*(?:title|label|text|desc|name)[^"]*)"[^>]*>\s*(<image[^>]*/>)\s*</(?:text|view)>', line)
        if m2:
            empty_label.append('%s:%d: class="%s" 只剩图标' % (f, i, m2.group(1)))

print('=== A. 闭合标签后残留文本 ===')
print('\n'.join(stray) if stray else 'CLEAN')
print('=== B. 孤立变体选择符 ===')
print('\n'.join(vs16) if vs16 else 'CLEAN')
print('=== C. 只剩图标的文字类元素（需人工确认是否故意） ===')
print('\n'.join(empty_label) if empty_label else 'CLEAN')
