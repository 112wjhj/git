#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
语法配图合成器：上半清晰文字，下半手绘场景。
用法：
    python gen_grammar_image.py <scene.png> <out.png> "标题" "结构" "解释" [example]
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

FINAL_W, FINAL_H = 1024, 1536
TEXT_H = int(FINAL_H * 0.38)   # 上半 38% 文字区
SCENE_H = FINAL_H - TEXT_H      # 下半 62% 场景区
BG = (245, 240, 230)            # 暖米色纸张
DARK = (50, 45, 40)
ACCENT = (200, 95, 60)          # 砖红强调
BLUE = (60, 110, 160)           # 公式蓝


def find_font(preferred_size):
    """找可用中文字体，返回 (font_path, size)"""
    candidates = [
        ("C:/Windows/Fonts/msyh.ttc", preferred_size),
        ("C:/Windows/Fonts/msyhbd.ttc", preferred_size),
        ("C:/Windows/Fonts/simhei.ttf", preferred_size),
        ("C:/Windows/Fonts/simsun.ttc", preferred_size),
    ]
    for path, size in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def draw_paper_texture(draw, w, h):
    """简单纸张噪点纹理"""
    import random
    random.seed(42)
    for _ in range(8000):
        x = random.randint(0, w - 1)
        y = random.randint(0, h - 1)
        alpha = random.randint(8, 25)
        color = (235, 230, 220, alpha)
        draw.point((x, y), fill=color[:3])


def draw_hand_line(draw, x1, y1, x2, y2, color, width=3):
    """手绘感波浪线"""
    import random
    random.seed(int(x1 + y1 + x2 + y2) % 9999)
    seg = 20
    dx = x2 - x1
    dy = y2 - y1
    length = (dx * dx + dy * dy) ** 0.5
    steps = max(int(length / seg), 2)
    pts = []
    for i in range(steps + 1):
        t = i / steps
        px = x1 + dx * t + random.randint(-2, 2)
        py = y1 + dy * t + random.randint(-2, 2)
        pts.append((px, py))
    for i in range(len(pts) - 1):
        draw.line([pts[i], pts[i + 1]], fill=color, width=width)


def composite(scene_path, out_path, title, structure, desc, example=""):
    canvas = Image.new("RGB", (FINAL_W, FINAL_H), BG)
    draw = ImageDraw.Draw(canvas)
    draw_paper_texture(draw, FINAL_W, TEXT_H)

    # 字体
    font_title = find_font(72)
    font_struct = find_font(42)
    font_desc = find_font(32)
    font_ex = find_font(28)

    # 标题
    y = 60
    draw.text((FINAL_W // 2, y), title, font=font_title, fill=DARK, anchor="mt")
    # 标题下划线
    bbox = draw.textbbox((0, 0), title, font=font_title)
    tw = bbox[2] - bbox[0]
    draw_hand_line(draw, (FINAL_W - tw) // 2 - 10, y + bbox[3] - bbox[1] + 12,
                   (FINAL_W + tw) // 2 + 10, y + bbox[3] - bbox[1] + 12, ACCENT, 4)

    # 结构公式
    y += 120
    draw.text((FINAL_W // 2, y), structure, font=font_struct, fill=BLUE, anchor="mt")

    # 说明
    y += 90
    # 自动换行
    max_w = FINAL_W - 120
    words = desc
    lines = []
    line = ""
    for ch in words:
        test = line + ch
        if draw.textlength(test, font=font_desc) > max_w and line:
            lines.append(line)
            line = ch
        else:
            line = test
    if line:
        lines.append(line)
    for line in lines:
        draw.text((FINAL_W // 2, y), line, font=font_desc, fill=DARK, anchor="mt")
        y += 48

    # 例句
    if example:
        y += 20
        draw.text((FINAL_W // 2, y), f"例：{example}", font=font_ex, fill=(100, 95, 85), anchor="mt")

    # 场景图
    scene = Image.open(scene_path).convert("RGB")
    # 裁剪/缩放为 FINAL_W x SCENE_H，保持中心
    target_ratio = FINAL_W / SCENE_H
    src_ratio = scene.width / scene.height
    if src_ratio > target_ratio:
        # 太宽，按高度缩放再裁宽
        new_h = SCENE_H
        new_w = int(scene.width * SCENE_H / scene.height)
        scene = scene.resize((new_w, new_h), Image.LANCZOS)
        left = (new_w - FINAL_W) // 2
        scene = scene.crop((left, 0, left + FINAL_W, SCENE_H))
    else:
        # 太高，按宽度缩放再裁高
        new_w = FINAL_W
        new_h = int(scene.height * FINAL_W / scene.width)
        scene = scene.resize((new_w, new_h), Image.LANCZOS)
        top = (new_h - SCENE_H) // 2
        scene = scene.crop((0, top, FINAL_W, top + SCENE_H))

    # 文字区与场景区之间手绘分隔线
    draw_hand_line(draw, 40, TEXT_H, FINAL_W - 40, TEXT_H, (180, 170, 155), 3)

    canvas.paste(scene, (0, TEXT_H))

    # 小装饰
    draw_hand_line(draw, 60, 30, 90, 50, (220, 180, 80), 3)   # 小星星线
    draw_hand_line(draw, FINAL_W - 90, TEXT_H - 60, FINAL_W - 60, TEXT_H - 40, (120, 160, 120), 3)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    canvas.save(out_path, "PNG", quality=95)
    print(f"saved {out_path}")


if __name__ == "__main__":
    if len(sys.argv) < 5:
        print("Usage: gen_grammar_image.py <scene.png> <out.png> title structure desc [example]")
        sys.exit(1)
    _, scene, out, title, structure, desc = sys.argv[:6]
    example = sys.argv[6] if len(sys.argv) > 6 else ""
    composite(scene, out, title, structure, desc, example)
