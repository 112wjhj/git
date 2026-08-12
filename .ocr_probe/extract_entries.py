# -*- coding: utf-8 -*-
"""
刘晓艳词汇书 — 完整词条提取（OCR 完成后运行）
从 ocr_all.json 提取词条，严格按书序，只保留标红单词 + 书例句

版面规则：
- 每页左右两栏（x<400 左栏，x>=400 右栏），每栏从上到下多个词条
- 词条 = 单词(红) + 音标 + 词性释义 + [词根/联想/形近] + [考/例 例句英+中] + [派 派生(弃)] + [同 同义词(弃)]
- 只保留标红单词；例句取"考/例"后的英文+中文
"""
import json, re

OCR = r'D:\七遍词\.ocr_probe\ocr_all.json'
OUT = r'D:\七遍词\.ocr_probe\entries_raw.json'

with open(OCR, encoding='utf-8') as f:
    items = json.load(f)

items.sort(key=lambda r: (r['page'], r['y'], r['x']))

RED_THRESHOLD = 0.015
WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'\- ]{1,29}$")
# 版式标记（红色但排除）
MARKERS = {'例', '考', '记', '派', '同', '2', '12'}
# 例句标记（红字引导词）
EX_MARKS = {'例', '考'}

def is_word_text(t):
    t = t.strip()
    if not t or len(t) < 2: return False
    if not WORD_RE.match(t): return False
    if t in MARKERS: return False
    if re.match(r'^(Unit|Lesson|PART)\s*\d', t, re.I): return False
    return True

# ===== 1. 提取标红单词（含位置） =====
red_words = []
for r in items:
    if r['red'] >= RED_THRESHOLD and is_word_text(r['text']):
        red_words.append({
            'page': r['page'], 'y': r['y'], 'x': r['x'],
            'word': r['text'].strip().lower(), 'red': r['red']
        })

# 同页同词去重（目录页重复）
seen = set()
dedup = []
for w in red_words:
    key = (w['page'], w['word'])
    if key in seen: continue
    seen.add(key)
    dedup.append(w)
red_words = dedup

print(f'标红单词（去重后）: {len(red_words)}')

# ===== 2. 单词排序（书序 = 页 → y → x） =====
red_words.sort(key=lambda w: (w['page'], w['y'], w['x']))

# ===== 3. 输出初步结果 =====
with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(red_words, f, ensure_ascii=False, indent=1)

# 打印所有单词（供检查）
for i, w in enumerate(red_words):
    print(f"{i+1:4d}. 页{w['page']:3d} [{w['word']}]")
