# 「七遍词」全量审计修复报告

> 修复日期：2026-08 · 基于全量审计（`AUDIT_REPORT.md` + `.audit_reports/` 9 份分域报告）
> 状态：P0×4 / P1×6 / 重要×20 / 轻微×15+ 全部修复完成，44 个文件修改，全部语法检查 + 核心逻辑自测通过

---

## 🔴 P0 安全/收入（4 项，全部完成）

| # | 问题 | 修复 |
|---|------|------|
| P0-1 | 10 个云函数 aiProvider.js 硬编码混元网关管理员 JWT | 全部删除，只留 `process.env.HUNYUAN_API_KEY`；callAI 空 Key 报错。**需你操作：吊销旧 Key + 云函数环境变量配置 HUNYUAN_API_KEY** |
| P0-2 | payCallback 无验签可伪造发货/退款 | 订单必须存在且 pending、openid/商品/金额一致性校验、删除"补建发货"分支、退款以订单 openid 为准 |
| P0-3 | AI 云函数零服务端鉴权 | 新建 `authService.js`（查 membership + 云端原子额度），接入 7 个 AI 云函数（aiGenerateArticle 每日1篇/热点1次、coach 每日5次、context/dialogue/sentenceChallenge/generateWordDetail 会员校验） |
| P0-4 | checkinReward 信任前端 streakDays 可刷 | 服务端封顶365 + 每日1次频控 + 条件更新原子；前端领取后云端落账 + 强制刷新（本地天数不再被覆盖） |

## 🟠 P1 数据/付费/恢复（6 项，全部完成）

| # | 问题 | 修复 |
|---|------|------|
| P1-5 | 大词库 progress 超单 key 1MB 静默丢失 | 进度改走 bankStorage 分块（getProgress/saveProgress/getProgressLite/removeStudyPlan 适配；备份收集用 readChunked 拼装、恢复用 writeChunked、debugPanel 适配） |
| P1-6 | cleanOrphanBanks 误删自定义词库 | 保护 qb_custom_banks 列表 + qb_bank_custom_*/qb_bank_marked_* 前缀永不清理 |
| P1-7 | 语境练习场付费墙可绕过 | practice-article onGenerate 前端 vipCheck + 服务端 authService 双保险 + PAYWALL/QUOTA 友好提示 |
| P1-8 | study/review/ai-article-entry 无限生成 | 服务端原子限额（P0-3）+ 三入口 QUOTA/PAYWALL 提示（study×4/review/ai-article-entry） |
| P1-9 | 恢复无新旧校验 + 非原子 | 备份早于本地 → needConfirm 二次确认（展示双方时间）；核心 key 失败快照回滚 |
| P1-10 | archiveUserArticle IDOR | get/delete 增加 `where({_id, _openid})` 归属校验 |

## 🟡 重要问题（20 项，全部完成）

**学习/复习/速刷**
- exam 批量标记误标"认识"词（onRemember/onForgot 记录 word，4 分包）
- exam 最后一词"不认识"计数少 1 + 结果页防连点（4 分包）
- exam 批量标记结果落盘（G4）+ 跳过筛选取消还原快照（4 分包）
- 速刷/自测/词表混入未学词（stage>0 过滤统一）
- splitIntoParts 份数溢出（越界份单词永久不可达）
- 20 小时冷却锚定 plan.createdAt（写入 lastStudyTime + reviewCalc 优先读取）
- 复习页"上一个"恢复会话后进度回退错误
- calcNextReview stage-2 被修成"立即到期"
- 复习空列表误显"🎉 今日打卡成功"（独立空态视图）
- 学习页智能加练死代码（改"巩固复习"触发 + 提示文案，4 分包）
- 复习提醒订阅云端不同步（setSubscribed 同步 upsert；云函数支持 subscribed:false）

**打卡/统计**
- 补签 canMakeup 与 missedDays 不一致（任务白做）
- 允许补签"今天"（拦截 + 缺卡扫描排除今天）
- 连续天数三处口径不一（streakCalculator 注入打卡记录）

**AI 功能**
- aiContextArticle 跨用户缓存（目标词覆盖率 ≥50% 校验）
- ai-reader 收藏内容为空（_rawArticle 序列化）
- 连续打卡礼包"读取即删除"（领取成功后才删）
- 语法专项对免费用户可用（isPro/hasBankUnlock 判断）
- 分享解锁冷启动清错 key（双 key 保守清除）
- completeSession 覆盖 dialogue 历史（合并保留）

**云函数/数据管理**
- batchFixExamples 无鉴权 + 缺 fix_list.json 崩溃（管理员白名单 + 降级）
- initBanks 全量上传无鉴权（管理员校验）
- sessions.json 截断只处理数组 + 真机被误截（仅 devtools 截断 + 字符串数组支持）
- 5 个空云函数目录删除（syncBanks/uploadBank/wordBank/initApp/seedData）

## ⚪ UI/轻微问题（15+ 项，全部完成）

