# 「七遍词」小程序全量代码审计报告

> 审计日期：2026-08 · 方式：9 域并行静态只读审计 + 关键问题人工复核（引用真实代码行）
> 范围：605 个文件 / 40 个云函数 / 22 个页面 + 4 个同构子包 / 全部存储键
> 详细分域报告见 `.audit_reports/`（9 份 md）

---

## 🔴 一、必须立即修复（P0/P1，按优先级）

### P0 · 安全与收入（4 项）

**1. 10 个云函数硬编码混元网关管理员 API Key（JWT）—— 凭据泄露，可被刷爆 AI 额度**
- 位置：`cloudfunctions/{aiContextArticle,aiGenerateArticle,aiDialogue,aiSentenceChallenge,aiStudyCoach,aiStudyReport,aiWordDetail,aiGenerateWordDetail,aiFixExample,batchFixExamples}/aiProvider.js:12`
- 问题：硬编码 JWT（`exp:253402300799`≈9999年、`is_system_admin:true`），任何拿到源码者可直接调用网关 AI，以你的资源点为代价跑 AI。
- 修复：删除全部硬编码 Key，只保留 `process.env.HUNYUAN_API_KEY`；**立即到网关控制台吊销/轮换**；git 历史扫描确认未泄露。

**2. payCallback 无来源/签名校验 —— 客户端可伪造"发货回调"免费刷会员/词库解锁**
- 位置：`cloudfunctions/payCallback/index.js` `handleDeliver`(L53-118)、`parseAttach`(L212-221)；config.json 无权限限制
- 问题：云函数可被 `wx.cloud.callFunction` 直接调用；`handleDeliver` 完全信任 `event.OpenId/OutTradeNo/GoodsInfo`，无验签；订单缺失时自动补建并照常发货(L94-106)。伪造一次调用即得 30 天会员或任意词库解锁，可无限叠加。
- 修复：① 校验 OutTradeNo 对应已存在且 status='pending' 的订单且 openid 一致；② **删除"订单缺失补建发货"分支**；③ 回调校验微信侧签名；④ config.json 限制调用来源。

**3. 会员判定纯本地缓存，云端 AI 云函数零服务端鉴权 —— 改 storage 即全解锁**
- 位置：`miniprogram/services/membershipService.js` `refreshFromCloud/isPro/canAccess`；`app.js vipCheck`；所有 AI 云函数均不查 membership
- 问题：`vip_status` 存本地可被改写（改 `level:'lifetime'` 全解锁）；且 `aiGenerateArticle/aiWordDetail/aiDialogue/aiSentenceChallenge/aiStudyCoach/aiTest/aiStudyReport/aiContextArticle` 服务端均无鉴权，直接调用云函数也能绕过。
- 修复：权限判定下沉服务端——所有 AI 云函数入口按 `cloud.getWXContext().OPENID` 查 membership（level/expireAt/bankUnlocks）拒绝未授权；客户端缓存仅作展示。

**4. checkinReward 信任前端 streakDays —— 可伪造连续打卡无限刷会员天数**
- 位置：`cloudfunctions/checkinReward/index.js:23`（`parseInt(event.streakDays)`）、L56-92
- 问题：服务端不查真实打卡记录，`earned = Math.floor((streak - lastRewardStreak)/7)`，传大数即可无限领。另该云函数实际**从未被前端调用**（死代码），真实生效的本地 `grantVipDays` 链路又被云端 free 态覆盖（见打卡域严重1）。
- 修复：服务端按真实打卡记录重算连续天数 + 上限/频控 + 事务原子更新；接通或下线该奖励链路。

### P1 · 数据丢失 / 付费墙绕过（6 项）

**5. 大词库 `qb_progress_*` 超单 key 1MB —— 进度静默丢失 + 连带删除其他词库生词本**
- 位置：`dataManager.js` `saveProgress`(L260-289)、`_emergencyCleanup`(L312-368，L345-361 删生词本)；`storageCleaner.js safeSet`(L695-745)；`bankStorage.js` L2-6
- 问题：进度按整库单 key 存，专八/COCA/托福学到 6000+ 词后超 1MB，`setStorageSync` 必抛；紧急清理先删**其他**大词库生词本腾空间，重试仍失败（体积没变）→ 进度丢失且**用户无提示**。
- 修复：进度分块/分份存储（复用 bankStorage `__N` 机制）；UTF-8 字节估算；失败必 Toast + 本地兜底缓存。

