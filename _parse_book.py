# -*- coding: utf-8 -*-
"""
解析 _ocr_pages.jsonl → 结构化词条（v2）
版式：左右双栏；词条顺序 = 词 → 音标 → 词性释义 → 记(词根词缀/联想/谐音) → 例(英文+中文) → 派/同/考
要点：
- 单字版块标记（记/例/派/同/考）常与正文合并成行首 → 先剥离行首标记
- 词行在释义行之前：暂存 pending，释义行来绑定
- word/phonetic/pos 合体行（衍生词）也收录为词条
- 同义词行（纯逗号分隔单词）跳过，防止混进例句
- 中英混排行（例句下半截+翻译）按首个中文字符切开
"""
import json, re

IN = r'd:\七遍词\_ocr_pages.jsonl'
OUT = r'd:\七遍词\_parsed_words.json'
REPORT = r'd:\七遍词\_parse_report.txt'

COL_SPLIT = 660
SAME_LINE_DY = 14

POS_RE = re.compile(r'^(n|v|vt|vi|adj|adv|ad|a|prep|conj|pron|num|art|int)\.\s*\S*[一-鿿]')
COMBINED_RE = re.compile(r"^([A-Za-z][A-Za-z\-']*)\s*/([^/]+)/\s*((?:n|v|vt|vi|adj|adv|ad|a|prep|conj|pron|num)\..*)")
WORD_ONLY_RE = re.compile(r"^[A-Za-z][A-Za-z\-']*(\s*/[^/]+/)?$")
PHONETIC_RE = re.compile(r'/[^/]+/')
ETYM_HINT = re.compile(r'词根|联想|谐音|词源|记忆法|→')
SYNONYM_RE = re.compile(r'^[A-Za-z][A-Za-z\-]*(\s*,\s*[A-Za-z][A-Za-z\-]*)+$')
CN_FIRST = re.compile(r'[一-鿿]')
MARKS = '记例派同考'

FURNITURE_RE = [
    re.compile(r'考研英语你还在背单词吗'),
    re.compile(r'PART\s*\d'),
    re.compile(r'^Unit\s*\d+$'),
    re.compile(r'^Lesson\s*\d+$'),
    re.compile(r'我希望能做你考研路上'),
    re.compile(r'^\d{1,3}$'),
    re.compile(r'^\d{2,3}\s*/'),
    re.compile(r'相关$|^--|^-\s*近义|^"[^"]*"'),
    re.compile(r'公众号|研池大叔|免费分享'),
]

def is_furniture(t):
    return any(r.search(t) for r in FURNITURE_RE)

def has_cn(t):
    return bool(CN_FIRST.search(t))

def is_english_long(t):
    if has_cn(t):
        return False
    return len(re.sub(r'[^A-Za-z]', '', t)) >= 18

