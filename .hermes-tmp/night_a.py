# -*- coding: utf-8 -*-
# A轨：日间值完全相等的硬编码色 -> var(--color-*) 直换
# 用法：python night_a.py <file...>  ；输出替换统计 + 残留硬编码色清单
import re, sys, collections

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

# (regex, replacement) 有序：长值先，带 hex 边界
MAPPING = [
    (re.compile(r"#FFFFFF(?![0-9a-fA-F])", re.I), "var(--color-card)"),  # 仅background上下文，见下
    (re.compile(r"#F5F0FF(?![0-9a-fA-F])", re.I), "var(--color-bg)"),
    (re.compile(r"#FAF8FF(?![0-9a-fA-F])", re.I), "var(--color-bg-warm)"),
    (re.compile(r"#FFFEFF(?![0-9a-fA-F])", re.I), "var(--color-card-warm)"),
    (re.compile(r"#1E293B(?![0-9a-fA-F])", re.I), "var(--color-text)"),
    (re.compile(r"#64748B(?![0-9a-fA-F])", re.I), "var(--color-text-secondary)"),
    (re.compile(r"#94A3B8(?![0-9a-fA-F])", re.I), "var(--color-text-hint)"),
    (re.compile(r"#CBD5E1(?![0-9a-fA-F])", re.I), "var(--color-text-placeholder)"),
    (re.compile(r"#E2E8F0(?![0-9a-fA-F])", re.I), "var(--color-border)"),
    (re.compile(r"#F1F5F9(?![0-9a-fA-F])", re.I), "var(--color-divider)"),
    (re.compile(r"#F3F4F6(?![0-9a-fA-F])", re.I), "var(--color-fill)"),
    (re.compile(r"#E5E7EB(?![0-9a-fA-F])", re.I), "var(--color-fill-hover)"),
    (re.compile(r"#6366F1(?![0-9a-fA-F])", re.I), "var(--color-primary)"),
    (re.compile(r"#4F46E5(?![0-9a-fA-F])", re.I), "var(--color-primary-dark)"),
    (re.compile(r"#3730A3(?![0-9a-fA-F])", re.I), "var(--color-primary-darker)"),
    (re.compile(r"#EDE9FE(?![0-9a-fA-F])", re.I), "var(--color-primary-light)"),
    (re.compile(r"#DDD6FE(?![0-9a-fA-F])", re.I), "var(--color-primary-lighter)"),
    (re.compile(r"#10B981(?![0-9a-fA-F])", re.I), "var(--color-success)"),
    (re.compile(r"#D1FAE5(?![0-9a-fA-F])", re.I), "var(--color-success-light)"),
    (re.compile(r"#16A34A(?![0-9a-fA-F])", re.I), "var(--color-success-dark)"),
    (re.compile(r"#059669(?![0-9a-fA-F])", re.I), "var(--color-success-deep)"),
    (re.compile(r"#FB923C(?![0-9a-fA-F])", re.I), "var(--color-warning)"),
    (re.compile(r"#FEF3C7(?![0-9a-fA-F])", re.I), "var(--color-warning-light)"),
    (re.compile(r"#92400E(?![0-9a-fA-F])", re.I), "var(--color-warning-dark)"),
    (re.compile(r"#D97706(?![0-9a-fA-F])", re.I), "var(--color-warning-deep)"),
    (re.compile(r"#EF4444(?![0-9a-fA-F])", re.I), "var(--color-danger)"),
    (re.compile(r"#FEE2E2(?![0-9a-fA-F])", re.I), "var(--color-danger-light)"),
    (re.compile(r"#DC2626(?![0-9a-fA-F])", re.I), "var(--color-danger-dark)"),
    (re.compile(r"#991B1B(?![0-9a-fA-F])", re.I), "var(--color-danger-deep)"),
    (re.compile(r"rgba\(\s*99\s*,\s*102\s*,\s*241\s*,\s*0\.06\s*\)", re.I), "var(--color-primary-bg)"),
    (re.compile(r"rgba\(\s*16\s*,\s*185\s*,\s*129\s*,\s*0\.06\s*\)", re.I), "var(--color-success-bg)"),
    (re.compile(r"rgba\(\s*251\s*,\s*146\s*,\s*60\s*,\s*0\.06\s*\)", re.I), "var(--color-warning-bg)"),
    (re.compile(r"rgba\(\s*239\s*,\s*68\s*,\s*68\s*,\s*0\.06\s*\)", re.I), "var(--color-danger-bg)"),
]
WHITE = re.compile(r"#FFFFFF(?![0-9a-fA-F])", re.I)
WHITE3 = re.compile(r"#FFF(?![0-9a-fA-F])", re.I)

def sub_white(line):
    # #fff 仅当所在行为纯 background 属性（不含 gradient）时替换
    low = line.lower()
    if "gradient" in low:
        return line, 0
    # 判断是否为 background 属性行
    if re.search(r"(?<![\w-])background(-color)?\s*:", low):
        n1 = len(WHITE.findall(line))
        line = WHITE.sub("var(--color-card)", line)
        n2 = len(WHITE3.findall(line))
        line = WHITE3.sub("var(--color-card)", line)
        return line, n1 + n2
    return line, 0

def process(path):
    with open(path, "r", encoding="utf-8", newline="") as f:
        text = f.read()
    lines = text.split("\n")
    total = 0
    for i, ln in enumerate(lines):
        body = ln[:-1] if ln.endswith("\r") else ln
        # 先处理普通映射
        for rx, rep in MAPPING:
            body, n = rx.subn(rep, body)
            total += n
        body, nw = sub_white(body)
        total += nw
        lines[i] = body + ("\r" if ln.endswith("\r") else "")
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write("\n".join(lines))
    return total

def remaining(path):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        lines = f.readlines()
    out = []
    rx = re.compile(r"(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))")
    for i, ln in enumerate(lines, 1):
        low = ln.lower()
        if "theme-dark" in low:
            continue
        for m in rx.finditer(ln):
            v = m.group(1)
            if v.lower().startswith("rgba(0,0,0") or v.lower().startswith("rgb(0,0,0"):
                continue  # 黑色阴影/遮罩无需适配
            if v.lower() in ("#ffffff", "#fff", "#f5f0ff", "#faf8ff", "#fffef f".replace(" ", "")):
                pass
            out.append((i, v, ln.strip()[:90]))
    return out

if __name__ == "__main__":
    for path in FILES:
        n = process(BASE + path)
        rem = remaining(BASE + path)
        # 统计
        cnt = collections.Counter(v for _, v, _ in rem)
        print("=" * 70)
        print("FILE:", path)
        print("A轨替换数:", n, "| 残留硬编码色种类:", len(cnt))
        for v, c in cnt.most_common():
            print("   %-28s x%d" % (v, c))
        print("  --- 残留明细(行:值) ---")
        for i, v, s in rem[:40]:
            print("   %4d  %-22s %s" % (i, v, s))
        if len(rem) > 40:
            print("   ... 共 %d 条" % len(rem))
