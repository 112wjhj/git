# -*- coding: utf-8 -*-
"""逐行 WXML 验证：输出真实行号，定位未闭合标签"""
import re, sys

def validate(fp):
    content = open(fp, encoding='utf-8').read()
    content = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    content = re.sub(r'\{\{.*?\}\}', '{}', content, flags=re.S)
    content = re.sub(r'<[^>]+?/>', '', content)
    # 合并多行标签：跨行的 <tag\n...> 视为一行
    content = re.sub(r'<([a-zA-Z][\w-]*)(?:\s[^>]*)?(?:\n[^<]*?)*?>', lambda m: '<' + m.group(1) + '>', content)
    lines = content.split('\n')
    stack = []
    problems = []
    for ln_no, ln in enumerate(lines, 1):
        for m in re.finditer(r'<(/?)([a-zA-Z][\w-]*)\b[^>]*>', ln):
            closing, tag = m.group(1), m.group(2)
            if not closing:
                stack.append((tag, ln_no))
            else:
                found = -1
                for i in range(len(stack)-1, -1, -1):
                    if stack[i][0] == tag:
                        found = i
                        break
                if found == -1:
                    problems.append(f'行{ln_no}: 多余 </{tag}>')
                else:
                    for extra in stack[found+1:]:
                        problems.append(f'行{extra[1]}: 未闭合 <{extra[0]}>（第{ln_no}行 </{tag}> 中断）')
                    del stack[found:]
    for tag, ln_no in stack:
        problems.append(f'行{ln_no}: 文件末尾仍开着 <{tag}>')
    return problems

for fp in sys.argv[1:]:
    print(f'=== {fp} ===')
    for p in validate(fp):
        print('  ' + p)
