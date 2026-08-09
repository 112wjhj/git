# -*- coding: utf-8 -*-
"""WXML 标签栈验证器：逐标签追踪，找出真正未闭合的位置"""
import re, glob, sys

TAGS = ['view','text','image','block','button','scroll-view','input','textarea','picker',
        'swiper','swiper-item','form','label','navigator','slider','switch','checkbox','radio',
        'canvas','video','audio','map','web-view','movable-area','movable-view','cover-view','rich-text']

def validate(fp):
    content = open(fp, encoding='utf-8').read()
    content = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    content = re.sub(r'\{\{.*?\}\}', '{}', content, flags=re.S)
    # 去掉自闭合
    content = re.sub(r'<[^>]+?/>', '', content)
    stack = []
    problems = []
    for m in re.finditer(r'<(/?)([a-z-]+)\b[^>]*>', content):
        closing, tag = m.group(1), m.group(2)
        if tag not in TAGS:
            continue
        if not closing:
            stack.append((tag, m.start()))
        else:
            if not stack:
                problems.append(f'第{content[:m.start()].count(chr(10))+1}行: 多余 </{tag}>')
                continue
            # 找最近的匹配
            found = -1
            for i in range(len(stack)-1, -1, -1):
                if stack[i][0] == tag:
                    found = i
                    break
            if found == -1:
                problems.append(f'第{content[:m.start()].count(chr(10))+1}行: </{tag}> 无配对')
            else:
                # 弹掉中间的（说明中间有未闭合）
                for extra in stack[found+1:]:
                    problems.append(f'未闭合 <{extra[0]}> (第{content[:extra[1]].count(chr(10))+1}行附近)')
                del stack[found:]
    for tag, pos in stack:
        problems.append(f'文件末尾仍开着 <{tag}> (第{content[:pos].count(chr(10))+1}行附近)')
    return problems

issues_all = {}
for fp in glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml'):
    probs = validate(fp)
    if probs:
        issues_all[fp] = probs

if not issues_all:
    print('✅ 所有文件 WXML 结构完整')
else:
    for fp, probs in issues_all.items():
        print(f'\n❌ {fp}')
        for p in probs[:8]:
            print(f'   {p}')
    print(f'\n共 {len(issues_all)} 个文件有问题')
