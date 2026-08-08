# -*- coding: utf-8 -*-
# 验证：theme-dark 计数 + 大括号配对 + var() 引用存在性
import re, collections

BASE = "miniprogram/"
FILES = [
    "components/paywall/index.wxss",
    "components/word-detail-popup/index.wxss",
    "pages/settings/settings.wxss",
    "pages/profile/profile.wxss",
    "pages/ai-reader/ai-reader.wxss",
    "pages/report/report.wxss",
    "pages/banks/banks.wxss",
    "pages/review-list/review-list.wxss",
    "pages/practice/practice.wxss",
    "pages/practice-article/practice-article.wxss",
    "pages/practice-cloze/practice-cloze.wxss",
    "pages/practice-sentence/practice-sentence.wxss",
    "pages/practice-dialogue/practice-dialogue.wxss",
    "components/ai-sentence-preview/index.wxss",
]

# 主题变量名（从 theme.wxss 提取验证）
with open(BASE + "styles/theme.wxss", "r", encoding="utf-8") as f:
    theme_src = f.read()
varset = set(re.findall(r"--([a-z0-9-]+)\s*:", theme_src))

bad_var = collections.Counter()
print("%-45s %6s %6s %8s" % ("FILE", "theme-dark", "braces", "var()"))
ok = True
for p in FILES:
    with open(BASE + p, "r", encoding="utf-8") as f:
        src = f.read()
    td = len(re.findall(r"theme-dark", src))
    bal = src.count("{") - src.count("}")
    vars_used = set(re.findall(r"var\(--([a-z0-9-]+)", src))
    missing = vars_used - varset
    for m in missing:
        bad_var[m] += 1
    flag = ""
    if td == 0 or bal != 0 or missing:
        ok = False
        flag = "  <-- 异常"
    print("%-45s %6d %6d %8d%s" % (p, td, bal, len(vars_used), flag))
print("\n缺失的 var() 引用:", dict(bad_var) if bad_var else "无")
print("\n整体:", "PASS" if ok else "FAIL")
