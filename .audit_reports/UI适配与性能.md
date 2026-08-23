# UI适配与性能审计报告

> 审计方式：只读代码审计（read/grep/glob），未运行小程序、未修改任何文件。
> 审计范围：miniprogram/ 全量（app.wxss、styles/theme.wxss、app.js、app.json、custom-tab-bar/、pages/*、components/*、subpkg_bank1-4/、subpkg_ai/）。
> 行号以当前仓库文件为准，均为真实代码行。

---

## 一、按严重度排序的问题清单

### 【严重】

**S1. paywall 夜间模式引用未定义 CSS 变量 `--color-text-primary`，暗色下付费弹窗文字对比度不足**
- 文件与函数：`miniprogram/components/paywall/index.wxss` 第 379 行、第 527 行
- 问题描述：全项目 `styles/theme.wxss` 只定义了 `--color-text` / `--color-text-secondary` / `--color-text-hint` / `--color-text-placeholder`，从未定义 `--color-text-primary`（已 grep 验证 0 处定义）。第 379 行 `.theme-dark .sb-text { color: var(--color-text-primary); }` 与第 527 行 `.theme-dark .benefit-title { color: var(--color-text-primary); }` 引用未定义变量 → 该声明被丢弃 → 回落到基础规则里的硬编码 `#374151` / `#1F2937`（见第 371 行、第 511 行）。暗色模式下「简单模式功能亮点」与「权益卡片标题」保持深灰文字显示在深色卡片上，对比度不足、几乎不可读。
- 复现步骤：设置页开启夜间模式 → 任意付费墙（paywall，`simple` 模式或完整模式）→ 观察 `sb-text`（简单模式亮点）与 `benefit-title`（权益标题）颜色。
- 修复方案：将两处 `var(--color-text-primary)` 改为 `var(--color-text)`。

**S2. coach-fab 夜间模式白色圆形死角（29 个页面挂载，含协议页）**
- 文件与函数：`miniprogram/components/coach-fab/coach-fab.wxss` 第 8 行 `.fab { background: #fff; }`；`coach-fab.js` 无 `themeClass` 数据字段，wxml 根节点（`coach-fab.wxml` 第 1 行）未绑定主题类
- 问题描述：FAB 背景硬编码纯白 `#fff`，组件内无 `.theme-dark` 覆盖、也未像其他组件那样 `_syncTheme()` 挂 `themeClass`。夜间模式下所有页面出现一颗纯白圆形按钮（亮斑死角）。组件挂载于 29 个 wxml（grep 确认），其中包含法律文本页 `pages/agreement/agreement.wxml` 第 23 行。
- 复现步骤：开启夜间模式 → 任意页面右下角 FAB 为白色圆。
- 修复方案：背景改 `var(--color-card)`（CSS 变量沿 DOM 继承，组件内可直接生效）；同时在协议页等纯文本页面评估移除 FAB。

### 【一般】

**G1. coach-fab 拖动边界 rpx/px 不一致，平板/Plus 机型按钮可被拖出屏幕**
- 文件与函数：`miniprogram/components/coach-fab/coach-fab.js` 第 6 行 `btnPx: 56`（固定 px）、第 48-51 行拖动钳制 `maxX = _w - btnPx`；`coach-fab.wxss` 第 5 行 `width: 112rpx`
- 问题描述：按钮尺寸用 rpx（手机 375px 时 112rpx=56px 恰好等于 btnPx；平板 768px 时 112rpx≈114.7px），而 JS 边界按固定 56px 计算。平板下 `maxX = 屏宽 - 56`，实际按钮宽 ~115px，可被拖出右边界约 59px；iPhone Plus（414px）也有 ~6px 偏差。另外 `onTouchMove`（第 41-53 行）每帧 `setData({x,y})`，拖动时高频渲染无节流。
- 复现步骤：平板（≥768px）或 414px 宽机型 → 拖动 FAB 到右/下边缘 → 按钮部分或全部移出屏幕。
- 修复方案：按 `windowWidth/750` 将 112rpx 换算成 px 后再做边界钳制；拖动 setData 增加 rAF/节流。

**G2. coach-fab 位置恢复无跨屏钳制、无 resize 处理，跨页面位置冲突**
- 文件与函数：`miniprogram/components/coach-fab/coach-fab.js` 第 17-32 行 `_restore()`（仅 `attached` 时调用一次），第 23 行直接读取 `qb_coach_fab_pos` 不做边界钳制
- 问题描述：① `app.json` 第 69 行 `resizable: true` + 第 97 行 `pageOrientation: auto`，旋转/分屏/换设备后窗口尺寸变化，但 `_restore` 只在组件挂载时执行，存储的旧坐标可能超出新窗口（部分/全部在屏幕外）；② 位置键全局共享（29 个页面同一 key），在 study 页把 FAB 拖到右下角后，进入 `practice-sentence` / `practice-cloze` / `review-reminder` 等带 `position:fixed; bottom:0` 操作栏的页面（`practice-sentence.wxss` 第 74 行 `.sc-actions` z-index:100 等），FAB（z-index:999）会盖住底部操作按钮。
- 复现步骤：study 页把 FAB 拖到右下 → 进 practice-sentence → FAB 压在「检查/下一句」按钮上；iPad 旋转后 FAB 跑出屏幕。
- 修复方案：`_restore` 时对 x/y 按当前 `_w/_h/_safeB` 重新钳制；监听 `wx.onWindowResize` 重新钳制；或按页面记录位置、在带固定底栏的页面提升操作栏 z-index。

**G3. wordlist 速刷标记词入口被重复调度两次**
- 文件与函数：`miniprogram/pages/wordlist/wordlist.js` 第 166-171 行 `_initUnlearned()` 内 `_autoQuickMarked` 分支
- 问题描述：同一分支里写了两个完全相同的 `setTimeout(function () { self3._startQuickMarked() }, 120)`（第 169、170 行）。从首页「速刷→速刷标记词」进入词表页时 `_startQuickMarked()` 会执行两次：TTS 对同一单词播放两遍（约 120ms 间隔叠加）、setData 重复；且第二次执行时 `_quickLimit` 已被第一次置 0，若入口带 limit 参数行为不一致。
- 复现步骤：首页状态 3「速刷本份」或 hero 卡片速刷入口 → 选择「速刷标记词」→ 词表页自动进入速刷 → 首词发音重叠。
- 修复方案：删除重复的一行（保留一个 setTimeout）。

**G4. part-picker 平板弹窗未限宽（index.wxss 中 .ap-* 平板规则已失效）**
- 文件与函数：`miniprogram/pages/index/index.wxss` 第 1380-1385 行 `@media (min-width:768px)` 内仍写 `.ap-overlay/.ap-sheet`（旧类名）；组件实际类名是 `.pp-overlay/.pp-sheet`（`components/part-picker/index.wxss` 第 1、11 行）
- 问题描述：平板覆盖规则全部是死代码（类名不匹配），`.pp-sheet` 的 `max-width: 640rpx`（组件第 15 行）在 768px 平板上 ≈ 655px，接近全宽、未按其他弹窗的 500px 规范限宽居中；`app.wxss` 第 91-101 行弹窗限宽清单也不含 `.pp-sheet` / `.wdp-card` / `.gd-popup-card`。同类未做平板限宽的还有 `components/word-detail-popup/index.wxss` 第 2 行 `.wdp-card { max-width: 600rpx }`（平板≈614px）、`components/grammar-diagram`、`components/ai-article-entry`。
- 复现步骤：平板（≥768px）→ 首页「调整份数」→ 弹窗接近全宽，与 debug/complete 等弹窗（500px）风格不一致。
- 修复方案：删除 index.wxss 死规则；在 part-picker、word-detail-popup 组件内增加 `@media(min-width:768px)` 限宽（如 `max-width:500px`）。

**G5. 首页弹窗 z-index 低于或等于自定义 TabBar（9999）**
- 文件与函数：`miniprogram/pages/index/index.wxss` 第 641 行 `.guide-overlay { z-index: 9998 }`、第 971 行 `.complete-mask { z-index: 9999 }`、第 1389 行 `.bank-switch-mask { z-index: 9999 }`；`custom-tab-bar/index.wxss` 第 14 行 `.tab-bar { z-index: 9999 }`
- 问题描述：TabBar 页（首页）上的弹窗遮罩 z-index 应高于 TabBar。guide-overlay 9998 < 9999 → 功能引导弹窗打开时 TabBar 仍完整显示在遮罩之上（Tab 项可点、引导卡片底部若延伸到 TabBar 区域会被盖住）；complete-mask / bank-switch-mask 与 TabBar 同层（9999），谁上谁下取决于渲染顺序，不稳定。同类 TabBar 页 ai-reader 的弹窗（gift-mask 1002、word-popup-mask 1001）同样低于 TabBar，但这些为小浮层影响有限。
- 复现步骤：首页首次进入弹「七遍学习法」引导 → 底部 TabBar 浮在遮罩之上。
- 修复方案：TabBar 页面上所有全屏弹窗 z-index 统一提升到 ≥10000（参考 debug-mask 10000、paywall 10001）。

**G6. ai-reader 截图分享/群解锁弹窗无暗色适配（白色卡片死角）**
- 文件与函数：`miniprogram/pages/ai-reader/ai-reader.wxss` 第 2435-2447 行 `.fs-share-card { background: #FFFFFF; ... }`、第 2520-2529 行 `.qd-share-wrap { background: #FFF; ... }`，及内部 `.fs-share`/`.fs-preview-btn`/`.qd-share-*` 硬编码 `#334155`/`#64748B` 等
- 问题描述：全文搜索 `ai-reader.wxss` 无 `.theme-dark .fs-share-*` 或 `.theme-dark .qd-share-*` 覆盖。暗色模式下，长按漫威阅读器截图后的分享预览卡、以及蜘蛛侠分享解锁弹窗，弹出纯白大卡片，与暗色界面割裂（亮点死角）。
- 复现步骤：暗色模式 → 漫威英雄短文 → 长按截图 → 预览弹层为白卡；免费额度用完后弹「分享解锁」为白卡。
- 修复方案：给 `.fs-share-card`、`.qd-share-wrap` 及其内部文字补充 `.theme-dark` 覆盖（或改用 `var(--color-card)` / `var(--color-text)`）。

**G7. study/review 主操作按钮无防抖，快速连点会跳词**
- 文件与函数：`miniprogram/subpkg_bank1/pages/study/study.js` 第 900 行 `onRemember()`（`_localIdx++` 后直接 setData 下一词）；`miniprogram/pages/review/review.js` 第 1093 行 `nextWord()`（`wordIndex+1` 后 setData）
- 问题描述：两个核心页面的「记得/不认识」「下一词」处理器均无忙碌标志或节流。快速连续点击（<300ms 两次 tap）会连续推进两次，直接跳过 1 个单词；TTS 也会连续触发。对比：quicktest `onSelect` 有 `showFeedback` 守卫（第 201 行）、paywall `onPay` 有 `paying` 守卫（第 261 行）、ai-article-entry `onTap` 有 `generating` 守卫——这些页面是达标的。
- 复现步骤：学习页/复习页对「记得」按钮快速双击 → 一次跳过 2 个词。
- 修复方案：加 250-300ms 节流或 `this._advancing` 忙碌标志（进入/离开时置位复位）。

**G8. quicktest `_feedbackTimer` 未在 onUnload 清理**
- 文件与函数：`miniprogram/pages/quicktest/quicktest.js` 第 215 行 `this._feedbackTimer = setTimeout(...)`；第 84-86 行 `onUnload` 只清了 `_timer`（倒计时）
- 问题描述：答题后 2.5 秒反馈窗内退出页面（返回键/跳转），定时器仍会触发 `nextQuestion()`，对已卸载页面执行 setData（控制台告警），并短暂持有页面闭包。`onSkipFeedback`（第 219-225 行）虽会清理，但仅限用户主动点击跳过。
- 复现步骤：自测答题 → 立即返回 → 2.5 秒后控制台出现 setData 告警。
- 修复方案：`onUnload` 中增加 `if (this._feedbackTimer) clearTimeout(this._feedbackTimer)`。

### 【轻微】

**M1. 平板适配缺失的页面/组件（rpx 尺寸 ≥768px 下翻倍放大）**
- 文件与函数：`pages/coach/coach.wxss`、`pages/coach-onboarding/coach-onboarding.wxss`、`pages/practice-special/practice-special.wxss`（均无 `@media(min-width:768px)`，内部全部 rpx）；组件 `grammar-diagram/index.wxss`（如第 12 行 `.gd-name{font-size:34rpx}` → 平板≈34.8px）、`word-detail-popup/index.wxss`、`ai-article-entry/index.wxss`、`coach-fab` 亦无平板媒体查询
- 问题描述：项目平板策略是「rpx→px 覆盖 + max-width 限宽」（app.wxss 第 40-106 行），但上述页面/组件未覆盖，字号/间距在 768px+ 设备按屏幕等比放大到约 2 倍（对照手机 375px 设计）。grammar-diagram 文字在 practice-special 详情弹层内显得过大。注：study 页注释（study.wxss 第 608 行「1.75x 用户反馈偏小费眼」）说明部分放大是刻意设计，但至少应做 max-width 限宽与居中。
- 复现步骤：平板打开 coach / coach-onboarding / practice-special 或任一 grammar-diagram → 文字与手机端视觉比例明显偏大。
- 修复方案：为以上页面/组件补 `@media(min-width:768px)` 的 px 覆盖或限宽。

**M2. resizable/旋转下一次性测量组件不刷新**
- 文件与函数：`miniprogram/app.json` 第 69 行 `resizable: true`、第 97 行 `pageOrientation: auto`；`components/study-chart/index.js` 第 83-104 行 `initCanvas()`（尺寸只在 attached 时取一次）；`custom-tab-bar/index.js` 第 86-114 行 `detectDevice()`（只在页面 show 时重算）；`coach-fab` 无 resize 处理
- 问题描述：旋转/分屏/窗口尺寸变化后：study-chart canvas 绘制缓冲区尺寸不变，CSS 拉伸导致模糊或比例失真；tabBar 高度若未在旋转时刷新（页面不触发 onShow 的场景），`tabBarPad` 与实际不符；coach-fab 位置可能越界（见 G2）。项目启用了 resizable，但没有 `wx.onWindowResize` 统一处理。
- 复现步骤：iPad 旋转 90° 后回到首页，观察折线图清晰度、底部留白与 FAB 位置。
- 修复方案：统一监听 `wx.onWindowResize`，对 study-chart 重测 canvas、tabBar 重算高度、coach-fab 重新钳制。

**M3. wordlist 已掌握模式整表渲染 + 整表 setData（长列表性能）**
- 文件与函数：`miniprogram/pages/wordlist/wordlist.js` 第 175-230 行 `_initMastered()`（第 196-217 行把全部已掌握词一次 `setData({ words })`）；`wordlist.wxml` 第 70 行 `wx:for="{{words}}"` 整表渲染
- 问题描述：3000+ 词词库通关后，已掌握模式一次性构建并渲染全部行（无虚拟列表），首屏卡顿明显。对比：exam 页词表有虚拟列表（`exam.js` 第 10-12 行 `WORDLIST_ITEM_H=52 / WORDLIST_WINDOW=12` + `wordListRender`），wordlist 未复用。另 `_enrichSyllables()`（第 444-456 行）开启音节模式时整数组 `setData({ words })`。
- 复现步骤：通关一个 3000+ 词词库 → 首页「词表」→ 已掌握模式 → 卡顿/白屏。
- 修复方案：已掌握模式按份/分页渲染或复用 exam 的虚拟列表方案；`_enrichSyllables` 改为路径式增量 setData。

**M4. wx:key 用法告警（对象数组用 `*this`）**
- 文件与函数：`miniprogram/components/paywall/index.wxml` 第 31 行 `<view wx:for="{{benefits}}" wx:key="*this">`（`benefits` 是对象数组，见 index.js 第 107-115 行）
- 问题描述：对象数组使用 `wx:key="*this"`，devtools 会告警且重排时无法稳定复用节点（对象不产生稳定 key）。对照：`simpleBenefits`（字符串数组，第 85 行 `*this` 合法）、`availableBanks`（第 127 行 `wx:key="id"` 正确）。其余页面 wx:key 均齐全（`wordPicker` 虚拟列表用 `vIndex`、`wordlist` 用 `idx` 字段，均有效）。
- 修复方案：`benefits` 改用稳定字段（如 `wx:key="title"`）。

**M5. review 页 onHide 未停 TTS**
- 文件与函数：`miniprogram/pages/review/review.js` 第 201 行 `onHide() { this._saveProgress() }`、第 202-207 行 onUnload 才 `ttsService.stop()`
- 问题描述：复习页通过 navigateTo 跳转其他页时（页面仍在栈中），onHide 不停止当前单词发音，音频可能在新页面上继续播完（单词音频较短，影响有限；app.onHide 有全局兜底）。
- 复现步骤：复习页点发音 → 立即点「返回/跳转」→ 新页面仍听到发音。
- 修复方案：onHide 中调用 `ttsService.stop()`（与 app.js 第 552-554 行一致）。

**M6. app.json `preloadRule` 为空，首次进入学习页需现场下载分包**
- 文件与函数：`miniprogram/app.json` 第 67 行 `"preloadRule": {}`
- 问题描述：`subpkg_bank1-4` 无预载规则。冷启动后第一次点「开始学习」需要实时下载对应词库分包（数百 KB 级），首屏出现加载等待；首页是分包入口的最常见场景。
- 修复方案：配置 `preloadRule`，如首页（`pages/index/index`）预载 `subpkg_bank1` 等（按 network 条件 all/wifi）。

**M7. 首页 `.page { overflow: hidden }` 潜在裁剪风险**
- 文件与函数：`miniprogram/pages/index/index.wxss` 第 8 行 `.page { overflow: hidden; }`
- 问题描述：首页根容器 `overflow:hidden` 当前未造成可见问题（页面滚动由外层 page 承担，固定定位子元素未被裁剪），但会裁掉卡片阴影溢出，且一旦未来在首页使用 `position: sticky` 或负边距元素会直接踩坑，属隐藏雷区。
- 修复方案：确认无副作用后删除该行。

**M8. coach-fab 出现在协议页（产品/合规视角）**
- 文件与函数：`miniprogram/pages/agreement/agreement.wxml` 第 23 行 `<coach-fab />`
- 问题描述：法律协议页挂载可拖动聊天入口，夜间模式又是白色圆（S2），与协议页严肃定位不符，且 FAB 拖到弹层上方时（z-index 999 < 遮罩 9998）会被协议弹层遮住一半（拖拽中视觉异常）。
- 修复方案：协议页移除 coach-fab（或该页隐藏）。

---

## 二、核对通过项

1. **平板适配（≥768px）**
   - `app.wxss` 第 40-106 行：CSS 变量 rpx→px 覆盖 + `.page/.page-warm { max-width:700px; margin:0 auto }` + 通用弹窗/按钮/进度条 px 化，策略完整。
   - 页面级平板媒体查询覆盖广：index（1303 行起）、study（609 行，最细，含底部栏居中 `max-width:880px`）、exam（751）、profile（135）、settings（528）、review（1214）、wordlist（559）、report（490）、quicktest（462）、quickbrush（161）、quicktest、banks（369）、practice 系列、agreement（63）、wordPicker（78）、review-reminder（37）、review-list（349）、subpkg_ai/reader（113）。
   - 组件级：paywall（531）、study-chart（213）、team-sheet（380）、poster-sheet（154）、ai-sentence-preview（254）均有 @media。
   - 首页双按钮 hero 区 grid 并排（index.wxss 第 1117-1122 行）无左右滑动需求；无水平滑屏组件溢出。

2. **底部 TabBar 与内容**
   - 自定义 TabBar（`custom-tab-bar/index.js`）把总高度（栏高 rpx→px + 底部安全区）写入 `app.globalData.tabBarHeight`（第 96-106 行），3 个 tab 页（index/ai-reader/profile）+ banks + review-list 均用 `padding-bottom: {{tabBarPad}}px` 留白，且 onShow 时 `getTabBarPad()` 刷新。
   - `visible` 容错设计（默认 true、非 tab 页隐藏，第 54-78 行），避免路由时序导致 TabBar 消失。
   - 图标 base64 内嵌（icons-data.js）规避 iOS PNG 渲染问题。
   - 非 tab 页（study/exam/review/practice 系列）无 TabBar，其 fixed 底栏（practice-sentence `sc-actions`、practice-cloze `cloze-actions`、review-reminder `rr-actions`，均 z-index:100）不与 TabBar 冲突；paywall 卡片底部预留了 `+120rpx` TabBar 高度（index.wxss 第 26 行注释）。
   - coach-fab z-index 999 < TabBar 9999，不会盖住 TabBar。

3. **夜间模式**
   - `theme.wxss` 第 269-319 行 `.theme-dark` 覆盖全部 CSS 变量（含 `--color-*-dark/deep` 提亮语义色），第 322-329 行统一过渡。
   - 全部 22 个页面 wxss 均含 `.theme-dark` 段落（grep 核实）；组件除 S2 外均有暗色覆盖或走 `var(--color-*)`。
   - grammar-diagram 全组件用 CSS 变量 + 日间 fallback，`styleIsolation: 'apply-shared'`（index.js 第 23 行）使页面主题变量可穿透；CSS 变量沿 DOM 继承，暗色下自动生效。
   - study-chart canvas 按主题取色（`_getPalette()` 第 155-190 行，深/浅两套），切主题不残留亮色折线。
   - 自定义 TabBar 自带暗色变量与样式（index.wxss 第 169-188 行）。
   - `utils/theme.js` 统一 `applyTo()` 同步根节点 class + 原生导航栏 + 页面背景色（第 38-59 行）；`app.js` 第 13-26 行重写 Page 自动注入 `themeClass`，无需逐页改 JS。

4. **首页布局**
   - 趋势图 study-chart 在 `showDebug/showBankSwitch/showAdjustParts/showGuide/showComplete` 任一弹窗打开时 `wx:if` 卸载（`index.wxml` 第 146 行），规避 Canvas 层级穿透；`.chart-card { z-index:1; contain:layout paint }`（study-chart/index.wxss 第 6-15、57-63 行）约束绘制区。
   - 调整份数弹窗复用 part-picker，蒙层 `catch:tap`、主体 `catch:tap=noop`、确认 `catch:tap` 三层防冒泡设计正确（part-picker/index.wxml 第 2、5、57 行）。
   - 词库名 `.bs-name` 设 `min-width:0 + ellipsis`（index.wxss 第 1064-1073 行），加号按钮 `.bs-add` 固定 72rpx 不会被长名挤压。

5. **弹窗平板居中 / 超屏 / 安全区**
   - app.wxss 第 81-101 行：debug/complete/guide/word-popup/note-popup/gift/wd 系列弹窗平板限宽 500px 居中；paywall/team-sheet/poster-sheet/asp 组件自带平板限宽。
   - paywall 内容区 `max-height: calc(100vh - 480rpx)` 可滚动（index.wxss 第 55-59 行），简单模式按钮置顶首屏可见。
   - 全项目底部弹层普遍带 `env(safe-area-inset-bottom)` 处理（app.wxss `.safe-bottom` 第 16-19 行、各 sheet padding-bottom、tabBar 双行 calc 兼容）。

6. **性能**
   - `perfMonitor.js`：设备分级（低/中/高）+ 降级配置（`maxListItems/articleMaxWords/disableAnimation`），app 启动注入 `globalData.perfConfig`（app.js 第 133-135 行）。
   - 真虚拟列表：exam 词表（`wordListRender` + 固定行高 52px + 窗口 12）、wordPicker（`_renderWindow` + padding 撑高 + `vIndex` 映射，`wordPicker.js` 第 416-444 行）；wordlist 未学词模式按份加载（每份一次 setData，量级受份数约束）。
   - 大对象 setData 治理：ai-reader `_allLearnedWords/_filteredWords` 等在 onUnload 置空（第 310-316 行）；exam `_slimWord` 精简词对象防单 key 超 1MB（第 96-103 行）。
   - 发音预取：study 页 `preloadAndPrefetch` 全量预取 + 推进时预取后 3-5 词（第 351-352、930-936 行）；wordlist 按 perfConfig 限制预取数量（第 394-401 行）。
   - 定时器成对清理：index `_reminderTimer`（onHide/onUnload，第 274-275、835-844 行）、study `_phaseTimer/_totalTimer`（onHide 停、onShow 恢复，第 245-246、210-214 行）、exam `_autoSaveTimer`（onUnload，第 64-71 行）、review `_waitingTimer`（第 726-730 行）、report `_loadingTimer`（第 330/349 行）、quicktest `_timer`（第 84-86 行）、app `_syncTimer`（onShow/onHide 互斥，第 178-180、565-567 行）——均无泄漏（唯一例外见 G8）。
   - 动画循环：study-chart `requestAnimationFrame` 在 `detached` 置空 `_canvas` 后停止（第 44-48、136-138 行）；poster-sheet QR 加载 6s 超时兜底（第 536-539 行）。

7. **快速连续点击防抖 / wx:key**
   - 达标项：paywall `onPay`（`paying` 守卫）、ai-article-entry `onTap`（`generating`）、ai-reader `onGenerate`（`generating`）、quicktest `onSelect`（`showFeedback`）、poster-sheet `onRegenerate`（`_regenerating`）、study-chart `onSwitchRange`（同值短路）。
   - wx:key 基本齐全（139 处 wx:key 全覆盖 for 循环）；无效/告警仅 M4 一处（paywall benefits 对象数组 `*this`）。

8. **断网降级**
   - AI 生成链路（`aiArticleService.generateArticle` 第 416-521 行）：同步失败/超时进 DB 轮询、任务失败态、270s 超时，全部返回 `{ok:false, error:友好文案}`；ai-reader 进一步区分 429 限流（切备用通道，第 1421-1452 行）与超时（第 1454-1464 行）。
   - 页面层 catch 均给「网络异常，请重试」类提示：coach（132-134、198-200 行）、practice-article/practice-dialogue/practice-sentence、team-sheet（`errMsg: '队伍服务暂不可用'`）、ai-reader `_queryWordFromCloud`（1911-1915 行显示"查询失败"）。
   - 本地学习不依赖网络：study/review/quickbrush/quicktest 全部基于本地 Storage（dataManager），仅发音走云存储（有预取+降级提示）。
   - wx.cloud 调用 fail 回调：app.js 全局捕获、profile `_loadTeamSummary`（971-973 行静默）、settings（644-648 行）、banks、reader 等均有失败分支；`wx.cloud.init` 在 onLaunch 同步完成（app.js 第 91-94 行）。

9. **app.json 配置**
   - 5 个分包全部声明：`subpkg_bank1-4`（各含 exam/study）+ `subpkg_ai`（reader），无分包名冲突；22 个主包页面全部注册且文件齐全（glob 核对无缺页）。
   - tabBar `custom:true`，3 项 pagePath 与页面注册一致；`lazyCodeLoading: "requiredComponents"` 已启用。
   - `resizable:true` + `pageOrientation:auto` 已开（见 M2 的适配缺口）。

10. **组件逐一核查**
    - coach-fab：拖动边界/恢复钳制问题见 S2/G1/G2，其余（点击跳转判 `moved`、跨页导航逻辑）正确。
    - paywall：事件冒泡防护完整（mask `bindtap=onClose`、卡片 `catchtap=noop`、协议链接 `catchtap`）；支付 `paying` 防重；词库选择器层级在 mask 内。问题见 S1/M4。
    - grammar-diagram：`styleIsolation:'apply-shared'` 合理；图片懒加载 + loading/error 状态 + 点击收起（collapsed），暗色走变量继承。
    - word-detail-popup：数据隔离（detailData 属性单向传入）、暗色覆盖齐全（第 67-74 行），问题仅平板限宽（G4 附带）。
    - study-chart：pageLifetimes show/hide 数据指纹重绘 + hide 清空 canvas 防 iOS 穿透，交互（tap/drag/长按浮层）与 tooltip 定时器清理完整。
    - part-picker：防冒泡三层设计、show/wordCount observer 同步预览，问题仅平板限宽（G4）。
    - team-sheet：下拉手势关闭、云调用全 catch、成员/奖励弹窗 z-index 分层（10000/999）正确。
    - poster-sheet：AI 生图→Canvas 兜底双轨、QR 本地/云端/超时三级兜底、`_unloading` 防卸载后回调。
    - ai-sentence-preview：事件代理（close/share/save 均 triggerEvent）、暗色覆盖齐全、平板 max-width 600px。

---

## 三、必须立即修复清单

1. **S1**：paywall/index.wxss 第 379、527 行 `var(--color-text-primary)` → `var(--color-text)`（夜间付费墙文字对比度）。
2. **S2**：coach-fab 夜间模式白色圆（背景改 `var(--color-card)` 或补 `.theme-dark` 覆盖）。
3. **G3**：wordlist.js 第 169-170 行删除重复的 `setTimeout(_startQuickMarked)` 一行（防 TTS 重音/双次执行）。
4. **G4**：index.wxss 第 1380-1385 行死代码 `.ap-*` 清理 + part-picker / word-detail-popup 补平板限宽。
5. **G5**：首页 guide/complete/bank-switch 弹窗 z-index 提升到 ≥10000（防 TabBar 覆盖弹窗遮罩）。
6. **G7**：study/review 主按钮加防抖或忙碌标志（防快速连点跳词）。

## 四、可后续优化清单

1. **G1/G2**：coach-fab 拖动边界按 rpx 换算、恢复位置钳制、resize 监听、与固定底栏页面共存策略。
2. **G6**：ai-reader fs-share-card / qd-share-wrap 暗色覆盖。
3. **G8**：quicktest onUnload 清理 `_feedbackTimer`。
4. **M1**：coach / coach-onboarding / practice-special / grammar-diagram / word-detail-popup 补平板适配或限宽。
5. **M2**：统一 `wx.onWindowResize` 处理 study-chart canvas 重测、tabBarHeight 重算、coach-fab 钳制。
6. **M3**：wordlist 已掌握模式分页/虚拟化；`_enrichSyllables` 增量 setData。
7. **M4**：paywall benefits 对象数组改稳定 `wx:key="title"`。
8. **M5**：review 页 onHide 停止 TTS。
9. **M6**：app.json 配置 `preloadRule` 预载词库分包。
10. **M7**：移除首页 `.page { overflow:hidden }`。
11. **M8**：协议页移除 coach-fab。
