# -*- coding: utf-8 -*-
"""
最终打磨：
1. 词根字符串 → App 期望的 {r, m} 对象（词根行才能显示）
2. 书中例句合并进 _common_examples.json（学习/复习页实际读取的公共例句库，按单词小写 key）
3. 同步增补 liuxiaoyan_examples.json（ID  keyed，保持词库专属文件惯例）
"""
import json, re

BANK_PATHS = (r'd:\七遍词\cloudBanks\liuxiaoyan.json', r'd:\七遍词\cloudfunctions\initBanks\banks\liuxiaoyan.json')
COMMON = r'd:\七遍词\cloudBanks\_common_examples.json'
LXY_EX = r'd:\七遍词\cloudBanks\liuxiaoyan_examples.json'
PARSED = r'd:\七遍词\_parsed_words.json'
REPORT = r'd:\七遍词\_polish_report.txt'

LABEL_RE = re.compile(r'^(词根词缀|联想|谐音|词源|记忆法)\s*[:：]?\s*')

def to_etym_obj(s):
    """书中的记忆法文本 → {r: 词根拆解, m: 记忆说明}"""
    s = re.sub(r'\s+', ' ', s).strip()
    s = LABEL_RE.sub('', s)
    if '→' in s:
        head, tail = s.split('→', 1)
        head = head.strip(' ，,。;；')
        tail = tail.strip()
        # head 里若粘连了长中文故事（≥8 个连续汉字），在最后一个闭括号处截断
        m_run = re.search(r'[一-鿿]{8,}', head)
        if m_run:
            cut = max(head.rfind('）', 0, m_run.start()), head.rfind(')', 0, m_run.start()))
            if cut > 0:
                tail = head[cut + 1:].strip() + '→' + tail
                head = head[:cut + 1].strip()
        r = head[:60].strip()
        m = tail[:100].strip()
        return {'r': r, 'm': m}
    # 无箭头：整体作 r
    return {'r': s[:60], 'm': ''}

# ===== 1. 词根对象化 =====
bank = json.load(open(BANK_PATHS[0], encoding='utf-8'))
converted = 0
for e in bank['words']:
    et = e.get('etymology')
    if isinstance(et, str) and et.strip():
        e['etymology'] = to_etym_obj(et)
        converted += 1
    elif not et:
        e.pop('etymology', None)   # 空字符串字段去掉，避免阻塞 enrichWords

for p in BANK_PATHS:
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)

# ===== 2. 例句合并进公共例句库（单词小写 key，不覆盖已有）=====
parsed = json.load(open(PARSED, encoding='utf-8'))
common = json.load(open(COMMON, encoding='utf-8'))
bank_words = set(e['word'].lower() for e in bank['words'])

added_common = 0
for e in parsed:
    w = e['word'].lower()
    en = re.sub(r'\s+', ' ', e.get('example', '')).strip()
    zh = re.sub(r'\s+', ' ', e.get('exampleZh', '')).strip()
    if not en or w not in bank_words:
        continue
    if w not in common or not common[w]:
        common[w] = en + '|' + zh
        added_common += 1

with open(COMMON, 'w', encoding='utf-8') as f:
    json.dump(common, f, ensure_ascii=False)

# ===== 3. liuxiaoyan_examples.json 增补（ID keyed，保留已有）=====
try:
    lxy_ex = json.load(open(LXY_EX, encoding='utf-8'))
except Exception:
    lxy_ex = {}
by_word = {e['word'].lower(): e for e in parsed}
added_lxy = 0
for e in bank['words']:
    if e['id'] in lxy_ex:
        continue
    src = by_word.get(e['word'].lower())
    if src and src.get('example', '').strip():
        en = re.sub(r'\s+', ' ', src['example']).strip()
        zh = re.sub(r'\s+', ' ', src.get('exampleZh', '')).strip()
        lxy_ex[e['id']] = en + '|' + zh
        added_lxy += 1
with open(LXY_EX, 'w', encoding='utf-8') as f:
    json.dump(lxy_ex, f, ensure_ascii=False)

with open(REPORT, 'w', encoding='utf-8') as rep:
    rep.write(f'词根对象化: {converted} 条\n')
    rep.write(f'公共例句库新增: {added_common} 条（总量 {len(common)}）\n')
    rep.write(f'liuxiaoyan_examples 增补: {added_lxy} 条（总量 {len(lxy_ex)}）\n\n')
    rep.write('===== 词根对象样例 =====\n')
    n = 0
    for e in bank['words']:
        if isinstance(e.get('etymology'), dict) and n < 8:
            rep.write(f"{e['word']}: r={e['etymology']['r']!r} m={e['etymology']['m']!r}\n")
            n += 1
print('etym converted:', converted, '| common +', added_common, '| lxy_ex +', added_lxy)
