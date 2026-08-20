# -*- coding: utf-8 -*-
# 基于 PTE 核心词库生成 WFD 备考词汇表（基线）
# 如需从"真实 WFD 句子"提取，请把句子文本发我，我再精炼。
import json

SRC = r'd:/七遍词/cloudBanks/pte.json'
words = json.load(open(SRC, encoding='utf-8'))['words']

# 按词频升序（frq 越小越靠前），同频保持原序
enriched = list(enumerate(words))
enriched.sort(key=lambda x: (x[1].get('frq') if isinstance(x[1].get('frq'), int) else 99, x[0]))

ranked = []
for i, (_, w) in enumerate(enriched, 1):
    ranked.append({
        'rank': i,
        'word': w.get('word', ''),
        'phonetic': w.get('phonetic', ''),
        'meaning': w.get('meaning', ''),
        'frq': w.get('frq', '')
    })

with open(r'd:/七遍词/wfd_vocab.txt', 'w', encoding='utf-8') as f:
    f.write('# PTE / WFD 核心词汇表\n')
    f.write('# 来源：cloudBanks/pte.json（PTE核心词汇，共 %d 词）\n' % len(ranked))
    f.write('# 说明：WFD(听写句子)主要考核学术词汇，本表即 PTE 核心词，按词频升序（高频在前）\n')
    f.write('# 序号\t单词\t音标\t释义\t词频\n')
    for r in ranked:
        f.write('%d\t%s\t%s\t%s\t%s\n' % (r['rank'], r['word'], r['phonetic'], r['meaning'], r['frq']))

with open(r'd:/七遍词/wfd_vocab_top200.txt', 'w', encoding='utf-8') as f:
    f.write('# PTE / WFD 高频 TOP 200（按词频升序）\n')
    f.write('# 序号\t单词\t音标\t释义\t词频\n')
    for r in ranked[:200]:
        f.write('%d\t%s\t%s\t%s\t%s\n' % (r['rank'], r['word'], r['phonetic'], r['meaning'], r['frq']))

with open(r'd:/七遍词/wfd_vocab.json', 'w', encoding='utf-8') as f:
    json.dump(ranked, f, ensure_ascii=False, indent=2)

print('OK total=%d' % len(ranked))
