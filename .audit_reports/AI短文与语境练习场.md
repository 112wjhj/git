审计完成。以下为对「AI短文（日常版）+ 语境练习场」域的完整只读审计报告，所有问题均基于真实代码行。

---

# 七遍词 · AI短文/语境练习场 审计报告

## 一、严重问题（必须立即修复）

### 1.【严重·安全】10 个云函数硬编码混元网关管理员 API Key（JWT）
- **文件与函数**：`cloudfunctions/aiContextArticle/aiProvider.js:12`（同款硬编码 Key 还出现在 `aiGenerateArticle`、`aiDialogue`、`aiSentenceChallenge`、`aiStudyCoach`、`aiStudyReport`、`aiWordDetail`、`aiGenerateWordDetail`、`aiFixExample`、`batchFixExamples` 共 10 个文件的 `aiProvider.js`）；`GATEWAY_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY || '<JWT>'`
- **问题描述**：源码中硬编码了一个长期有效的网关 JWT（`exp: 253402300799`≈9999 年，且 JWT 载荷含 `"is_system_admin": true`、项目 ID）。任何拿到仓库的人都能直接调用网关 AI 接口，以你的资源点/额度为代价跑 AI，等于把 AI 账户的钥匙写进了代码。
- **复现步骤**：解出 JWT 载荷 → 用该 Bearer 直接 POST `cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/.../chat/completions`。
- **修复方案**：删除所有硬编码 Key，只保留 `process.env.HUNYUAN_API_KEY`；立即到网关控制台吊销/轮换该 Key；用 git 历史扫描确认未泄露到公开仓库。

### 2.【严重·逻辑】practice-cloze 判分 `rate` 恒为 0：`total` 在使用后才声明（var 提升）
- **文件与函数**：`miniprogram/pages/practice-cloze/practice-cloze.js`，`onSubmit()` 第 403 行 `var rate = total ? correctCount / total : 0`，而 `var total = blankWords.length` 在第 431 行才声明。
- **问题描述**：由于 var 提升，第 403 行 `total` 为 `undefined`（falsy），`rate` **永远等于 0**，且传给 `coachProfile.addRecentResult({..., total: undefined, rate: 0})`。随后第 414 行 `if (gName && rate < 0.7)` **恒真**——即每次提交（哪怕全对）都会向学习档案写入一条"薄弱点"事实；第 422 行 `rate >= 0.85` 的"已掌握项"事实**永不写入**。AI 教练的语法画像被系统性污染。
- **复现步骤**：进入完形填空→全填对→提交→查看 `coachProfile` 档案，语法点被记为正确率 0% 的薄弱点。
- **修复方案**：把 `var total = blankWords.length` 移到第 403 行之前（或直接改为 `blankWords.length`），并补一个单元断言。

### 3.【严重·付费墙绕过】coach 推荐卡片直跳 practice-article，onGenerate 无任何会员校验，云函数也无服务端校验
- **文件与函数**：`miniprogram/pages/coach/coach.js:204-231`（`onRecommendTap` 直接 `navigateTo('/pages/practice-article/practice-article?...')`）；`miniprogram/pages/practice-article/practice-article.js:240-255`（`onGenerate` 调 `aiContextArticle` 前**没有** `vipCheck('context')`）；`cloudfunctions/aiContextArticle/index.js:272-330`（**无任何会员校验**）。
- **问题描述**：`membershipService.canAccess('context', bankId)` 对免费用户返回 `paywall`（membershipService.js:277），语境练习场是付费功能；但练习场主页（practice.js）的拦截只在 practice 页面生效，而 practice-article 作为独立页面可被教练推荐、分享链接等直接进入，生成语境短文**完全不花钱也不限次**。服务端也没有兜底校验，付费墙形同虚设。
- **复现步骤**：免费用户→学习伙伴→点任一"短文生成"类推荐→直接进入生成页→无限次生成。
- **修复方案**：practice-article `onLoad`/`onGenerate` 补 `vipCheck('context', bankId)` 拦截；`aiContextArticle` 服务端校验会员/额度（云函数拿不到 VIP 状态需接 `checkMembership` 或订单库）。

