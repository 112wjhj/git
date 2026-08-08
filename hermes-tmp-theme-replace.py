# -*- coding: utf-8 -*-
"""七遍词夜间模式 · wxss 硬编码色 -> CSS 变量 批量替换
规则：
1. color: #FFF/#FFFFFF (白字) 保留 —— 按钮渐变底上的白字日夜间都不变
2. 其余 #hex token 按映射表替换（日间值 == 原值 或视觉等价）
3. 保留清单内的品牌/装饰色不替换，由 .theme-dark 覆盖块处理
"""
import re, sys, io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

FILES = [
  "miniprogram/components/paywall/index.wxss",
  "miniprogram/components/word-detail-popup/index.wxss",
  "miniprogram/components/ai-sentence-preview/index.wxss",
  "miniprogram/components/study-chart/index.wxss",
  "miniprogram/pages/practice/practice.wxss",
  "miniprogram/pages/practice-article/practice-article.wxss",
  "miniprogram/pages/practice-cloze/practice-cloze.wxss",
  "miniprogram/pages/practice-sentence/practice-sentence.wxss",
  "miniprogram/pages/practice-dialogue/practice-dialogue.wxss",
  "miniprogram/pages/settings/settings.wxss",
  "miniprogram/pages/profile/profile.wxss",
  "miniprogram/pages/report/report.wxss",
  "miniprogram/pages/ai-reader/ai-reader.wxss",
  "miniprogram/pages/agreement/agreement.wxss",
  "miniprogram/pages/poster/poster.wxss",
  "miniprogram/pages/review-reminder/review-reminder.wxss",
  "miniprogram/pages/review-list/review-list.wxss",
  "miniprogram/pages/wordPicker/wordPicker.wxss",
  "miniprogram/pages/banks/banks.wxss",
]

# 映射表（小写 hex -> 变量）。仅包含日间值与原色等价或视觉等价的映射
MAP = {
  # ---- 中性文字 ----
  '#1a1a2e': 'var(--color-text)',
  '#1f2937': 'var(--color-text)',
  '#1a1a1a': 'var(--color-text)',
  '#2c2c2c': 'var(--color-text)',
  '#333333': 'var(--color-text)', '#333': 'var(--color-text)',
  '#374151': 'var(--color-text-secondary)',
  '#4b5563': 'var(--color-text-secondary)',
  '#475569': 'var(--color-text-secondary)',
  '#555555': 'var(--color-text-secondary)', '#555': 'var(--color-text-secondary)',
  '#666666': 'var(--color-text-secondary)', '#666': 'var(--color-text-secondary)',
  '#6b7280': 'var(--color-text-secondary)',
  '#888888': 'var(--color-text-hint)', '#888': 'var(--color-text-hint)',
  '#999999': 'var(--color-text-hint)', '#999': 'var(--color-text-hint)',
  '#9ca3af': 'var(--color-text-hint)',
  '#aaaaaa': 'var(--color-text-hint)', '#aaa': 'var(--color-text-hint)',
  '#cccccc': 'var(--color-text-placeholder)', '#ccc': 'var(--color-text-placeholder)',
  '#d1d5db': 'var(--color-text-placeholder)',
  '#cbd5e1': 'var(--color-text-placeholder)',
  # ---- 主色 ----
  '#6366f1': 'var(--color-primary)',
  '#4f46e5': 'var(--color-primary-dark)',
  '#eef2ff': 'var(--color-primary-light)',
  '#e0e7ff': 'var(--color-primary-lighter)',
  '#ede9fe': 'var(--color-primary-light)',
  '#ddd6fe': 'var(--color-primary-lighter)',
  # ---- 功能色（日间值与原值一致）----
  '#10b981': 'var(--color-success)',
  '#16a34a': 'var(--color-success-dark)',
  '#059669': 'var(--color-success-deep)',
  '#d1fae5': 'var(--color-success-light)',
  '#bbf7d0': 'var(--color-success-light)',
  '#a7f3d0': 'var(--color-success-light)',
  '#f59e0b': 'var(--color-warning)',
  '#fbbf24': 'var(--color-warning)',
  '#f97316': 'var(--color-warning)',
  '#fef3c7': 'var(--color-warning-light)',
  '#fde68a': 'var(--color-warning-light)',
  '#92400e': 'var(--color-warning-dark)',
  '#d97706': 'var(--color-warning-deep)',
  '#b45309': 'var(--color-warning-deep)',
  '#ef4444': 'var(--color-danger)',
  '#dc2626': 'var(--color-danger-dark)',
  '#991b1b': 'var(--color-danger-deep)',
  '#fee2e2': 'var(--color-danger-light)',
  # 语法/时态高亮（语义色 -> 变量，夜间自动提亮）
  '#4caf50': 'var(--color-success)',
  '#2e7d32': 'var(--color-success-deep)',
  '#ff9800': 'var(--color-warning)',
  '#e65100': 'var(--color-warning-deep)',
  # ---- 背景/边框/填充 ----
  '#ffffff': 'var(--color-card)',
  '#f9fafb': 'var(--color-bg-warm)',
  '#f8fafc': 'var(--color-bg-warm)',
  '#f8fafe': 'var(--color-bg-warm)',
  '#f5f5f5': 'var(--color-fill)',
  '#f3f4f6': 'var(--color-fill)',
  '#f5f5f7': 'var(--color-fill)',
  '#f0f0f0': 'var(--color-divider)',
  '#f1f5f9': 'var(--color-divider)',
  '#e5e7eb': 'var(--color-border)',
  '#e2e8f0': 'var(--color-border)',
  '#e0e0e0': 'var(--color-fill-hover)',
  '#d5dbe5': 'var(--color-text-placeholder)',
}

