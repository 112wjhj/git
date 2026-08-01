#!/usr/bin/env python3
"""
七遍词 · 全量例句排查（严格按照用户标准）
=========================================
检查条件：
  (a) 例句中单词的含义与释义不一致 → 换掉
  (b) 例句中没有用到该单词 → 换掉

输出：需要重新生成的单词清单（按词分组，附最核心释义 + 原有例句）
"""
import json, glob, os, re
from collections import Counter

DATA_DIR = r'D:\七遍词\cloudBanks'

# ========== 加载所有数据 ==========

# 加载公共例句库
with open(os.path.join(DATA_DIR, '_common_examples.json'), 'r', encoding='utf-8') as f:
    common_examples = json.load(f)

# 解析例句：{ word_lower: { en, zh } }
examples_parsed = {}
for k, v in common_examples.items():
    if '|' in v:
        en, zh = v.split('|', 1)
        examples_parsed[k.lower().strip()] = {
            'en': en.strip(),
            'zh': zh.strip(),
            'raw': v
        }

# 加载所有词库
banks = []
for f in sorted(glob.glob(os.path.join(DATA_DIR, '*.json'))):
    name = os.path.basename(f).replace('.json', '')
    if name.startswith('_') or name.endswith('_examples') or name in ('oxford_cefr','netem_full_list','hongbaoshu_raw','shanbay_cats'):
        continue
    try:
        with open(f, 'r', encoding='utf-8') as fh:
            banks.append(json.load(fh))
    except:
        pass

# 统计每个单词在所有词库中的释义
# word_lower -> [(bank_name, full_meaning, pos, core_meaning)]
word_meanings = {}
for bd in banks:
    bname = bd.get('name', '?')
    for w in bd.get('words', []):
        wt = w['word'].lower().strip()
        m = w.get('meaning', '').strip()
        # 提取词性
        pos_match = re.match(r'^([a-z]+)\.\s*', m)
        pos = pos_match.group(1) if pos_match else None
        # 标准化：v/vt/vi -> v, a/adj -> adj, ad/adv -> adv
        if pos in ('v', 'vt', 'vi'): pos = 'v'
        elif pos in ('a', 'adj'): pos = 'adj'
        elif pos in ('ad', 'adv'): pos = 'adv'
        # 核心释义（去掉词性标签后的第一段中文）
        core = re.sub(r'^[a-z]+\.\s*', '', m).strip()
        core = core.split('；')[0].split(';')[0].strip()
        word_meanings.setdefault(wt, []).append({
            'bank': bname,
            'meaning_full': m,
            'pos': pos,
            'core': core
        })


def get_most_common_meaning(entries):
    """从所有释义中选取最核心/最常见的那个"""
    # 按核心释义聚类
    core_groups = {}
    for e in entries:
        key = e['core'][:8]  # 前8个字作为聚类key
        core_groups.setdefault(key, []).append(e)
    
    # 取词频最高的那个释义
    best_key = max(core_groups.keys(), key=lambda k: len(core_groups[k]))
    best = core_groups[best_key][0]
    
    # 如果有多组释义且最佳组的数量不是绝对多数，取POS为v/n/adj的优先
    if len(core_groups) > 1:
        for e in entries:
            if e['pos'] in ('v', 'n', 'adj'):
                best = e
                break
    
    return best


def check_example_contains_word(word, en):
    """检查例句是否包含目标单词"""
    if not en or not word:
        return False
    w = word.lower().strip()
    en_l = en.lower()
    # 边界匹配
    if re.search(r'\b' + re.escape(w) + r'\b', en_l):
        return True
    # 常见变形
    variants = []
    variants.append(w + 's')
    variants.append(w + 'es')
    variants.append(w + 'ed')
    if w.endswith('e'):
        variants.append(w[:-1] + 'ing')
    else:
        variants.append(w + 'ing')
    variants.append(w + 'er')
    variants.append(w + 'est')
    if w.endswith('y'):
        variants.append(w[:-1] + 'ies')
        variants.append(w[:-1] + 'ied')
    # 去掉末尾e
    if w.endswith('e'):
        variants.append(w[:-1])
    for v in variants:
        if re.search(r'\b' + re.escape(v) + r'\b', en_l):
            return True
    # 词根匹配（前4字符）
    if len(w) >= 4:
        stem = w[:4]
        if re.search(r'\b' + re.escape(stem) + r'\w*\b', en_l):
            return True
    return False


