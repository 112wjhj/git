# -*- coding: utf-8 -*-
"""七遍词夜间模式修复 — 批量替换脚本
策略：
  A. 日间值 == 变量日间值 的硬编码色 -> 直接替换为 var()（日间视觉 100% 不变，暗色自动适配）
  B. 其余硬编码色保留日间值，文件末尾追加 .theme-dark 覆盖块
注意：文件为 CRLF 行尾，读取用 newline=''，追加块用 \r\n 连接。
"""
import io, sys

CRLF = '\r\n'

# (文件, [直换对], [覆盖块行])
PLAN = []

# ============ review.wxss ============
review_direct = [
    ('#E5E7EB', 'var(--color-fill-hover)'),
    ('#10B981', 'var(--color-success)'),
    ('#EF4444', 'var(--color-danger)'),
]
review_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .sentence-bar.locked { color: var(--color-text-hint) !important; border-color: var(--color-border); }',
    '.theme-dark .sentence-bar.locked .sentence-text { color: var(--color-text-hint); }',
    '.theme-dark .ai-btn-close { color: var(--color-text-hint); border-color: var(--color-fill-hover); }',
    '.theme-dark .ai-btn-mini-icon { color: var(--color-text-hint); }',
    '.theme-dark .top-bar { background: rgba(33,33,44,0.92); }',
    '.theme-dark .sentence-bar, .theme-dark .detail-bar { border-color: var(--color-primary-lighter); }',
    '.theme-dark .sc-title, .theme-dark .wd-title { color: var(--color-text); }',
    '.theme-dark .sc-subtitle { color: var(--color-text-secondary); }',
    '.theme-dark .sc-btn-ghost { color: var(--color-text-secondary); }',
    '.theme-dark .progress-compact { background: rgba(33,33,44,0.90); }',
    '.theme-dark .syl-a { color: var(--color-primary); }',
    '.theme-dark .frq-2 { background: var(--color-warning); }',
    '.theme-dark .frq-3 { background: var(--color-fill-hover); }',
    '.theme-dark .mark-bar { border-color: var(--color-fill-hover); }',
    '.theme-dark .mark-bar.on { border-color: var(--color-warning); }',
    '.theme-dark .mark-text { color: var(--color-text-secondary); }',
    '.theme-dark .mark-bar.on .mark-text { color: var(--color-warning); }',
    '.theme-dark .word-example { border-left-color: var(--color-warning); }',
    '.theme-dark .example-label { color: var(--color-text-hint); }',
    '.theme-dark .example-en { color: var(--color-text); }',
    '.theme-dark .example-zh { color: var(--color-text-hint); }',
    '.theme-dark .cf-tag { border-color: rgba(251,191,36,0.35); }',
    '.theme-dark .cf-tag-word { color: var(--color-primary); }',
    '.theme-dark .cf-tag-brief { color: var(--color-warning); }',
    '.theme-dark .cf-tag-sep { color: var(--color-text-hint); }',
    '.theme-dark .action-bar { background: rgba(33,33,44,0.95); }',
    '.theme-dark .done-hard-hint { color: var(--color-danger); border-color: rgba(248,113,113,0.30); }',
    '.theme-dark .done-marked-summary { border-color: rgba(52,211,153,0.30); }',
    '.theme-dark .dms-title { color: var(--color-success); }',
    '.theme-dark .dms-item { color: var(--color-text-secondary); }',
    '.theme-dark .dms-item.known { color: var(--color-success); }',
    '.theme-dark .dms-item.unknown { color: var(--color-danger); }',
    '.theme-dark .dms-hint { color: var(--color-text-hint); }',
    '.theme-dark .ety-text { color: var(--color-text-secondary); }',
    '.theme-dark .top-toggle { color: var(--color-text-hint); }',
    '.theme-dark .top-restore-btn { color: var(--color-text-hint); background: rgba(33,33,44,0.85); }',
    '.theme-dark .btn-quick-test { background: linear-gradient(135deg, var(--color-warning) 0%, #F97316 100%); }',
    '.theme-dark .btn-share-lg { background: linear-gradient(135deg, var(--color-warning), #F97316); }',
]
PLAN.append(('D:/七遍词/miniprogram/pages/review/review.wxss', review_direct, review_overlay))

