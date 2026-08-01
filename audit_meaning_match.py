#!/usr/bin/env python3
"""
排查：同一单词在不同词库的释义不同时，公共例句的翻译是否匹配所有释义。
"""
import json, glob, os

DATA_DIR = r'D:\七遍词\cloudBanks'

# 1. Load all bank JSON files
banks = {}
for f in sorted(glob.glob(os.path.join(DATA_DIR, '*.json'))):
    name = os.path.basename(f).replace('.json', '')
    if name.startswith('_') or name.endswith('_examples') or name in ('oxford_cefr', 'netem_full_list', 'hongbaoshu_raw'):
        continue
    try:
        with open(f, 'r', encoding='utf-8') as fh:
            banks[name] = json.load(fh)
    except Exception as e:
        print(f'跳过 {name}: {e}')

# 2. Group by word
word_meanings = {}  # word_lower -> {short_meaning -> [banks]}
for bid, bd in banks.items():
    for w in bd.get('words', []):
        wt = w['word'].lower().strip()
        m = w.get('meaning', '').strip()
        word_meanings.setdefault(wt, {})
        short = m.split(';')[0].split('；')[0].strip()[:40] if m else '(无)'
        word_meanings[wt].setdefault(short, []).append(bid)

multi_meaning = {w: md for w, md in word_meanings.items() if len(md) >= 2}
print(f'唯一单词总数: {len(word_meanings)}')
print(f'多词库且释义不同的: {len(multi_meaning)}')

# 3. Load common examples
with open(os.path.join(DATA_DIR, '_common_examples.json'), 'r', encoding='utf-8') as f:
    common = json.load(f)

common_parsed = {}
for k, v in common.items():
    if '|' in v:
        en, zh = v.split('|', 1)
        common_parsed[k.lower()] = (en.strip(), zh.strip())

# 4. Check mismatches
print('\n' + '='*80)
print('【排查结果】例句含义 vs 释义匹配检查')
print('只显示有明确不匹配嫌疑的（例句翻译完全不覆盖任何释义关键词）')
print('='*80)

# Hardcoded polysemy check table (from exampleLookup.js)
POLYSEMY = {
    'match': {'火柴': ['火柴'], '比赛': ['比赛', '竞赛', '赛'], '相配': ['相配', '配', '匹配', '合适'], '对手': ['对手', '敌手']},
    'mine': {'矿': ['矿', '开采', '地雷'], '我的': ['我的']},
    'race': {'种族': ['种族', '人种', '民族'], '比赛': ['比赛', '赛跑', '竞赛'], '赛跑': ['赛跑', '跑']},
    'mean': {'卑鄙': ['卑鄙', '低劣', '刻薄'], '平均': ['平均', '中间'], '意指': ['意思', '意味', '指']},
    'tire': {'轮胎': ['轮胎', '车胎'], '疲劳': ['疲劳', '累', '厌倦'], '厌倦': ['厌倦', '厌烦', '疲倦']},
    'wind': {'风': ['风'], '缠绕': ['缠', '绕', '卷', '蜿蜒']},
    'will': {'意志': ['意志', '决心', '意愿'], '遗嘱': ['遗嘱']},
    'train': {'火车': ['火车', '列车'], '训练': ['训练', '培训', '锻炼']},
    'well': {'井': ['井', '泉'], '涌出': ['涌', '流出']},
    'book': {'预定': ['预定', '预订', '预约', '订'], '预订': ['预订', '预定', '预约', '订']},
    'club': {'棍棒': ['棍', '棒', '球棒'], '梅花': ['梅花', '纸牌']},
    'pound': {'英镑': ['英镑', '磅'], '重击': ['重击', '猛击', '捣'], '兽栏': ['兽栏', '栏']},
    'square': {'平方': ['平方'], '正方形': ['正方形', '方形'], '广场': ['广场']},
    'suit': {'诉讼': ['诉讼', '起诉', '官司'], '套装': ['套装', '西装', '衣服'], '适合': ['适合', '合适', '相称']},
    'tank': {'坦克': ['坦克'], '槽': ['槽', '箱', '柜', '容器']},
    'term': {'术语': ['术语', '专有名词'], '学期': ['学期'], '期限': ['期限', '期', '条款']},
    'address': {'地址': ['地址', '住址'], '演说': ['演说', '致辞', '讲话', '演讲'], '对付': ['对付', '处理']},
    'ring': {'环': ['环', '圈', '戒指', '环形'], '铃': ['铃', '响', '打电话']},
    'spell': {'拼写': ['拼写', '拼字'], '符咒': ['符咒', '咒语', '魅力']},
    'tie': {'领带': ['领带', '带子'], '系': ['系', '绑', '拴', '打结'], '不分胜负': ['平', '不分胜负']},
    'plant': {'工厂': ['工厂', '车间', '设备'], '植物': ['植物', '种植', '栽种']},
    'stick': {'棍': ['棍', '棒', '枝条'], '粘贴': ['粘', '贴', 'stick'], '刺': ['刺', '戳', '插']},
    'stone': {'宝石': ['宝石'], '果核': ['果核', '核'], '石头': ['石头', '石']},
    'conception': {'怀孕': ['怀孕', '受孕'], '概念': ['概念', '观念', '想法']},
}

