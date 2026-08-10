# -*- coding: utf-8 -*-
"""在项目根目录批量部署 AI 云函数（cloudbaserc.json 的 timeout=60 才会生效）"""
import subprocess, os

# 需要在根目录部署的 AI 函数
AI_FNS = ['aiContextArticle','aiDialogue','aiFixExample','batchFixExamples','aiGenerateArticle',
          'aiGenerateWordDetail','aiSentenceChallenge','aiWordDetail','aiStudyReport','aiTest',
          'genExampleAudio','etymologyGenerate']

ENV = 'cloud1-d8gj73kil262dd09a'
ROOT = r'D:\七遍词'

for fn in AI_FNS:
    cmd = f"printf '\\n' | tcb -e {ENV} fn deploy {fn} --force --json"
    env = dict(os.environ)
    env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']:
        env.pop(k, None)
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, env=env, timeout=180, cwd=ROOT)
        out = r.stdout + r.stderr
        if '部署成功' in out or '✔' in out:
            print(f'✅ {fn}: 部署成功')
        else:
            err = [l for l in out.split('\n') if 'Error' in l or 'error' in l or '✖' in l]
            print(f'❌ {fn}: {" | ".join(err[:2]) if err else out[-150:]}')
    except Exception as e:
        print(f'❌ {fn}: {str(e)[:80]}')

print('=== 根目录批量部署完成 ===')
