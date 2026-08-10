# -*- coding: utf-8 -*-
"""深度检查:释义是否与单词匹配(找明显错位的词)"""
import json, re, random

cur = json.load(open('cloudBanks/ky.json', encoding='utf-8'))
words = cur['words']

# 1. 释义里包含其他单词词形的（污染特征）
def looks_polluted(w):
    word = (w.get('word') or '').lower().strip()
    meaning = w.get('meaning') or ''
    # 释义里出现的中文内容基本无法自动判断，重点检查:
    # a) 释义空
    if not meaning.strip():
        return '空释义'
    # b) 释义中出现 '[' 开头（词典元数据残留）
    if '[经]' in meaning or '[法]' in meaning or '[医]' in meaning:
        return None  # 这些是正常义项
    # c) 释义长度异常短
    if len(meaning) < 3:
        return f'过短: {meaning}'
    return None

issues = {}
for w in words:
    r = looks_polluted(w)
    if r:
        issues[w['id']] = (w['word'], r)

print(f'疑似问题词: {len(issues)}')
for wid, (word, reason) in list(issues.items())[:20]:
    print(f'  [{wid}] {word}: {reason}')

# 2. 检查释义中是否混入英文（正常释义不应有英文长句）
print()
print('=== 释义含英文句子的词（疑似污染）===')
en_sentence = []
for w in words:
    meaning = w.get('meaning') or ''
    # 释义里出现英文单词（不是中文释义）
    en_words = re.findall(r'[a-zA-Z]{4,}', meaning)
    if len(en_words) >= 3:
        en_sentence.append((w['word'], meaning[:80], en_words[:5]))
print(f'数量: {len(en_sentence)}')
for word, meaning, en in en_sentence[:10]:
    print(f'  {word}: {meaning} | 英文词: {en}')