### 4.【严重·免费额度绕过】study 学习页后台生成 AI 短文不消耗每日 1 篇额度，还能无限触发
- **文件与函数**：`miniprogram/subpkg_bank1/pages/study/study.js:1094-1124`（`_startBackgroundGenerate` / `_doGenerate`）。
- **问题描述**：`vipCheck('article')` 对免费用户返回 `ok:true, reason:'free'`（membershipService.js:274-275），此处只判断 `!check.ok`，**从不调用 `_checkDailyArticleLimit()`**，也不累计 `qb_article_daily_*`。每完成一组单词即可触发一次 `aiArticleService.generateArticle`，免费用户一天可无限生成；且每次生成还会经 `cacheArticle`（aiArticleService.js:578）触发一次封面 AI 生图 `generateImage-ujRnxk`，等于免费用户每次白嫖 **2 次 AI 调用**。
- **复现步骤**：免费用户学完一组→点"生成短文"→生成成功→再学一组→再次生成，每日次数无上限。
- **修复方案**：在 `_startBackgroundGenerate` 中对 `reason==='free'/'share'` 走与 ai-reader 相同的每日额度检查与 `_confirmDailyArticle()` 记账。

### 5.【严重·奖励丢失】连续打卡礼包"读取即删除"，关闭弹窗未领取即永久丢失
- **文件与函数**：`miniprogram/pages/ai-reader/ai-reader.js:2003-2021`（`_nextPendingGift` 在 `wx.removeStorageSync(key)` 后返回 coupon）；`:2058-2060`（`onStreakGiftClose` 只隐藏弹窗，不补发）。
- **问题描述**：`onShow → _checkStreakGift → _nextPendingGift` 把 `qb_pending_streak_gift_<档位>` 从存储**删除后才**弹出。用户点"稍后再说"关闭弹窗时，礼包已被移除且从未发放；之后每次 onShow 都拿不到，7/14/21 天打卡奖励**永久丢失**（`onStreakGiftClaim` 成功后取下一个档位时同样存在该问题）。
- **复现步骤**：达成 7 天连击→弹出礼包→点"稍后再说"→再进页面，礼包不再出现。
- **修复方案**：改为"领取成功后删除"；`onStreakGiftClose` 保留 key 或写回；或把"待领取"状态改成领取后再清除。

### 6.【严重·越权 IDOR】archiveUserArticle 的 get/delete 不校验 `_openid`
- **文件与函数**：`cloudfunctions/archiveUserArticle/index.js:67-85`（`action==='get'` 与 `action==='delete'` 直接 `col.doc(archivedId).get()/remove()`）。
- **问题描述**：云函数运行在管理员权限（绕过数据库"仅创建者可读写"规则），而 get/delete 分支**没有按 `_openid` 过滤**。任意用户只要拿到别人的 `archivedId`（日志、分享、枚举），就能读取他人归档文章（含其单词列表），甚至删除他人文章。对比同目录 `archiveLearningSession/index.js:86-94` 的 get 是带 `_openid` 过滤的，此处明显漏写。
- **复现步骤**：A 用户归档一篇文章→B 用户带该 `archivedId` 调 `archiveUserArticle {action:'get'}`→返回 A 的文章内容。
- **修复方案**：get/delete 前先 `col.where({_openid: openid, _id: archivedId})` 校验归属，查不到返回 `{ok:false, error:'not found'}`。

---

## 二、一般问题（建议尽快修复）

### 7.【一般·功能】aiContextArticle 跨用户缓存返回"别人单词生成的文章"，忽略当前用户选词/词池
- **文件与函数**：`cloudfunctions/aiContextArticle/index.js:196-223`（`getCache` 排除当前用户后取他人文章）、`:371-376`（命中即返回）；`miniprogram/pages/practice-article/practice-article.js:269-271`（`wordRotation.markWordsAsUsed` 把该文用词标记为"已使用"）。
- **问题描述**：缓存只按 `bankId+genre+mode` 匹配，命中即返回**其他用户**生成的文章，完全无视当前用户传入的 `unusedWords` 与 `priorityWords`（语境未掌握词池）。后果：① 文章不覆盖用户目标词/词池词，语境练习"练了个寂寞"；② `markWordsAsUsed` 把别人词库的单词塞进当前用户轮换池（wordRotation.js:61-92 无白名单校验），污染 `usedWords`/百分比，重置轮次后这些陌生词混入待练习列表。
- **复现步骤**：两个用户先后用同一词库同一风格生成→第二人拿到第一人的文章→第二人的轮换进度被写入一堆自己没学过的词。
- **修复方案**：缓存键加入"目标词集合的指纹/前 N 词哈希"；或缓存命中后服务端校验 `unusedWords` 交集比例，交集过低则重新生成。

