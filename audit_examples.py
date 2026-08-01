#!/usr/bin/env python3
"""
七遍词 - 全量例句质量排查脚本
===============================
遍历所有词库，检查每个单词的例句质量。

检查项：
1. 例句是否存在（是否在 *_examples.json 中有对应条目）
2. 例句是否包含目标单词（或其变形）
3. 例句是否是真实句子（而非词典定义/碎片）
4. 例句是否包含中文翻译
5. 例句长度是否合理

输出：审计报告 JSON + 终端摘要
"""

import json
import os
import re
import sys
from datetime import datetime

DATA_DIR = r'D:\七遍词\cloudBanks'

# 词典定义特征模式：以 POS 缩写开头的非句子
DICT_DEF_RE = re.compile(
    r'^('
    r'[a-z]+\.\s+'       # a., adj., adv., v., n., prep., conj., pron., interj., aux.
    r'|imp\.\s+'          # imperfect/imperative
    r'|pl\.\s+'           # plural
    r'|s\.\s+'            # substantive
    r'|r\.\s+'            # adverb (Webster shorthand)
    r'|vt\.\s+|vi\.\s+'   # verb transitive/intransitive
    r')'
)

# POS 缩写表（用于词典定义检测）
POS_ABBRS = {'a', 'adj', 'adv', 'v', 'n', 'prep', 'conj', 'pron', 
             'interj', 'aux', 'imp', 'pl', 's', 'r', 'vt', 'vi'}

# 所有词库列表（来自 _index.json）
ALL_BANKS = [
    {'id': 'b1', 'name': 'B1核心词'},
    {'id': 'b2', 'name': 'B2核心词'},
    {'id': 'c1', 'name': 'C1核心词'},
    {'id': 'c2', 'name': 'C2核心词'},
    {'id': 'cet4', 'name': '四级核心词'},
    {'id': 'cet6', 'name': '六级核心词'},
    {'id': 'gaokao', 'name': '高考核心词'},
    {'id': 'gaozhikao', 'name': '高职考核心词'},
    {'id': 'ielts', 'name': '雅思核心词'},
    {'id': 'ky', 'name': '考研核心词'},
    {'id': 'toefl', 'name': '托福核心词'},
    {'id': 'zhongkao', 'name': '中考核心词'},
    {'id': 'zhuanba', 'name': '专八核心词'},
    {'id': 'zhuansi', 'name': '专四核心词'},
    {'id': 'zhuanshengben', 'name': '专升本核心词'},
    {'id': 'xiaoxue', 'name': '小学核心词'},
    {'id': 'xuewei', 'name': '学位英语核心词'},
    {'id': 'pets3', 'name': '公共英语三级'},
    {'id': 'taoran', 'name': '陶然高考核心词'},
    {'id': 'pte', 'name': 'PTE核心词汇'},
    {'id': 'yilin', 'name': '译林牛津版初中英语'},
]

# 需要排除的简单词（冠词、代词等，不需要例句也不太可能有好例句）
SIMPLE_WORDS = {'a', 'an', 'the', 'i', 'you', 'he', 'she', 'it', 'we', 'they',
                'am', 'is', 'are', 'was', 'were', 'been', 'being', 'have', 'has',
                'had', 'do', 'does', 'did', 'can', 'could', 'may', 'might',
                'must', 'shall', 'should', 'will', 'would', 'to', 'of', 'in',
                'on', 'at', 'for', 'with', 'by', 'from', 'up', 'down'}


def load_json(path):
    """安全加载 JSON 文件"""
    if not os.path.exists(path):
        return None
    try:
        with open(path, 'r', encoding='utf-8') as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        print(f"  [错误] JSON 解析失败: {path} — {e}", file=sys.stderr)
        return None


def extract_pos_from_meaning(meaning):
    """从释义中提取词性标记（v., n., adj., adv., prep. 等）"""
    # 标准格式如 "v. 放弃；抛弃" 或 "adj. 有能力的；出色的"
    if not meaning:
        return None
    m = re.match(r'^([a-z]+)\.\s', meaning.strip())
    if m:
        pos = m.group(1)
        if pos in {'v', 'n', 'adj', 'adv', 'prep', 'conj', 'pron',
                   'art', 'int', 'num', 'det', 'modal', 'aux'}:
            return pos
    # 复合释义如 "n. 能力；v. 能够"
    # 只取第一个主要词性
    m2 = re.match(r'^([a-z]+)\.', meaning.strip())
    if m2 and m2.group(1) in {'v', 'n', 'adj', 'adv'}:
        return m2.group(1)
    return None


