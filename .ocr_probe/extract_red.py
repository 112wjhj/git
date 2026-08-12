# -*- coding: utf-8 -*-
"""
完整词条解析（OCR 完成后运行）
从 ocr_all.json 提取：标红单词 + 词性释义 + 词根词缀 + 例句（英+中）
严格按书顺序（页 → y → x）

版面规则（刘晓艳词汇书）：
- 每页两栏（左栏 x~63-380，右栏 x~570-1050），每栏从上到下若干词条
- 词条结构：单词(红) + 音标 + 词性释义 + [词根词缀/联想/形近对照] + [考/例 英文例句+中文] + [派 派生(不要)] + [同 同义词(不要)]
- 只保留标红的单词；派生词（派）、同义词（同）不取
- 版式标记字：例/考/记/派/同/2/12 等（红色但不是目标）
"""
import json, re, os

OCR = r'D:\七遍词\.ocr_probe\ocr_all.json'
OUT = r'D:\七遍词\.ocr_probe\words_raw.json'

with open(OCR, encoding='utf-8') as f:
    items = json.load(f)

items.sort(key=lambda r: (r['page'], r['y'], r['x']))

RED_THRESHOLD = 0.015
WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'\- ]{1,29}$")

# 单字/版式标记（红但排除）
NOISE = {'例', '考', '记', '派', '同', '2', '12', 'Unit', 'Lesson', 'PART'}

def is_target_word(r):
    t = r['text'].strip()
    if not WORD_RE.match(t): return False
    if t in NOISE: return False
    # 排除"派xxx"/"同xxx"（派生/同义词跟红标记粘连）
    if re.match(r'^(派|同)[a-zA-Z]', t): return False
    # 排除"Unit N"/"Lesson N"
    if re.match(r'^(Unit|Lesson|PART)\s*\d', t, re.I): return False
    return True

red_words = []
for r in items:
    if r['red'] >= RED_THRESHOLD and is_target_word(r):
        red_words.append(r)

print(f'检测到 {len(red_words)} 个标红目标单词')
# 输出前 30 个看效果
for w in red_words[:30]:
    print(f"  页{w['page']} y{w['y']} x{w['x']} red={w['red']:.3f} [{w['text']}]")

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump([{'page': w['page'], 'y': w['y'], 'x': w['x'], 'word': w['text'].strip(), 'red': w['red']} for w in red_words], f, ensure_ascii=False, indent=1)
print(f'已保存 {OUT}')
