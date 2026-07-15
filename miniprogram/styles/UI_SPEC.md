# 七遍词 UI 优化方案 · 设计规范

## 一、设计原则

1. **绿色生命力** — 以 ColorUI 绿色系（#39b54a）为主色，传递"生长、坚持、学习"的品牌感
2. **卡片化布局** — 所有内容模块用卡片承载，视觉统一
3. **克制留白** — 间距规范统一，不拥挤不空旷
4. **反馈优先** — 每个可交互元素都有点击态，让用户感知操作结果

## 二、色彩体系

| 角色 | 色值 | 用途 |
|------|------|------|
| 主色 primary | #39b54a | 按钮、标签、打卡完成 |
| 辅助色 secondary | #f37b1d | 激励提示、连续打卡火焰 |
| 强调色 accent | #f5a623 | 里程碑、成就、特殊标记 |
| 危险色 danger | #e54d42 | 不认识按钮、错误提示 |
| 背景色 bg | #f5f5f7 | 页面背景 |
| 卡片色 card | #ffffff | 所有卡片容器 |

## 三、UI 组件规范

### 卡片
- 圆角：12rpx
- 阴影：0 4rpx 16rpx rgba(0,0,0,0.06)
- 内边距：20rpx
- 背景：白色 #fff

### 按钮
- 主色按钮：绿色渐变、圆角胶囊、带阴影
- 暖色按钮：橙色渐变（打卡激励）
- 金色按钮：金色渐变（成就/里程碑）
- 次要按钮：白色底+绿色边框
- 所有按钮有 active 缩放态

### 标签
- 胶囊形状，绿色/橙色/红色/金色四种
- 用于状态标识（学习中、已掌握等）

## 四、优化范围（分阶段）

### Phase 1: 全局主题
- [x] 创建 theme.wxss（色彩、圆角、阴影、间距、字体）
- [ ] 在 app.wxss 中 @import theme.wxss
- [ ] 统一全局 CSS 变量

### Phase 2: 打卡日历视觉升级
- 已打卡日期：绿色圆底 + 白色数字
- 连续打卡链：浅绿连接线
- 今日未打卡：橙色呼吸动画
- 漏打卡：浅红圆点
- 打卡统计数字大号展示

### Phase 3: 学习/复习页优化
- 单词卡片圆角+阴影升级
- 三色按钮（绿/黄/红）
- 进度条绿色渐变
- 激励文案暖橙色

### Phase 4: 首页重构
- 学习进度卡片
- 主色大按钮
- 每日一句激励
- 响应式适配

### Phase 5: 成长足迹页面整体优化
- 打卡卡片 + 日历（Phase 2 内容）
- 统计卡片统一卡片样式
- 词库列表卡片化

### Phase 6: 词库广场优化
- 两列网格
- 封面渐变色
- 学习中标签

### Phase 7: AI 短文页（新建）
- 短文展示区
- 语法/时态高亮
- 单词点击查词
- 收藏功能
- 标签切换

### Phase 8: 全局细节打磨
- 空状态统一
- 加载动画绿色
- 页面切换动画
- Toast/Modal 统一风格
- 自定义 TabBar 色彩更新

## 五、涉及文件清单

| 文件 | Phase |
|------|-------|
| miniprogram/styles/theme.wxss | 1 ✅ |
| miniprogram/app.wxss | 1 |
| miniprogram/pages/profile/profile.wxml | 2, 5 |
| miniprogram/pages/profile/profile.wxss | 2, 5 |
| miniprogram/pages/review/review.wxml | 3 |
| miniprogram/pages/review/review.wxss | 3 |
| miniprogram/pages/index/index.wxml | 4 |
| miniprogram/pages/index/index.wxss | 4 |
| miniprogram/pages/banks/banks.wxml | 6 |
| miniprogram/pages/banks/banks.wxss | 6 |
| miniprogram/pages/wordlist/wordlist.wxml | 5 |
| miniprogram/pages/wordlist/wordlist.wxss | 5 |
| miniprogram/custom-tab-bar/index.js | 8 |
| miniprogram/custom-tab-bar/index.wxss | 8 |
| (新建) miniprogram/pages/article/* | 7 |
