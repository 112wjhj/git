# -*- coding: utf-8 -*-
"""查询小程序订阅消息模板详情（字段名+类型）"""
import urllib.request, json

APPID = 'wxdc49f8391d23d436'
SECRET = '8ad749723c6f970f46e0f98718230802'

def get(url):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode('utf-8'))

# 1. access_token
tok = get(f'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid={APPID}&secret={SECRET}')
if 'access_token' not in tok:
    print('token失败:', tok)
    exit()
AT = tok['access_token']
print('access_token OK\n')

# 2. 查询已添加的订阅消息模板列表
r = get(f'https://api.weixin.qq.com/wxaapi/newtmpl/gettemplate?access_token={AT}')
if r.get('errcode') != 0:
    print('查询失败:', r)
    exit()

targets = {
    'A40H1OdGosi0K8iPE3n69ZTiONSjLbixgEAJ1nkGPtw': '新模板（搭子提醒）',
    'gA6YeX3bPLPI1l1cDShtGXYHrTlnInglkuqDz5VIvDw': '旧模板（打卡提醒）',
}

for t in r.get('data', []):
    pid = t.get('priTmplId', '')
    tag = targets.get(pid, '')
    print(f'===== {pid} {tag} =====')
    print('标题:', t.get('title'))
    print('内容(含字段名):', t.get('content'))
    print('示例:', t.get('example'))
    print()
