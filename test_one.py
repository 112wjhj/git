# -*- coding: utf-8 -*-
"""看长 prompt 的完整错误返回"""
import json, subprocess, os, re

ENV_ID = 'cloud1-d8gj73kil262dd09a'
FN = 'generateImage-ujRnxk'

prompt = 'modern minimalist poster background for a language learning app celebration, deep indigo to violet soft gradient, scattered tiny stars in corners, clean empty space in the center, flat design, elegant, no people, no text'
data = json.dumps({'prompt': prompt}, ensure_ascii=False)
cmd = f"tcb -e {ENV_ID} fn invoke {FN} -d '{data}' --json"
env = dict(os.environ)
env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'
for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']:
    env.pop(k, None)

r = subprocess.run(cmd, shell=True, capture_output=True, text=True, env=env, timeout=240)
raw = r.stdout + r.stderr
m = re.search(r'RetMsg: (.+)', raw)
if m:
    seg = m.group(1).strip()
    print('RetMsg 全文（剥转义）:')
    print(seg.replace('\\\\"', '"').replace('\\"', '"')[:1500])
else:
    print(raw[-800:])
