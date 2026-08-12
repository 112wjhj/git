# -*- coding: utf-8 -*-
"""
附录词表解析 v2（p284-332）+ 合并正文 + 导出词库 JSON
- 半栏文本整段拼接，按"词条起始"前瞻切分（兼容换行/粘连）
- 全角斜杠 ／ 归一；POS 误识容错（r./h. = n.）；词尾复选框噪声 x 用词典二次清洗
"""
import json, re

IN = r'd:\七遍词\_ocr_pages.jsonl'
BODY = r'd:\七遍词\_parsed_words.json'
OUT_BANK = r'd:\七遍词\cloudBanks\liuxiaoyan.json'
OUT_BANK2 = r'd:\七遍词\cloudfunctions\initBanks\banks\liuxiaoyan.json'
REPORT = r'd:\七遍词\_appendix_report.txt'

APPENDIX_START = 284
# 词列带 x0 分区：Z1 词A<200，Z2 详情A 200-650，Z3 词B 650-800，Z4 详情B 800-1100，Z5≥1100 页眉页脚
def zone(x0):
    if x0 < 200: return 1
    if x0 < 650: return 2
    if x0 < 800: return 3
    if x0 < 1100: return 4
    return 5

POS = r'(?:n|v|vt|vi|adj|adv|ad|a|prep|conj|pron|num|art|int|r|h)'
ENTRY_START = re.compile(r"(?<![A-Za-z])(?=[A-Za-z][A-Za-z\-'()]*\s*[*×x☆★]?\s*/[^/]+/\s*" + POS + r"[\.、，。])")
CHUNK = re.compile(r"^([A-Za-z][A-Za-z\-'()]*)\s*[*×x☆★]?\s*/([^/]+)/\s*(.+)$", re.S)
CN = re.compile(r'[一-鿿]')

FURNITURE = [
    re.compile(r'考研英语你还在背单词吗'),
    re.compile(r'PART\s*\d'),
    re.compile(r'^Unit\s*\d*$'),
    re.compile(r'^Lessons?\s*\d*$'),
    re.compile(r'学习日记|完成日期|目标用时|实际用时'),
    re.compile(r'^\d{1,3}$|^~\d+|^\d+~\d+$'),
    re.compile(r'^min\.?/?$'),
    re.compile(r'^[A-Z][a-z]$'),
    re.compile(r'^[A-Z]~[A-Z]$|^\d+~\d+$'),
    re.compile(r'公众号|研池大叔'),
    re.compile(r'我希望能做你考研路上'),
]

def is_furniture(t):
    return any(r.search(t) for r in FURNITURE)

def tidy_phonetic(p):
    for a, b in [('&', 'æ'), ('§', 'ʃ'), ('S', 'ʃ'), ('3', 'ʒ'), ('8', 'θ'), ('Q', 'ɑ'), ('{', 'ʃ'), ('"', "'")]:
        p = p.replace(a, b)
    return p

def parse_appendix_page(boxes):
    entries = []
    for pair in ((1, 2), (3, 4)):
        xs = [b for b in boxes if zone(b[0]) in pair]
        # 同视觉行合并（dy<=10，按 x 拼接）
        xs.sort(key=lambda b: b[1])
        raw = []
        for b in xs:
            t = b[4].strip().replace('／', '/')
            if not t or is_furniture(t):
                continue
            if raw and abs(b[1] - raw[-1][0]) <= 10:
                raw[-1][1].append((b[0], t))
                raw[-1][0] = min(raw[-1][0], b[1])
            else:
                raw.append([b[1], [(b[0], t)]])
        lines = []
        for y0, parts in raw:
            parts.sort()
            lines.append(' '.join(p[1] for p in parts))
        text = ' '.join(lines)
        for chunk in ENTRY_START.split(text):
            chunk = chunk.strip()
            if not chunk:
                continue
            m = CHUNK.match(chunk)
            if not m:
                continue
            word = m.group(1)
            if '(' in word or ')' in word or len(word) < 2:
                continue
            meaning = re.sub(r'\s+', ' ', m.group(3)).strip()
            if not CN.search(meaning):
                continue
            entries.append({'word': word, 'phonetic': tidy_phonetic('/' + m.group(2) + '/'),
                            'meaning': meaning, 'etymology': '', 'example': '', 'exampleZh': ''})
    return entries

def main():
    pages = [json.loads(l) for l in open(IN, encoding='utf-8')]
    app_entries = []
    for pg in pages[APPENDIX_START:]:
        app_entries.extend(parse_appendix_page(pg['lines']))

    app_by = {}
    for e in app_entries:
        w = e['word'].lower()
        if w not in app_by or len(e['meaning']) > len(app_by[w]['meaning']):
            app_by[w] = e

    body = json.load(open(BODY, encoding='utf-8'))
    body_words = set(e['word'].lower() for e in body)

    # 词典：正文词 + 附录一刷词，用于清洗复选框噪声
    dictionary = body_words | set(app_by.keys())

    cleaned = {}
    for w, e in app_by.items():
        word = e['word']
        # 行首大写噪声：Dclub → club（当整词不在词典而去掉首字母在词典时）
        if re.match(r'^[A-Z][a-z]', word) and word.lower() not in dictionary and word[1:].lower() in dictionary:
            e['word'] = word[1:]
            w = e['word'].lower()
        # 词尾复选框噪声：cloudx → cloud
        if re.search(r'[xX×]$', word) and word[:-1].lower() in dictionary:
            e['word'] = word[:-1]
            w = e['word'].lower()
        if w not in cleaned or len(e['meaning']) > len(cleaned[w]['meaning']):
            cleaned[w] = e

    added = [e for w, e in cleaned.items() if w not in body_words]

    final = body + added
    for i, e in enumerate(final):
        e['id'] = f'lxy_{i+1:04d}'
        e.pop('page', None)

    bank = {'id': 'liuxiaoyan', 'name': '刘晓艳考研词汇', 'count': len(final), 'words': final}
    with open(OUT_BANK, 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)
    with open(OUT_BANK2, 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)

    with open(REPORT, 'w', encoding='utf-8') as rep:
        rep.write(f'正文词条: {len(body)}\n')
        rep.write(f'附录一刷: {len(app_entries)} → 去重 {len(app_by)} → 清洗后 {len(cleaned)} → 新增 {len(added)}\n')
        rep.write(f'最终词库: {len(final)}\n')
        rep.write(f'缺音标: {sum(1 for e in final if not e["phonetic"])}\n')
        rep.write(f'有词根: {sum(1 for e in final if e["etymology"])}\n')
        rep.write(f'有例句: {sum(1 for e in final if e["example"])}\n\n')
        rep.write('===== 附录新增样例 12 条 =====\n')
        for e in added[:12]:
            rep.write(json.dumps(e, ensure_ascii=False) + '\n')
    print('body:', len(body), '| appendix new:', len(added), '| final:', len(final))

if __name__ == '__main__':
    main()
