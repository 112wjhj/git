#!/usr/bin/env python3
"""
精准排查：同一单词的例句只演示了某一含义，但该词在其他词库有不同释义。
对每个多义词，通过 POS 判断 + 语义关键词 + 已有 POLYSEMY 表逐一分析。
"""
import json, glob, os, re

DATA_DIR = r'D:\七遍词\cloudBanks'

# === 前端已有的一词多义检查表 ===
POLYSEMY_TABLE = {
    'match': {'火柴', '比赛', '相配', '对手'},
    'mine': {'矿', '我的'},
    'race': {'种族', '比赛', '赛跑'},
    'mean': {'卑鄙', '平均', '意指'},
    'tire': {'轮胎', '疲劳', '厌倦'},
    'wind': {'风', '缠绕', '卷曲'},
    'will': {'意志', '遗嘱'},
    'train': {'火车', '训练', '培训'},
    'well': {'井', '涌出'},
    'book': {'预定', '预订'},
    'club': {'棍棒', '梅花'},
    'pound': {'英镑', '重击', '兽栏'},
    'square': {'平方', '正方形', '广场'},
    'suit': {'诉讼', '套装', '适合'},
    'tank': {'坦克', '槽', '池塘'},
    'term': {'术语', '学期', '期限'},
    'address': {'地址', '演说', '对付'},
    'ring': {'环', '铃', '按铃'},
    'spell': {'拼写', '符咒', '轮值'},
    'tie': {'领带', '系', '不分胜负'},
    'plant': {'工厂', '植物', '栽种'},
    'stick': {'棍', '粘贴', '刺'},
    'stone': {'宝石', '果核', '石头'},
    'conception': {'怀孕', '概念'},
}

# POS 标记检测
POS_PATTERN = re.compile(r'^(n\.|v\.|adj\.|adv\.|prep\.|conj\.|pron\.|art\.|int\.|num\.|det\.|a\.|ad\.|vt\.|vi\.)', re.I)

def extract_pos(meaning):
    """从释义中提取词性标记"""
    m = POS_PATTERN.match(meaning.strip())
    if m:
        raw = m.group(1).lower().rstrip('.')
        # Normalize
        if raw in ('v', 'vt', 'vi'): return 'v'
        if raw in ('a', 'adj'): return 'adj'
        if raw in ('ad', 'adv'): return 'adv'
        if raw in ('n',): return 'n'
        return raw
    return None

def get_example_pos(word, en_sentence):
    """判断单词在例句中的用法（简单 POS 推断）"""
    if not en_sentence:
        return None
    # Look for the word in the sentence
    lower_en = en_sentence.lower()
    lower_word = word.lower()
    
    # Find the word in context
    idx = lower_en.find(lower_word)
    if idx < 0:
        return None
    
    before = lower_en[:idx].strip().split()
    after = lower_en[idx+len(lower_word):].strip().split()
    
    before_word = before[-1].rstrip(',.;:!?\'\"') if before else ''
    after_word = after[0].rstrip(',.;:!?\'\"') if after else ''
    
    # Heuristic POS detection
    # After 'the/a/an/my/your/his/her/its/our/their' → noun
    if before_word in ('the', 'a', 'an', 'my', 'your', 'his', 'her', 'its', 'our', 'their'):
        return 'n'
    # After 'to' → verb (infinitive)
    if before_word == 'to':
        return 'v'
    # Before 's/ed/ing' → verb
    if lower_word.endswith('ed') or lower_word.endswith('ing'):
        return 'v'
    # After is/was/were/are → adj or v
    if before_word in ('is', 'was', 'were', 'are', 'been', 'being', 'am'):
        # Check if after is a noun (determiner) → verb
        if after_word in ('the', 'a', 'an'):
            return 'v'
        return 'adj'
    # After 'very/quite/rather/too' → adj
    if before_word in ('very', 'quite', 'rather', 'too'):
        return 'adj'
    # Before 'of' → noun
    if after_word == 'of':
        return 'n'
    # Before 'ly' → adverb
    if lower_word.endswith('ly'):
        return 'adv'
    # Plural -s → noun
    # Preceded by a number → noun
    if before_word.isdigit():
        return 'n'
    
    return None  # Uncertain

# === Main audit ===
banks = {}
for f in sorted(glob.glob(os.path.join(DATA_DIR, '*.json'))):
    name = os.path.basename(f).replace('.json', '')
    if name.startswith('_') or name.endswith('_examples') or name in ('oxford_cefr','netem_full_list','hongbaoshu_raw','shanbay_cats'): 
        continue
    try:
        with open(f,'r',encoding='utf-8') as fh: banks[name]=json.load(fh)
    except: pass

# Build word->meanings map
word_data = {}
for bid, bd in banks.items():
    for w in bd.get('words', []):
        wt=w['word'].lower().strip()
        m=w.get('meaning','').strip()
        word_data.setdefault(wt, []).append({'bank': bid, 'meaning': m})

