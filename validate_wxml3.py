# -*- coding: utf-8 -*-
"""用 html.parser 做真实标签栈验证（容错、逐行报告）"""
import re, glob
from html.parser import HTMLParser

VOID = {'image'}  # image 可以自闭合也可不闭合，小程序里 image 必须自闭合

class WXMLValidator(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.stack = []  # (tag, line)
        self.errors = []
        self.line = 1
        self.in_comment = False

    def handle_starttag(self, tag, attrs):
        self.stack.append((tag, self.line))
    def handle_endtag(self, tag):
        if not self.stack:
            self.errors.append(f'行{self.line}: 多余 </{tag}>')
            return
        # 找最近的匹配
        found = -1
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                found = i
                break
        if found == -1:
            self.errors.append(f'行{self.line}: </{tag}> 无配对')
        else:
            for extra in self.stack[found+1:]:
                self.errors.append(f'行{extra[1]}: 未闭合 <{extra[0]}>（在第{self.line}行被 </{tag}> 中断）')
            del self.stack[found:]

for fp in glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml'):
    content = open(fp, encoding='utf-8').read()
    # 去掉注释
    content = re.sub(r'<!--.*?-->', '', content, flags=re.S)
    v = WXMLValidator()
    try:
        v.feed(content)
    except Exception as e:
        print(f'❌ {fp}: 解析异常 {e}')
        continue
    problems = list(v.errors)
    for tag, ln in v.stack:
        problems.append(f'行{ln}: 文件末尾仍开着 <{tag}>')
    if problems:
        print(f'\n❌ {fp}')
        for p in problems[:10]:
            print(f'   {p}')
    else:
        print(f'✅ {fp}')
