# -*- coding: utf-8 -*-
"""列出所有问题释义详细"""
import json, re

ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = ky['words']

POS_RE = re.compile(r'^(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|aux|num|art|int|interj|abbr|suffix|prefix)\.?[\.\s]', re.I)

print('=== 空释义 ===')
for w in words:
    if not (w.get('meaning') or '').strip():
        print(f'  {w["word"]}')

print()
print('=== 过短释义 ===')
for w in words:
    m = (w.get('meaning') or '').strip()
    if m and len(m) < 3:
        print(f'  {w["word"]:<18} → {m}')

print()
print('=== 无词性标注 ===')
for w in words:
    m = (w.get('meaning') or '').strip()
    if m and not POS_RE.match(m):
        print(f'  {w["word"]:<18} → {m[:60]}')
