import re, collections

files = [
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

tok = re.compile(r'#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)')
counter = collections.Counter()
for f in files:
    src = open(f, encoding='utf-8').read()
    for m in tok.findall(src):
        counter[m.lower()] += 1

for t, c in counter.most_common():
    print(f"{c:4d}  {t}")