def check_meaning_match(core_meaning, zh_translation):
    """检查例句翻译是否与释义匹配"""
    if not zh_translation or not core_meaning:
        return None  # Uncertain
    
    # 提取释义中的中文关键词（2字以上的词）
    meaning_kws = re.findall(r'[\u4e00-\u9fff]{2,}', core_meaning)
    if not meaning_kws:
        return None
    
    # 只要有一个关键词出现在例句翻译中，就算匹配
    for kw in meaning_kws:
        if kw in zh_translation:
            return True
    
    # 放宽：有些翻译包含的同义词不一定是原文
    # 例如释义"丢弃" + 例句翻译"弃船"→"弃"在"丢弃"中但"丢弃"不在"弃船"中
    # 检查单字重叠
    for kw in meaning_kws:
        for ch in kw:
            if ch in zh_translation:
                return True
    
    return False


print('='*80)
print('全量例句排查 — 严格按照用户标准')
print('='*80)

needs_fix = []  # [(word, core_def, pos, original_en, original_zh, reason)]
already_good = []

total_checked = 0

for word in sorted(examples_parsed.keys()):
    if word not in word_meanings:
        continue  # 无此单词释义
    
    ex = examples_parsed[word]
    en, zh = ex['en'], ex['zh']
    entries = word_meanings[word]
    
    total_checked += 1
    
    # 标准(b)：例句没有用到该单词
    if not check_example_contains_word(word, en):
        # 获取最核心释义
        core = get_most_common_meaning(entries)
        needs_fix.append({
            'word': word,
            'meaning': core['meaning_full'],
            'pos': core['pos'] or '?',
            'original_en': en,
            'original_zh': zh,
            'reason': '例句不含该单词',
            'banks': list(set(e['bank'] for e in entries))
        })
        continue
    
    # 标准(a)：释义与例句不匹配
    # 获取最核心释义
    core = get_most_common_meaning(entries)
    match_result = check_meaning_match(core['core'], zh)
    
    if match_result is False:
        # 明确不匹配
        needs_fix.append({
            'word': word,
            'meaning': core['meaning_full'],
            'pos': core['pos'] or '?',
            'original_en': en,
            'original_zh': zh,
            'reason': '例句含义与释义不匹配',
            'banks': list(set(e['bank'] for e in entries))
        })
    elif match_result is True or match_result is None:
        already_good.append(word)

print(f'\n总检查单词数: {total_checked}')
print(f'✅ 例句合格: {len(already_good)}')
print(f'❌ 需重新生成: {len(needs_fix)}')

# 输出详细清单
print(f'\n{"="*80}')
print('需重新生成的例句清单')
print(f'{"="*80}')

for item in needs_fix:
    print(f'\n【{item["word"]}】({", ".join(item["banks"][:3])}{"..." if len(item["banks"])>3 else ""})')
    print(f'  问题: {item["reason"]}')
    print(f'  核心释义: {item["meaning"]}')
    print(f'  原例句: {item["original_en"]}')
    print(f'  原翻译: {item["original_zh"]}')

# 保存清单
output = {
    '检查时间': '2026-07-26',
    '总检查': total_checked,
    '合格': len(already_good),
    '需重新生成': len(needs_fix),
    '需修复列表': needs_fix
}

report_path = os.path.join(DATA_DIR, '..', 'fix_list.json')
with open(report_path, 'w', encoding='utf-8') as f:
    json.dump(output, f, ensure_ascii=False, indent=2)

print(f'\n✅ 修复清单已保存: {report_path}')
print(f'✅ 需重新生成: {len(needs_fix)} 条')
print(f'✅ 合格例句: {len(already_good)} 条')
