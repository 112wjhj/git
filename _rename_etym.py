# -*- coding: utf-8 -*-
"""词根字段改名 etymology → etymText：数据保留在词库文件里，但 App 的词根行（读 w.etymology）不会显示"""
import json

for p in (r'd:\七遍词\cloudBanks\liuxiaoyan.json', r'd:\七遍词\cloudfunctions\initBanks\banks\liuxiaoyan.json'):
    bank = json.load(open(p, encoding='utf-8'))
    n = 0
    for e in bank['words']:
        if 'etymology' in e:
            e['etymText'] = e.pop('etymology')
            n += 1
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)
    print(p, '→ etymText:', n)
