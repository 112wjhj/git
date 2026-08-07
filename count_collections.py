# -*- coding: utf-8 -*-
"""统计集合文档数：用 tcb.cmd 完整路径调用"""
import subprocess, json, re, os

ENV = 'cloud1-d8gj73kil262dd09a'
TCB = r'C:\Users\wjh\AppData\Roaming\npm\tcb.cmd'
env = dict(os.environ)
env.pop('HTTP_PROXY', None); env.pop('HTTPS_PROXY', None)
env.pop('http_proxy', None); env.pop('https_proxy', None)
env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'

cols = ['word_banks', 'wordDetails', 'user_sessions', 'orders', 'word_audio_cache',
        'word_progress', 'feedbacks', 'membership', 'review_subscribers', 'user_study',
        'study_sessions', 'user_articles', 'words', 'context_article_cache', 'ai_article_tasks']

results = {}
for col in cols:
    cmd_json = json.dumps([{"TableName": col, "CommandType": "COMMAND",
                            "Command": json.dumps({"count": col})}])
    r = subprocess.run([TCB, '-e', ENV, 'db', 'nosql', 'execute', '--json',
                        '--command', cmd_json], capture_output=True, text=True, timeout=60, env=env)
    out = r.stdout
    m = re.search(r'"\$numberInt":\s*"(\d+)"', out)
    cnt = int(m.group(1)) if m else -1
    results[col] = cnt
    print(f'{col}: {cnt}')

print('\n总计:', sum(v for v in results.values() if v > 0))
