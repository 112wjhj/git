# -*- coding: utf-8 -*-
# 从 WFD 高频句子提取单词 → 词汇表（按"在句子中出现的频次"降序）
# 用法：把 WFD 句子每行一句存入本目录 wfd_sentences.txt，再运行本脚本
import json, re, os

ROOT = os.path.dirname(os.path.abspath(__file__))
SENTENCES = os.path.join(ROOT, 'wfd_sentences.txt')
PTE = os.path.join(ROOT, 'cloudBanks', 'pte.json')
OUT_TXT = os.path.join(ROOT, 'wfd_vocab_from_sentences.txt')
OUT_JSON = os.path.join(ROOT, 'wfd_vocab_from_sentences.json')

STOP = set('a an the and or but if then else when while of to in on at by for with from into onto over under '
           'about above below after before between among across through during without within '
           'is are was were be been being am do does did done have has had having '
           'this that these those it its they them their he she his her we us our you your '
           'i me my mine as at so such not no nor can could should would may might must will '
           'shall what which who whom whose how why where there here up down out off'.split())

# 加载 PTE 释义库（用于补充音标/释义）
pte = {}
try:
    for w in json.load(open(PTE, encoding='utf-8'))['words']:
        pte[w['word'].lower()] = w
except Exception as e:
    print('PTE 释义库加载失败（将只输出单词）:', e)

sentences = [l.strip() for l in open(SENTENCES, encoding='utf-8') if l.strip()]
doc_count = {}
for s in sentences:
    words = re.findall(r"[a-zA-Z][a-zA-Z'\-]*", s.lower())
    seen = set()
    for w in words:
        w = w.strip("'")
        if not w or w in STOP:
            continue
        seen.add(w)  # 同一句只计一次（文档频次）
    for w in seen:
        doc_count[w] = doc_count.get(w, 0) + 1

ranked = []
for i, (w, c) in enumerate(sorted(doc_count.items(), key=lambda x: (-x[1], x[0])), 1):
    meta = pte.get(w, {})
    ranked.append({'rank': i, 'word': w, 'in_sentences': c,
                   'phonetic': meta.get('phonetic', ''), 'meaning': meta.get('meaning', '')})

with open(OUT_TXT, 'w', encoding='utf-8') as f:
    f.write('# WFD 句子词汇表（按在句子中出现的频次降序）\n')
    f.write('# 句子数：%d，去重单词数：%d\n' % (len(sentences), len(ranked)))
    f.write('# 序号\t单词\t出现句数\t音标\t释义\n')
    for r in ranked:
        f.write('%d\t%s\t%d\t%s\t%s\n' % (r['rank'], r['word'], r['in_sentences'], r['phonetic'], r['meaning']))

with open(OUT_JSON, 'w', encoding='utf-8') as f:
    json.dump(ranked, f, ensure_ascii=False, indent=2)

print('OK sentences=%d words=%d' % (len(sentences), len(ranked)))
