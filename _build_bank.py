# -*- coding: utf-8 -*-
"""终检构建：用 ECDICT 校验单词合法性 + 替换干净音标 → 最终词库 JSON"""
import json, csv, re

ECDICT = r'd:\七遍词\_ecdict.csv'
IN_BANK = r'd:\七遍词\cloudBanks\liuxiaoyan.json'
REPORT = r'd:\七遍词\_final_report.txt'

# 1) 加载 ECDICT
ec = {}
with open(ECDICT, encoding='utf-8', errors='replace') as f:
    for row in csv.DictReader(f):
        w = (row.get('word') or '').strip().lower()
        ph = (row.get('phonetic') or '').strip()
        if w and w not in ec:
            ec[w] = ph

bank = json.load(open(IN_BANK, encoding='utf-8'))
words = bank['words']

fixed_word = 0
fixed_ph = 0
dropped = []
out = []
for e in words:
    w0 = e['word']
    wl = w0.lower()
    if wl not in ec:
        # 清洗：行首大写噪声 / 词尾复选框噪声
        cand = None
        if re.match(r'^[A-Z][a-z]', w0) and w0[1:].lower() in ec:
            cand = w0[1:]
        elif re.search(r'[xX×]$', w0) and w0[:-1].lower() in ec:
            cand = w0[:-1]
        if cand:
            e['word'] = cand
            wl = cand.lower()
            fixed_word += 1
        elif not e.get('etymology') and not e.get('example'):
            dropped.append(w0)   # 附录 OCR 垃圾词，丢弃
            continue
        # 正文词（有词根/例句）即使不在 ECDICT 也保留（如短语 according to）
    ph = ec.get(wl, '')
    if ph:
        # ECDICT 音标规范化：ә（西里尔）→ ə，去掉音节点
        e['phonetic'] = '/' + ph.replace('ә', 'ə').replace('.', '') + '/'
        fixed_ph += 1
    # 释义粘连截断：切掉并入的下一条"word /ph/"尾巴
    e['meaning'] = re.split(r'\s+[A-Za-z][A-Za-z\-]*\s*[*×x☆★]?\s*/[^/]+/', e['meaning'])[0].strip()

# 重新编号
for i, e in enumerate(out if False else words):
    pass
final = [e for e in words if e not in []]  # placeholder
final = []
seen = set()
for e in words:
    wl = e['word'].lower()
    if wl in seen:
        continue
    seen.add(wl)
    final.append(e)
for i, e in enumerate(final):
    e['id'] = f'lxy_{i+1:04d}'

bank['words'] = final
bank['count'] = len(final)
for path in (r'd:\七遍词\cloudBanks\liuxiaoyan.json', r'd:\七遍词\cloudfunctions\initBanks\banks\liuxiaoyan.json'):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)

with open(REPORT, 'w', encoding='utf-8') as rep:
    rep.write(f'最终词条: {len(final)}\n')
    rep.write(f'词名清洗修正: {fixed_word}\n')
    rep.write(f'音标替换为ECDICT: {fixed_ph}\n')
    rep.write(f'丢弃垃圾词: {len(dropped)}\n')
    rep.write(f'缺音标: {sum(1 for e in final if not e["phonetic"])}\n')
    rep.write(f'有词根: {sum(1 for e in final if e["etymology"])}\n')
    rep.write(f'有例句: {sum(1 for e in final if e["example"])}\n\n')
    rep.write('丢弃样例: ' + ', '.join(dropped[:20]) + '\n\n')
    rep.write('===== 随机抽检 =====\n')
    import random
    random.seed(42)
    for e in random.sample(final, 12):
        rep.write(json.dumps(e, ensure_ascii=False) + '\n')
print('final:', len(final), '| wordFix:', fixed_word, '| phFix:', fixed_ph, '| dropped:', len(dropped))
