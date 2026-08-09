# -*- coding: utf-8 -*-
"""修复被批量替换吃掉的闭合标签"""
import re, glob

TAGS = ['view','text','image','block','button','scroll-view','input','textarea','picker',
        'swiper','swiper-item','form','label','navigator','slider','switch','checkbox','radio']

def fix_file(fp):
    content = open(fp, encoding='utf-8').read()
    # 去注释、去 {{}}、去自闭合，用于栈分析
    work = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    work = re.sub(r'\{\{.*?\}\}', '{}', work, flags=re.S)
    work2 = re.sub(r'<[^>]+?/>', '', work)
    stack = []
    fixes = []
    for m in re.finditer(r'<(/?)([a-z-]+)\b[^>]*>', work2):
        closing, tag = m.group(1), m.group(2)
        if tag not in TAGS:
            continue
        if not closing:
            stack.append((tag, m.start()))
        else:
            found = -1
            for i in range(len(stack)-1, -1, -1):
                if stack[i][0] == tag:
                    found = i
                    break
            if found != -1:
                # 中间有未闭合的 → 记录需要补闭合
                for extra in stack[found+1:]:
                    fixes.append(extra)
                del stack[found:]
    # 文件末尾仍开着的
    for extra in stack:
        fixes.append(extra)
    if not fixes:
        return False
    # 去重（保持顺序）
    seen = set()
    uniq = []
    for f in fixes:
        key = (f[0], f[1])
        if key not in seen:
            seen.add(key)
            uniq.append(f)
    print(f'  {fp}: 需要补 {len(uniq)} 个闭合')
    # 按位置排序，从后往前插入闭合标签（避免位置偏移）
    uniq.sort(key=lambda x: -x[1])
    # 但我们的 work2 是处理过的，需要映射回原 content 位置——简化：直接在行尾补
    # 更可靠：按原文件行号补
    # 重新用原文件分析行号
    return True

def fix_by_line(fp):
    content = open(fp, encoding='utf-8').read()
    lines = content.split('\n')
    new_lines = []
    for ln in lines:
        # 跳过注释行
        if '<!--' in ln or '-->' in ln:
            new_lines.append(ln)
            continue
        # 如果一行里有 <image ... /> 且该行开头有 <text 或 <view 且没有对应闭合
        # 简化处理：该行含 image 且不含 </text> 且以文本结尾（没有 > 结尾）→ 补 </text> 或 </view>
        if 'images/icons' in ln:
            m = re.search(r'<text\b[^>]*>', ln)
            if m and '</text>' not in ln and not ln.rstrip().endswith('</text>'):
                ln = ln.rstrip() + '</text>'
                print(f'  → 补 text: {ln.strip()[:70]}')
            m2 = re.search(r'<view\b[^>]*>', ln)
            if m2 and '</view>' not in ln and not ln.rstrip().endswith('</view>') and '<text' not in ln:
                ln = ln.rstrip() + '</view>'
                print(f'  → 补 view: {ln.strip()[:70]}')
        new_lines.append(ln)
    new_content = '\n'.join(new_lines)
    if new_content != content:
        with open(fp, 'w', encoding='utf-8', newline='') as f:
            f.write(new_content)
        return True
    return False

files = glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml')
for fp in files:
    fix_by_line(fp)
print('\n修复完成，重新验证...')
