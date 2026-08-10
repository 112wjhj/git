# -*- coding: utf-8 -*-
"""分析 ky.json 污染结构：前面多少词被污染 + 后面是否正常"""
import json

cur = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = cur['words']

# 看前 20 和后 20 个词
print('=== 前 15 个词（当前）===')
for w in words[:15]:
    print(f'  {w["id"]}: {w["word"]:<15} {w.get("meaning","")[:40]}')
print()
print('=== 第 4530-4540 个词 ===')
for w in words[4529:4540]:
    print(f'  {w["id"]}: {w["word"]:<15} {w.get("meaning","")[:40]}')
print()
print('=== 后 10 个词 ===')
for w in words[-10:]:
    print(f'  {w["id"]}: {w["word"]:<15} {w.get("meaning","")[:40]}')
print()
# 统计污染范围：前多少个词是基础词（长度<=4 的常见词）
import re
basic_count = 0
for i, w in enumerate(words):
    word = w.get('word','')
    if len(word) <= 4 and word.lower() in 'the be a to of and in have it that for on they you he she we as at or by with from but not this that his her was is are were been'.split():
        basic_count += 1
    else:
        break  # 找连续基础词段结束
print(f'连续基础词段长度: {basic_count} (从开头)')
