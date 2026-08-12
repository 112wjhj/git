# -*- coding: utf-8 -*-
"""
刘晓艳词书 → 完整词库构建
输入: .ocr_probe/ocr_all.json
输出:
  cloudBanks/liuxiaoyan.json          — 词库（严格书序）
  cloudBanks/liuxiaoyan_examples.json — 书例句（word: "英文|中文"）
  .ocr_probe/build_report.json        — 构建报告

规则：
1. 只收标红单词（红占比>=阈值）
2. 严格书序（页 → y → x）
3. 例句用书上的（"考/例"引导的英文+中文），存 liuxiaoyan_examples.json
4. 词性释义/词根词缀/音标从 OCR 提取；音标缺失时从现有词库匹配
"""
import json, re, os, sys

OCR = r'D:\七遍词\.ocr_probe\ocr_all.json'
BANK_OUT = r'D:\七遍词\cloudBanks\liuxiaoyan.json'
EX_OUT = r'D:\七遍词\cloudBanks\liuxiaoyan_examples.json'
REPORT = r'D:\七遍词\.ocr_probe\build_report.json'

RED_THRESHOLD = 0.015
WORD_RE = re.compile(r"^[a-zA-Z][a-zA-Z'\- ]{1,29}$")
MARKERS = {'例', '考', '记', '派', '同', '2', '12'}

with open(OCR, encoding='utf-8') as f:
    items = json.load(f)
items.sort(key=lambda r: (r['page'], r['y'], r['x']))

# ===== 1. 收集全部文本块（按页分组） =====
pages = {}
for r in items:
    pages.setdefault(r['page'], []).append(r)
for pg in pages:
    pages[pg].sort(key=lambda r: (r['y'], r['x']))

# ===== 2. 提取标红单词 =====
def is_word_text(t):
    t = t.strip()
    if not t or len(t) < 2: return False
    if not WORD_RE.match(t): return False
    if t.lower() in MARKERS: return False
    if re.match(r'^(unit|lesson|part)\s*\d', t, re.I): return False
    # 排除版式残留："lesson"、"part01" 等
    if t.lower() in ('lesson', 'part', 'unit'): return False
    return True

red_words = []
for r in items:
    if r['red'] >= RED_THRESHOLD and is_word_text(r['text']):
        red_words.append({'page': r['page'], 'y': r['y'], 'x': r['x'],
                          'word': r['text'].strip().lower()})

# 去重（同页同词保留正文位置的——下方有音标/释义的才算正文）
def _has_entry_content(w):
    """该位置下方 180px 内是否有音标或词性释义（词条特征）"""
    blocks = pages.get(w['page'], [])
    below = [b for b in blocks if b['y'] > w['y'] and b['y'] - w['y'] <= 180]
    for b in below:
        t = b['text'].strip()
        if t.startswith('/') or re.match(r'^(v\.|n\.|adj\.|adv\.|prep\.|conj\.|pron\.)', t):
            return True
    return False

by_key = {}
for w in red_words:
    key = (w['page'], w['word'])
    if key not in by_key:
        by_key[key] = w
    else:
        # 保留有词条内容的；都无则保留 y 大的
        cur = by_key[key]
        if not _has_entry_content(cur) and _has_entry_content(w):
            by_key[key] = w
        elif not _has_entry_content(cur) and not _has_entry_content(w) and w['y'] > cur['y']:
            by_key[key] = w
dedup = list(by_key.values())
red_words = dedup
red_words.sort(key=lambda w: (w['page'], w['y'], w['x']))

print(f'标红单词: {len(red_words)}')

# ===== 3. 每个单词找它下方的词条信息（音标/释义/词根/例句） =====
def find_below(page_blocks, y, x, max_dy=180, column_width=480):
    """找单词下方同栏的文本块（词条内容）"""
    col = 'L' if x < 400 else 'R'
    found = []
    for b in page_blocks:
        if b['y'] <= y: continue
        if b['y'] - y > max_dy: break
        b_col = 'L' if b['x'] < 400 else 'R'
        if b_col != col: continue
        found.append(b)
    return found

def extract_entry(word_info):
    """提取单个词条的完整信息"""
    pg = word_info['page']
    y = word_info['y']
    x = word_info['x']
    word = word_info['word']
    blocks = pages.get(pg, [])
    below = find_below(blocks, y, x)
    
    entry = {
        'word': word,
        'page': pg,
        'y': y,
        'x': x,
        'phonetic': '',
        'meaning': '',
        'etymology': '',
        'example_en': '',
        'example_zh': '',
        'derived': '',   # 派生（不取，但记录）
        'synonym': ''    # 同义词（不取，但记录）
    }
    
    # 下一个单词的位置（同页同栏下方最近的标红词）→ 词条边界
    next_y = None
    for w in red_words:
        if w['page'] == pg and w['x'] // 400 == x // 400 and w['y'] > y + 20:
            next_y = w['y']
            break
    
    in_example = False
    for b in below:
        if next_y and b['y'] >= next_y: break
        t = b['text'].strip()
        if not t: continue
        
        # 音标：/.../ 开头
        if t.startswith('/') and '/' in t[1:]:
            entry['phonetic'] = t.split(' ')[0] if len(t) < 40 else t[:40]
            continue
        # 词性释义：v./n./adj./adv./prep./conj. 开头
        m = re.match(r'^(v\.|n\.|adj\.|adv\.|prep\.|conj\.|pron\.|art\.|int\.|num\.)', t)
        if m and not entry['meaning']:
            entry['meaning'] = t[:80]
            continue
        # 词根词缀/联想/形近
        if t.startswith(('词根', '联想', '形近', '谐音')):
            if not entry['etymology']:
                entry['etymology'] = t[:80]
            continue
        # 例句标记："例"/"考" 或 "例 xxx"/"考 xxx"
        if t.startswith(('例', '考')):
            in_example = True
            body = t[1:].strip()
            if body:
                # 英文例句（含字母）
                if re.search(r'[a-zA-Z]{3,}', body):
                    entry['example_en'] = body
                else:
                    entry['example_zh'] = body
            continue
        # 例句正文（英文/中文）
        if in_example:
            if re.search(r'[a-zA-Z]{3,}', t) and not entry['example_en']:
                entry['example_en'] = t
            elif re.search(r'[\u4e00-\u9fff]{3,}', t) and not entry['example_zh']:
                entry['example_zh'] = t
            continue
        # 派生："派 xxx"
        if t.startswith('派'):
            entry['derived'] = t[1:].strip()[:60]
            in_example = False
            continue
        # 同义词："同 xxx"
        if t.startswith('同'):
            entry['synonym'] = t[1:].strip()[:60]
            in_example = False
            continue
    return entry

print('提取词条信息...')
entries = []
for w in red_words:
    e = extract_entry(w)
    entries.append(e)

# ===== 4. 统计 =====
with_meaning = sum(1 for e in entries if e['meaning'])
with_pho = sum(1 for e in entries if e['phonetic'])
with_ety = sum(1 for e in entries if e['etymology'])
with_ex = sum(1 for e in entries if e['example_en'] or e['example_zh'])
print(f'词条: {len(entries)}, 释义: {with_meaning}, 音标: {with_pho}, 词根: {with_ety}, 例句: {with_ex}')

# ===== 5. 保存报告 =====
with open(REPORT, 'w', encoding='utf-8') as f:
    json.dump(entries, f, ensure_ascii=False, indent=1)
print(f'已保存报告 {REPORT}')