### 8.【一般·功能】分享解锁冷启动时清错额度 key（`_shareUnlockMode` 默认空串）
- **文件与函数**：`miniprogram/pages/ai-reader/ai-reader.js:239-244`。
- **问题描述**：`_verifyQunidaoShare` 中 `if (this._shareUnlockMode === 'daily')` 清 `qb_article_daily_*`，**else 分支清 `qb_hot_daily_*`**。`_shareUnlockMode` 只在 `_checkDailyArticleLimit`/`_checkHotQuota` 中赋值，冷启动（从群卡片点回、页面实例重建）时为 `''` → 走 else 清热点额度。场景：免费用户"今日 AI 短文额度用完"→分享到群→冷启动点回→清的是热点 key，`qb_article_daily_*` 仍为 1 → 点"继续生成"再次被"额度已用完"拦截，且意外白送一次热点额度。
- **复现步骤**：把小程序杀掉→用完每日额度→分享→从群卡片冷启动点回→解锁无效。
- **修复方案**：用 `options.from`/存储里的模式标记持久化解锁模式；或解锁时同时清两个 key（daily 与 hot），保证不会漏。

### 9.【一般·数据】ai-reader 收藏的文章内容为空（存了 undefined）
- **文件与函数**：`miniprogram/pages/ai-reader/ai-reader.js:1748-1756`（`onFavorite` 存 `article: {content: article.content, sentences: article.sentences, ...}`）；而 `this.data.article` 是 `prepareForReader` 的输出（aiArticleService.js:1169-1181），**不含 `content`/`sentences`/`grammarHighlights`** 字段。
- **问题描述**：收藏写进 `favorite_articles` 的 article 对象全是 `undefined`（仅 title/date 有效）。目前仅按标题判收藏态所以"看起来能用"，但备份恢复（backupService.js:64 会备份该 key）、未来收藏列表/详情页都拿不到正文，收藏功能实质是坏的。
- **复现步骤**：生成短文→点收藏→检查 `favorite_articles`，article.content 为 undefined。
- **修复方案**：收藏时用 `res.data`（未加工的 `{content, sentences, ...}`）或把 prepared 的 `paragraphs` 序列化存储；读收藏时按新格式回放。

### 10.【一般·数据丢失】learningSession.completeSession 覆盖 dialogue 对象，对话历史被清空
- **文件与函数**：`miniprogram/utils/learningSession.js:142-148`（`completeSession` 传 `dialogue: { completed: true }`）。
- **问题描述**：第 5 步对话历史由 `_saveDialog`（practice-dialogue.js:222-230）写入 `session.dialogue.history`；完成时 `completeSession` 用 `{completed:true}` **整体替换** dialogue，历史消息全部丢失。之后回看已完成学习流（practice.js `onViewSession`/`onTapArchived`）看不到对话内容。
- **复现步骤**：走完 5 步→查看该学习流详情→对话历史为空。
- **修复方案**：`completeSession` 改为 `dialogue: { ...list[i].dialogue, completed: true }` 合并写入。

### 11.【一般·正确性】aiSentenceChallenge 拼接 prompt 用了字面量 `'\\
'`
- **文件与函数**：`cloudfunctions/aiSentenceChallenge/index.js:75`（`userPrompt.join('\\
')`）。
- **问题描述**：JS 源码中 `'\\
'` 是两个字符（反斜杠+n）而非换行符，整个 user prompt 变成一行塞满字面 `\
` 文本，降低 AI 对指令结构的理解（对照 aiDialogue 等其他函数均为 `join('\
')`）。
- **复现步骤**：抓取云函数日志可见 prompt 无换行。
- **修复方案**：改为 `join('\
')`。

### 12.【一般·公平性】造句挑战分数虚高：`0||5` 与失败给 6 分
- **文件与函数**：`miniprogram/pages/practice-sentence/practice-sentence.js:196`（`score: r.score || 5`，AI 给 0 分变成 5 分）、`:206-209`（批改失败直接 +6 分）；`cloudfunctions/aiSentenceChallenge/index.js:88`（非 number 兜底 5）、`:99`（异常返回 `score:6, correct:true`）。
- **问题描述**：批改失败/超时用户仍白得 6/10，且 `correct:true` 误导；0 分被吞成 5 分。总分/均分失去可信度。
- **修复方案**：显式判 `typeof r.score === 'number'`；失败时不加分并提示"批改失败，请重试"。