def is_dictionary_definition(text):
    """判断是否是词典定义而非例句"""
    if not text:
        return True
    # 以 POS. 开头的短文本（如 "v. 意思"）
    if DICT_DEF_RE.match(text):
        return True
    # 包含 "imp. of", "pl. of", "See" 等词典模式
    if re.match(r'^(imp\.|pl\.|s\.|r\.)\s+', text):
        return True
    return False


def is_good_sentence(en_part, word):
    """判断英文部分是否是一个好的自然例句"""
    if not en_part or len(en_part) < 10:
        return False
    
    # 必须以大写字母开头（正常句子）
    if not en_part[0].isupper():
        return False
    
    # 必须以标点结尾
    if not en_part[-1] in '.!?"\')\u3002\uff01\uff1f':
        return False
    
    # 必须有至少2个词
    words = en_part.split()
    if len(words) < 3:
        return False
    
    # 不能以 POS 缩写开头
    first_word = words[0].lower().rstrip('.')
    if first_word in POS_ABBRS:
        return False
    
    # 不能包含分号分隔的多个定义（词典特征）
    if en_part.count(';') >= 2:
        return False
    
    return True


def contains_target_word(en_part, word):
    """检查例句是否包含目标单词（含变形）"""
    if not en_part or not word:
        return False
    
    w = word.lower().strip()
    en_lower = en_part.lower()
    
    # 精确匹配：单词边界
    if re.search(r'\b' + re.escape(w) + r'\b', en_lower):
        return True
    
    # 常见变形匹配
    variants = set()
    # 复数 -s/-es
    variants.add(w + 's')
    variants.add(w + 'es')
    # 过去式 -ed
    variants.add(w + 'ed')
    variants.add(w + 'd')
    # 现在分词 -ing
    if w.endswith('e'):
        variants.add(w[:-1] + 'ing')
    else:
        variants.add(w + 'ing')
    # 第三人称单数
    variants.add(w + 's')
    # 比较级/最高级
    variants.add(w + 'er')
    variants.add(w + 'est')
    # 去掉末尾e
    if w.endswith('e'):
        variants.add(w[:-1])
    # 词根匹配（前4个字符）
    if len(w) >= 4:
        variants.add(w[:4])
    
    for v in variants:
        if re.search(r'\b' + re.escape(v) + r'\b', en_lower):
            return True
    
    return False


def audit_bank(bank_info, examples_data):
    """审查单个词库"""
    bank_id = bank_info['id']
    bank_name = bank_info['name']
    
    # 加载词库数据
    bank_path = os.path.join(DATA_DIR, f'{bank_id}.json')
    bank_data = load_json(bank_path)
    if not bank_data:
        return None
    
    # 如果没有传入例句数据，从文件加载
    if examples_data is None:
        examples_path = os.path.join(DATA_DIR, f'{bank_id}_examples.json')
        examples_data = load_json(examples_path)
        if examples_data is None:
            examples_data = {}
    
    words = bank_data.get('words', [])
    results = []
    stats = {
        'total': len(words),
        'has_example': 0,
        'missing_example': 0,
        'corrupted_definition': 0,
        'no_chinese': 0,
        'not_contain_word': 0,
        'too_short': 0,
        'needs_regeneration': 0,
        'good': 0,
    }
    
    for word_entry in words:
        wid = word_entry['id']
        word = word_entry['word']
        meaning = word_entry.get('meaning', '')
        
        # 跳过简单词
        if word.lower() in SIMPLE_WORDS:
            continue
        
        # 获取例句
        example = examples_data.get(wid, None)
        
        issue_types = []
        needs_regeneration = False
        
        if example is None:
            # 例句完全缺失
            stats['missing_example'] += 1
            stats['needs_regeneration'] += 1
            results.append({
                'bank': bank_name,
                'bank_id': bank_id,
                'word_id': wid,
                'word': word,
                'meaning': meaning,
                'current_example': None,
                'issues': ['例句缺失'],
                'needs_regeneration': True,
            })
            continue
        
        # 有例句，检查质量
        stats['has_example'] += 1
        
        # 解析例句格式：en|zh
        if '|' not in example:
            issue_types.append('格式错误(无|分隔符)')
            needs_regeneration = True
        else:
            parts = example.split('|', 1)
            en_part = parts[0].strip()
            cn_part = parts[1].strip() if len(parts) > 1 else ''
            
            # 1. 检查是否为词典定义
            if is_dictionary_definition(en_part):
                issue_types.append('释义不匹配(词典定义非例句)')
                needs_regeneration = True
            
            # 2. 检查是否为真实句子
            elif not is_good_sentence(en_part, word):
                issue_types.append('例句有误(非完整句子)')
                needs_regeneration = True
            
            # 3. 检查是否包含目标单词
            if not contains_target_word(en_part, word):
                issue_types.append('例句不包含目标单词')
                needs_regeneration = True
            
            # 4. 检查中文翻译
            if not cn_part or len(cn_part.strip()) < 2:
                issue_types.append('例句缺失(缺中文翻译)')
                needs_regeneration = True
            
            # 5. 检查英文长度
            if len(en_part) < 10:
                issue_types.append('例句有误(英文过短)')
                needs_regeneration = True
        
        if needs_regeneration:
            stats['needs_regeneration'] += 1
        else:
            stats['good'] += 1
        
        # 分类统计
        if '例句缺失' in str(issue_types):
            stats['missing_example'] += 1
        if '释义不匹配' in str(issue_types):
            stats['corrupted_definition'] += 1
        if '缺中文翻译' in str(issue_types):
            stats['no_chinese'] += 1
        if '不包含目标单词' in str(issue_types):
            stats['not_contain_word'] += 1
        if '过短' in str(issue_types):
            stats['too_short'] += 1
        
        results.append({
            'bank': bank_name,
            'bank_id': bank_id,
            'word_id': wid,
            'word': word,
            'meaning': meaning,
            'current_example': example,
            'issues': issue_types if issue_types else (['无问题'] if not needs_regeneration else issue_types),
            'needs_regeneration': needs_regeneration,
        })
    
    return {'bank': bank_name, 'bank_id': bank_id, 'stats': stats, 'results': results}


