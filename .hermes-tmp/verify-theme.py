# -*- coding: utf-8 -*-
"""夜间模式修复验证脚本"""
import io, re, sys

BASE = 'D:/七遍词/miniprogram/'
FILES = [
    'pages/review/review.wxss',
    'pages/wordlist/wordlist.wxss',
    'pages/quickbrush/quickbrush.wxss',
    'pages/quicktest/quicktest.wxss',
    'subpkg_bank1/pages/study/study.wxss',
    'subpkg_bank1/pages/exam/exam.wxss',
]
WXML = {
    'pages/review/review.wxss': 'pages/review/review.wxml',
    'pages/wordlist/wordlist.wxss': 'pages/wordlist/wordlist.wxml',
    'pages/quickbrush/quickbrush.wxss': 'pages/quickbrush/quickbrush.wxml',
    'pages/quicktest/quicktest.wxss': 'pages/quicktest/quicktest.wxml',
    'subpkg_bank1/pages/study/study.wxss': 'subpkg_bank1/pages/study/study.wxml',
    'subpkg_bank1/pages/exam/exam.wxss': 'subpkg_bank1/pages/exam/exam.wxml',
}

# 变量日间值（来自 theme.wxss page{}）
LIGHT = {
    '--color-primary': '#6366F1', '--color-primary-dark': '#4F46E5', '--color-primary-darker': '#3730A3',
    '--color-primary-light': '#EDE9FE', '--color-primary-lighter': '#DDD6FE',
    '--color-success': '#10B981', '--color-success-light': '#D1FAE5',
    '--color-warning': '#FB923C', '--color-warning-light': '#FEF3C7',
    '--color-danger': '#EF4444', '--color-danger-light': '#FEE2E2',
    '--color-bg': '#F5F0FF', '--color-bg-warm': '#FAF8FF',
    '--color-card': '#FFFFFF', '--color-card-warm': '#FFFEFF',
    '--color-text': '#1E293B', '--color-text-secondary': '#64748B',
    '--color-text-hint': '#94A3B8', '--color-text-placeholder': '#CBD5E1',
    '--color-border': '#E2E8F0', '--color-divider': '#F1F5F9',
    '--color-fill': '#F3F4F6', '--color-fill-hover': '#E5E7EB',
}

ok = True
for f in FILES:
    path = BASE + f
    with io.open(path, 'r', encoding='utf-8') as fh:
        text = fh.read()
    # 1. 大括号配对
    ob, cb = text.count('{'), text.count('}')
    status = 'OK' if ob == cb else f'MISMATCH {ob} vs {cb}'
    if ob != cb: ok = False
    # 2. 硬编码色统计
    hexes = re.findall(r'#[0-9a-fA-F]{3,8}', text)
    # 3. 直换后残留的硬编码色是否都已被覆盖块处理（抽样检查关键类）
    print(f"{f}: braces={status} | hardcoded colors={len(hexes)}")
    # 4. 覆盖块存在的类 vs wxml 类名
    if f in WXML:
        wxml_path = BASE + WXML[f]
        with io.open(wxml_path, 'r', encoding='utf-8') as fh:
            wxml = fh.read()
        wxml_classes = set(re.findall(r'class="([a-zA-Z0-9 _-]+)"', wxml))
        all_cls = set()
        for grp in wxml_classes:
            for c in grp.split(): all_cls.add(c)
        # 覆盖块中引用的类
        m = re.search(r'/\* ===== 夜间模式覆盖.*?\*/(.*)$', text, re.S)
        if m:
            overlay = m.group(1)
            overlay_classes = set(re.findall(r'\.theme-dark \.([a-zA-Z0-9_-]+)', overlay))
            overlay_classes |= set(re.findall(r'\.theme-dark \.([a-zA-Z0-9_-]+)\.', overlay))
            # 检查覆盖类是否存在于 wxss 中（类名是否真实定义）
            missing_defs = [c for c in overlay_classes if not re.search(r'\.' + re.escape(c) + r'[\s,{:.]', text)]
            if missing_defs:
                print(f"   !! overlay classes not defined in wxss: {missing_defs}")
                ok = False
        else:
            print(f"   !! NO overlay block found")
            ok = False

# 5. 验证直换等价性：文件中 var() 引用 vs LIGHT 值
print("\n=== var() 引用是否存在（抽查） ===")
for f in FILES:
    path = BASE + f
    with io.open(path, 'r', encoding='utf-8') as fh:
        text = fh.read()
    used = set(re.findall(r'var\((--[a-z-]+)\)', text))
    unknown = [v for v in used if v not in LIGHT and v not in ('--radius-sm','--radius-md','--radius-lg','--radius-xl','--radius-round','--font-xl','--font-lg','--font-md','--font-sm','--font-xs','--font-xxs','--space-xs','--space-sm','--space-md','--space-lg','--space-xl','--space-2xl','--shadow-card','--shadow-elevated','--shadow-modal','--shadow-btn','--shadow-btn-hover','--shadow-btn-warm','--shadow-hover','--shadow-xs','--shadow-sm','--ease-spring','--ease-out','--ease-in','--color-primary-bg','--color-success-bg','--color-warning-bg','--color-danger-bg','--color-text-placeholder','--color-primary-darker')]
    if unknown:
        print(f"  {f}: unknown vars {unknown}")

print("\nRESULT:", "ALL OK" if ok else "ISSUES FOUND")
