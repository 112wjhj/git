# -*- coding: utf-8 -*-
"""基于本地权威词典 ECDICT (_ecdict.csv) 生成新权威词库：
   - oxford3000.json : ECDICT 中 oxford 字段=1（牛津3000核心词）
   - coca20000.json  : ECDICT 中 frq(当代美式语料库频率排名) 前 20000 纯单词
音标/释义均来自 ECDICT，离线、权威。
"""
import csv, json, re

EC = '_ecdict.csv'

def to_int(x):
    try:
        return int(x)
    except Exception:
        return 10 ** 12

# 清理字面换行（ECDICT translation 中含字面 \r\n 与真换行）
NEWLINE = re.compile(r'\\r|\\n|\r|\n')
# 清理中文来源噪音标签（保留 [C]/[U]/[pl] 等有用语法标签）
NOISE = re.compile(
    r'\[网络\]|\[计[^\]]*\]|\[书[^\]]*\]|\[口[^\]]*\]|\[谚[^\]]*\]|\[方[^\]]*\]|'
    r'\[喻[^\]]*\]|\[谑[^\]]*\]|\[婉[^\]]*\]|\[废[^\]]*\]|\[罕[^\]]*\]|\[旧[^\]]*\]|'
    r'\[贬[^\]]*\]|\[褒[^\]]*\]|\[粗[^\]]*\]|\[儿[^\]]*\]|\[体[^\]]*\]|\[宗[^\]]*\]|'
    r'\[律[^\]]*\]|\[医[^\]]*\]|\[化[^\]]*\]|\[数[^\]]*\]|\[物[^\]]*\]|\[地[^\]]*\]|'
    r'\[生[^\]]*\]|\[鸟[^\]]*\]|\[植[^\]]*\]|\[动[^\]]*\]|\[鱼[^\]]*\]'
)

def clean_meaning(r):
    t = (r.get('translation') or '')
    t = NEWLINE.sub(' ', t)
    t = NOISE.sub(' ', t)
    t = re.sub(r'\s+', ' ', t).strip()
    if t:
        return t
    d = (r.get('definition') or '')
    d = NEWLINE.sub(' ', d)
    d = re.sub(r'\s+', ' ', d).strip()
    return d

oxford = []
coca = []
with open(EC, encoding='utf-8') as f:
    for r in csv.DictReader(f):
        word = (r.get('word') or '').strip()
        # 只保留纯字母单词（排除词组/缩写/带符号/数字），isalpha 排除一切非纯字母
        if not word or not word.isalpha():
            continue
        if (r.get('oxford') or '').strip() == '1':
            oxford.append((word, r))
        frq = to_int(r.get('frq') or '0')
        if 0 < frq < 10 ** 11:
            coca.append((word, frq, r))

oxford.sort(key=lambda x: x[0].lower())
coca.sort(key=lambda x: x[1])
coca_top = coca[:20000]

def build(items, idp, name):
    out = {'id': idp, 'name': name, 'count': len(items), 'words': []}
    for i, (word, r) in enumerate(items, 1):
        ph = (r.get('phonetic') or '').strip()
        m = clean_meaning(r)
        if len(m) > 300:
            m = m[:300]
        e = {
            'id': '%s_%05d' % (idp, i),
            'word': word,
            'phonetic': ('/' + ph + '/') if ph else '',
            'meaning': m,
        }
        try:
            e['frq'] = int(r.get('frq'))
        except Exception:
            pass
        out['words'].append(e)
    return out

ox = build(oxford, 'oxford3000', '牛津3000核心词（权威）')
json.dump(ox, open('cloudBanks/oxford3000.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('oxford3000 count =', ox['count'])

co = build([(w, r) for (w, frq, r) in coca_top], 'coca20000', 'COCA 美式语料库高频 20000 词')
json.dump(co, open('cloudBanks/coca20000.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('coca20000 count =', co['count'])
