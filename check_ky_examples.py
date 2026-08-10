# -*- coding: utf-8 -*-
"""检查考研词库例句污染"""
import json

examples = json.load(open('cloudBanks/ky_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
word_by_id = {w['id']: w for w in ky['words']}

true_polluted = []
double_pipe = []
for wid, ex in examples.items():
    if not ex or not ex.strip():
        continue
    if '\\' in ex:
        true_polluted.append((wid, ex))
    elif ex.count('|') > 1:
        double_pipe.append((wid, ex))

print(f'真污染(含反斜杠): {len(true_polluted)} 条')
print(f'多管道符(可能污染): {len(double_pipe)} 条')
print()
print('=== 真污染样本（前20）===')
for wid, ex in true_polluted[:20]:
    w = word_by_id.get(wid, {})
    print(f'[{wid}] {w.get("word","?"):<15} -> {ex[:110]}')
