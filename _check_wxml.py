# WXML 标签配对检查（复用审计版）——用完删除
import glob
import re
from html.parser import HTMLParser

VOID = {'image', 'input', 'textarea', 'br', 'hr', 'import', 'include'}

class Checker(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
    def handle_starttag(self, tag, attrs):
        if tag not in VOID:
            self.stack.append((tag, self.getpos()))
    def handle_startendtag(self, tag, attrs):
        pass
    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack:
            self.errors.append('多余闭合 </%s> at %s' % (tag, self.getpos()))
            return
        if self.stack[-1][0] == tag:
            self.stack.pop()
        else:
            self.errors.append('闭合错位 </%s> at %s（栈顶 <%s> at %s）' % (
                tag, self.getpos(), self.stack[-1][0], self.stack[-1][1]))

bad = []
files = glob.glob('miniprogram/**/*.wxml', recursive=True)
for f in files:
    src = open(f, encoding='utf-8').read()
    src = re.sub(r'<!--.*?-->', '', src, flags=re.S)
    src = re.sub(r'\{\{.*?\}\}', 'X', src, flags=re.S)
    c = Checker()
    try:
        c.feed(src)
    except Exception as e:
        bad.append((f, '解析异常: ' + str(e)[:80]))
        continue
    if c.errors:
        bad.append((f, '; '.join(c.errors[:3])))
    elif c.stack:
        bad.append((f, '未闭合: ' + ', '.join('<%s> at %s' % (t, p) for t, p in c.stack[:3])))

if bad:
    for f, e in bad:
        print('FAIL', f, '|', e)
else:
    print('ALL_OK', len(files), 'files')
