# -*- coding: utf-8 -*-
"""核对：书里实际有多少 记(词根/联想/谐音) 和 例(例句) 版块 vs 解析结果"""
import json, re

pages = [json.loads(l) for l in open(r'd:\七遍词\_ocr_pages.jsonl', encoding='utf-8')]
parsed = json.load(open(r'd:\七遍词\_parsed_words.json', encoding='utf-8'))

etym_hint = re.compile(r'词根词缀|联想|谐音|词源')
marks = ('记', '例', '派', '同', '考')

out = open(r'd:\七遍词\_verify.txt', 'w', encoding='utf-8')
total_etym_lines = 0
total_li_marks = 0
total_ji_marks = 0
body_pages = 0
for pg in pages[1:284]:   # 正文
    body_pages += 1
    for b in pg['lines']:
        t = b[4].strip()
        if etym_hint.search(t):
            total_etym_lines += 1
        if t == '例' or t.startswith('例') and len(t) <= 2:
            total_li_marks += 1
        if t == '记' or (t.startswith('记') and len(t) <= 2):
            total_ji_marks += 1

# 解析结果统计（正文部分）
with_etym = sum(1 for e in parsed if e.get('etymology'))
with_ex = sum(1 for e in parsed if e.get('example'))

out.write(f'正文页数: {body_pages}\n')
out.write(f'书中"词根词缀/联想/谐音"提示行总数: {total_etym_lines}\n')
out.write(f'书中"记"版块标记数: {total_ji_marks}\n')
out.write(f'书中"例"版块标记数: {total_li_marks}\n')
out.write(f'---\n')
out.write(f'解析结果（正文+附录去重后 {len(parsed)} 条）:\n')
out.write(f'  带词根: {with_etym}\n')
out.write(f'  带例句: {with_ex}\n')

# 每页词条数抽样：看解析是否漏词
out.write('\n===== 每页解析词条数抽样 =====\n')
from collections import Counter
per_page = Counter(e['page'] for e in parsed)
for p in [1, 5, 12, 50, 100, 150, 200, 250, 280]:
    out.write(f'p{p}: {per_page.get(p, 0)} 条\n')
out.close()
print('done')