# ============ wordlist.wxss ============
wordlist_direct = [
    ('#E5E7EB', 'var(--color-fill-hover)'),
    ('#F3F4F6', 'var(--color-fill)'),
    ('#DDD6FE', 'var(--color-primary-lighter)'),
    ('#EF4444', 'var(--color-danger)'),
]
wordlist_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .top-title { color: var(--color-text); }',
    '.theme-dark .tg { color: var(--color-text-hint); }',
    '.theme-dark .ft { color: var(--color-text-hint); }',
    '.theme-dark .ft.on { background: var(--color-warning); }',
    '.theme-dark .pt { color: var(--color-text-secondary); }',
    '.theme-dark .frq-m { color: var(--color-warning); }',
    '.theme-dark .frq-l { color: var(--color-text-hint); }',
    '.theme-dark .empty { color: var(--color-text-hint); }',
    '.theme-dark .w-idx { color: var(--color-text-hint); }',
    '.theme-dark .w-word { color: var(--color-text); }',
    '.theme-dark .w-phonetic { color: var(--color-text-hint); }',
    '.theme-dark .w-mean-primary { color: var(--color-text); }',
    '.theme-dark .w-mean-rest { color: var(--color-text-hint); }',
    '.theme-dark .w-pos { color: var(--color-text-hint); }',
    '.theme-dark .quick-title { color: var(--color-text); }',
    '.theme-dark .quick-word { color: var(--color-text); }',
    '.theme-dark .quick-primary { color: var(--color-text); }',
    '.theme-dark .quick-phonetic, .theme-dark .quick-pos, .theme-dark .quick-rest { color: var(--color-text-hint); }',
    '.theme-dark .quick-hint-text { color: var(--color-primary); }',
    '.theme-dark .qbtn-prev { color: var(--color-text-secondary); border-color: var(--color-fill-hover); }',
]
PLAN.append(('D:/七遍词/miniprogram/pages/wordlist/wordlist.wxss', wordlist_direct, wordlist_overlay))

# ============ study.wxss（bank1，之后 cp 同步） ============
study_direct = [
    ('#E5E7EB', 'var(--color-fill-hover)'),
    ('#10B981', 'var(--color-success)'),
    ('#EF4444', 'var(--color-danger)'),
]
study_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .sentence-bar.locked { color: var(--color-text-hint) !important; border-color: var(--color-border); }',
    '.theme-dark .sentence-bar.locked .sentence-text { color: var(--color-text-hint); }',
    '.theme-dark .ai-btn-close { color: var(--color-text-hint); border-color: var(--color-fill-hover); }',
    '.theme-dark .ai-btn-mini-icon { color: var(--color-text-hint); }',
    '.theme-dark .top-bar, .theme-dark .global-bar-wrap { background: rgba(33,33,44,0.92); }',
    '.theme-dark .bottom-bar { background: rgba(33,33,44,0.95); }',
    '.theme-dark .total-time { color: var(--color-warning); }',
    '.theme-dark .syl-a { color: var(--color-primary); }',
    '.theme-dark .word-card { border-color: var(--color-border); }',
    '.theme-dark .sentence-bar, .theme-dark .detail-bar { border-color: var(--color-primary-lighter); }',
    '.theme-dark .mark-bar { border-color: var(--color-fill-hover); }',
    '.theme-dark .mark-bar.on { border-color: var(--color-warning); }',
    '.theme-dark .mark-text { color: var(--color-text-secondary); }',
    '.theme-dark .mark-bar.on .mark-text { color: var(--color-warning); }',
    '.theme-dark .cf-tag { border-color: rgba(251,191,36,0.35); }',
    '.theme-dark .cf-tag-word { color: var(--color-primary); }',
    '.theme-dark .cf-tag-brief { color: var(--color-warning); }',
    '.theme-dark .cf-tag-sep { color: var(--color-text-hint); }',
    '.theme-dark .meaning-hidden { border-color: var(--color-border); }',
    '.theme-dark .meaning-hint-text { color: var(--color-text-hint); }',
    '.theme-dark .az-index-bar { border-bottom-color: var(--color-border); }',
    '.theme-dark .az-index-item { color: var(--color-text-secondary); }',
    '.theme-dark .sc-title, .theme-dark .wd-title, .theme-dark .wd-word, .theme-dark .sc-word-text { color: var(--color-text); }',
    '.theme-dark .sc-close, .theme-dark .wd-close, .theme-dark .sc-word-meaning, .theme-dark .wd-label, .theme-dark .progress-toggle, .theme-dark .top-toggle { color: var(--color-text-hint); }',
    '.theme-dark .top-restore-btn { color: var(--color-text-hint); background: rgba(33,33,44,0.85); }',
    '.theme-dark .sc-check { border-color: var(--color-fill-hover); }',
    '.theme-dark .sc-btn-ghost { color: var(--color-text-secondary); }',
    '.theme-dark .wd-card { border-color: var(--color-border); }',
    '.theme-dark .wd-value { color: var(--color-text-secondary); }',
    '.theme-dark .frq-2 { background: var(--color-warning); }',
    '.theme-dark .frq-3 { background: var(--color-fill-hover); }',
    '.theme-dark .ety-text { color: var(--color-text-secondary); }',
    '.theme-dark .sentence-gen-btn { color: var(--color-text-hint); }',
    '.theme-dark .btn-share { background: linear-gradient(135deg, var(--color-warning), #F97316); }',
]
PLAN.append(('D:/七遍词/miniprogram/subpkg_bank1/pages/study/study.wxss', study_direct, study_overlay))