def print_summary(all_reports):
    """打印汇总报告"""
    print('=' * 80)
    print(f'📊 七遍词全量例句排查报告')
    print(f'📅 {datetime.now().strftime("%Y-%m-%d %H:%M:%S")}')
    print('=' * 80)
    
    total_words = 0
    total_missing = 0
    total_corrupted = 0
    total_no_chinese = 0
    total_not_contain = 0
    total_short = 0
    total_needs_fix = 0
    total_good = 0
    
    print(f'\n{"词库名称":<16} {"总词数":>8} {"已有例句":>8} {"缺失":>6} {"定义混杂":>8} {"缺中文":>6} {"不含词":>6} {"过短":>6} {"需重生成":>8} {"合格":>6}')
    print('-' * 80)
    
    for report in all_reports:
        if report is None:
            continue
        s = report['stats']
        total_words += s['total']
        total_missing += s['missing_example']
        total_corrupted += s['corrupted_definition']
        total_no_chinese += s['no_chinese']
        total_not_contain += s['not_contain_word']
        total_short += s['too_short']
        total_needs_fix += s['needs_regeneration']
        total_good += s['good']
        print(f'{report["bank"]:<16} {s["total"]:>8} {s["has_example"]:>8} {s["missing_example"]:>6} {s["corrupted_definition"]:>8} {s["no_chinese"]:>6} {s["not_contain_word"]:>6} {s["too_short"]:>6} {s["needs_regeneration"]:>8} {s["good"]:>6}')
    
    print('-' * 80)
    print(f'{"合计":<16} {total_words:>8} {"-":>8} {total_missing:>6} {total_corrupted:>8} {total_no_chinese:>6} {total_not_contain:>6} {total_short:>6} {total_needs_fix:>8} {total_good:>6}')
    print(f'\n📌 总计需重新生成例句: {total_needs_fix} 条')
    print(f'📌 已合格例句: {total_good} 条')


