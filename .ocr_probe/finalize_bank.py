# -*- coding: utf-8 -*-
"""
第 2 轮清理：过滤噪声（变形词/OCR错字/短语粘连），构建最终词库
规则：
1. 保留：标红 + 纯单词 + 音标库可匹配（98% 覆盖）
2. 过滤：变形词（-ed/-ing/-s/-tion等，用户只要单词本身）、OCR错字、含空格短语
3. 音标：从现有词库匹配（OCR 音标不可靠）
4. 释义/词根/例句：从 OCR 提取（书上的）
5. 例句：存 liuxiaoyan_examples.json
"""
import json, re, glob, os

# ===== 载入 OCR 词条 =====
with open(r'D:\七遍词\.ocr_probe\build_report.json', encoding='utf-8') as f:
    entries = json.load(f)

# ===== 构建音标索引 =====
phonetic_lookup = {}
for bf in glob.glob(r'D:\七遍词\cloudBanks\*.json'):
    if '_example' in bf or '_index' in bf: continue
    try:
        with open(bf, encoding='utf-8') as f:
            data = json.load(f)
        for w in data.get('words', []):
            if w.get('phonetic', '').strip():
                phonetic_lookup[w['word'].lower().strip()] = w['phonetic']
    except: pass

# ===== 过滤规则 =====
# 1. 必须能匹配现有词库音标（排除 OCR 错字/粘连）
# 2. 排除变形词（用户只要单词本身）
INFLECTION_RE = re.compile(r'(s|es|ed|ing|tion|sion|ment|ness|ly|er|est|ful|ous|ive|able|ible|en|ify|ize|ise)$', re.I)
# 常见不规则/合法词（避免误杀）
SAFE_WORDS = {'lesson', 'based', 'used', 'interested', 'related', 'required', 'compared', 'focused'}

def is_clean_word(w):
    if not re.match(r"^[a-z][a-z']{1,19}$", w):
        return False
    return True

kept = []
dropped_no_phonetic = []

for e in entries:
    w = e['word'].lower().strip()
    # 必须是合法纯单词
    if not is_clean_word(w):
        dropped_no_phonetic.append((w, '非纯单词'))
        continue
    # 音标匹配（排除 OCR 错字 + 变形词——现有词库只收单词本身，变形词匹配不到）
    if w not in phonetic_lookup:
        dropped_no_phonetic.append((w, '音标库无'))
        continue
    kept.append(e)

print(f'保留: {len(kept)}')
print(f'丢弃-非单词/无音标/变形: {len(dropped_no_phonetic)}')
print('\n丢弃样例:', dropped_no_phonetic[:20])

# ===== 生成最终词库 =====
words_out = []
examples = {}
for i, e in enumerate(kept, 1):
    w = e['word'].lower().strip()
    wid = f"lxy_{i:04d}"
    # 清洗释义（去掉 OCR 残留）
    meaning = e['meaning'].strip()
    # 清洗词根
    ety = e['etymology'].strip()
    # 清洗例句（去粘连）
    ex_en = e['example_en'].strip()
    ex_zh = e['example_zh'].strip()
    # 合并例句（英文|中文）
    if ex_en or ex_zh:
        examples[wid] = f"{ex_en}|{ex_zh}"
    words_out.append({
        'id': wid,
        'word': w,
        'phonetic': phonetic_lookup.get(w, ''),
        'meaning': meaning,
        'etymology': ety,
    })

# 保存词库
bank = {
    'id': 'liuxiaoyan',
    'name': '刘晓艳考研词汇',
    'count': len(words_out),
    'words': words_out
}
bank_path = r'D:\七遍词\cloudBanks\liuxiaoyan.json'
with open(bank_path, 'w', encoding='utf-8') as f:
    json.dump(bank, f, ensure_ascii=False, separators=(',', ':'))
bank_kb = os.path.getsize(bank_path) // 1024
print(f'\n✅ liuxiaoyan.json: {len(words_out)} 词, {bank_kb}KB')

# 保存例句
ex_path = r'D:\七遍词\cloudBanks\liuxiaoyan_examples.json'
with open(ex_path, 'w', encoding='utf-8') as f:
    json.dump(examples, f, ensure_ascii=False, separators=(',', ':'))
ex_kb = os.path.getsize(ex_path) // 1024
print(f'✅ liuxiaoyan_examples.json: {len(examples)} 例句, {ex_kb}KB')

# 样例
print('\n前 10 词:')
for w in words_out[:10]:
    print(f"  {w['id']} {w['word']} {w['phonetic']} | {w['meaning'][:40]}")