# ============ exam.wxss（bank1 基准） ============
exam_direct = [
    ('#EF4444', 'var(--color-danger)'),
]
exam_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .btn-hidemean { color: var(--color-text-hint); }',
    '.theme-dark .btn-hidemean.on { border-color: rgba(248,113,113,0.40); }',
    '.theme-dark .skip-btn { background: linear-gradient(135deg, var(--color-warning) 0%, #D97706 100%); }',
    '.theme-dark .bottom-bar { background: rgba(33,33,44,0.95); }',
    '.theme-dark .word-card { border-color: var(--color-border); }',
    '.theme-dark .syl-a { color: var(--color-primary); }',
    '.theme-dark .pp-title { color: var(--color-text); }',
    '.theme-dark .pp-desc { color: var(--color-text-hint); }',
    '.theme-dark .pp-option { color: var(--color-text-secondary); }',
    '.theme-dark .pp-custom { border-color: var(--color-divider); }',
    '.theme-dark .pp-custom-label { color: var(--color-text-secondary); }',
    '.theme-dark .ety-text { color: var(--color-text-secondary); }',
]
PLAN.append(('D:/七遍词/miniprogram/subpkg_bank1/pages/exam/exam.wxss', exam_direct, exam_overlay))

# ============ quickbrush.wxss ============
quickbrush_direct = [
    ('#E5E7EB', 'var(--color-fill-hover)'),
    ('#F3F4F6', 'var(--color-fill)'),
]
quickbrush_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .quick-title { color: var(--color-text); }',
    '.theme-dark .quick-word { color: var(--color-text); }',
    '.theme-dark .quick-primary { color: var(--color-text); }',
    '.theme-dark .quick-phonetic, .theme-dark .quick-pos, .theme-dark .quick-rest { color: var(--color-text-hint); }',
    '.theme-dark .qbtn-prev { color: var(--color-text-secondary); border-color: var(--color-fill-hover); }',
    '.theme-dark .empty-title { color: var(--color-text); }',
    '.theme-dark .empty-msg { color: var(--color-text-hint); }',
]
PLAN.append(('D:/七遍词/miniprogram/pages/quickbrush/quickbrush.wxss', quickbrush_direct, quickbrush_overlay))

# ============ quicktest.wxss ============
quicktest_direct = [
    ('#10B981', 'var(--color-success)'),
    ('#EF4444', 'var(--color-danger)'),
]
quicktest_overlay = [
    '/* ===== 夜间模式覆盖（日间视觉不变，暗色适配） ===== */',
    '.theme-dark .quiz-progress-fill { background: linear-gradient(90deg, var(--color-warning), #F97316); }',
    '.theme-dark .opt-en { color: var(--color-text-hint); }',
    '.theme-dark .quiz-skip-hint { color: var(--color-text-hint); }',
]
PLAN.append(('D:/七遍词/miniprogram/pages/quicktest/quicktest.wxss', quicktest_direct, quicktest_overlay))


def process(path, directs, overlay):
    with io.open(path, 'r', encoding='utf-8', newline='') as f:
        text = f.read()
    stats = []
    for old, new in directs:
        n = text.count(old)
        if n:
            text = text.replace(old, new)
        stats.append((old, new, n))
    # 追加覆盖块（若尚未存在）
    if '夜间模式覆盖' not in text:
        sep = '' if text.endswith('\n') else '\n'
        text += sep + CRLF.join(overlay) + CRLF
    with io.open(path, 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    return stats

for path, directs, overlay in PLAN:
    stats = process(path, directs, overlay)
    total = sum(n for _, _, n in stats)
    print(f"{path.split('/')[-1]}: direct replacements={total} | {[(o, n) for o, _, n in stats if n]}")
print("DONE")
