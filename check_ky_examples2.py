# -*- coding: utf-8 -*-
"""检查考研词库例句污染（原始文本层面）"""
import json, re

# 从原始文件读文本，检测污染特征
raw = open('cloudBanks/ky_examples.json', encoding='utf-8').read()

# 特征1: 反斜杠转义残留 \" 或 \\（正常 JSON 不应有 \\"）
backslash = re.findall(r'\\"', raw)
print(f'反斜杠转义引号 \\\\" 出现次数: {len(backslash)}')

# 特征2: 异常片段（含 "r. " "s. " 开头的怪缩写，可能是污染标记）
odd_prefix = re.findall(r'"[a-z]+_\d+":\s*"[rs]\.', raw)
print(f'污染前缀 r./s. 出现次数: {len(odd_prefix)}')

# 特征3: 例句里嵌释义（含 |词性 中文 格式）
pipe_zh = re.findall(r'\|[a-z]+\.\s*[一-龥]', raw)
print(f'管道符+词性+中文（例句嵌释义）: {len(pipe_zh)}')

# 展示几个样本
print()
print('=== 污染样本（原始文本）===')
for m in re.finditer(r'"([a-z]+_\d+)":\s*"([^"]{20,120})', raw):
    wid, ex = m.group(1), m.group(2)
    if '\\' in ex or ex.startswith('r. ') or ex.startswith('s. ') or ex.count('|') > 1:
        print(f'[{wid}] {ex[:110]}')
        if len([x for x in [1]]) > 8: break
