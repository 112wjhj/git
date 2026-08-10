# -*- coding: utf-8 -*-
"""全词库例句错位检查：例句是否含目标单词"""
import json, re, os, glob

# 检查所有 *_examples.json
for ex_file in sorted(glob.glob('cloudBanks/*_examples.json')):
    bank_id = os.path.basename(ex_file).replace('_examples.json', '')
    if bank_id == '_common' or bank_id.startswith('ky'):
        continue
    bank_file = f'cloudBanks/{bank_id}.json'
    if not os.path.exists(bank_file):
        continue
    try:
        examples = json.load(open(ex_file, encoding='utf-8'))
        bank = json.load(open(bank_file, encoding='utf-8'))
        words = bank['words']
        word_by_id = {w['id']: w for w in words}
        # 单词文本→ID 反查（用于按文本匹配）
        word_to_id = {}
        for w in words:
            wl = (w.get('word') or '').strip().lower()
            if wl and wl not in word_to_id:
                word_to_id[wl] = w['id']
    except Exception as e:
        print(f'⚠️ {bank_id}: 读取失败 {e}')
        continue

    # 统计例句含自身单词的比例（按文本匹配，容错）
    total = 0
    self_match = 0
    for wid, ex in examples.items():
        w = word_by_id.get(wid, {})
        word = (w.get('word') or '').lower()
        if not word or len(word) < 3:
            continue
        total += 1
        en_part = ex.split('|')[0] if '|' in ex else ex
        if re.search(r'\b' + re.escape(word) + r'\b', en_part.lower()):
            self_match += 1
    rate = self_match * 100 // total if total else 0
    flag = '✅' if rate >= 80 else ('🟡' if rate >= 50 else '❌')
    print(f'{flag} {bank_id:<16} 例句{total:>5}条, 含自身单词 {self_match:>4} ({rate}%)')
