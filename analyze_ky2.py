# -*- coding: utf-8 -*-
"""抽查 ky.json 中段(17-100) 释义质量"""
import json, random

cur = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = cur['words']

print('=== 17-60 词 ===')
for w in words[16:60]:
    print(f'  {w["id"]}: {w["word"]:<18} {w.get("meaning","")[:45]}')
