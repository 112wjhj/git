# -*- coding: utf-8 -*-
"""从 Word.fson.docx 提取词条（单行 JSON 数组：["word pos. 释义", ...]）→ 转 [{word, meaning}]"""
import json
import io
import zipfile
import re

SRC = '.hermes/desktop-attachments/Word.fson.docx'
OUT = 'D:/Users/wjh/Desktop/考研真题词_可导入.json'  # 会修正

# 1. 从 docx 提取文本（document.xml）
with zipfile.ZipFile(SRC, 'r') as z:
    xml = z.read('word/document.xml').decode('utf-8')

# 提取所有 <w:t> 文本节点
texts = re.findall(r'<w:t[^>]*>([^<]*)</w:t>', xml)
full = ''.join(texts)
full = full.replace('&amp;', '&').replace('&lt;', '<').replace('&gt;', '>').replace('&quot;', '"').replace('&apos;', "'")
full = full.strip()

# 2. 解析 JSON 数组
data = None
try:
    data = json.loads(full)
except Exception as e:
    print('JSON 直接解析失败:', e)
    # 尝试去掉首尾非 JSON 内容
    m = re.search(r'\[.*\]', full, re.S)
    if m:
        try:
            data = json.loads(m.group(0))
        except Exception as e2:
            print('提取数组后解析失败:', e2)

if data is None:
    print('无法解析，前500字:', full[:500])
    raise SystemExit(1)

print('原始条目数:', len(data))
print('样例:', data[0], '||', data[5])

# 3. 每条字符串解析：单词 + 词性 + 释义
#    格式: "abandon v. 抛弃，放弃" 或 "account n. 描述；账目 v. 占（比例）"
#    或短语无词性: "a handful of sb / sth 少数人 (或物)"
def split_word_rest(s):
    """把 'word pos. meaning' 拆成 (word, rest)。word 到第一个空格前，但短语如 'data bank' 保留"""
    s = s.strip()
    # 先处理 'toxic adj.有毒的'（词性和释义间无空格）
    m0 = re.match(r'^(.*?)\s+(n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|num\.|art\.|int\.|aux\.|vt\.|vi\.|prefix\.|suffix\.|abbr\.)(\s.*|[\u4e00-\u9fff].*)$', s)
    if m0:
        return m0.group(1), m0.group(2) + (m0.group(3) if m0.group(3) else '')
    # 尝试匹配: 单词/短语 + 空格 + (n./v./adj./adv./prep./prefix./null)
    m = re.match(r'^(.*?)\s+(n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|num\.|art\.|int\.|aux\.|vt\.|vi\.|prefix\.|suffix\.|abbr\.)\s+(.*)$', s)
    if m:
        return m.group(1), m.group(2) + ' ' + m.group(3)
    # 没有词性，单词后面直接跟释义（英文单词 + 空格 + 中文）
    # ★ 支持短语：第一个词可以小写（be/contribute/call 等动词开头），
    #   词头部分允许含省略号……和 = 号（如 'be regarded as…… =be considered as……'）
    m2 = re.match(r'^([A-Za-z][A-Za-z0-9\-\s/.,()…=]*?)\s+([\u4e00-\u9fff].*)$', s)
    if m2:
        return m2.group(1).strip(), m2.group(2).strip()
    # 无法拆分，整条当 word（释义空）
    return s, ''

words = []
problems = []
for item in data:
    if not isinstance(item, str):
        problems.append(str(item)[:50])
        continue
    word, meaning = split_word_rest(item)
    if not word or not meaning:
        problems.append(item[:60])
        continue
    words.append({'word': word, 'meaning': meaning})

# 去重（同词头保留第一个）
seen = {}
dedup = []
dups = []
for w in words:
    key = w['word'].lower()
    if key in seen:
        dups.append(w['word'])
        continue
    seen[key] = True
    dedup.append(w)
words = dedup

result = {'name': '考研真题词', 'words': words}
with io.open('考研真题词_可导入.json', 'w', encoding='utf-8', newline='') as f:
    json.dump(result, f, ensure_ascii=False, indent=2)

print('✅ 转换完成')
print('有效词:', len(words))
print('跳过:', len(problems), problems[:10])
print('重复词:', len(dups), dups[:10])
print('样例:', json.dumps(words[0], ensure_ascii=False), '||', json.dumps(words[10], ensure_ascii=False))