# 保留清单：品牌/装饰色，token 级不替换（页面由 .theme-dark 覆盖，组件保留日间原值）
KEEP = {
  '#818cf8', '#a5b4fc', '#c7d2fe',          # 靛蓝系装饰/渐变高光
  '#4ade80', '#86efac', '#bbdefb', '#1565c0', # 亮绿/蓝装饰
  '#ff6b35', '#ff8c42',                      # 火焰橙渐变
  '#ff5252', '#e53935', '#ff8a80',           # 复习红
  '#66bb6a', '#a5d6a7', '#fca5a5',           # 复习绿/浅红点
  '#8b5cf6', '#8b5cf6',                      # AI 紫
  '#3b82f6', '#ec4899',                      # 数字圈彩色
  '#2c2c2c', '#333',                         # (兜底，已在 MAP)
}

HEX_RE = re.compile(r'#[0-9a-fA-F]{3,8}\b')
# 匹配 color: 属性值（保护白字）
COLOR_PROP_RE = re.compile(r'(?<=color\s*:\s*)[^;]+', re.I)
# 匹配 border*-color: 属性值（border-top-color 等，属于边框色，可替换）
BORDER_COLOR_PROP_RE = re.compile(r'(?<=border(?:-[a-z]+)?-color\s*:\s*)[^;]+', re.I)

def repl_token(m):
    t = m.group(0).lower()
    if t in MAP:
        return MAP[t]
    return m.group(0)

def process(src):
    lines = src.split('\n')
    total_replaced = 0
    for i, line in enumerate(lines):
        # 1) 保护 color: 中的白字（#FFF/#FFFFFF）—— 替换为占位符
        def protect_white(m):
            val = m.group(0)
            def wrep(x):
                tx = x.group(0).lower()
                if tx in ('#fff', '#ffffff'):
                    return '@W@'
                return x.group(0)
            return HEX_RE.sub(wrep, val)
        line2 = COLOR_PROP_RE.sub(protect_white, line)
        # 2) 其余 token 按映射替换
        line3 = HEX_RE.sub(repl_token, line2)
        # 3) 还原白字占位符
        line3 = line3.replace('@W@', '#FFFFFF')
        if line3 != line:
            total_replaced += 1
        lines[i] = line3
    return '\n'.join(lines), total_replaced

total_all = 0
for f in FILES:
    src = open(f, encoding='utf-8').read()
    out, n = process(src)
    open(f, 'w', encoding='utf-8', newline='').write(out)
    total_all += n
    print(f"{n:3d} lines changed  {f}")
print(f"\nTOTAL lines changed: {total_all}")