- paywall 夜间模式未定义变量 `--color-text-primary` → `--color-text`
- coach-fab 夜间白色圆（`var(--color-card)`）+ 拖动边界 rpx/px 换算 + 恢复钳制
- 首页弹窗 z-index ≤ TabBar（guide/complete/bank-switch → 10000）
- wordlist 重复 setTimeout 双启动速刷
- study×4/review 主按钮防抖（快速连点跳词）
- quicktest `_feedbackTimer` 未清理 + quickbrush 无 onHide/onUnload 停 TTS
- review onHide 未停 TTS
- clearAllData 残留标记词进度（前缀匹配）+ 误清 themeMode（保留）
- `qb_reminded_reviews` 无限增长（截断 200）
- review onToggleMark 死代码分支（防御性 return）
- wordRotation 小词库轮换失效（阈值 min(40, totalWords)）
- getStreakInfo todayWords 跨词库统计

---

## 📁 修改文件清单（44 个）

**云函数（14）**：aiGenerateArticle、aiContextArticle、aiDialogue、aiSentenceChallenge、aiStudyCoach、aiGenerateWordDetail、aiWordDetail（+各 authService.js）、payCallback、checkinReward、archiveUserArticle、batchFixExamples、initBanks、upsertReviewSubscriber

**前端 JS（16）**：dataManager、backupService、storageCleaner、debugPanel、learningSession、subscribeMessage、reviewCalc、streakCalculator、wordRotation、aiArticleService、coach-fab、ai-article-entry、ai-reader、settings、profile、review、quickbrush、quicktest、wordlist、index、practice-article + subpkg_bank1~4 的 exam.js/study.js

**样式/配置**：paywall/index.wxss、coach-fab.wxss、index.wxss、review.wxml、review.wxss

---

## 📌 待你操作的事项

1. **【必须】吊销/轮换混元网关旧 JWT**（10 个云函数曾硬编码，源码已删，但 Key 本体已泄露）
2. **【已完成 2026-09-14】云函数环境变量配置**：`ADMIN_OPENIDS` 已写入 5 个管理/运维函数并回读校验通过
   （`genExampleAudio`、`aiFixExample`、`batchFixExamples`、`initBanks`、`aiGenerateArticle`；白名单 = 主号 openid）。
   `HUNYUAN_API_KEY` 本就在线上，本次写入时已合并保留、未被覆盖。
   同步在 `cloudbaserc.json` 里声明，避免以后 CLI 部署时被清掉。执行脚本：`.tcb_deploy/set_admin_openids.js`
3. **【部分已完成 2026-09-14】重新部署改过的云函数**
   - ✅ 已部署（白名单原先没上线，配了等于没配）：`genExampleAudio`、`aiFixExample`、`aiGenerateArticle`
   - ✅ 线上本就有白名单、无需部署：`batchFixExamples`、`initBanks`
   - ⚠️ 踩坑记录：本地 `cloudfunctions/<fn>/` 下**没有 `node_modules`**（.gitignore 排除），
     用 `updateFunctionCode({installDependency:true})` 直接部署会**丢掉依赖** → 线上报
     `Cannot find module 'wx-server-sdk'`。正确做法见 `.tcb_deploy/fix_missing_deps.js`：
     用「线上旧快照里的 node_modules + 本地源码」重组目录再上传（部署后代码体积约 8MB 即说明依赖已带上）。
   - ✅ 已全部部署（2026-09-14 21:18~21:28，共 13 个）：aiContextArticle、aiDialogue、aiSentenceChallenge、aiStudyCoach、aiGenerateWordDetail、aiWordDetail、aiStudyReport、checkinReward、archiveUserArticle、ttsAudio、ttsArticleAudio、getBank、getExamples
     - 部署前先下载线上包逐文件对比，确认差异**只包含审计里的定向修复**（`authService.js` 额度集合标记短路、`aiProvider.js` 尊重调用方 timeout、`ttsAudio` reportBroken 校验、`getBank`/`getExamples` 模块级缓存、`ttsArticleAudio` 批量查库等），无半成品
     - `payCallback`、`upsertReviewSubscriber` 本地与线上本就一致，未重复部署
     - 部署后冒烟验证：13 个函数全部正常加载模块（返回"无登录态/缺少参数"等业务错误，无 `Cannot find module`）；`getBank` 用 `bswx` 实测返回完整词库（1868 词），热路径正常
   - ⬜ **可选未落实**：`config.json` / `cloudbaserc.json` 里声明的**内存下调**尚未应用到线上（属省钱优化，非必需，且有不小的 OOM 风险，故未擅自执行）：
     `aiStudyCoach` 1024→512MB、`checkinReward` 512→256MB、`archiveUserArticle` 512→256MB。
     其余超时项线上值均 ≥ 声明值，无需调整。要改再单独说。
4. **【建议】真机回归测试**：大词库（专八）学习 → 进度保存、付费流程（下单→支付→回调发货）、分享解锁、打卡奖励领取
5. **【建议】确认云端集合**：ai_usage（额度计数）、reward_claims（打卡频控）会在首次调用时自动创建
