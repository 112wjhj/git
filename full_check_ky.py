# -*- coding: utf-8 -*-
"""考研词库全量释义校验：
1. 空释义 / 过短释义
2. 释义疑似错位（词性标注异常 / 释义含无关内容）
3. 释义格式异常（缺词性标注 / 乱码）
"""
import json, re

ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = ky['words']

empty = []      # 空释义
too_short = []  # 过短
no_pos = []     # 无词性标注（正常释义应有 n./v./a. 等开头）
weird = []      # 释义含异常字符

POS_RE = re.compile(r'^(n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|aux|num|art|int|interj|abbr|suffix|prefix)\.?[\.\s]', re.I)

for w in words:
    word = w.get('word', '')
    meaning = (w.get('meaning') or '').strip()
    if not meaning:
        empty.append((word, ''))
    elif len(meaning) < 3:
        too_short.append((word, meaning))
    elif not POS_RE.match(meaning):
        no_pos.append((word, meaning[:50]))
    if re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', meaning):
        weird.append((word, meaning[:50]))

print(f'总词数: {len(words)}')
print(f'❌ 空释义: {len(empty)}')
print(f'⚠️ 过短释义(<3字): {len(too_short)}')
print(f'⚠️ 无词性标注开头: {len(no_pos)}')
print(f'⚠️ 含控制字符: {len(weird)}')
print()

if no_pos:
    print('=== 无词性标注样本（前20）===')
    for word, m in no_pos[:20]:
        print(f'  {word:<18} → {m}')
