# -*- coding: utf-8 -*-
"""批量查询云端云函数的真实 Timeout"""
import subprocess, os, re, json

FNS = ['genExampleAudio','aiTest','sendTeamReminder','teamService','etymologyGenerate','payCallback',
       'aiStudyReport','queryWord','batchFixExamples','aiFixExample','generateImage-ujRnxk',
       'archiveUserArticle','archiveLearningSession','uploadBackupString','generateImage-KswG1L',
       'generateImage-mqem4m','upsertReviewSubscriber','sendReviewReminder','aiDialogue',
       'aiSentenceChallenge','aiContextArticle','aiGenerateArticle','aiGenerateWordDetail','aiWordDetail']

ENV = 'cloud1-d8gj73kil262dd09a'
results = {}
for fn in FNS:
    cmd = f"tcb -e {ENV} fn detail {fn} --json"
    env = dict(os.environ)
    env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']:
        env.pop(k, None)
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, env=env, timeout=60)
        out = r.stdout + r.stderr
        m = re.search(r'"Timeout":\s*(\d+)', out)
        mem = re.search(r'"MemorySize":\s*(\d+)', out)
        results[fn] = (int(m.group(1)) if m else '?', int(mem.group(1)) if mem else '?')
    except Exception as e:
        results[fn] = ('ERR', str(e)[:30])

print(f"{'函数名':<28} {'云端Timeout':>10} {'内存':>6}")
print('-' * 50)
for fn, (t, m) in results.items():
    flag = ' ⚠️<60' if isinstance(t, int) and t < 60 else ''
    print(f"{fn:<28} {str(t):>10}s {str(m):>6}MB{flag}")