**6. `cleanOrphanBanks` 误删"已导入未学习"的自定义词库 —— 永久丢失**
- 位置：`storageCleaner.js` `cleanOrphanBanks`(L453-503，保护名单 L459-476 无 custom/marked)
- 问题：自定义词库云端无副本（backupService L77-80 自认"丢失即永久丢失"），但导入不建学习计划 → 未学习的 `qb_bank_custom_*` 命中孤儿判定被删；**备份流程本身(backup L477)就会触发**。
- 修复：保护名单追加 `qb_custom_banks` 列表 + `qb_bank_custom_*`/`qb_bank_marked_*` 前缀。

**7. practice-article / aiContextArticle 无会员校验 —— 语境练习场付费墙可绕过**
- 位置：`coach.js` `onRecommendTap`(L204-231) 直跳；`practice-article.js` `onGenerate`(L240-255) 无 `vipCheck('context')`；`cloudfunctions/aiContextArticle` 无服务端校验
- 修复：onGenerate 补 vipCheck 拦截；aiContextArticle 服务端按 openid 校验。

**8. study/review/ai-article-entry 三入口 AI 短文无限生成（免费额度绕过 + 双倍 AI 成本）**
- 位置：`membershipService.js canAccess('article')`(L274-275) 恒返回 `{ok:true,reason:'free'}`；`study.js` `_startBackgroundGenerate`(L1094-1124)、`review.js`(L944-951)、`ai-article-entry`(L48-52) 只判断 `!check.ok` → 永不拦截；且每次生成还触发封面 AI 生图（2 次调用）。
- 修复：三入口统一走与 ai-reader 相同的每日额度记账；额度移入云端原子计数。

**9. 恢复无新旧校验 + 非原子 —— 旧备份覆盖新数据、恢复中断留半恢复状态**
- 位置：`backupService.js` `restore`(L791-949)；settings/profile `onRestore`
- 修复：restore 前对比 backupTime vs 本地最近学习时间，备份更旧时二次确认；改 staging 写入 + 失败回滚。

**10. archiveUserArticle get/delete 越权 IDOR**
- 位置：`cloudfunctions/archiveUserArticle/index.js:67-85`（无 `_openid` 过滤，对比 archiveLearningSession L86-94 有）
- 修复：get/delete 前 `where({_openid, _id})` 校验归属。

---

## 🟠 二、重要问题（建议尽快修复）

### 学习与复习
- **exam 词表批量标记误标"认识"词为"不认识"**：`exam.js` `onRemember/onForgot`(L372/L403) 只 push `{action}` 不记 word → 词表勾选预填恒空 → 批量标记把已筛掉词回收进学习计划（速刷域 S1 + 核心域问题5 同源）。
- **速刷/自测混入未学词**：`quickbrush/quicktest/wordlist` 用 `progress[w.id]` 存在性过滤，而 exam 建计划给全部词写 `stage:0` 条目 → 未学词大量混入（与首页 `stage>=2` 口径不一致）。修复：统一 `stage > 0`（或 `>=2`）。
- **splitIntoParts 份数溢出**：concentrate 模式下 n<组数时 `allParts.length > n`，L811 只补空份不裁剪 → 越界份单词永久不可达。
- **20 小时冷却锚定 plan.createdAt**：`reviewCalc.js getLastStudyTime`(L158) 恒返回 createdAt，第 2 份起学完立即解锁。
- **复习页"上一个"恢复会话后进度回退错误**：`review.js onPrevious`(L1204) 把 `reviewedCount` 写成数组下标，恢复基数>0 时进度条跳回 0。
- **取消复习提醒不同步云端**：`subscribeMessage.js setSubscribed(false)` 只写本地，云端 `subscribed:true` 永不清 → 关闭后仍每天推送；反之设置页开启不写云端 → 显示已开但收不到。
- **无到期词时误显"🎉 今日打卡成功！"假庆祝**：`review.js loadWords` 空列表分支进 showDone。
- **打卡奖励持久化断裂**：本地 `grantVipDays` 的天数下次启动被云端 free 态覆盖；checkinReward 云函数无人调用。
- **补签判定口径不一致**：`canMakeup` 与 `missedDays` 不同 → 完成任务后提示"暂无需补签"；且允许补签"今天"。
- **连续天数三处实现口径不一**（全词库 vs 当前词库；是否含打卡记录）→ 弹窗/海报/报告与足迹页数字不一致。
- **学习页智能加练是死代码**：`_checkSmartRepeat` 要求 `stage>=4` 但学习队列只有 stage=2 的词 → 加练分支不可达，且全程无"巩固练习"提示。

