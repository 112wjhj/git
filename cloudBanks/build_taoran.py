#!/usr/bin/env python3
"""生成陶然老师FREE高考英语2050核心词汇词库"""
import json, os, re

banks_dir = r"D:\七遍词\cloudBanks"
wordlist_path = os.path.join(banks_dir, "taoran_wordlist.txt")
output_path = os.path.join(banks_dir, "taoran.json")

# 1. Read word list
with open(wordlist_path, "r", encoding="utf-8") as f:
    raw_words = [line.strip() for line in f if line.strip()]

print(f"原始词数: {len(raw_words)}")

# Handle special entries like "bear / bore" -> main word "bear", also create variant
processed = []
for w in raw_words:
    if " / " in w:
        parts = w.split(" / ")
        processed.append(parts[0].strip())
        for p in parts[1:]:
            processed.append(p.strip())
    else:
        processed.append(w)

print(f"处理后词数(含变体): {len(processed)}")

# 2. Build lookup from existing banks
lookup = {}  # word.lower() -> {phonetic, meaning}
bank_files = [
    "gaokao.json", "cet4.json", "cet6.json", "ky.json", "zhuanba.json",
    "zhuansi.json", "ielts.json", "toefl.json", "b1.json", "b2.json",
    "c1.json", "c2.json", "zhongkao.json", "gaozhikao.json",
    "zhuanshengben.json", "xiaoxue.json", "xuewei.json", "pets3.json"
]

matched_from = {}
for bf in bank_files:
    bfp = os.path.join(banks_dir, bf)
    if not os.path.exists(bfp):
        continue
    with open(bfp, "r", encoding="utf-8") as f:
        data = json.load(f)
    for w in data.get("words", []):
        key = w["word"].lower().strip()
        has_phonetic = bool(w.get("phonetic", "").strip())
        has_meaning = bool(w.get("meaning", "").strip())
        current = lookup.get(key)
        # Prefer entries that have BOTH phonetic and meaning
        if current:
            curr_both = bool(current.get("phonetic","").strip()) and bool(current.get("meaning","").strip())
            new_both = has_phonetic and has_meaning
            if new_both and not curr_both:
                lookup[key] = {"phonetic": w.get("phonetic",""), "meaning": w.get("meaning","")}
                matched_from[key] = bf
            elif not new_both and not curr_both and has_phonetic != curr_both:
                # If both partial, prefer one with phonetic
                if has_phonetic and not current.get("phonetic",""):
                    lookup[key] = {"phonetic": w.get("phonetic",""), "meaning": w.get("meaning","")}
                    matched_from[key] = bf
        else:
            lookup[key] = {"phonetic": w.get("phonetic",""), "meaning": w.get("meaning","")}
            matched_from[key] = bf

# 3. Match words
# Use a set to track unique words (deduplicate)
seen = set()
output_words = []
unmatched = []
match_count = 0
no_phonetic = []
no_meaning = []

for w in processed:
    key = w.lower().strip()
    if key in seen:
        continue
    seen.add(key)
    
    entry = lookup.get(key, {})
    phonetic = entry.get("phonetic", "")
    meaning = entry.get("meaning", "")
    
    matched = key in lookup
    
    if matched:
        match_count += 1
        if not phonetic:
            no_phonetic.append(w)
        if not meaning:
            no_meaning.append(w)
    else:
        unmatched.append(w)
    
    idx = len(output_words) + 1
    word_obj = {
        "id": f"tr_{idx:04d}",
        "word": w,
    }
    if phonetic:
        word_obj["phonetic"] = phonetic
    if meaning:
        word_obj["meaning"] = meaning
    
    output_words.append(word_obj)

print(f"\n=== 统计 ===")
print(f"总唯一词数: {len(output_words)}")
print(f"已匹配: {match_count}")
print(f"未匹配: {len(unmatched)}")
print(f"匹配但无音标: {len(no_phonetic)}")
print(f"匹配但无释义: {len(no_meaning)}")

if unmatched:
    print(f"\n=== 未匹配词汇 ({len(unmatched)}) ===")
    for w in unmatched:
        print(f"  {w}")

# 4. Write output
output = {
    "id": "taoran",
    "name": "陶然高考核心词",
    "count": len(output_words),
    "words": output_words
}

with open(output_path, "w", encoding="utf-8") as f:
    json.dump(output, f, ensure_ascii=False, indent=None)

file_size_kb = os.path.getsize(output_path) // 1024
print(f"\n写出: {output_path}")
print(f"大小: {file_size_kb}KB")
print(f"词数: {len(output_words)}")
