# -*- coding: utf-8 -*-
"""扫描 17 个 wxml 文件中的 emoji 分布与上下文"""
import re, os

ROOT = r'D:\七遍词'
FILES = [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/settings/settings.wxml',
    'miniprogram/pages/profile/profile.wxml',
    'miniprogram/pages/ai-reader/ai-reader.wxml',
    'miniprogram/pages/review/review.wxml',
    'miniprogram/pages/review-list/review-list.wxml',
    'miniprogram/pages/review-reminder/review-reminder.wxml',
    'miniprogram/pages/wordlist/wordlist.wxml',
    'miniprogram/pages/wordPicker/wordPicker.wxml',
    'miniprogram/pages/quicktest/quicktest.wxml',
    'miniprogram/pages/report/report.wxml',
    'miniprogram/pages/practice/practice.wxml',
    'miniprogram/pages/practice-article/practice-article.wxml',
    'miniprogram/pages/practice-cloze/practice-cloze.wxml',
    'miniprogram/pages/practice-sentence/practice-sentence.wxml',
    'miniprogram/pages/practice-dialogue/practice-dialogue.wxml',
    'miniprogram/pages/banks/banks.wxml',
]

MAP = {
    '\u2699\ufe0f': 'gear', '\u2699': 'gear',
    '\u26a1': 'bolt',
    '\U0001f4dd': 'pen',
    '\U0001f4d6': 'book',
    '\U0001f512': 'lock',
    '\U0001f3af': 'target',
    '\U0001f4ac': 'chat',
    '\U0001f465': 'team',
    '\U0001f4ca': 'chart',
    '\U0001f4be': 'disk',
    '\U0001f514': 'bell',
    '\U0001f50a': 'speaker',
    '\U0001f5d1': 'trash',
    '\U0001f4a1': 'bulb',
    '\U0001f441': 'eye',
    '\U0001f5bc': 'image',
    '\U0001f680': 'rocket',
    '\U0001f4cb': 'list',
    '\U0001f4d0': 'ruler',
    '\U0001f4cc': 'pin',
    '\U0001f48e': 'diamond',
    '\U0001f9e0': 'brain',
    '\u270f': 'mark',
    '\U0001f50d': 'search',
    '\U0001f6e0': 'gear',
    '\U0001f527': 'gear',
    '\U0001f525': 'fire',
    '\U0001f58c': 'brush',
}
KEEP = set('\u2605\u2713\u2715\u2717\u2705\u2714\U0001f389\u2728\U0001f331\U0001f525')

emoji_re = re.compile(
    '[\u2600-\u27BF\U0001F000-\U0001FAFF\uFE0F\u2702-\u27B0]'
)

for f in FILES:
    path = os.path.join(ROOT, f)
    if not os.path.exists(path):
        print('!! MISSING %s' % f)
        continue
    lines = open(path, encoding='utf-8').read().split('\n')
    hits = []
    for i, ln in enumerate(lines, 1):
        found = set(emoji_re.findall(ln))
        if found:
            to_rep = sorted(found & set(MAP.keys()))
            to_keep = sorted(found & KEEP)
            hits.append((i, to_rep, to_keep, ln.strip()[:160]))
    print('===== %s (%d lines with emoji) =====' % (f, len(hits)))
    for i, tr, tk, text in hits:
        rep = ','.join(tr) if tr else '-'
        kep = ','.join(tk) if tk else '-'
        print('  L%d REP[%s] KEEP[%s] | %s' % (i, rep, kep, text))
