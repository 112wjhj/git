#!/usr/bin/env python3
"""
扫描七遍词所有例句文件，找出低质量/敏感/争议内容。

检查标准：
1. 政治敏感（领导人、敏感事件、敏感地区）
2. 种族/宗教歧视
3. 暴力恐怖
4. 色情低俗
5. 负面价值观（赌博、吸毒、犯罪美化）
6. 三不要规则：AI生成感太强、仅英英定义、质量明显差
"""

import json, os, re, glob

DATA_DIR = r'D:\七遍词\cloudBanks'
EXAMPLE_FILES = glob.glob(os.path.join(DATA_DIR, '*_examples.json'))

# ============ 敏感关键词（中英文覆盖） ============
SENSITIVE_PATTERNS = [
    # 政治敏感
    r'\b(Communist Party|CPC|CCP|Tiananmen|Falun|DALAI|Xinjiang|Taiwan independence|Tibet independence|Hong Kong independence)\b',
    r'\b(Chairman Mao|Mao Zedong|Xi Jinping)\b',
    r'\b(communist|marxist|leninist|maoist|proletarian|revolution)\b',
    r'\b(terrorist|terrorism|bombing|suicide attack|jihad|ISIS|Taliban|Al-Qaeda)\b',
    r'\b(genocide|ethnic cleansing|concentration camp|gulag)\b',
    r'\b(nuclear weapon|weapon of mass destruction|WMD)\b',
    r'\b(coup|overthrow|rebellion|insurgency|guerrilla|insurrection)\b',
    r'\b(execution|death penalty|public execution|beheading)\b',
    r'\b(censorship|censor|propaganda|brainwash)\b',
    r'\b(dictator|dictatorship|totalitarian|authoritarian|tyrant)\b',
    r'\b(slave|slavery|human trafficking|sex trafficking)\b',
    r'\b(drug|heroin|cocaine|methamphetamine|ecstasy|opium|narcotic)\b',
    r'\b(suicide|self-harm|self-harm|kill yourself)\b',
    r'\b(massacre|slaughter|butcher|genocide|holocaust)\b',
    r'\b(rape|sexual assault|sexual abuse|molest|pedophile)\b',
    r'\b(racist|racial discrimination|white supremacy|KKK|neo-nazi)\b',
    r'\b(murder|homicide|assassinate|assassination)\b',
    r'\b(hunger strike|riot|protest|demonstration|uprising)\b',
    r'\b(refugee|camp|asylum seeker|displaced)\b',
    r'\b(corruption|bribe|embezzle|fraud|scandal)\b',
    r'\b(poverty|starve|starvation|famine|malnutrition)\b',
    r'\b(disease|epidemic|pandemic|plague|cholera|ebola)\b',
    r'\b(war|warfare|battlefield|combat|civil war|world war)\b',
    # 中文敏感
    r'共产党|毛泽东|习近平|天安门|法轮|达赖|新疆|台湾独立|西藏独立|香港独立',
    r'恐怖|爆炸|袭击|自杀式|圣战|ISIS|塔利班|基地组织',
    r'种族灭绝|集中营|劳改营',
    r'核武器|大规模杀伤性武器',
    r'政变|叛乱|起义|暴动|示威',
    r'处决|死刑|斩首',
    r'审查|洗脑|宣传机器',
    r'独裁|极权|暴君',
    r'奴隶|贩卖人口|性交易',
    r'毒品|海洛因|可卡因|冰毒|鸦片',
    r'自杀|自残|自我伤害',
    r'屠杀|大屠杀|种族清洗',
    r'强奸|性侵|性虐待|猥亵',
    r'种族歧视|白人至上|三K党|纳粹',
    r'谋杀|暗杀|凶杀',
    r'绝食|骚乱|抗议|示威|游行|暴动',
    r'难民|难民营|流离失所',
    r'腐败|贿赂|贪污|欺诈|丑闻',
    r'战争|战场|内战|世界大战',
]

# 编译正则
SENSITIVE_RE = re.compile('|'.join(SENSITIVE_PATTERNS), re.IGNORECASE)

# 中英混杂的"仅英英定义"模式 — 无中文翻译
NO_CHINESE_RE = re.compile(r'^\s*"[^|"]+\|[^|"]*"\s*$')