### AI 与数据
- **aiContextArticle 跨用户缓存**：命中返回他人文章，无视当前用户选词/词池 → 语境练习"练了个寂寞" + 污染轮换池。
- **ai-reader 收藏存了 undefined**：`onFavorite` 存 prepared 输出（无 content/sentences）→ 收藏正文为空。
- **completeSession 覆盖 dialogue 历史**：第 5 步对话历史被 `{completed:true}` 整体替换。
- **连续打卡礼包"读取即删除"**：`ai-reader.js _nextPendingGift`(L2009) 读取时删 key → 点"稍后再说"永久丢失 7/14/21 天奖励。
- **sessions.json 截断只处理数组**：learning_sessions_* 是字符串不截断（直传失败）；且真机路径也被无条件截断 → 文章历史只剩 10 篇。
- **initBanks 无鉴权可全量上传** + FILES 与线上 28 词库不一致（缺 10 个词库数据源）。
- **batchFixExamples 无鉴权**：可被任意用户触发 50 次 AI 调用并覆盖共享例句文件（且缺 fix_list.json 部署即崩）。
- **5 个云函数空目录**：syncBanks/uploadBank/wordBank/initApp/seedData 无实现，应删除或标注废弃。

### UI / 适配
- **paywall 夜间模式引用未定义变量 `--color-text-primary`** → 暗色下付费墙文字对比度不足（改 `--color-text`）。
- **coach-fab 夜间模式白色圆死角**（29 页面含协议页）→ 背景改 `var(--color-card)`。
- **coach-fab 拖动边界 rpx/px 不一致**（平板可拖出屏）+ 位置恢复无钳制 + 无 resize 处理。
- **首页弹窗 z-index ≤ TabBar(9999)**：guide-overlay(9998)、complete-mask(9999) 被 TabBar 盖住。
- **study/review 主按钮无防抖**：快速连点跳词。
- **wordlist.js 重复 setTimeout 双启动速刷**（G3）。

---

## 🟡 三、轻微 / 可后续优化（摘选）

- 按钮防抖、TTS 退出不停止（quicktest `_feedbackTimer` 未清理、quickbrush 无 onHide/onUnload、review onHide 未停）
- exam 四子包代码漂移（`_history` 格式不一致）→ 抽公共模块
- `qb_reminded_reviews` 无限增长；`qb_reminded_reviews`/`themeMode` 被 clearAllData 误清
- `_emergencyCleanup` 硬编码 LARGE_BANKS 名单（coca20000 不在名单不被清）
- wordRotation 小词库（<40词）轮换失效；getStreakInfo todayWords 只统计当前词库
- 分享解锁冷启动清错额度 key；getFeedbacks 无鉴权；ttsAudio reportBroken 限权
- 造句挑战分数虚高（`0||5`、失败 +6）；aiSentenceChallenge `join('\\n')` 字面量
- 趋势图合并口径可能高估；速刷/自测不记 daily activity 流水
- 定时提醒云函数未显式配置 TZ 时区（可能偏移 8 小时）
- wordlist 已掌握模式整表渲染无虚拟化；app.json preloadRule 为空
- 平板适配缺失：coach/coach-onboarding/practice-special/grammar-diagram/word-detail-popup
- paywall benefits 对象数组 wx:key="*this" 告警；首页 `.page{overflow:hidden}` 隐藏雷区

---

## ✅ 四、核对通过（无缺陷/设计亮点）

- 7 遍阶段推进（stage 封顶、rolling 复习时间、首学时间）数据逻辑健壮
- 学习页逐词同步提交进度 + onHide/onUnload 强制保存
- 备份路径含 openid、上传服务端取 openid + 文件名白名单、备份不含词库文件
- createOrder 金额服务端定价（不可篡改）、openid 取自上下文、payCallback 事务+幂等（在回调可信前提下）
- 词库版本刷新显式保护自定义词库（v20 事故教训）；缓存损坏自动重下
- 多词库隔离（progress/plan/unknown/hard/contextPool 均按 bankId 分 key）
- 虚拟列表（exam 词表/wordPicker）、perfMonitor 设备分级降级、定时器成对清理（大部分）
- 断网降级友好、本地学习不依赖网络、打卡写入幂等、日历/补签校验较完整
- 自定义 TabBar 高度注入 + tab 页留白、夜间模式变量体系完整（22 页面全覆盖，除已列 S2/G6）
- 打卡海报 AI 整图→Canvas 双轨、QR 三级兜底

