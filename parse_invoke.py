# -*- coding: utf-8 -*-
"""剥两层转义解析 RetMsg"""
import re, json

raw = open('invoke_out.txt', encoding='utf-8').read()
m = re.search(r'RetMsg: (.+)', raw)
s = m.group(1).strip()

# 剥一层：\\\" → \"
s1 = s.replace('\\\\"', '"').replace('\\\\', '\\')
# 再剥一层：\" → "
s2 = s1.replace('\\"', '"')
try:
    d = json.loads(s2)
    print('剥两层后解析 OK, keys:', list(d.keys()))
    for k in d:
        print(f'{k}:', str(d[k])[:120])
except Exception as e:
    print('仍失败:', str(e)[:80])
    print('s2 前 200:', s2[:200])