# Load common examples
with open(os.path.join(DATA_DIR, '_common_examples.json'),'r',encoding='utf-8') as f:
    common = json.load(f)

common_parsed = {}
for k, v in common.items():
    if '|' in v:
        en, zh = v.split('|', 1)
        common_parsed[k.lower()] = (en.strip(), zh.strip())

print('='*100)
print('例句含义与释义不匹配排查')
print('='*100)

mismatches = []  # Words where example doesn't match some definitions
already_handled = []  # Words already covered by POLYSEMY

for word in sorted(word_data.keys()):
    if word not in common_parsed:
        continue
    en, zh = common_parsed[word]
    if not en or not zh:
        continue
    
    entries = word_data[word]
    
    # Check if multi-bank with different meanings
    meanings = set()
    for e in entries:
        # Extract core meaning (without POS tag)
        core = re.sub(r'^[a-z]+\.\s*', '', e['meaning']).strip()
        if len(core) >= 3:
            meanings.add(core)
    
    if len(meanings) < 2:
        continue  # Same meaning everywhere, no issue
    
    # Check if already handled by POLYSEMY
    in_polysemy = word in POLYSEMY_TABLE
    if in_polysemy:
        already_handled.append(word)
        continue  # Frontend already handles this
    
    # For each entry, check if example demonstrates the meaning
    entry_issues = []
    example_pos = get_example_pos(word, en)
    
    for e in entries:
        m = e['meaning']
        pos = extract_pos(m)
        core_meaning = re.sub(r'^[a-z]+\.\s*', '', m).strip()
        
        issues = []
        
        # 1. Check POS mismatch
        if pos and example_pos and pos != example_pos:
            issues.append(f'POS不匹配(释义{pos} vs 例句{example_pos})')
        
        # 2. Check if key meaning word appears in translation
        # Extract first meaningful Chinese word from meaning
        meaning_words = re.findall(r'[\u4e00-\u9fff]{2,}', core_meaning[:15])
        if meaning_words:
            found = False
            for mw in meaning_words[:3]:
                if mw in zh:
                    found = True
                    break
            if not found:
                issues.append(f'释义"{core_meaning[:20]}"未在例句翻译"{zh[:30]}"中体现')
        
        if issues:
            entry_issues.append({
                'bank': e['bank'],
                'meaning': m,
                'issues': issues,
            })
    
    if entry_issues:
        mismatches.append({
            'word': word,
            'example_en': en,
            'example_zh': zh,
            'issue_count': len(entry_issues),
            'issues': entry_issues,
            'total_banks': len(entries)
        })

# Report
print(f'\n已由前端 POLYSEMY 表处理: {len(already_handled)} 个单词')
print(f'  {", ".join(sorted(already_handled))}')

print(f'\n发现需要处理的: {len(mismatches)} 个单词\n')

for item in mismatches[:80]:
    print(f'\n【{item["word"]}】（涉及{item["total_banks"]}个词库, {item["issue_count"]}处不匹配）')
    print(f'  例句: {item["example_en"]}')
    print(f'  翻译: {item["example_zh"]}')
    for iss in item['issues']:
        print(f'  ❌ [{iss["bank"]}] {iss["meaning"][:40]}')
        for d in iss['issues']:
            print(f'     原因: {d}')

# Summary by fix type
fix_types = {}
for item in mismatches:
    for iss in item['issues']:
        for d in iss['issues']:
            fix_type = d.split('(')[0].strip()
            fix_types[fix_type] = fix_types.get(fix_type, 0) + 1

print(f'\n{"="*100}')
print('按问题类型汇总:')
for ft, cnt in sorted(fix_types.items(), key=lambda x: -x[1]):
    print(f'  {ft}: {cnt} 处')

print(f'\n建议修复方案:')
print(f'  1. 将上述单词加入前端的 POLYSEMY 表（→ 前端自动隐藏不匹配例句）')
print(f'  2. 或替换为一条能覆盖所有含义的通配例句')
print(f'  3. 或为不同词库在 *_examples.json 中各自定制例句')

# Save report
report_path = os.path.join(DATA_DIR, '..', 'meaning_mismatch_v2.json')
with open(report_path, 'w', encoding='utf-8') as f:
    json.dump({
        'summary': {
            'total_words_checked': len(word_data),
            'multi_meaning_words': len([w for w in word_data if len(set(re.sub(r'^[a-z]+\.\s*','',e['meaning']).strip() for e in word_data[w] if len(e['meaning'])>=3))>=2]),
            'already_handled_by_polysemy': len(already_handled),
            'need_attention': len(mismatches),
        },
        'mismatches': [{
            'word': m['word'],
            'example_en': m['example_en'],
            'example_zh': m['example_zh'],
            'issues': [{
                'bank': i['bank'],
                'meaning': i['meaning'],
                'details': i['issues']
            } for i in m['issues']]
        } for m in mismatches]
    }, f, ensure_ascii=False, indent=2)

print(f'\n完整报告: {report_path}')
