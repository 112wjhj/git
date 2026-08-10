# -*- coding: utf-8 -*-
"""对比 ky.json 与 ky.json.bak，找出释义是否被篡改"""
import json

cur = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
bak = json.load(open('cloudBanks/ky.json.bak', encoding='utf-8'))

cur_words = {w['id']: w for w in cur['words']}
bak_words = {w['id']: w for w in bak['words']}

print(f'当前版本: {len(cur_words)} 词 | 备份: {len(bak_words)} 词')
print(f'当前修改时间: ky.json (7月24) | bak (6月28)')
print()

# 对比释义差异
diff_meaning = 0
diff_word = 0
samples = []
for wid in cur_words:
    if wid in bak_words:
        c = cur_words[wid]
        b = bak_words[wid]
        if c.get('meaning') != b.get('meaning'):
            diff_meaning += 1
            if len(samples) < 20:
                samples.append((wid, b.get('word'), b.get('meaning','')[:40], c.get('meaning','')[:40]))
        if c.get('word') != b.get('word'):
            diff_word += 1

print(f'释义不同的词: {diff_meaning}')
print(f'单词文本不同的词: {diff_word}')
print()
print('=== 释义变更样本（备份 → 当前）===')
for wid, word, old, new in samples[:15]:
    print(f'[{wid}] {word}:')
    print(f'  备份: {old}')
    print(f'  当前: {new}')
    print()
