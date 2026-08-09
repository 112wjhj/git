# -*- coding: utf-8 -*-
"""改进版 WXML 验证器：合并多行标签"""
import re, glob

TAGS = ['view','text','image','block','button','scroll-view','input','textarea','picker',
        'swiper','swiper-item','form','label','navigator','slider','switch','checkbox','radio',
        'canvas','video','audio','cover-view']

def validate(fp):
    content = open(fp, encoding='utf-8').read()
    content = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    content = re.sub(r'\{\{.*?\}\}', '{}', content, flags=re.S)
    content = re.sub(r'<[^>]+?/>', '', content)
    # 合并多行标签：把跨行的 <tag ...> 合并为一行
    content = re.sub(r'<([a-z-]+)\b[^>]*?(\n[^<]*?)+?>', lambda m: '<' + m.group(1) + '>', content)
    stack = []
    problems = []
    for m in re.finditer(r'<(/?)([a-z-]+)\b[^>]*>', content):
        closing, tag = m.group(1), m.group(2)
        if tag not in TAGS: continue
        if not closing:
            stack.append((tag, m.start()))
        else:
            found = -1
            for i in range(len(stack)-1, -1, -1):
                if stack[i][0] == tag: found = i; break
            if found == -1:
                problems.append(f'行{content[:m.start()].count(chr(10))+1}: 多余 </{tag}>')
            else:
                for extra in stack[found+1:]:
                    problems.append(f'行{content[:extra[1]].count(chr(10))+1}: 未闭合 <{extra[0]}>')
                del stack[found:]
    for tag, pos in stack:
        problems.append(f'行{content[:pos].count(chr(10))+1}: 文件末尾仍开着 <{tag}>')
    return problems

total_files = 0
total_probs = 0
for fp in glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml'):
    probs = validate(fp)
    if probs:
        total_files += 1
        total_probs += len(probs)
        print(f'❌ {fp}')
        for p in probs[:5]:
            print(f'   {p}')
print(f'\n有问题文件: {total_files}, 问题总数: {total_probs}')