### 13.【一般·安全/隐私】getFeedbacks 无鉴权返回全部用户反馈
- **文件与函数**：`cloudfunctions/getFeedbacks/index.js:18-54`。
- **问题描述**：查询全部用户的 feedbacks（无 `_openid` 过滤），若按 HTTP 触发部署且未配置鉴权，任何人可读取所有用户反馈内容（含隐私文本）。
- **修复方案**：加管理员校验（如 secret header/调用方 openid 白名单），或改为仅云开发控制台/管理端调用。

### 14.【一般·功能】wordPicker 确定回传：wordMap 只基于当前 Tab 的词表
- **文件与函数**：`miniprogram/pages/wordPicker/wordPicker.js:546-558`（`onConfirm` 用 `this._allWords` 建映射）。
- **问题描述**：`_selectedSet` 是跨 Tab 全局的，但 `wordMap` 只含**当前 Tab/份**的词。若用户在 A Tab 勾选的词不在当前 Tab 词表，回传的是小写 key 原样（如 `apple`），丢失原始大小写与释义映射，AI 生成时该词释义为空（ai-reader `_getSelectedWords` 兜底也查不到）。
- **复现步骤**：今日所学勾选 3 词→切到"标记词"Tab→确定→回传词的大小写/释义丢失。
- **修复方案**：建映射时遍历 `dataManager` 全量词表，或持久化 `_allWords` 副本供 onConfirm 使用。

### 15.【一般·安全】ttsAudio `reportBroken` 任意用户可删缓存记录
- **文件与函数**：`cloudfunctions/ttsAudio/index.js:17-25`。
- **问题描述**：`action==='reportBroken'` 无鉴权删除 `word_audio_cache` 记录，攻击者可批量上报使缓存失效、引发全量回源下载（成本/性能）。影响有限（缓存数据）。
- **修复方案**：限制频率/仅允许删除与自己 openid 关联的记录（或加阈值）。

---

## 三、轻微问题（可后续优化）

| # | 文件与函数 | 问题 | 修复方案 |
|---|---|---|---|
| 16 | `miniprogram/services/aiArticleService.js:980-1003`（`_splitContentIntoWords`） | 缩写/所有格被拆成两个词（`don't` → token `don` + 空格 `'` + token `t`），点击 `t` 查词查到错误单词 | 正则以 `[a-zA-Z']+` 为单词单元，或把 `'` 并入前词 |
| 17 | `miniprogram/services/aiArticleService.js:1015-1057`（`_markTokens`） | 死代码：从未被调用（prepareForReader 实际用整句标记） | 删除或真正接入单词级标记 |
| 18 | `miniprogram/services/aiArticleService.js:1153-1165`（grammarList/tenseList） | 同一句同一语法重复出现时列表重复展示 | 按 sentence+type 去重 |
| 19 | `miniprogram/services/aiArticleService.js:681-750`（`_archiveOldArticlesIfNeeded`） | 有笔记的文章永不归档，本地 `qb_ai_article_history` 无上限增长，长期撑爆 10MB 存储 | 有笔记文章也设上限或压缩后归档 |
| 20 | `miniprogram/pages/ai-reader/ai-reader.js:665-687`（`onFsShare`） | 弹窗/文案仍写"蜘蛛侠"，功能已并入"漫威英雄" | 更新文案 |
| 21 | `miniprogram/pages/practice-dialogue/practice-dialogue.js:214-218` | 对话 AI 失败分支不回存 `_saveDialog`，失败轮次不持久化 | catch 中补保存 |
| 22 | `cloudfunctions/aiGenerateArticle/index.js:476` + `aiProvider.js:28` | 注释称"max_tokens 保持默认 4000"，实际 aiProvider 固定 `max_tokens: 2200`，长文可能被截断 | 统一注释与配置，长文按需提高到 3000-4000 |
| 23 | `miniprogram/services/aiArticleService.js:128-130`（MARVEL_ROLES 注释） | 注释声称"收到投诉可在后台一键下架该风格"，但前端与云函数 GENRES 均为硬编码，无动态下架机制 | 补配置下发/远程开关，或删除误导性注释 |
| 24 | `miniprogram/pages/ai-reader/ai-reader.js:1815-1831` | 词库外点词只显示"查询中.../暂无释义"，缺少 practice-article 的"该单词不在你的词库中"提示（practice-article.wxml:244 有） | 对齐文案 |

