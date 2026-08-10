# -*- coding: utf-8 -*-
"""重建 ky_examples.json：从 _common_examples 按单词文本匹配（消除 ID 错位）
   - 覆盖 6277 词（93%），例句为权威牛津/朗文例句
   - 未覆盖的 439 词：不写入（前端无例句显示），后续 AI 补
"""
import json, re

common = json.load(open('cloudBanks/_common_examples.json', encoding='utf-8'))
ky = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = ky['words']

new_examples = {}
matched = 0
unmatched = []

for w in words:
    word = (w.get('word') or '').strip().lower()
    ex = common.get(word)
    if ex:
        new_examples[w['id']] = ex
        matched += 1
    else:
        unmatched.append(w.get('word', '?'))

print(f'✅ 匹配: {matched}/{len(words)}')
print(f'❌ 未匹配: {len(unmatched)}')

# 写回原文件（备份旧的）
import shutil, os, time
bak = f'cloudBanks/ky_examples.json.bak_{time.strftime("%Y%m%d_%H%M%S")}'
shutil.copy('cloudBanks/ky_examples.json', bak)
print(f'旧文件已备份: {bak}')

with open('cloudBanks/ky_examples.json', 'w', encoding='utf-8') as f:
    json.dump(new_examples, f, ensure_ascii=False)

sz = os.path.getsize('cloudBanks/ky_examples.json')
print(f'新 ky_examples.json: {len(new_examples)} 条, {sz//1024}KB')

# 验证几个关键词
print()
print('=== 重建后验证 ===')
for wid in ['ky_2729', 'ky_4433', 'ky_0662', 'ky_0500']:
    w = next((x for x in words if x['id'] == wid), {})
    ex = new_examples.get(wid, '无')
    print(f'[{wid}] {w.get("word","?")}: {ex[:60]}')

# 未匹配词保存
with open('cloudBanks/ky_unmatched.json', 'w', encoding='utf-8') as f:
    json.dump(unmatched, f, ensure_ascii=False, indent=1)
print(f'\n未匹配词已存: cloudBanks/ky_unmatched.json ({len(unmatched)} 个)')
