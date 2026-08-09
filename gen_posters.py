# -*- coding: utf-8 -*-
"""调用云函数→立即下载（间隔短，URL 未过期）。每个场景只生成 2 张先看效果。"""
import json, subprocess, os, re, time, tempfile

ENV_ID = 'cloud1-d8gj73kil262dd09a'
FN = 'generateImage-ujRnxk'
OUT_DIR = 'poster_bg_generated'
os.makedirs(OUT_DIR, exist_ok=True)

PROMPTS = {
    'profile': 'modern minimalist poster background for a language learning app celebration, deep indigo to violet soft gradient, scattered tiny stars and sparkles in corners, a small open book illustration at bottom left, generous clean empty space in the center for text, flat design, elegant, no people, no text, no letters, no watermark',
    'daily': 'modern minimalist poster background for daily study achievement, warm orange to soft gold gradient, gentle morning sunlight rays, tiny sun and clouds in top corner, small plant sprout illustration at bottom right, generous clean empty space in the center for text, flat design, cozy, no people, no text, no letters, no watermark',
    'graduate': 'modern minimalist poster background for graduation celebration, warm golden gradient, laurel wreath and graduation cap small illustrations in corners, subtle confetti sparkles, generous clean empty space in the center for text, flat design, ceremonial elegant, no people, no text, no letters, no watermark',
    'ai-article': 'modern minimalist poster background for a tech-literature fusion, deep purple to dark blue gradient, glowing letter particles and an open book with light rays, subtle geometric lines, generous clean empty space in the center for text, flat design, futuristic elegant, no people, no text, no letters, no watermark',
}

# 每场景只生成 2 张（先看效果再批量）
SEEDS_PER_SCENE = 2

def call_and_download(scene, prompt, idx):
    payload = json.dumps({'prompt': prompt}, ensure_ascii=False)
    tmp = os.path.join(tempfile.gettempdir(), 'tcb_payload.json')
    with open(tmp, 'w', encoding='utf-8') as f:
        f.write(payload)

    cmd = f"tcb -e {ENV_ID} fn invoke {FN} -d @{tmp} --json"
    env = dict(os.environ)
    env['NO_PROXY'] = 'tencent.com,weixin.qq.com,qq.com,tcb-api.tencentcloudapi.com'
    for k in ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy']:
        env.pop(k, None)

    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, env=env, timeout=240)
    raw = r.stdout + r.stderr
    urls = re.findall(r'https?://[^"\\ ]+\.(?:png|jpg|jpeg|webp)', raw)
    if not urls:
        print(f'❌ {scene}_{idx}: 无URL')
        return
    url = urls[0]
    out = os.path.join(OUT_DIR, f'{scene}_{idx}.png')
    # 立即下载（不 sleep，URL 时效短）
    dr = subprocess.run(
        ['curl', '-s', '-x', 'http://127.0.0.1:17890', '-H', 'User-Agent: Mozilla/5.0', '--max-time', '60', '-o', out, url],
        capture_output=True, text=True, env=env, timeout=90
    )
    sz = os.path.getsize(out) if os.path.exists(out) else 0
    if sz > 5000:
        print(f'✅ {scene}_{idx}.png ({sz//1024}KB)')
    else:
        print(f'❌ {scene}_{idx}: 下载失败 {sz} bytes')

for scene, prompt in PROMPTS.items():
    for i in range(1, SEEDS_PER_SCENE + 1):
        call_and_download(scene, prompt, i)
        time.sleep(2)

print('=== 完成 ===')
