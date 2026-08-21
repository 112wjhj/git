# 七遍词 · AI 教练（语境助手）规格 v2

> 状态：v2（基于 v1 计划 + 代码评审修订）。当前**未实现**（词池功能已先行落地，见附录 A）。
> 适用范围：微信云开发小程序。待确认后照此实现。

## 1. 目标与 MVP 范围

MVP 定位：轻量、低成本的「语境教练」，不做重交互。

- 打开助手时展示「教练卡」一句话状态（基于本地档案）。
- 推荐跳转：直接深链 `practice-article?grammar=xxx`，**跳过 practice-special 选择页**一步到位。
- 「主动对话」：仅用户主动发起时才实时调混元；其余走每日缓存。

明确不做（MVP）：
- 系统推送 / 定时提醒（仅"打开助手时展示"）。
- 新增第 4 个 tab（用首页浮窗替代）。
- 复杂图表、上传原始学习词、完整档案上云。

## 2. 入口

- **首页浮窗**（复用现有弹层模式），不新增 tab（免改 tab 配置 + 图标）。
- 浮窗内容：教练卡（一句话状态）+「去练这个语法」按钮（深链 `practice-article?grammar=xxx`）。

## 3. 数据与边界（强约束）

### 3.1 本地长期档案（不上云）
- key：`qb_coach_profile_{bankId}`
- 结构：`{ recentResults, facts, weakGrammar[], lastUpdated }`
- `recentResults`：**环形缓冲，只留最近 ~20 条**（避免整份喂大模型 token 膨胀）。
- `facts`：**按主题聚合去重**（同一语法点多次出现只保留最新/最强证据）。
- 词池（`qb_context_unmastered_`）、完整档案、单词表：**本地，绝不上云**。

### 3.2 云上仅传（聚合，无原始词）
- 仅传：聚合计量（正确率/次数）+ `grammarKey` + 少量 `wrongWords`（仅语法证据，不含完整单词表）。
- 明确**不传**：`usedWords` 全量、词池、完整档案、单词表。
- 云函数建议：`coachSync`（upsert 聚合画像，返回全局弱项建议），与阅读理解 / 短文链路分离。

## 4. 判分回灌（cloze 提交时）

- 触发点：`practice-cloze.js` `onSubmit` 算完 `results` 后。
- 入参缺失（已知缺口，见附录 B）：需「本次练的语法点 `grammar`」——目前 `session.article` 没存该字段。
- 逻辑：对每个空 `{ word, correct, grammar }` 写入 `recentResults`；跨文去重用 `articleId/sessionId`。
- 聚合：按 `grammarKey` 更新 `weakGrammar[]`（连续错 → 标记弱项）。

## 5. 优先选词（已落地，复用词池机制）

- 词池的 `priorityWords` 注入已在 `aiContextArticle` 云函数实现（**共享 `userPrompt`，覆盖优先 / 优美优先两种模式均生效**）。
- 教练如需在「AI 短文」链路（`aiGenerateArticle` / `aiArticleService`）也加 `priorityWords`，是**独立改动**，需单独做并回归（当前计划不覆盖）。

## 6. 连续 / 跨文规则（两处别混）

- **词池「连续 3 次」** = `exposures` 计数（该词在生成文章实际出现次数），按篇累加、天然跨文 → 填对且 `exposures≥3` 毕业。
- **教练「3 次正确跨不同文」** = 另一条规则，需单独记 `articleId` 去重，不依赖词池计数。

## 7. 成本策略（写死）

- 助手页打开：读 `qb_coach_cache_`（每日缓存），**不调模型**。
- 仅「主动对话」实时调混元；其余路径禁止实时调用。

## 8. 文案约定

- 「主动提醒」= 打开教练时展示的进展，**非系统推送**；文案明确，不承诺推送。
- 教练卡示例：「你最近 3 次完形 70%，特殊句型偏弱 → 去练这个语法」。

---

## 附录 A：语境未掌握词池（已实现，本次先行）

- 模块 `miniprogram/utils/contextPool.js`；存储 `qb_context_unmastered_{bankId}` = `[{word, exposures}]`。
- 初始化（初始词池）：进入语境练习场（practice-article onLoad）或选词页（wordPicker）时，自动把当前全部「标记词」增量同步进池——**初始情况下词池不再为空，直接以标记词作为初始素材**。策略=增量同步、只加不删、幂等（不覆盖已有 exposures）：① 首次进入把全部标记词灌入；② 之后新标记的词下次打开自动补入；③ 取消标记的词保留在池内继续练至毕业（取消标记≠已掌握）；④ 完形填错入池的词不受影响。
- 入口：① 完形填错自动入池 + 完形单词弹窗「标为语境未掌握」按钮（手动）；② 选词页（practice-article「选择单词」进入）每个单词旁的「标未掌握 / 已入池」按钮（手动，仅 practice 模式）。
- 云函数 `aiContextArticle` 已部署（读取 `priorityWords`）。
- 注意：词池**无独立 UI 列表**（刻意隐藏），数据在首次播种后才出现在存储中。

## 附录 B：教练正式开工前待办

- [ ] `practice-article` 生成成功分支给 `article` 补 `grammar` / `grammarLabel` 再 `saveArticle`（Point 5 修复，安全、可现在做，为教练铺路）。
- [ ] 确定 `coachSync` 聚合画像字段与 `wrongWords` 上限。
- [ ] 确定 `facts` 主题聚合的去重 key 规则。
- [ ] 确认「教练卡」文案模板与弱项判定阈值。
