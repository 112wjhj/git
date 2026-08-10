# -*- coding: utf-8 -*-
"""统计考研词库例句污染范围:例句是否含目标单词 + 是否嵌释义"""
import json, re

examples = json.load(open('cloudBanks/ky_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
word_by_id = {w['id']: w for w in ky['words']}

no_word = []      # 例句不含目标单词
has_zh_meaning = []  # 例句含中文释义（污染特征）
ok = []

for wid, ex in examples.items():
    w = word_by_id.get(wid, {})
    word = (w.get('word') or '').lower()
    if not ex or not ex.strip():
        continue
    # 拆出英文部分（| 前）
    en_part = ex.split('|')[0] if '|' in ex else ex
    # 例句含目标单词？
    if word and re.search(r'\b' + re.escape(word) + r'\b', en_part.lower()):
        ok.append(wid)
    else:
        no_word.append((wid, ex))
    # 例句含中文释义（|a. / |n. / |adv. / |vt. 等词性标记+中文）
    if re.search(r'\|[a-z]+\.\s*[\u4e00-\u9fff]', ex):
        has_zh_meaning.append(wid)

print(f'✅ 例句含目标单词: {len(ok)}')
print(f'❌ 例句不含目标单词: {len(no_word)}')
print(f'⚠️ 例句嵌中文释义(污染): {len(has_zh_meaning)}')
print()
print('=== 不含目标单词的样本（前15）===')
for wid, ex in no_word[:15]:
    w = word_by_id.get(wid, {})
    print(f'[{wid}] {w.get("word","?"):<15} -> {ex[:80]}')
