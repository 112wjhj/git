# -*- coding: utf-8 -*-
"""评估 _common_examples 对考研词库的覆盖率"""
import json, re

common = json.load(open('cloudBanks/_common_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = ky['words']

covered = 0
uncovered = []
covered_words = []
for w in words:
    word = (w.get('word') or '').strip().lower()
    if word in common:
        covered += 1
        covered_words.append(word)
    else:
        uncovered.append(w)

print(f'考研词库总数: {len(words)}')
print(f'被 _common_examples 覆盖: {covered} ({covered*100//len(words)}%)')
print(f'未覆盖: {len(uncovered)}')
print()
print('=== 未覆盖词样本（前 30）===')
for w in uncovered[:30]:
    print(f'  {w["word"]:<22} {w.get("meaning","")[:35]}')
