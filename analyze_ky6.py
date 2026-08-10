# -*- coding: utf-8 -*-
"""分析例句错位:检查例句内容与 ID 对应单词的关系"""
import json, re

examples = json.load(open('cloudBanks/ky_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
word_by_id = {w['id']: w for w in ky['words']}

# 抽查 20 个词:例句是否含自身单词
sample_ids = ['ky_0001','ky_0002','ky_0010','ky_0020','ky_0050','ky_0100','ky_0200',
              'ky_0500','ky_1000','ky_1500','ky_2000','ky_2500','ky_3000','ky_3500',
              'ky_4000','ky_4500','ky_5000','ky_5500','ky_6000','ky_6500']

print('ID → 单词 | 例句含自身? | 例句前40字')
print('='*70)
for wid in sample_ids:
    if wid not in examples: continue
    w = word_by_id.get(wid, {})
    word = (w.get('word') or '').lower()
    ex = examples[wid]
    en_part = ex.split('|')[0] if '|' in ex else ex
    contains = bool(re.search(r'\b' + re.escape(word) + r'\b', en_part.lower())) if word else False
    flag = '✅' if contains else '❌'
    print(f'{wid} {w.get("word","?"):<14} {flag} | {en_part[:42]}')
