# -*- coding: utf-8 -*-
"""深入检查:ky_0662/ky_2598 污染的例句,以及哪些词受影响"""
import json

examples = json.load(open('cloudBanks/ky_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
word_by_id = {w['id']: w for w in ky['words']}

for wid in ['ky_0662', 'ky_2598', 'ky_0972']:
    w = word_by_id.get(wid, {})
    ex = examples.get(wid, '')
    print(f'===== [{wid}] {w.get("word","?")} =====')
    print(f'  释义: {w.get("meaning","")[:80]}')
    print(f'  例句(原始): {repr(ex)[:200]}')
    print()