---

## 四、审计项逐项核对结论（通过项）

- **选词区域**：今日所学横向标签 ✓；一级/二级/三级筛选 ✓（practice 模式 3 个固定入口 + 词库模式份数/标记词）；标记词用 bookmark 图标 ✓；**已选数量不会为负**（`_updateDisplay` 从 `_selectedSet` 重算 + toggle 同步增减，双路径一致）；虚拟列表 + 8 行缓冲 + padding 撑高 ✓，批量全选/清空只遍历过滤后列表，无卡顿风险。
- **短文渲染**：语法绿（`#4CAF50` 左竖线）/时态橙（`#FF9800`）句子级背景 ✓；按句分段、每句"译"按钮 ✓；"显示全部讲解/收起"开关 ✓；句子精讲（分析拼接）✓；笔记📝（`user_notes_*`）✓；历史默认 3 篇、展开/收起、收藏入口 ✓；学习报告入口在成长足迹页（设计如此）。
- **文体与版权**：非会员默认"推荐"（biling）✓；kaoyan/ielts 锁 + VIP 徽章 + 拦截 ✓；漫威角色卡牌/全屏主题化 ✓；Prompt 内版权红线 + 页面"AI 生成仅供参考"免责 ✓。
- **完形/造句/对话**：空白轮询分配、每空间隔≥3 词、每句 ≤3 空 ✓；多套题（每套 15 空）切换 ✓；每空语法解释 ✓；造句 AI 批改 ✓；对话轮数上限 15、接近 13 提示 ✓；结束单词清单 + 复习提醒 ✓；学习流中途退出恢复（`learningSession` + practice `onShow`）✓；五步完成庆祝弹窗 ✓。
- **云函数基础能力**：缺参校验（aiGenerateArticle/aiContextArticle/aiSentenceChallenge/queryWord 等）✓；AI 调用 50s、云函数 60s 硬限 ✓；429 友好化 ✓；JSON 多层容错（换行修复/截断修复/抢救提取）✓；`aiStudyCoach.grammarKey` 与前端清洗逻辑（coach.js:213-215）契约一致 ✓；`aiContextArticle.grammar` 逗号分隔（practice-special join + 云函数 split）契约一致 ✓；学习报告按月缓存 ✓；coach 每日缓存 ✓；云函数调用均用户触发、无进页面即调用的热点 ✓；无重试死循环（maxRetries=0 或用户驱动弹窗）。
- **grammar-diagram**：匹配逻辑（TENSE→SPECIAL→DIAGRAMS 三级归一化）✓；前导图弹层 ✓；唯一小瑕疵是 title observer 会重复触发 `_apply`（重复解析/重复 resolveImage，已由本地缓存兜底，归入轻微）。

---

## 五、修复清单

### 🔴 必须立即修复（6 项）
1. 删除 10 个云函数 aiProvider.js 中硬编码的混元网关管理员 Key 并轮换（严重·安全）
2. practice-cloze.js `onSubmit` 的 `total` 使用顺序（rate 恒 0 → 档案被污染）（严重·逻辑）
3. 补 practice-article `onGenerate` + `aiContextArticle` 服务端的会员校验（严重·付费墙绕过）
4. study.js 后台生成补每日 1 篇额度记账（严重·免费额度绕过 + 双倍 AI 成本）
5. ai-reader `_nextPendingGift` 改为领取后删除（严重·奖励丢失）
6. archiveUserArticle get/delete 补 `_openid` 归属校验（严重·越权 IDOR）

### 🟡 可后续优化（其余全部）
7. aiContextArticle 跨用户缓存改按词集指纹匹配 / 交集校验
8. 分享解锁冷启动模式丢失（清错 key）
9. ai-reader 收藏内容为空
10. completeSession 覆盖 dialogue 历史
11. aiSentenceChallenge `join('\\
')` 字面量
12. 造句分数兜底 0||5 / 失败 +6
13. getFeedbacks 加鉴权
14. wordPicker 跨 Tab 回传词表映射
15. ttsAudio reportBroken 限权
16-24. 轻微项按上表逐项处理

> 说明：以上均为静态只读审计结论，未经真机运行验证；`wx.cloud.callFunction` 的 `config.timeout` 是否被客户端 SDK 采纳（影响 60s 同步等待与 65s 配置的实际效果）建议在真机联调时通过抓包/日志二次确认。