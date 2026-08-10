# 提取各页面 wxss 的 "类名 + font-size" 清单（平板适配备料）——用完删除
import re

files = [
    'miniprogram/pages/quickbrush/quickbrush.wxss',
    'miniprogram/pages/quicktest/quicktest.wxss',
    'miniprogram/pages/wordlist/wordlist.wxss',
    'miniprogram/pages/settings/settings.wxss',
    'miniprogram/pages/practice/practice.wxss',
    'miniprogram/pages/practice-article/practice-article.wxss',
    'miniprogram/pages/practice-cloze/practice-cloze.wxss',
    'miniprogram/pages/practice-sentence/practice-sentence.wxss',
    'miniprogram/pages/practice-dialogue/practice-dialogue.wxss',
    'miniprogram/subpkg_bank1/pages/exam/exam.wxss',
]
for f in files:
    src = open(f, encoding='utf-8').read()
    src = re.sub(r'/\*.*?\*/', '', src, flags=re.S)
    entries = []
    for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', src):
        sel, body = m.group(1).strip(), m.group(2)
        fs = re.search(r'font-size:\s*([\d.]+)rpx', body)
        if fs:
            cls = sel.split('\n')[-1].strip()
            entries.append('%s=%srpx' % (cls, fs.group(1)))
    print('###', f.split('/')[-2])
    print('  ' + ' | '.join(entries[:40]))
