# -*- coding: utf-8 -*-
"""验证：标签配对 + emoji 残留统计 + image 引用检查"""
import os, re, sys

ROOT = r'D:\七遍词'
sys.stdout.reconfigure(encoding='utf-8')

FILES = [
    'miniprogram/pages/index/index.wxml',
    'miniprogram/pages/settings/settings.wxml',
    'miniprogram/pages/profile/profile.wxml',
    'miniprogram/pages/ai-reader/ai-reader.wxml',
    'miniprogram/pages/review/review.wxml',
    'miniprogram/pages/review-list/review-list.wxml',
    'miniprogram/pages/review-reminder/review-reminder.wxml',
    'miniprogram/pages/wordlist/wordlist.wxml',
    'miniprogram/pages/wordPicker/wordPicker.wxml',
    'miniprogram/pages/quicktest/quicktest.wxml',
    'miniprogram/pages/report/report.wxml',
    'miniprogram/pages/practice/practice.wxml',
    'miniprogram/pages/practice-article/practice-article.wxml',
    'miniprogram/pages/practice-cloze/practice-cloze.wxml',
    'miniprogram/pages/practice-sentence/practice-sentence.wxml',
    'miniprogram/pages/practice-dialogue/practice-dialogue.wxml',
    'miniprogram/pages/banks/banks.wxml',
]

# 映射表 emoji（应清零，除动态表达式外）
MAP_EMOJI = ['📝','📖','🔒','🎯','⚡','🔊','💬','👥','🔍','📊','💾','🔔','🛠','🔧','📐','📌','🗑','💡','👁','🚀','🖼','📋','⚙','✏','🧠','💎','🖌','🔥']
# 保留状态符号
KEEP = ['★','✓','✕','✗','✅','🎉','✨','🌱','🔥']

def check_tags(path):
    """简单标签配对：view/text/image/block/scroll-view/swiper-item 等自闭合/配对"""
    content = open(path, encoding='utf-8').read()
    # 去掉注释
    content2 = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    # 去掉 wxs 块
    content2 = re.sub(r'<wxs.*?</wxs>', '', content2, flags=re.S)
    # 自闭合标签
    content2 = re.sub(r'<[a-zA-Z-]+[^>]*/>', '', content2)
    # 单标签（input/textarea/image? image 有自闭合也有配对……统一处理：image 全是自闭合）
    stack = []
    errors = []
    for m in re.finditer(r'<(/?)([a-zA-Z-]+)([^>]*)>', content2):
        close, tag, attrs = m.group(1), m.group(2), m.group(3)
        if tag in ('input','image','textarea','switch','picker','wxs','import','include','block','icon','progress','slider','checkbox','radio','canvas','map','video','audio','button'):  # 不强制配对
            if not close and not attrs.rstrip().endswith('/'):
                # 这些标签允许不闭合（微信宽容），跳过
                pass
            continue
        if close:
            if not stack or stack[-1] != tag:
                errors.append('MISMATCH </%s> stack=%s' % (tag, stack[-3:]))
            else:
                stack.pop()
        else:
            stack.append(tag)
    if stack:
        errors.append('UNCLOSED: %s' % stack[-5:])
    return errors

print('===== 1. 标签配对检查 =====')
all_ok = True
for f in FILES:
    path = os.path.join(ROOT, f)
    errs = check_tags(path)
    status = 'OK' if not errs else 'FAIL: ' + '; '.join(errs)
    if errs: all_ok = False
    print('  %s -> %s' % (f, status))

print('\n===== 2. emoji 残留统计（映射表应清零）=====')
total_img = 0
for f in FILES:
    path = os.path.join(ROOT, f)
    content = open(path, encoding='utf-8').read()
    imgs = re.findall(r'<image[^>]*src="/images/icons/[^"]+"', content)
    total_img += len(imgs)
    hits = []
    for e in MAP_EMOJI:
        c = content.count(e)
        if c > 0:
            hits.append('%s×%d' % (e, c))
    print('  %s | images=%d | 残留: %s' % (f, len(imgs), hits if hits else '无'))

print('\n===== 3. 保留状态符号确认 =====')
for f in FILES:
    path = os.path.join(ROOT, f)
    content = open(path, encoding='utf-8').read()
    keeps = []
    for e in KEEP:
        c = content.count(e)
        if c > 0:
            keeps.append('%s×%d' % (e, c))
    print('  %s | %s' % (f, ' '.join(keeps) if keeps else '无'))

print('\n===== 4. 动态/数据 emoji 定位（保留但需人工确认合理）=====')
dyn_re = re.compile(r'\{\{[^}]*[\u2600-\u27BF\U0001F000-\U0001FAFF][^}]*\}\}')
for f in FILES:
    path = os.path.join(ROOT, f)
    for i, ln in enumerate(open(path, encoding='utf-8').read().split('\n'), 1):
        if dyn_re.search(ln):
            print('  %s L%d: %s' % (f, i, ln.strip()[:110]))

print('\n===== 5. 引用图标文件存在性 =====')
icons_dir = os.path.join(ROOT, 'miniprogram', 'images', 'icons')
icons = set(os.listdir(icons_dir))
missing = set()
for f in FILES:
    path = os.path.join(ROOT, f)
    for m in re.finditer(r'src="/images/icons/([^"]+)"', open(path, encoding='utf-8').read()):
        if m.group(1) not in icons:
            missing.add(m.group(1))
print('  缺失图标文件: %s' % (missing if missing else '无 ✅'))

print('\n总计 image 替换数: %d' % total_img)
print('标签检查: %s' % ('全部通过 ✅' if all_ok else '有错误 ❌'))
