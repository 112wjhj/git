# -*- coding: utf-8 -*-
# B轨：文件末尾追加 .theme-dark 覆盖块（保留日间值，暗色下覆盖）
import io

BASE = "miniprogram/"

BLOCKS = {
"components/paywall/index.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .paywall-close-btn { color: var(--color-text-hint); background: var(--color-fill); }
.theme-dark .paywall-title { color: var(--color-text); }
.theme-dark .paywall-subtitle { color: var(--color-text-hint); }
.theme-dark .coupon-banner { background: linear-gradient(135deg, rgba(251,191,36,0.18) 0%, rgba(251,191,36,0.08) 100%); }
.theme-dark .price-card.selected { background: var(--color-primary-light); }
.theme-dark .price-card.anchor { background: var(--color-fill); }
.theme-dark .price-card.anchor.selected { background: var(--color-primary-light); }
.theme-dark .price-card.recommend.selected { background: linear-gradient(135deg, rgba(129,140,248,0.25) 0%, rgba(129,140,248,0.12) 100%); }
.theme-dark .price-name, .theme-dark .price-name-sm { color: var(--color-text); }
.theme-dark .price-desc, .theme-dark .price-desc-sm, .theme-dark .price-original { color: var(--color-text-hint); }
.theme-dark .share-btn { color: var(--color-text-secondary) !important; }
.theme-dark .pa-text { color: var(--color-text-hint); }
.theme-dark .pa-link { color: var(--color-text-secondary); }
.theme-dark .compare-row.paid { background: linear-gradient(135deg, rgba(129,140,248,0.25) 0%, rgba(129,140,248,0.12) 100%); }
.theme-dark .free-tag { color: var(--color-text-secondary); }
.theme-dark .compare-text { color: var(--color-text); }
.theme-dark .benefits-box { background: var(--color-fill); }
.theme-dark .benefit-text { color: var(--color-text-secondary); }
""",

"components/word-detail-popup/index.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .wdp-title, .theme-dark .wdp-word, .theme-dark .wdp-value, .theme-dark .wdp-label { color: var(--color-text); }
.theme-dark .wdp-close, .theme-dark .wdp-loading, .theme-dark .wdp-empty, .theme-dark .wdp-count, .theme-dark .wdp-value.zh, .theme-dark .wdp-locked { color: var(--color-text-hint); }
.theme-dark .wdp-word-card { background: var(--color-fill); border-color: var(--color-primary-lighter); }
.theme-dark .wdp-paid { color: var(--color-warning); }
.theme-dark .wdp-value.en { color: var(--color-text-secondary); }
.theme-dark .wdp-locked { background: var(--color-fill); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
.theme-dark .ai-disclaimer { color: var(--color-text-hint); }
""",

"pages/settings/settings.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .dm-name, .theme-dark .dm-sync-time, .theme-dark .nc-title, .theme-dark .wd-title, .theme-dark .wd-word, .theme-dark .wd-paywall-title, .theme-dark .guide-title, .theme-dark .guide-step-text, .theme-dark .manual-block-title, .theme-dark .manual-line, .theme-dark .maint-row, .theme-dark .ms-value { color: var(--color-text); }
.theme-dark .dm-desc, .theme-dark .nc-desc, .theme-dark .nc-arrow, .theme-dark .debug-close, .theme-dark .debug-note, .theme-dark .wd-close, .theme-dark .wd-label, .theme-dark .wd-value.zh, .theme-dark .wd-locked, .theme-dark .wd-paywall-cancel, .theme-dark .guide-tip { color: var(--color-text-hint); }
.theme-dark .dm-sync-label, .theme-dark .wd-value, .theme-dark .wd-paywall-desc, .theme-dark .manual-line.sub, .theme-dark .ms-label { color: var(--color-text-secondary); }
.theme-dark .wd-value.en { color: var(--color-primary); }
.theme-dark .debug-title { color: var(--color-warning); }
.theme-dark .debug-btn-demo:active { background: var(--color-primary-lighter); }
.theme-dark .wd-card { border-color: var(--color-primary-lighter); }
.theme-dark .wd-free-tag { border-color: rgba(52,211,153,0.35); }
.theme-dark .wd-paid-tag { color: var(--color-warning); border-color: rgba(251,191,36,0.35); }
.theme-dark .wd-btn-disabled { color: var(--color-text-hint); }
.theme-dark .bank-tag { background: rgba(33,33,44,0.85); }
""",

"pages/profile/profile.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .rc-next { background: rgba(33,33,44,0.45); }
.theme-dark .dm-name, .theme-dark .dm-sync-time, .theme-dark .nc-title, .theme-dark .wd-title, .theme-dark .wd-word, .theme-dark .wd-paywall-title, .theme-dark .si-text { color: var(--color-text); }
.theme-dark .dm-desc, .theme-dark .nc-desc, .theme-dark .nc-arrow, .theme-dark .debug-close, .theme-dark .debug-note, .theme-dark .wd-close, .theme-dark .wd-label, .theme-dark .wd-value.zh, .theme-dark .wd-locked, .theme-dark .wd-paywall-cancel, .theme-dark .backup-time { color: var(--color-text-hint); }
.theme-dark .dm-sync-label, .theme-dark .wd-value, .theme-dark .wd-paywall-desc, .theme-dark .backup-desc { color: var(--color-text-secondary); }
.theme-dark .wd-value.en { color: var(--color-primary); }
.theme-dark .debug-title, .theme-dark .si-hint { color: var(--color-warning); }
.theme-dark .wd-card { border-color: var(--color-primary-lighter); }
.theme-dark .wd-free-tag { border-color: rgba(52,211,153,0.35); }
.theme-dark .wd-paid-tag { color: var(--color-warning); border-color: rgba(251,191,36,0.35); }
.theme-dark .wd-btn-disabled, .theme-dark .backup-btn-disabled { color: var(--color-text-hint); }
.theme-dark .debug-btn-demo:active { background: var(--color-primary-lighter); }
.theme-dark .cal-day.is-missed .cal-day-num::after { background: var(--color-danger-light); }
""",

"pages/ai-reader/ai-reader.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .grammar-tag-help, .theme-dark .word-clickable, .theme-dark .sentence-zh-num, .theme-dark .today-empty-text, .theme-dark .genre-card.locked .genre-label, .theme-dark .dict-word, .theme-dark .hl-annotation, .theme-dark .wpe-count, .theme-dark .word-popup-phonetic, .theme-dark .ai-disclaimer { color: var(--color-text-hint); }
.theme-dark .favorite-btn, .theme-dark .highlight-btn, .theme-dark .translate-btn, .theme-dark .sentence-zh, .theme-dark .sentence-zh-text, .theme-dark .word-tag, .theme-dark .word-popup-meaning { color: var(--color-text-secondary); }
.theme-dark .grammar-highlight { border-left-color: var(--color-success); }
.theme-dark .tense-highlight { border-left-color: var(--color-warning); }
.theme-dark .grammar-list-item { border-left-color: var(--color-success); }
.theme-dark .grammar-list-type { color: var(--color-success); }
.theme-dark .grammar-list-type.tense-type { color: var(--color-warning); }
.theme-dark .grammar-list-item:has(.tense-type) { border-left-color: var(--color-warning); }
.theme-dark .word-tag.more-entry { border-color: var(--color-primary-lighter); }
.theme-dark .dict-word:active { background: var(--color-primary-bg); }
.theme-dark .gift-coupon-desc { color: var(--color-warning); }
.theme-dark .word-picker-entry { border-color: var(--color-primary-lighter); }
.theme-dark .wpe-arrow { color: var(--color-primary-lighter); }
.theme-dark .word-popup { background: rgba(33,33,44,0.95); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
""",

"pages/report/report.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .bg-overlay { background: linear-gradient(180deg, rgba(33,33,44,0.82) 0%, rgba(33,33,44,0.88) 50%, rgba(33,33,44,0.94) 100%); }
.theme-dark .loading-card, .theme-dark .error-card, .theme-dark .empty-card { background: rgba(33,33,44,0.92); }
.theme-dark .stat-card { background: rgba(33,33,44,0.9); }
.theme-dark .paragraph, .theme-dark .chart-box, .theme-dark .genre-list, .theme-dark .suggestion-box { background: rgba(33,33,44,0.85); }
.theme-dark .loading-text, .theme-dark .error-title, .theme-dark .empty-title, .theme-dark .header-title, .theme-dark .page-title, .theme-dark .paragraph, .theme-dark .genre-label, .theme-dark .suggestion-text { color: var(--color-text); }
.theme-dark .loading-hint, .theme-dark .error-msg, .theme-dark .empty-desc, .theme-dark .header-month, .theme-dark .stat-label, .theme-dark .bar-label, .theme-dark .encourage-text, .theme-dark .legend-item, .theme-dark .genre-list-title, .theme-dark .suggestion-title { color: var(--color-text-secondary); }
.theme-dark .regen-btn { background: rgba(33,33,44,0.85); color: var(--color-text-secondary); border-color: rgba(251,191,36,0.3); }
.theme-dark .encourage-box { background: linear-gradient(135deg, rgba(251,191,36,0.14) 0%, rgba(251,191,36,0.08) 100%); border-left-color: var(--color-warning); }
.theme-dark .encourage-quote { color: var(--color-warning); }
.theme-dark .chart-legend { border-top-color: rgba(251,191,36,0.25); }
.theme-dark .genre-item, .theme-dark .suggestion-item { border-bottom-color: rgba(251,191,36,0.18); }
.theme-dark .dot { background: rgba(251,191,36,0.3); }
""",

"pages/banks/banks.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .section-title, .theme-dark .bank-card .bc-name, .theme-dark .bank-card-studying .bc-name, .theme-dark .modal-title, .theme-dark .data-btn-label, .theme-dark .modal-btn-text { color: var(--color-text); }
.theme-dark .section-count, .theme-dark .bank-card .bc-desc, .theme-dark .bank-card-studying .bc-desc, .theme-dark .bc-meta-item, .theme-dark .empty-text, .theme-dark .modal-desc, .theme-dark .modal-btn-sub, .theme-dark .modal-cancel { color: var(--color-text-hint); }
.theme-dark .bank-card .bc-count, .theme-dark .bc-progress-text { color: var(--color-text-secondary); }
.theme-dark .refresh-btn { border-color: var(--color-primary-lighter); }
.theme-dark .bc-practice { border-color: var(--color-primary-lighter); }
""",

"pages/review-list/review-list.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .ov-title, .theme-dark .r-card-title, .theme-dark .me-text, .theme-dark .empty-title { color: var(--color-text); }
.theme-dark .ov-sub, .theme-dark .r-card-stage, .theme-dark .r-progress-time, .theme-dark .hint-done, .theme-dark .empty-desc, .theme-dark .me-arrow, .theme-dark .r-progress-sep, .theme-dark .r-foot-arrow { color: var(--color-text-hint); }
.theme-dark .ov-bank { color: var(--color-text-hint); background: rgba(33,33,44,0.8); }
.theme-dark .marked-entry { border-left-color: var(--color-warning); }
.theme-dark .me-count { color: var(--color-warning); }
.theme-dark .r-progress-text { color: var(--color-text-secondary); }
.theme-dark .r-card-foot { border-top-color: var(--color-border); }
.theme-dark .hint-due { color: var(--color-danger); }
""",

"pages/practice/practice.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .practice-title, .theme-dark .ah-text, .theme-dark .history-title, .theme-dark .hi-title { color: var(--color-text); }
.theme-dark .ah-arrow, .theme-dark .hi-meta, .theme-dark .hi-arrow, .theme-dark .empty-desc { color: var(--color-text-hint); }
.theme-dark .empty-text { color: var(--color-text-secondary); }
.theme-dark .new-session-btn { border-color: var(--color-primary-lighter); }
""",

"pages/practice-article/practice-article.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .pa-title, .theme-dark .genre-section-title, .theme-dark .genre-item-label, .theme-dark .article-title, .theme-dark .tt-text, .theme-dark .sentence-en-words > text, .theme-dark .word-clickable, .theme-dark .kc-text, .theme-dark .kc-name, .theme-dark .kc-analysis, .theme-dark .np-title, .theme-dark .np-btn, .theme-dark .cw-section-title, .theme-dark .cw-word, .theme-dark .wp-word, .theme-dark .wp-meaning { color: var(--color-text); }
.theme-dark .pa-sub, .theme-dark .generate-hint, .theme-dark .article-words, .theme-dark .kc-label, .theme-dark .kc-example, .theme-dark .kc-note-label, .theme-dark .coverage-arrow, .theme-dark .back-btn, .theme-dark .wp-close, .theme-dark .wp-meaning.empty { color: var(--color-text-hint); }
.theme-dark .kc-explanation, .theme-dark .coverage-title, .theme-dark .kc-note-text, .theme-dark .cw-reason { color: var(--color-text-secondary); }
.theme-dark .word-bank { color: var(--color-primary); }
.theme-dark .word-bank:active { background: var(--color-primary-lighter); }
.theme-dark .sentence-dot { background: var(--color-fill-hover); }
.theme-dark .word-picker-entry, .theme-dark .rotation-progress { border-color: rgba(52,211,153,0.35); }
.theme-dark .cw-item { border-color: var(--color-primary-lighter); }
.theme-dark .cw-freq.high { border-color: rgba(52,211,153,0.35); }
.theme-dark .cw-freq.medium { color: var(--color-warning); border-color: rgba(251,191,36,0.35); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
.theme-dark .ai-disclaimer { color: var(--color-text-hint); }
""",

"pages/practice-cloze/practice-cloze.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .cloze-title, .theme-dark .seg-text, .theme-dark .word-clickable, .theme-dark .np-title, .theme-dark .exp-word, .theme-dark .action-btn, .theme-dark .wp-word, .theme-dark .wp-meaning { color: var(--color-text); }
.theme-dark .cloze-sub, .theme-dark .cloze-placeholder, .theme-dark .translate-btn, .theme-dark .sentence-zh, .theme-dark .wp-close, .theme-dark .wp-meaning.empty, .theme-dark .set-dot, .theme-dark .ai-disclaimer { color: var(--color-text-hint); }
.theme-dark .empty-text, .theme-dark .np-text, .theme-dark .cni-text, .theme-dark .exp-text { color: var(--color-text-secondary); }
.theme-dark .score-bar { border-color: var(--color-primary-lighter); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
""",

"pages/practice-sentence/practice-sentence.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .sc-title, .theme-dark .wcs-word, .theme-dark .wcs-meaning, .theme-dark .ref-title, .theme-dark .rs-en, .theme-dark .guide-title, .theme-dark .gi-label, .theme-dark .ge-text, .theme-dark .fb-score, .theme-dark .fb-feedback, .theme-dark .action-btn { color: var(--color-text); }
.theme-dark .ref-arrow, .theme-dark .rs-zh, .theme-dark .sc-skip, .theme-dark .guide-arrow, .theme-dark .gi-ex, .theme-dark .ge-text2, .theme-dark .ai-disclaimer { color: var(--color-text-hint); }
.theme-dark .wcs-phonetic, .theme-dark .gi-q, .theme-dark .fb-text { color: var(--color-text-secondary); }
.theme-dark .word-card-single { border-color: var(--color-primary-lighter); background: var(--color-primary-bg); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
""",

"pages/practice-dialogue/practice-dialogue.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .dh-scene, .theme-dark .ai-bubble .msg-text, .theme-dark .wr-title, .theme-dark .sum-title, .theme-dark .sr-val, .theme-dark .sum-btn, .theme-dark .sw-title, .theme-dark .sw-word { color: var(--color-text); }
.theme-dark .dh-arrow, .theme-dark .typing, .theme-dark .wr-arrow, .theme-dark .sw-arrow, .theme-dark .sw-source, .theme-dark .ai-disclaimer { color: var(--color-text-hint); }
.theme-dark .dh-scene-detail, .theme-dark .sr-label, .theme-dark .sw-example { color: var(--color-text-secondary); }
.theme-dark .ai-gen-tag { color: #A78BFA; background: rgba(139,92,246,0.15); }
""",

"components/ai-sentence-preview/index.wxss": """
/* ===== 夜间模式覆盖 ===== */
.theme-dark .asp-loading-title, .theme-dark .asp-sentence, .theme-dark .asp-para, .theme-dark .asp-text, .theme-dark .asp-title { color: var(--color-text); }
.theme-dark .asp-loading-hint, .theme-dark .asp-close, .theme-dark .asp-anno, .theme-dark .asp-golden-quote, .theme-dark .asp-stats, .theme-dark .asp-btn-close { color: var(--color-text-hint); }
.theme-dark .asp-golden-text { color: var(--color-text-secondary); }
.theme-dark .asp-header { border-bottom-color: var(--color-border); }
.theme-dark .asp-genre-tag, .theme-dark .asp-btn-share { background: var(--color-primary-light); }
.theme-dark .asp-close { background: var(--color-fill); }
.theme-dark .asp-close:active { background: var(--color-fill-hover); }
.theme-dark .asp-golden { background: var(--color-fill); }
.theme-dark .asp-stats { border-top-color: var(--color-border); }
.theme-dark .asp-actions { border-top-color: var(--color-border); }
.theme-dark .asp-btn-close { background: var(--color-fill); }
""",
}

def append_block(path, block):
    with open(BASE + path, "r", encoding="utf-8", newline="") as f:
        text = f.read()
    if "夜间模式覆盖" in text:
        print("SKIP (已有覆盖):", path)
        return
    nl = "\r\n" if "\r\n" in text else "\n"
    # 确保文件以换行结尾
    if not text.endswith("\n"):
        text += nl
    text += block.replace("\n", nl)
    with open(BASE + path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print("APPENDED:", path)

for p, b in BLOCKS.items():
    append_block(p, b)
