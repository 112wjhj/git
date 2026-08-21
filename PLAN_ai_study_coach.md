# AI 学习教练助手 — 实施计划（v5 终稿，待确认）

> 状态：plan mode，未修改任何项目文件。本文档为方案陈列，待你确认后立项实施。

---

## 〇、核心定位（最重要）

**AI 助手是一个"轻量教练工具"，不是生成器。**
- 助手只做：读全部学习数据 + 长期档案 → 推荐专项/语法、展示练后报告、提示"该补哪些语境词"。
- 助手**不直接生成短文、不出题、不在聊天框考试**。
- 所有"生成 / 练习"动作都发生在**语境练习场**或**专项练习**里，由它们调用现有 `aiArticleService` 生成短文、跑完形/精读/造句/对话。
- 阶段二的"优先选未掌握词"逻辑也**作用在练习场生成那一步**，由练习场接收"优先词列表"，助手只负责读池子并推荐。

职责划分：
| 角色 | 做什么 | 不做什么 |
|------|--------|----------|
| AI 助手 | 读数据+档案→推荐专项/语法、展示报告、提示补语境词 | 不直接生成短文、不出题 |
| 语境练习场/专项练习 | 接收优先词列表生成短文、跑 4 步、判分 | 不决策"该练啥"（决策来自助手推荐） |

---

## 一、目标

在现有「深度合成-AI问答」类目下，新增一个**轻量学习教练型 AI 助手（可进化的专属 Agent 雏形）**：
1. 结合**问卷 + 对话**采集身份画像（含用户自述的语法强弱）。
2. **不做强制诊断题**；以"用户自述薄弱项 + 练习判分客观校准"确定/修正语法等级与推荐。
3. 基于本地学习数据 + 画像，生成**偏向语法**的个性化诊断与下一步建议，**一键跳转 practice-special 对应专项**。
4. **学习成果检验**：复用 `practice-cloze` 已有判分，练完回灌档案，助手据此展示掌握度（含单词运用与错词）。
5. **长期记忆 + 进化**：每次交互抽取"长期事实"存入 `qb_coach_profile_`，每次对话整份喂给大模型，形成"越用越懂你"的专属体感（MVP 用档案拼接，非全量 RAG）。
6. **语境背单词（阶段二）**：助手编排"未掌握标记词池"，由练习场生成短文时优先带入，反复 3 次填对即移除。
7. 首次进入一次性采集，之后每日给渐进建议。

---

## 二、范围边界（已逐轮确认）

| 维度 | 决策 |
|------|------|
| 助手定位 | 轻量教练：只推荐+看报告，不直接生成/出题 |
| 身份采集 | 引导式问卷打底 + 对话补全；含「自述语法强弱」 |
| 水平定级 | 不做强制诊断题；用户自述 + 练习判分客观校准 |
| 计划形态 | 诊断 + 跳转练习（轻量，复用现有功能） |
| 触发时机 | 首次进入一次性采集，之后每日渐进建议 |
| 单词 | 不干预 7 遍队列；聚焦"语境中复用单词"作为补充 |
| 记忆深度 | 结构化长期记忆：抽取事实存 `qb_coach_profile_`（不做全量对话留痕 RAG） |
| 进化方式 | 长期档案拼接（伪进化）：每次对话整份喂大模型（不做专属向量记忆体） |
| 成果检验 | 复用 `practice-cloze` 已有判分（score/blankCount + 每空 explanation），回灌档案 |
| 生成归属 | 短文生成一律在语境练习场/专项练习，助手不生成 |

---

## 三、复用资产（无需从零建设）