def parse_column(boxes):
    # 1) 合并同一视觉行（按 x 排序拼接）
    raw = []
    for x0, y0, t in sorted(boxes, key=lambda b: b[1]):
        if raw and abs(y0 - raw[-1][1]) <= SAME_LINE_DY:
            raw[-1][2].append((x0, t))
            raw[-1][1] = min(raw[-1][1], y0)
        else:
            raw.append([x0, y0, [(x0, t)]])
    merged = []
    for x0, y0, parts in raw:
        parts.sort()
        merged.append((x0, y0, ' '.join(p[1] for p in parts)))

    entries = []
    cur = None
    mode = None       # None | 'etym' | 'example'
    last_mark = None

    def flush():
        nonlocal cur
        if cur and cur.get('word') and cur.get('meaning'):
            entries.append(cur)
        cur = None

    for x0, y0, text in merged:
        t = text.strip()
        if not t or is_furniture(t):
            continue
        # 剥离行首版块标记（可能与正文合并）
        while t and t[0] in MARKS and len(t) > 1:
            mk, t = t[0], t[1:].strip()
            last_mark = mk
            if mk == '例':
                mode = 'example'
            elif mk == '记':
                mode = 'etym'
            elif mk in ('派', '同', '考'):
                mode = None
        if not t:
            continue
        if t in MARKS:
            last_mark = t
            if t == '例':
                mode = 'example'
            elif t == '记':
                mode = 'etym'
            elif t in ('派', '同', '考'):
                mode = None
            continue

        m_comb = COMBINED_RE.match(t)
        if m_comb and last_mark != '派':
            flush()
            cur = {'word': m_comb.group(1), 'phonetic': '/' + m_comb.group(2) + '/',
                   'meaning': m_comb.group(3).strip(), 'etymology': '', 'example': '', 'exampleZh': ''}
            mode = None
            last_mark = None
            continue

        if POS_RE.match(t):
            if cur and cur.get('_pending'):
                # 词行在前 → 绑定释义
                cur['meaning'] = t
                del cur['_pending']
            else:
                flush()
                cur = {'word': None, 'meaning': t, 'phonetic': '',
                       'etymology': '', 'example': '', 'exampleZh': ''}
            mode = None
            last_mark = None
            continue

        if WORD_ONLY_RE.match(t):
            if cur and not cur.get('meaning') and not cur.get('_pending'):
                # 已有词行又来词行（词云）→ 丢弃旧的
                flush()
            elif cur and cur.get('meaning'):
                flush()
            ph = PHONETIC_RE.search(t)
            word = t.split()[0] if ' ' in t else (t.split('/')[0] if '/' in t else t)
            cur = {'word': word, 'phonetic': ph.group(0) if ph else '',
                   'meaning': '', 'etymology': '', 'example': '', 'exampleZh': '', '_pending': True}
            mode = None
            continue

        if cur is None or cur.get('_pending'):
            # 暂存词行后面来的不是释义 → 不是词条（词云词），丢弃
            if cur and cur.get('_pending'):
                cur = None
            continue

        if ETYM_HINT.search(t):
            mode = 'etym'
            cur['etymology'] += t + ' '
            continue

        if SYNONYM_RE.match(t):
            mode = None
            continue

        # 例句：长英文行直接认定；"例"版块内放宽到短英文行（如 I cannot agree.）
        if is_english_long(t) or (mode == 'example' and re.match(r'^[A-Za-z]', t) and len(re.sub(r'[^A-Za-z]', '', t)) >= 6):
            mode = 'example'
            cur['example'] += t + ' '
            continue

        if has_cn(t):
            m = CN_FIRST.search(t)
            if mode == 'etym' and m and m.start() > 0:
                # 词根区里混入的"英文例句+中文"混排行 → 切到例句
                en_part = t[:m.start()]
                if len(re.sub(r'[^A-Za-z]', '', en_part)) >= 18:
                    mode = 'example'
                    cur['example'] += en_part + ' '
                    cur['exampleZh'] += t[m.start():] + ' '
                    continue
            if mode == 'example':
                # 中英混排：切开
                if m and m.start() > 0 and re.search(r'[A-Za-z]', t[:m.start()]):
                    cur['example'] += t[:m.start()] + ' '
                    cur['exampleZh'] += t[m.start():] + ' '
                else:
                    cur['exampleZh'] += t + ' '
            elif mode == 'etym':
                cur['etymology'] += t + ' '
            elif not cur['etymology'] and not cur['example'] and '→' not in t:
                # 释义续行；剥离"形近对照"等附加说明（含 → 的是记忆法内容，不进释义）
                cur['meaning'] += t
            elif '→' in t:
                mode = 'etym'
                cur['etymology'] += t + ' '
            continue
        # 其余忽略

    flush()
    return entries

def main():
    all_entries = []
    with open(IN, encoding='utf-8') as f:
        pages = [json.loads(l) for l in f]
    for pg in pages:
        boxes = pg['lines']
        left = [(b[0], b[1], b[4]) for b in boxes if b[0] < COL_SPLIT]
        right = [(b[0], b[1], b[4]) for b in boxes if b[0] >= COL_SPLIT]
        for col in (left, right):
            for e in parse_column(col):
                e['page'] = pg['p']
                all_entries.append(e)

    clean = []
    for e in all_entries:
        if not e.get('word') or not e.get('meaning'):
            continue
        e.pop('_pending', None)
        for k in ('meaning', 'etymology', 'example', 'exampleZh'):
            e[k] = re.sub(r'\s+', ' ', e[k]).strip()
        # 释义里的"形近对照"附加说明剥离
        e['meaning'] = re.split(r'形近对照', e['meaning'])[0].strip()
        # 音标 OCR 常见误识修正
        e['phonetic'] = e['phonetic'].replace('&', 'æ').replace('§', 'ʃ').replace('S', 'ʃ').replace('3', 'ʒ')
        clean.append(e)

    byword = {}
    for e in clean:
        w = e['word'].lower()
        score = len(e['meaning']) + len(e['etymology']) + len(e['example'])
        if w not in byword or score > byword[w][0]:
            byword[w] = (score, e)
    final = [v[1] for v in byword.values()]
    final.sort(key=lambda e: e['page'])

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(final, f, ensure_ascii=False, indent=1)

    with open(REPORT, 'w', encoding='utf-8') as rep:
        rep.write(f'总词条: {len(final)}\n')
        rep.write(f'缺音标: {sum(1 for e in final if not e["phonetic"])}\n')
        rep.write(f'缺词根: {sum(1 for e in final if not e["etymology"])}\n')
        rep.write(f'缺例句: {sum(1 for e in final if not e["example"])}\n\n')
        rep.write('===== 头部样例 5 条 =====\n')
        for e in final[:5]:
            rep.write(json.dumps(e, ensure_ascii=False) + '\n')
        rep.write('\n===== 中部样例 5 条 =====\n')
        for e in final[len(final)//2:len(final)//2+5]:
            rep.write(json.dumps(e, ensure_ascii=False) + '\n')
        rep.write('\n===== 尾部样例 5 条 =====\n')
        for e in final[-5:]:
            rep.write(json.dumps(e, ensure_ascii=False) + '\n')
    print('parsed:', len(final))

if __name__ == '__main__':
    main()