---

## 📁 五、涉及修改的文件清单（按修复项分组）

**安全（P0）**
- `cloudfunctions/*/aiProvider.js`（10 个，删除硬编码 Key）
- `cloudfunctions/payCallback/index.js`、`config.json`
- `cloudfunctions/checkinReward/index.js`
- 全部 AI 云函数（加服务端鉴权）：aiGenerateArticle、aiWordDetail、aiGenerateWordDetail、aiDialogue、aiSentenceChallenge、aiStudyCoach、aiTest、aiStudyReport、aiContextArticle
- `cloudfunctions/archiveUserArticle/index.js`
- `cloudfunctions/batchFixExamples/index.js`、`fix_list.json`
- `cloudfunctions/initBanks/index.js`、`banks/` 数据源
- 删除空目录：syncBanks/uploadBank/wordBank/initApp/seedData

**数据安全（P1）**
- `miniprogram/services/dataManager.js`（进度分块、_emergencyCleanup、splitIntoParts、_repairMissingBanks 挂载、clearAllData）
- `miniprogram/utils/storageCleaner.js`（cleanOrphanBanks 保护名单、safeSet、UTF-8 估算、节流）
- `miniprogram/utils/backupService.js`（restore 校验/回滚、sessions 截断、payload 1MB、autoClean 降级）
- `miniprogram/utils/learningSession.js`（互斥锁、completeSession 合并）

**学习/复习/速刷**
- `miniprogram/subpkg_bank1~4/pages/exam/exam.js`（onRemember/onForgot 记 word、showResult 计数、防连点、saveProgress）
- `miniprogram/subpkg_bank1~4/pages/study/study.js`（防抖、智能加练、20h 冷却、part NaN、finishStudy）
- `miniprogram/pages/review/review.js`（onPrevious 计数、空列表假庆祝、onHide 停 TTS）
- `miniprogram/pages/review-list/review-list.js`（标签语义）
- `miniprogram/pages/quickbrush/quickbrush.js`、`quicktest.js`（stage 过滤、定时器清理）
- `miniprogram/pages/wordlist/wordlist.js`（重复 setTimeout、getProgress 传 bankId、虚拟化）
- `miniprogram/utils/reviewCalc.js`（getLastStudyTime、calcNextReview stage-2）
- `miniprogram/utils/wordRotation.js`（小词库阈值）

**付费/打卡/订阅**
- `miniprogram/services/membershipService.js`（服务端鉴权适配、consumeShare 接通、奖励链路）
- `miniprogram/pages/ai-reader/ai-reader.js`（收藏内容、礼包领取后删、分享解锁模式、语法拦截）
- `miniprogram/components/paywall/index.wxss`（--color-text-primary）
- `miniprogram/utils/subscribeMessage.js`（云端取消订阅）
- `miniprogram/services/dataManager.js`（getMakeupInfo 口径、getStreakInfo 跨词库、doMakeup）
- `miniprogram/components/team-sheet/index.js`、`poster-sheet/index.js`

**UI/性能**
- `miniprogram/components/coach-fab/*`（暗色、边界、resize）
- `miniprogram/pages/index/index.wxss`（z-index、死代码）
- `miniprogram/app.json`（preloadRule）
- 平板适配：coach/coach-onboarding/practice-special/grammar-diagram/word-detail-popup

---

## 📌 六、结论

本次审计共发现 **4 个 P0 安全/收入漏洞、6 个 P1 数据丢失/付费绕过、约 20 个重要问题、30+ 轻微问题**。最核心的系统性缺陷是**"本地判定、云端不校验"的付费架构**（改本地 storage 或直接调云函数即可解锁全部付费能力），以及**大词库进度超 1MB 的静默数据丢失**。建议按 P0→P1 顺序修复，其中硬编码 API Key 的吊销/轮换应立即执行（时间敏感）。

*（9 份分域详细报告已保存至 `D:\七遍词\.audit_reports\`，含每个问题的完整复现步骤与修复方案。）*