- **学习数据底盘**：本地 `qb_progress_` / `qb_study_plan_` / `qb_unknown_words_` / `qb_checkin_records` / `qb_makeup_days` / `qb_current_bank` / `learning_sessions_` / `qb_ai_article_history`。
- **云函数范式**：`cloudfunctions/aiStudyReport/index.js` 的 `buildPrompt + callAI(混元, JSON 容错/超时/429) + parseJSON`，且已要求"严禁编造数据"。复制为新 `aiStudyCoach`。
- **语法课程体系**：`pages/practice-special` 现有语法分类（时态篇 / 句式篇：定语从句、状语从句、名词性从句、虚拟语气、非谓语动词 / 高级篇）+ 云函数 `GRAMMAR_LABEL_MAP` + `utils/tenseMap.js` + `lastGrammarSettings`。薄弱点直接映射 `grammarKey` 跳转。
- **练后判分（已确认存在）**：`pages/practice-cloze/practice-cloze.js` 的 `onSubmit()` 比对 `userAnswers` 与 `blankWords[i].answer` → 得出 `correctCount` 与每空 `explanation`，页面显示 `score/blankCount 正确`。现成客观数据源，无需新写判分。
- **短文单词数据（已确认存在）**：`pages/practice-article` 生成的文章自带 `article.usedWords`（本文用了词库哪些词）、`article.coreWords`（核心单词+释义）、`article.coverage`。`practice-cloze` 持有 `blankWords[i].answer/userAnswers/results/explanation`。

---

## 四、阶段一（MVP，先上线）

### 1. 身份画像采集（前端 + 存储）
- 存储 `qb_user_profile`：`{ stage, purpose, major, targetScore, selfStrong[], selfWeak[], extra }`。
- 首次进入助手走 onboarding：卡片点选「人生阶段 / 目的」+ 一句"你觉得自己哪些语法强 / 弱"；完成后提供"告诉 AI 更多"对话入口补全细节。

### 2. 推荐起点（无诊断题）
- 推荐依据 = 用户自述薄弱项（`selfWeak`）；若无自述则默认基础时态篇。
- 后续推荐由 `aiStudyCoach` 基于"自述 + 练习回灌结果"动态生成。

### 3. 学习画像聚合（前端服务）
- 新建 `services/studyProfile.js`：读取所有 `qb_*` + `qb_user_profile` + 练习回灌结果 → 结构化画像 JSON。

### 4. 教练云函数（后端，含进化拼接）
- 新建 `cloudfunctions/aiStudyCoach/index.js`（复用 aiStudyReport 骨架）：
  - 输入 = 画像 JSON + `qb_coach_profile_` 长期档案。
  - 输出 `{ diagnosis, level, nextSteps: [{ action, why, grammarKey, target }] }` + `extractedFacts`。
  - `nextSteps.grammarKey` 对齐 `GRAMMAR_LABEL_MAP` 精准跳转。
  - 要求 LLM 只读真实数据、不编造。

### 5. 长期记忆档案（核心进化机制）
- 存储 `qb_coach_profile_`（本地）：`{ level, weakPoints[], masteredGrammar[], recentResults[], goal, lastChatFacts[] }`。
- 写入：① 练习场练完回灌 `recentResults`；② 每次对话后由 `aiStudyCoach` 返回 `extractedFacts` 抽取事实并入档。
- 读取：每次打开/对话整份拼进 prompt → "越用越懂你"。
- 客观校准：自述"强"但练习分低→标"实际弱"；自述"弱"但分高→标"已掌握"，自动纠偏。

### 6. 学习成果检验（场景闭环，复用已有判分）
- `practice-cloze.onSubmit` 成功后，将 `{ grammar, score, total, rate, wrongWords[], usedWords[], time }` 回写 `qb_coach_profile_.recentResults`（grammar 点从 practice-article 传入的 grammar 参数继承）。
- 助手据此展示："你特殊句型对了 5/10，确实偏弱" + "今天这篇用了 12 个词库单词：X…" + "填错 3 个：X 应为 Y"。
- **不做额外诊断题**：检验完全来自用户真实练习产出。

### 7. 助手页面与入口（前端，轻量）
- 入口：首页浮窗或底部 tab「助手」。
- 展示：① 一句话当前状态（含基于档案的"上次进展"）；② 3 条 nextSteps（"去练习"跳转 `practice-special?grammar=xxx`）；③ 掌握度/单词报告；④ AI 生成标识「由 AI 生成，仅供参考」。
- 每日缓存 `qb_coach_cache_`，避免每次打开烧混元额度。