def main():
    print('🔍 开始全量例句排查...')
    print()
    
    all_reports = []
    all_problems = []
    
    for bank in ALL_BANKS:
        bid = bank['id']
        print(f'  检查 {bank["name"]} ({bid})...', end=' ')
        
        # 加载例句数据
        examples_path = os.path.join(DATA_DIR, f'{bid}_examples.json')
        examples_data = load_json(examples_path)
        if examples_data is None:
            examples_data = {}
        
        report = audit_bank(bank, examples_data)
        if report is None:
            print('❌ 无法加载词库数据')
            continue
        
        all_reports.append(report)
        
        # 收集问题条目
        for r in report['results']:
            if r['needs_regeneration']:
                all_problems.append(r)
        
        s = report['stats']
        print(f'共{s["total"]}词, 需修复{s["needs_regeneration"]}条')
    
    # 汇总
    print()
    print_summary(all_reports)
    
    # 输出详细问题清单
    print()
    print('=' * 80)
    print('📋 详细问题例句清单')
    print('=' * 80)
    
    # 按词库分组输出
    current_bank = ''
    for p in all_problems:
        if p['bank'] != current_bank:
            current_bank = p['bank']
            print(f'\n--- {current_bank} ({p["bank_id"]}) ---')
        
        issues_str = '; '.join(p['issues'])
        example_preview = (p['current_example'][:60] + '...') if p['current_example'] else '(无)'
        print(f'  [{p["word_id"]}] {p["word"]}')
        print(f'      释义: {p["meaning"]}')
        print(f'      例句: {example_preview}')
        print(f'      问题: {issues_str}')
    
    # 保存完整报告到文件
    report_data = {
        'generated_at': datetime.now().isoformat(),
        'summary': {
            'total_banks': len([r for r in all_reports if r]),
            'total_words': total_words if 'total_words' in dir() else 0,
            'total_need_fix': total_needs_fix if 'total_needs_fix' in dir() else 0,
            'total_good': total_good if 'total_good' in dir() else 0,
        },
        'problems': all_problems,
        'bank_stats': [{'bank': r['bank'], 'stats': r['stats']} for r in all_reports if r]
    }
    
    # Update stats
    report_data['summary']['total_words'] = total_words
    report_data['summary']['total_need_fix'] = total_needs_fix
    report_data['summary']['total_good'] = total_good
    
    report_path = os.path.join(DATA_DIR, '..', 'audit_report.json')
    with open(report_path, 'w', encoding='utf-8') as f:
        json.dump(report_data, f, ensure_ascii=False, indent=2)
    print(f'\n✅ 完整报告已保存: {report_path}')
    print(f'✅ 建议重新生成的例句: {total_needs_fix} 条')


if __name__ == '__main__':
    # 需要修正的变量引用问题
    # 用列表存储总计数
    totals = {'total_words': 0, 'total_needs_fix': 0, 'total_good': 0}
    
    print('🔍 开始全量例句排查...')
    print()
    
    all_reports = []
    all_problems = []
    
    for bank in ALL_BANKS:
        bid = bank['id']
        print(f'  检查 {bank["name"]} ({bid})...', end=' ')
        
        examples_path = os.path.join(DATA_DIR, f'{bid}_examples.json')
        examples_data = load_json(examples_path)
        if examples_data is None:
            examples_data = {}
        
        report = audit_bank(bank, examples_data)
        if report is None:
            print('❌ 无法加载词库数据')
            continue
        
        all_reports.append(report)
        
        for r in report['results']:
            if r['needs_regeneration']:
                all_problems.append(r)
        
        s = report['stats']
        totals['total_words'] += s['total']
        totals['total_needs_fix'] += s['needs_regeneration']
        totals['total_good'] += s['good']
        
        print(f'共{s["total"]}词, 需修复{s["needs_regeneration"]}条')
    
    # 汇总
    print()
    print_summary(all_reports)
    
    # 详细问题清单
    print()
    print('=' * 80)
    print('📋 详细问题例句清单')
    print('=' * 80)
    
    current_bank = ''
    for p in all_problems:
        if p['bank'] != current_bank:
            current_bank = p['bank']
            print(f'\n--- {current_bank} ({p["bank_id"]}) ---')
        
        issues_str = '; '.join(p['issues'])
        example_preview = (p['current_example'][:60] + '...') if p['current_example'] else '(无)'
        print(f'  [{p["word_id"]}] {p["word"]}')
        print(f'      释义: {p["meaning"]}')
        print(f'      例句: {example_preview}')
        print(f'      问题: {issues_str}')
    
    # 保存完整报告
    report_data = {
        'generated_at': datetime.now().isoformat(),
        'summary': {
            'total_banks': len([r for r in all_reports if r]),
            'total_words': totals['total_words'],
            'total_need_fix': totals['total_needs_fix'],
            'total_good': totals['total_good'],
        },
        'problems': all_problems,
        'bank_stats': [{'bank': r['bank'], 'stats': r['stats']} for r in all_reports if r]
    }
    
    report_path = os.path.join(DATA_DIR, '..', 'audit_report.json')
    with open(report_path, 'w', encoding='utf-8') as f:
        json.dump(report_data, f, ensure_ascii=False, indent=2)
    print(f'\n✅ 完整报告已保存: {report_path}')
    print(f'✅ 建议重新生成的例句: {totals["total_needs_fix"]} 条')
