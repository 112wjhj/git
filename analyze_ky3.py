# -*- coding: utf-8 -*-
"""确定污染边界：当前 ky.json 中哪些词属于基础词（非考研词）"""
import json, re

cur = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = cur['words']

# 基础高频词列表（英文最高频 100 词）
BASIC = set("""the be a to of and in have that it for on they you with he she we as at or by from but not this his her them who which when where what how all any both each few more most other some such no nor only own same so than too very can will just should could would may might must shall do does did done going want need like know think get make take see come look go use find give tell ask work seem feel leave call""".split())

# 找出所有基础词的位置
basic_positions = []
for i, w in enumerate(words):
    word = (w.get('word') or '').lower()
    if word in BASIC:
        basic_positions.append(i)

print(f'总词数: {len(words)}')
print(f'基础词数量: {len(basic_positions)}')
print(f'基础词位置范围: {basic_positions[0]} ~ {basic_positions[-1]}' if basic_positions else '无')
print()

# 看基础词是否集中在前部
if basic_positions:
    print('前 100 个位置中基础词:', [i for i in basic_positions if i < 100])
    print()
    print(f'基础词连续段: 从 0 开始连续 {basic_positions[0]} 个...')

# 统计非基础词从第几个开始
first_non_basic = None
for i, w in enumerate(words):
    if (w.get('word') or '').lower() not in BASIC:
        first_non_basic = i
        break
print(f'第一个非基础词位置: {first_non_basic} ({words[first_non_basic]["word"] if first_non_basic else "?"})')
