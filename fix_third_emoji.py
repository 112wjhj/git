# -*- coding: utf-8 -*-
"""第三批：替换功能性漏网 emoji（保留语义特殊/装饰性的）"""
import re, glob

# 替换映射：emoji → (图标, class)
THIRD_MAP = {
    '🔀': ('swap', 'btn-icon'),      # 换一批/重分
    '📈': ('trend', 'icon-repl'),    # 日均统计
    '📤': ('share', 'btn-icon'),     # 分享
    '🏷': ('tag', 'icon-repl'),      # 标记词
    '✍': ('write', 'icon-repl'),     # 造句
    '🎵': ('music', 'btn-icon'),     # 预载发音
    '♻': ('recycle', 'btn-icon'),    # 重置
    '👀': ('eye2', 'placeholder-icon'), # 占位提示
    '📱': ('phone', 'icon-repl'),    # 本地记录
    '📦': ('box', 'icon-repl'),      # 数据包
    '💰': ('money', 'icon-repl'),    # 金额
    '🔗': ('link', 'icon-repl'),     # 链接
    '🔖': ('bookmark', 'icon-repl'), # 书签
    '🎨': ('art', 'icon-repl'),      # 风格
}

# 保留不替换：❤♡（收藏状态，emoji 更自然）、🌙（夜间装饰）、📖 hero 大标题、📰📄（标题装饰可换可不换）

FILES = glob.glob('miniprogram/pages/*/*.wxml') + glob.glob('miniprogram/components/*/*.wxml')
total_replaced = 0
for fp in FILES:
    with open(fp, encoding='utf-8') as f:
        content = f.read()
    orig = content
    # 模式1：<text class="xxx">🏷️</text> 或 <text>🔀 文字</text> 或 <view>📤 文字</view>
    def repl(m):
        global total_replaced
        emoji = m.group(1)
        rest = m.group(2) or ''
        icon, cls = THIRD_MAP.get(emoji, (None, None))
        if not icon:
            return m.group(0)
        total_replaced += 1
        return f'<image class="{cls}" src="/images/icons/{icon}.png" mode="aspectFit" />{rest}'
    content = re.sub(r'([🔀📈📤🏷✍🎵♻👀📱📦💰🔗🔖🎨])([^\n<]*?)</(text|view)>', repl, content)
    if content != orig:
        with open(fp, 'w', encoding='utf-8', newline='') as f:
            f.write(content)
        print(f'✅ {fp}')
print(f'\n共替换 {total_replaced} 处')
