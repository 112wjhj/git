# -*- coding: utf-8 -*-
"""分析 ky_examples.json 例句错位模式:例句内容是否整体平移"""
import json, re

examples = json.load(open('cloudBanks/ky_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
word_by_id = {w['id']: w for w in ky['words']}

# 例句文件里的 ID 是否都是合法 ID
ex_ids = list(examples.keys())
print(f'例句 ID 数: {len(ex_ids)}')
print(f'例句 ID 范围: {ex_ids[0]} ~ {ex_ids[-1]}')

# 检查例句是否按 ID 顺序
import re
num_ids = [int(re.search(r'(\d+)', i).group(1)) for i in ex_ids]
print(f'例句 ID 是否升序: {num_ids == sorted(num_ids)}')
print(f'例句 ID 前 10: {num_ids[:10]}')
print(f'例句 ID 后 10: {num_ids[-10:]}')

# 错位检测: 例句内容包含的"目标词"是否与 ID 对应
# 例如 ky_4433 的例句含 architect,说明内容来自 architect 的词条
def contains_word(text, word):
    return bool(re.search(r'\b' + re.escape(word.lower()) + r'\b', text.lower()))

misaligned = 0
aligned = 0
for wid, ex in examples.items():
    w = word_by_id.get(wid, {})
    word = (w.get('word') or '').lower()
    if not word or not ex:
        continue
    en_part = ex.split('|')[0] if '|' in ex else ex
    # 找例句里出现的词库单词（排除 the/be/a 等超常见词）
    found = None
    for wid2, w2 in word_by_id.items():
        w2word = (w2.get('word') or '').lower()
        if len(w2word) > 4 and contains_word(en_part, w2word):
            found = w2word
            break
    if found:
        if found == word:
            aligned += 1
        else:
            misaligned += 1

print(f'\n例句含自身单词: {aligned}')
print(f'例句含其他词: {misaligned}')
