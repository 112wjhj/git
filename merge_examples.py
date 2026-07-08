"""
从现有例句库中提取 zhongkao/gaozhikao 的例句，
同时按单词原文建立索引，避免重复存储
"""
import json, os, re

CLOUD_DIR = os.path.join(os.path.dirname(__file__), 'cloudBanks')

# === 1. 加载所有词库，建立 [单词原文 → (词库ID, 词条ID)] 映射 ===
word_to_sources = {}  # 单词原文(小写去括号) → [(bank_id, word_id, raw_word)]
bank_words = {}       # bank_id → [{word_id, word, word_clean}]

for f in os.listdir(CLOUD_DIR):
    if not f.endswith('.json') or f.endswith('_examples.json') or f == '_index.json':
        continue
    path = os.path.join(CLOUD_DIR, f)
    data = json.load(open(path, encoding='utf-8'))
    bid = data.get('id', f.replace('.json', ''))
    words = data.get('words', [])
    bank_words[bid] = []
    for w in words:
        wid = w['id']
        raw = w['word']
        wc = re.sub(r'\(.*?\)', '', raw).strip().lower()
        bank_words[bid].append({'id': wid, 'word': raw, 'clean': wc})
        if wc not in word_to_sources:
            word_to_sources[wc] = []
        word_to_sources[wc].append((bid, wid, raw))

# === 2. 加载所有现有例句 ===
all_examples = {}  # word_id → example_text
for f in os.listdir(CLOUD_DIR):
    if not f.endswith('_examples.json'):
        continue
    path = os.path.join(CLOUD_DIR, f)
    data = json.load(open(path, encoding='utf-8'))
    for k, v in data.items():
        if k not in all_examples:
            all_examples[k] = v

print(f'现有例句总词条数(去重): {len(all_examples)}')

# === 3. 为目标词库生成例句 ===
targets = ['zhongkao', 'gaozhikao']

for target in targets:
    if target not in bank_words:
        print(f'[警告] 词库 {target} 未找到')
        continue
    
    result = {}
    no_example = []
    from_other = 0
    from_same = 0
    
    for item in bank_words[target]:
        wid = item['id']
        wc = item['clean']
        
        # 优先：该词条ID已经有例句（之前抓取缓存）
        if wid in all_examples:
            result[wid] = all_examples[wid]
            from_same += 1
            continue
        
        # 其次：从其他词库同单词的例句搬过来
        if wc in word_to_sources:
            for src_bid, src_wid, src_raw in word_to_sources[wc]:
                if src_wid in all_examples:
                    result[wid] = all_examples[src_wid]
                    from_other += 1
                    break
            else:
                no_example.append(item['word'])
        else:
            no_example.append(item['word'])
    
    # 写入
    out_path = os.path.join(CLOUD_DIR, f'{target}_examples.json')
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    
    print(f'\n[{target}]')
    print(f'  总词数: {len(bank_words[target])}')
    print(f'  已有例句: {from_same}')
    print(f'  从其他词库搬运: {from_other}')
    print(f'  无例句: {len(no_example)}')
    if no_example:
        print(f'  无例句词(前20): {no_example[:20]}')

# === 4. 统计总去重例句数（所有例句文件合并去重）===
all_unique = set()
total_size = 0
for f in os.listdir(CLOUD_DIR):
    if f.endswith('_examples.json'):
        path = os.path.join(CLOUD_DIR, f)
        data = json.load(open(path, encoding='utf-8'))
        for k in data:
            all_unique.add(k)
        total_size += os.path.getsize(path)

print(f'\n=== 统计 ===')
print(f'例句文件总大小: {total_size/1024/1024:.1f} MB')
print(f'所有例句文件合并去重词条数: {len(all_unique)}')

# === 5. 建议：如果希望减少体积，可以建立一个统一的例句文件而不是每个词库各一份 ===
# 但当前结构需要每个词库独立例句文件，保持不动
