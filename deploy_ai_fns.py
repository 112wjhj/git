# -*- coding: utf-8 -*-
"""批量部署 AI 云函数（timeout=60 生效）"""
import subprocess, os

FNS = ['aiContextArticle','aiDialogue','aiFixExample','aiGenerateArticle','aiGenerateWordDetail',
       'aiSentenceChallenge','aiStudyReport','aiTest','aiWordDetail','batchFixExamples',
       'etymologyGenerate','genExampleAudio']

ENV = 'cloud1-d8gj73kil262dd09a'

for fn in FNS:
    cwd = f'cloudfunctions/{fn}'
    if not os.path.isdir(cwd):
        print(f'❌ {fn}: 目录不存在')
        continue
    cmd = f"printf '\\n' | tcb -e {ENV} fn deploy {fn} --force --json"
    env = dict(os.environ)
    env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']:
        env.pop(k, None)
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, env=env, timeout=180, cwd=cwd)
        out = r.stdout + r.stderr
        if '部署成功' in out:
            print(f'✅ {fn}: 部署成功 (timeout=60)')
        elif '✔' in out:
            print(f'✅ {fn}: 部署成功 (timeout=60)')
        else:
            # 打印错误片段
            err = [l for l in out.split('\n') if 'Error' in l or 'error' in l or '✖' in l]
            print(f'❌ {fn}: {" | ".join(err[:2]) if err else out[-200:]}')
    except Exception as e:
        print(f'❌ {fn}: {str(e)[:100]}')

print('=== 批量部署完成 ===')