def find_mismatch(word, meanings, example_zh, example_en):
    """检查例句是否与某释义不匹配"""
    results = []
    
    # For each distinct meaning, check if the example fits
    for short_m in meanings:
        # Use POLYSEMY table if available
        if word in POLYSEMY:
            polysemy = POLYSEMY[word]
            matched = False
            for meaning_key, keywords in polysemy.items():
                if meaning_key in short_m:
                    for kw in keywords:
                        if kw in example_zh:
                            matched = True
                            break
                    if not matched:
                        results.append((short_m, 'polysemy'))
                    break
        # Generic check: extract the core meaning keyword
        else:
            # Extract the first few Chinese chars of the meaning (after POS tag)
            parts = short_m.split('. ', 1)
            core = parts[1] if len(parts) > 1 else parts[0]
            # Remove POS tag
            import re
            core = re.sub(r'^[a-z]+\.\s*', '', core)
            if len(core) >= 2:
                if core[:2] not in example_zh and core[:2] not in example_en:
                    results.append((short_m, 'no_keyword_in_example'))
    
    return results

count = 0
mismatch_list = []
for word in sorted(multi_meaning.keys()):
    if word not in common_parsed:
        continue
    en, zh = common_parsed[word]
    if not en or not zh:
        continue
    
    m_dict = multi_meaning[word]
    meanings = list(m_dict.keys())
    banks_lists = list(m_dict.values())
    
    # Only if genuinely different meanings (not just formatting differences)
    # Simple check: if the first 4 chars of core meaning differ
    import re
    cores = []
    for m in meanings:
        core = re.sub(r'^[a-z]+\.\s*', '', m)
        cores.append(core[:4])
    
    if len(set(cores)) < 2:
        continue  # Same core meaning, skip
    
    mismatches = find_mismatch(word, meanings, zh, en)
    if mismatches:
        count += 1
        mismatch_list.append({
            'word': word,
            'meanings': [(m, m_dict[m]) for m in meanings],
            'example': (en, zh),
            'mismatches': mismatches
        })

print(f'\n总排查数: {len(multi_meaning)} 个多义词')
print(f'发现不匹配嫌疑: {count} 个单词\n')

for item in mismatch_list[:50]:
    print(f'\n【{item["word"]}】')
    print(f'  例句: {item["example"][0]}')
    print(f'  翻译: {item["example"][1]}')
    for m, bl in item['meanings']:
        print(f'  释义 [{", ".join(bl)}]: {m}')
    for _, mtype in item['mismatches']:
        print(f'  ⚠️ 问题: {mtype}')

print(f'\n{"="*80}')
print(f'排查完成。共 {count} 个单词的例句可能与部分释义不匹配。')
print(f'{"="*80}')

# Save full report
report_path = os.path.join(DATA_DIR, '..', 'meaning_mismatch_report.json')
with open(report_path, 'w', encoding='utf-8') as f:
    json.dump({
        'summary': {
            'total_unique_words': len(word_meanings),
            'multi_meaning_words': len(multi_meaning),
            'suspected_mismatches': count,
        },
        'mismatches': [{
            'word': item['word'],
            'definitions': [{'banks': bl, 'meaning': m} for m, bl in item['meanings']],
            'current_example_en': item['example'][0],
            'current_example_zh': item['example'][1],
        } for item in mismatch_list]
    }, f, ensure_ascii=False, indent=2)

print(f'\n完整报告: {report_path}')