### 8. 合规层（必须）
- 助手界面显著标注「AI 生成内容，仅供参考」。
- 隐私政策补充：学习数据 + 对话抽取事实用于 AI 个性化分析（结构化记忆，非全量聊天上云）。
- 确认内容安全过滤已启用（复用现有 aiProvider 的内容安全）。
- 算法备案信息覆盖"基于学习数据的个性化学习建议 AI 问答"新功能描述。

---

## 五、阶段二（语境背单词编排，MVP 之后）

### 9. 未掌握标记词池（独立，不碰 7 遍）
- 新建存储 `qb_coach_word_pool_{bankId}`：`{ word, markedAt, contextHits, lastWrong }`。
- **只读派生**自 `qb_progress_`（stage 低/反复错的词）与 cloze 填错词；**不改 `qb_progress_`**。

### 10. 选词策略（作用在练习场生成步骤）
- 改造 `aiArticleService` 生成 prompt：若传入 `priorityWords`（= 标记词池），AI **必须优先使用这些词**；未标记词库词仅偶尔带入。
- 用户去语境练习场/专项练习生成短文时，练习场读取 `qb_coach_word_pool_` 并把 `priorityWords` 传给生成。

### 11. 出现频率 + 移除机制
- 标记词 `contextHits`：每在 1 篇不同短文被使用 +1；需 **连续 3 次跨不同文** 才算接触够（实现"多读才熟"，抽象词务必反复撞见）。
- cloze 提交时：某标记词所在空**填对** → `contextHits` +1，累计 3 次且本次对 → 移出池（标"语境已掌握"）；**填错** → 保留在池，继续优先选它。
- 池子永远收敛（熟的走、新的进），不无限膨胀。

### 12. 助手的编排角色（只读池 + 推荐）
- 助手读 `qb_coach_word_pool_`，展示"你还有 X 个难词需要更多语境接触" → 用户点"去语境练习场" → 练习场生成时自动优先带这些词。
- 助手**不直接生成短文**，只做编排与推荐。

---

## 六、模拟场景（v5 落地样子）

1. 点开助手 → onboarding：人生阶段/目的 + 自述"定语从句熟、特殊句型弱"。
2. 助手推荐"特殊句型"（基于自述）→ 跳 practice-special。
3. 专项 → practice-article 生成短文 → 精读 → practice-cloze 完形（已有判分）。
4. cloze 提交 5/10 → 回写档案 `recentResults`（含 usedWords/wrongWords）。
5. 回看助手 → "特殊句型 5/10 偏弱；今天用了 12 词，填错 3 个：X 应为 Y"。
6. 聊"明天外教视频" → 抽取事实存档案 → 下次主动提醒。
7. （阶段二）助手读标记池 → "X/Y/Z 三个难词需更多语境接触" → 去练习场生成即优先带这三词，连续 3 篇填对后自动移出。

---

## 七、不做的范围（避免过度设计）
- 不做诊断题（MVP）。
- 助手不直接生成短文 / 不在聊天框出题（轻量定位）。
- 不做口语陪练（aiDialogue 独立）。
- 不做自动改学习计划（只建议+跳转）。
- 不把原始学习词 / 全量聊天原文上传云端（仅传结构化画像 + 抽取事实；档案存本地 `qb_coach_profile_`，不上云；阶段二词池也在本地）。
- 不做专属向量记忆体（二期再评估）。
- 主动关怀 / 跨数据深度洞察（二期）。

---

## 八、风险与待确认
- **算法备案**：需确认当前备案是否已覆盖新功能描述，否则上线前补材料。
- **内容安全**：确认 aiProvider 输出已接内容安全过滤。
- **判分可靠性**：practice-cloze 判分已稳，无需新校准（本方案优势）。
- **阶段二改动面**：改 `aiArticleService` 生成 prompt 接收 `priorityWords`，需回归测试"单词覆盖优先/故事优美优先"两种模式不受影响。
- **长期记忆成本**：MVP 本地档案拼接，token 可控；二期上云需评估费用。
