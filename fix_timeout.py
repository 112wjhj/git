# -*- coding: utf-8 -*-
"""为所有 AI 相关云函数 package.json 添加 timeout: 60 配置（最大运行时间 60 秒）"""
import json, glob, os

AI_FNS = ['aiContextArticle','aiDialogue','aiFixExample','aiGenerateArticle','aiGenerateWordDetail',
          'aiSentenceChallenge','aiStudyReport','aiTest','aiWordDetail','batchFixExamples',
          'etymologyGenerate','genExampleAudio']

for fn in AI_FNS:
    pkg_path = f'cloudfunctions/{fn}/package.json'
    if not os.path.exists(pkg_path):
        print(f'⚠️ {fn}: 无 package.json')
        continue
    raw = open(pkg_path, 'rb').read()
    if raw.startswith(b'\xef\xbb\xbf'):
        raw = raw[3:]  # 去 BOM
    try:
        d = json.loads(raw.decode('utf-8'))
    except Exception as e:
        print(f'⚠️ {fn}: JSON 解析失败 {e}')
        continue
    # 确保 config.timeout = 60
    if 'config' not in d or not isinstance(d.get('config'), dict):
        d['config'] = {}
    old = d['config'].get('timeout', '未配置')
    d['config']['timeout'] = 60
    new_raw = json.dumps(d, ensure_ascii=False, indent=2)
    open(pkg_path, 'w', encoding='utf-8', newline='\n').write(new_raw)
    print(f'✅ {fn}: timeout {old} → 60')

# generateImage 系列没有本地 package.json，创建
for fn in ['generateImage-ujRnxk', 'generateImage-KswG1L', 'generateImage-mqem4m']:
    pkg_path = f'cloudfunctions/{fn}/package.json'
    if os.path.exists(pkg_path):
        continue
    os.makedirs(f'cloudfunctions/{fn}', exist_ok=True)
    d = {
        "name": fn,
        "version": "1.0.0",
        "main": "index.js",
        "config": {"timeout": 60}
    }
    open(pkg_path, 'w', encoding='utf-8', newline='\n').write(json.dumps(d, ensure_ascii=False, indent=2))
    print(f'✅ {fn}: 创建 package.json (timeout=60)')

print('=== 完成 ===')
