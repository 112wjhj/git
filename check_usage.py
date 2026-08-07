# -*- coding: utf-8 -*-
"""单日查询微信小程序访问数据"""
import urllib.request, json, datetime

APPID = 'wxdc49f8391d23d436'
SECRET = '8ad749723c6f970f46e0f98718230802'

def get(url):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode('utf-8'))

def post(url, body):
    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode('utf-8'))

tok = get(f'https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid={APPID}&secret={SECRET}')
if 'access_token' not in tok:
    print('token失败:', tok)
    exit()
AT = tok['access_token']

today = datetime.date.today()
# 微信接口只允许查最近7天，且 begin/end 差不超过1天
for i in range(1, 8):
    day = today - datetime.timedelta(days=i)
    ds = day.strftime('%Y%m%d')
    r = post(f'https://api.weixin.qq.com/datacube/getweanalysisappiddailyvisittrend?access_token={AT}',
             {'begin_date': ds, 'end_date': ds})
    if 'list' in r and r['list']:
        d = r['list'][0]
        uv = d.get('session_cnt', 0)
        pv = d.get('visit_pv', 0)
        print(f"{d['ref_date']}: 访问用户数 {uv} | 打开次数 {pv} | 人均打开 {pv/uv if uv else 0:.1f}")
    elif 'errmsg' in r:
        print(f'{ds}: 失败 {r.get("errmsg")}')
        break
    else:
        print(f'{ds}: 无数据')