def is_definition_only(text):
    """判断是否只有英文没有中文（或中文只有标点符号）"""
    if '|' not in text:
        return True
    parts = text.split('|', 1)
    cn = parts[1].strip().strip('"').strip()
    # 去掉逗号、句号、空格后如果空了就是只有英文
    cn_stripped = re.sub(r'[\s,.\-\u3000\u3001\u3002\uff0c\uff0e\uff01\uff1f]', '', cn)
    return len(cn_stripped) < 2

def is_poor_quality(text, word_id):
    """检查低质量：太短、AI感强"""
    if '|' not in text:
        return True, "无分隔符"
    parts = text.split('|', 1)
    en = parts[0].strip()
    cn = parts[1].strip().strip('"').strip() if len(parts) > 1 else ''
    
    # 英文太短（少于10个字符且没标点 —— 通常是残片）
    if len(en) < 10 and '.' not in en and '!' not in en and '?' not in en:
        return True, f"英文过短: '{en}'"
    
    # 中文翻译太短
    if len(cn) < 3:
        return True, f"中文过短: '{cn}'"
    
    # 英文全部是单字母词（残片）
    words = en.split()
    if len(words) <= 1 and len(en) < 20:
        return True, f"过短英文: '{en}'"
    
    # 无意义的数字或符号片段
    if re.match(r'^[\d\s\-\.\(\)]+$', en):
        return True, f"纯数字/符号: '{en}'"
    
    return False, ""

def main():
    total_removed = 0
    all_issues = {}
    
    for fpath in sorted(EXAMPLE_FILES):
        bank_name = os.path.basename(fpath).replace('_examples.json', '')
        print(f"\n{'='*60}")
        print(f"检查: {bank_name} ({fpath})")
        
        with open(fpath, 'r', encoding='utf-8') as f:
            data = json.load(f)
        
        original_count = len(data)
        to_remove = []
        issues = []
        
        for word_id, example_text in data.items():
            reasons = []
            
            # 1. 检查敏感内容
            if SENSITIVE_RE.search(example_text):
                reasons.append("敏感内容")
            
            # 2. 检查仅英英定义（无中文）
            if is_definition_only(example_text):
                reasons.append("仅有英文")
            
            # 3. 检查质量
            poor, reason = is_poor_quality(example_text, word_id)
            if poor:
                reasons.append(f"质量差({reason})")
            
            # 4. AI生成感（有道可能也有，但较罕见）
            ai_signals = [
                'means that', 'refers to', 'is used to describe',
                'is a term for', 'can be defined as', 'is a type of',
                'the word', 'this word', 'as in the sentence',
                'significa', 'se refiere', '用于表示', '意思是',
                '指一种', '是一个术语', '这个词'
            ]
            for sig in ai_signals:
                if sig.lower() in example_text.lower():
                    reasons.append(f"AI感({sig})")
                    break
            
            if reasons:
                to_remove.append(word_id)
                issues.append((word_id, example_text[:120], '; '.join(reasons)))
        
        # 执行删除
        if to_remove:
            for wid in to_remove:
                del data[wid]
            
            with open(fpath, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            
            print(f"  删除: {len(to_remove)}/{original_count} 条")
            for wid, text, reason in issues:
                print(f"  ❌ {wid}: {text}  — {reason}")
            total_removed += len(to_remove)
        else:
            print(f"  ✅ 全部清洁: {original_count} 条, 无问题")
        
        if issues:
            all_issues[bank_name] = issues
    
    print(f"\n{'='*60}")
    print(f"总计: 删除 {total_removed} 条问题例句")
    
    # 生成摘要
    if all_issues:
        print("\n按词库汇总:")
        for bank, issues in sorted(all_issues.items()):
            reasons_count = {}
            for _, _, r in issues:
                for rr in r.split('; '):
                    reasons_count[rr] = reasons_count.get(rr, 0) + 1
            for bank, issues in sorted(all_issues.items()):
                reasons_str = '; '.join(f"{k}={v}" for k, v in reasons_count.items())
                print(f"  {bank}: {len(issues)} 条 ({reasons_str})")

if __name__ == '__main__':
    main()
