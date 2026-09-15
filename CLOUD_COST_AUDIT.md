# 云成本审计报告（CLOUD_COST_AUDIT）

> 目标：在**不牺牲用户体验**的前提下降低云开发运营成本。背景：小程序云开发资源点额度约 **4 万点/月**，比较紧张；另有混元 AI 网关调用费。
> 说明：本报告的每条结论都标注了**代码证据（文件:行号）**；凡属估算的地方都明确写了"估算"。

---

## 一、结论摘要（按性价比排序）

| # | 优化项 | 收益 | UX 影响 | 风险 | 状态 |
|---|---|---|---|---|---|
| T1 | 词库下载改为**客户端直连云存储优先**，云函数分块兜底 | 27 个词库全量下载：云函数调用 54 次 → 0；函数内云存储下载 42MB → 0；客户端流量 42MB → 16.1MB | 无（首次下载反而少一次中转） | 低 | 待实施 |
| T2 | `getBank` 云函数**模块级缓存解析结果** | 即使仍走云函数，同一热实例内不再重复"下载整份文件 + 解析" | 无 | 低 | 待实施 |
| T3 | 数据修订**只用单库版本号** `BANK_CACHE_VERSIONS`，不再 bump 全局 `BANK_DATA_VERSION` | 每次数据修订从"全体用户 × 全部词库重下"降到"相关词库 × 相关用户" | 无 | 零 | 机制已就绪（liuxiaoyan 在用），待形成规范 |
| T4 | 词库自动刷新周期 30 天 → 90~180 天 | 减少 2/3 ~ 5/6 的重复下载 | 无（仍有手动刷新入口） | 低 | 待实施 |
| T5 | `genExampleAudio` 加管理员白名单 + 硬上限 | 堵住"可被反复调用遍历 1.9 万条例句、每条一次 TTS + 上传 + 写库"的口子 | 无（该函数前端从不调用） | 低 | 待实施 |
| T6 | 删除无用途的 `aiTest` 云函数 | 去掉一个无鉴权的 AI 网关入口 | 无 | 零 | 待实施 |
| T7 | 轻量函数内存 512MB → 256MB | 这些函数的 GB·秒 直接减半 | 无 | 低 | 待你在控制台确认/调整 |
| T8 | `sendReviewReminder` 定时频率 30 分钟 → 1 小时，并改为按"时间片"精确查询 | 定时调用 1,440 次/月 → 720 次/月，DB 扫描减半 | 若按时间片查询则提醒准点率不变 | 低 | 待实施 |
| T9 | 首次播放音频优先走**有道直链**（需域名已配置） | 省掉每首新词的 1 次云函数调用 + 1 次云存储上传 + 1 次写库 | 无（音质音源不变） | 中（取决于域名与稳定性） | 需你先确认域名 |
| T10 | 归档文章改批量接口 | 一次归档 N 篇：N 次调用 → 1 次 | 无 | 低 | 收益小，暂缓 |
| **T11** | **语境短文生成的轮询**：`practice-article.js:579` 固定 3s × 100 次云函数调用 | 退避轮询（3s→15s 封顶）+ 命中即停：**~100 → ~10 次/篇** | 首屏结果出现时间不变 | 低 | 待实施（单动作最大放大器） |
| **T12** | AI 短文生成的 DB 轮询：`aiArticleService.js:489` 固定 3s × 90 次 | 同样改退避：**90 → 10~20 次 DB 读** | 无 | 低 | 待实施 |
| **T13** | `preloadAudio` **不跳过已有本地缓存的词**（`ttsService.js:555-567`），而 `prefetch`（`:597`）跳过了 | 循环内先判 `_getStorage(w).fileID`，全命中直接 return | **学习/速刷/自测页每翻一词的 1 次 DB 读 → 接近 0** | 无 | 待实施（全项目最高频往返） |
| **T14** | **AI 短文生成失败后待办不清**：`study.js:1150` 写入 `qb_ai_pending_words`，只在非会员(`:1164`)和成功(`:1177`)分支删除 → 失败后**每次进学习页自动重跑一次最贵的 AI 调用** | 失败时写 `{words, attempts, lastTryAt}`，`attempts≥2` 或 1 小时内不再自动重试 | 失败后改为手动重试 | 低 | 待实施（属"可能烧钱"项） |
| **T15** | 考试页**逐词**单条 `prefetch`（`examEngine.js:375`） | 改为与学习页一致的批量窗口（`preloadAndPrefetch(next5, null, {skipDownload:true})`） | 每词 1 次 → 每 5 词 1~2 次（降 ~80%） | 无 | 待实施 |
| **T16** | `aiWordDetail` **单元素数组**调用（`wordDetailManager.js:94-96`，接口本身支持数组），且结果**只存内存不落盘**（全文件无 storage 读写） | 队列防抖后一次 flush 全部词；结果按词落 `wx.setStorageSync`（参照 `etymologyLookup.js` 的 `etymology_ai_cache` 写法） | 标记 10 词：10 → 1 次；老用户重复标记命中缓存 → ~0 | 详解弹窗可能晚 ~1.5s | 低 |
| **T17** | profile `onShow` 每次都拉队伍摘要（`profile.js:101`）；`components/team-sheet/index.js:71` 每次实例化调 `getOpenid`（openid 已被 `membershipService.js:174` 缓存在 `qb_dev_openid`） | 队伍摘要落本地 5 分钟缓存；team-sheet 先读 `qb_dev_openid` | 每次进 profile 省 1~2 次 | 连击数最多滞后 5 分钟 | 低 |
| **T18** | `backupService.getOpenid()`（`:350`）无本地缓存；`_uploadExtras`（`:782`）每次自动备份**无条件上传两份 extras** | openid 复用 `qb_dev_openid`；extras 内容未变（比对长度/哈希）则跳过上传 | 每份学完：3~4 次 → 1 次 | 无 | 低 |
| **T19** | `app.js:601` 的"每天只查一次"标记写在 `if (cloud.has)` **分支内** → 本机无数据且**无云端备份**的用户每次冷启动都会重跑 `getOpenid`+`getTempFileURL`（`backupService.js:398-413`，含整份备份文件下载） | 把 `setStorageSync('qb_restore_check_date', dayKey)` 提到 `.then` 开头无条件执行 | 冷启动省 2~3 次调用 + 一次大文件下行 | 无 | 低 |
| **T20** | 归档文章 `Promise.all` 全量并发（`aiArticleService.js:773`） | 并发上限 2 的队列（复用 `ttsService.js` 的同款落地队列模式） | 峰值并发 N → 2（总次数略降） | 归档稍慢 | 低 |
| **T21** | `aiContextArticle` **鉴权在 poll 分支之前**（`index.js:306-314` 先 `requireMember`，`:317` 才是 poll），于是每次轮询都要多一次会员库读；而 poll 每次还会**真的向云托管 worker 发一次 HTTP**（`:322`） | 把 poll 分支移到鉴权之前（生成时已鉴权过）；轮询侧再配合 T11 的退避 | 每篇长文最多省 ~100 次会员库读 + 把无谓的外部 HTTP 请求拦掉大半 | 无 | 低 |
| **T22** | `ttsArticleAudio`（朗读全文）**循环内逐句查库**（`index.js:118` 在 for 里 `where({hash}).get()`），且每次调用都 `_ensureCollection()`（`:109`）；客户端每批只有 10 句（`ai-reader.js:1990`，上限其实是 100，`:105`） | 进循环前用 `_.in(hashes)` 一次批量查；集合存在性加模块级标记；批大小按实测调大 | 40 句文章：DB 读 40 → 4 次；调用数 4 → 2 次 | 批量增大后首句出声略慢，需实测 | 低 |
| **T23** | `genExampleAudio` 的探测上传用了**时间戳文件名**（`index.js:49` `'_probe_' + Date.now() + '.json'`）→ 每次调用新建一个云存储对象且**从不删除**；每次还全量下载 2.29MB（`:58`） | 改固定文件名 + 模块级前缀缓存（照抄 `getBank/index.js:11-23`） | 该函数若跑到 1.9 万条会累积 ~378 个垃圾探测文件 | 无 | 低 |
| **T24** | `aiWordDetail` 写库 **N+1**（`index.js:34-53`：每个词 1 次 `where().get()` + 1 次 `update/add`；20 词 = 41 次 DB 操作），而同一函数进来时已经查过一遍（`getFromDB`，`:18-31`） | 复用 `getFromDB` 的结果拿到已有 `_id`：有则 `doc(_id).set()`、无则 `add()` | 20 词：41 → ~21 次 DB 操作 | 无 | 低 |
| **T25** | 7 份 `authService.js` 的 `consumeQuota` **每次调用都 `createCollection`**（`aiWordDetail/authService.js:83` 等）→ 非会员的每次 AI 调用多一次集合管理 API 往返 | 加模块级 `_colReady` 标记短路；或改为在 `add` 的 catch 里补建（`aiContextArticle/index.js:271` 已有此写法） | 免费用户每次 AI 调用少一次管理面往返 | 无（更快） | 低 |
| **T26** | **配置不一致**：12 个函数没写进 `cloudbaserc.json`（含热路径的 `getBank`/`getExamples`/`ttsAudio`/`ttsArticleAudio`）；`aiGenerateArticle` 声明 300s，但代码注释里写明**同步调用实际受微信 60s 硬上限**（`aiGenerateArticle/index.js:552` 说明"原默认 4000 max_tokens 会让混元生成超过 55 秒必超时"），`config.json` 又写 90s | 三个来源统一成"实际值"（长任务要么压在 55s 内、要么走 `aiContextArticle` 那套云托管 worker）；纯查询类统一 ≤10s | 避免"AI 已出结果却被打断"的浪费与误判 | 无 | 低（需你先看控制台实际值） |
| **T27** | **词根词缀 AI 结果只缓存在用户手机上**：`etymologyGenerate/index.js:7` 注释"结果缓存到小程序端 Storage"，云端无共享缓存（无任何 collection 读写）→ 同一个词有多少个用户查过，就调用多少次 AI | 云端加一张 `word_etymology` 表（word 主键 + 结果），函数先查表再调 AI，命中直接返回 | 冷门词的 AI 调用从"每用户一次"降到"全平台一次" | 无 | 低 |
| **T28** | AI 短文生成**超时后会自动重跑一次**（`aiArticleService.js:464-472`：错误信息含"超时"且未重试过 → 3 秒后整篇重新生成） | 改成先查 `ai_article_tasks` 任务状态（服务端可能仍在跑并会写入 `status:'done'`，`:592`）；只有任务确实是 `failed` 才重新生成 | 避免一次超时烧两份 AI 额度 | 首篇结果等待可能长一点 | 低 |
| **T29** | **`aiGenerateArticle` 的诊断探针写在鉴权之前**（`index.js:425`），`debug:'real'` 还能自定义 `words` 与 `maxTokens`（`:429-436`） | 加 `ADMIN_OPENIDS` 白名单或环境变量开关 | 堵住"任意用户可直连 AI 烧额度"的入口 | 无 | 低 |
| **T30** | `aiGenerateWordDetail` **只有 `requireMember`，无 `consumeQuota`、无结果缓存**（全文件无 collection 读写） | 补额度校验；加按词的结果缓存 | 付费功能不再被无限刷；同一个词从"每用户每次生成"降到"全平台一次" | 无 | 低 |
| **T31** | **AI 日额度只覆盖 2 个入口**：全项目只有 `aiGenerateArticle/index.js:471`（article/hot，1 次/日）和 `aiStudyCoach/index.js:269`（coach，5 次/日）真正调用了 `consumeQuota`；`aiDialogue`/`aiSentenceChallenge`/`aiGenerateWordDetail`/`aiContextArticle` 只做 `requireMember` → **会员/词库解锁后 AI 无限次** | 给这 4 个入口补 `consumeQuota`（额度按成本定：语境短文最贵、对话最便宜），会员可给"高但有限"的日额度 | 把"会员可无限调用最贵模型"这个结构性敞口收掉 | 正常用户几乎无感（额度设在正常用量的数倍） | 低-中 |
| **T32** | `ttsAudio` 的 `reportBroken` **无鉴权**（`index.js:17-25` 直接 `where({word}).remove()`），且 `word` **无长度上限**（`:10-11`） | `reportBroken` 限频或加签；`word` 加长度/字符校验 | 堵住"删缓存制造全网重下载雪崩""随机长词灌满云存储" | 无 | 低 |
| **T33** | **全项目 0 处 `cloud.deleteFile`**（三个写入点：`ttsAudio:85`、`ttsArticleAudio:128`、`genExampleAudio:163`）→ 音频只增不减 | 对音频目录设生命周期/定期淘汰（注意：删了再播会重新合成，只建议淘汰体量大的整句音频） | 控制容量费用单调增长 | 重听需重新合成 | 中 |
| **T34** | `aiProvider` 默认 `max_tokens: 4000`、`maxRetries: 2`（**重试到 3 次**），9 个 AI 函数里 8 个没显式传上限 | 按用途显式传小值（对话/批改 600~800、详解 1200）；重试只保留网络类错误 | 封住上限、避免失败时 3 倍开销 | 无 | 低 |
| **T35** | `aiContextArticle` 的共享缓存**显式排除当前用户自己的文章**（`index.js:237`），且要求目标词覆盖率 ≥50%（`:239`） | 允许复用"自己 ≥30 分钟前的文章"，或在无其它命中时把自己的旧文章作为兜底（比重新调 hy4 便宜得多） | 老用户重复练习的 hy4 调用估降 60~80% | 同一套词可能拿到与上次相似的文章（用冷却时间折中） | 中 |
| **T36** | `aiStudyCoach` 传 `timeout: 40000` 但 provider 硬编码 30s（`aiStudyCoach/aiProvider.js:30`）→ 30 秒后超时、重试一次，**第一发 token 已花** | provider 尊重传入的 timeout | 消除"超时+重试"的双付 | 无 | 低 |

---

## 二、T1 词库下载放大 2.6 倍（最大单项浪费）

**现状链路**（全部经代码确认）：
1. 前端 `wordBanks.downloadBank()`（`miniprogram/services/wordBanks.js:283-330`）**优先**调用云函数 `getBank`，按 `chunkIndex` 分块串行拉取。
2. 云函数每收到一个分块请求，都会 `cloud.downloadFile(fileID)` **把整份词库文件完整下载并 `JSON.parse` 一遍**，然后只 `slice` 出 2500 个词返回（`cloudfunctions/getBank/index.js:42-58`）。
3. 于是 N 个分块 = N 次云函数调用 + **N 次整份文件下载与解析**。

**实测放大倍数**（本地按真实文件大小与词数计算）：

| 词库 | 大小 | 词数 | 分块数 | 函数内下载 | 直连只需 |
|---|---|---|---|---|---|
| zhuanba | 2073KB | 12197 | 5 | 10.1MB | 2.0MB |
| toefl | 1451KB | 9213 | 4 | 5.7MB | 1.4MB |
| c2 | 1269KB | 7213 | 3 | 3.7MB | 1.2MB |
| ky | 936KB | 6815 | 3 | 2.7MB | 0.9MB |
| …（27 个词库合计） | | | **54 次调用** | **42.0MB** | **16.1MB** |

即：为了交付 16.1MB 的词库数据，实际产生了 **54 次云函数调用** 和 **42MB 的云函数内云存储下载**（放大 2.6×）。

**改法**：把 `downloadBank()` 里两条路径的顺序**对调**——先 `wx.cloud.downloadFile(fileID)` 直连（一次拉完，本地解析），失败再回落现有云函数分块路径。
**可行性证据**：同项目 `miniprogram/utils/staticDataLoader.js:66-78` 一直用"云存储直接下载"作为**首选**路径，注释原文写着"云存储直接下载（CDN 流量，最便宜）"，线上验证有效；且 `getFileMap()`（`wordBanks.js:275-281`）始终能给出 fileID。
**风险**：低——直连失败会自动走原来的云函数路径，等于最坏情况与今天一致。

## 三、T2 给 `getBank` 加模块级缓存

`getBank` 里已有 `_fileIDPrefix` 模块级缓存避免重复探测上传（`cloudfunctions/getBank/index.js:11-23`），把同样的手法用在"解析后的词库数据"上即可：`{ [bankId]: { data, ts } }`，TTL 10 分钟。
**收益**：同一热实例（云函数实例通常存活数分钟）内，同一词库的第 2~N 个分块、以及其他用户的下载，都不再重复下载 + 解析 1~2MB JSON。
**风险**：低（TTL 短，且数据修订本来靠 `BANK_DATA_VERSION` / `BANK_CACHE_VERSIONS` 触发前端刷新）。

## 四、T3 停止"全局版本号"推数据修正（历史包袱，代价很大）

- `miniprogram/services/wordBanks.js:365` 的 `BANK_DATA_VERSION` 已 bump 到 **24**，注释显示历史上为"词库扩容 / 例句重建 / 编码修复 / 释义修订"等内容变更 bump 过约 10 次。
- 每次 bump 会执行 `_invalidateCacheIfNeeded()`（同文件 `376-391`）**清空所有词库缓存**，于是每个用户下次进入都会**重下所有在用的词库**。结合 T1 的放大效应，一次 bump 的账单 ≈ 用户数 ×（几十次云函数调用 + 几十 MB 下载）。
- 本会话新增的 `BANK_CACHE_VERSIONS`（同一文件，含 `'liuxiaoyan': 2`）就是为这个场景设计的：**只清指定词库的缓存**。
- **建议**：今后内容修订一律走 `BANK_CACHE_VERSIONS`；只有"数据结构变更、所有词库都必须重下"时才动全局版本号。

## 五、T4 自动刷新周期

`wordBanks.js:395`：`AUTO_REFRESH_INTERVAL = 30 天`，且 `getBank()` 每次进页面都会判断（`407-409`）。词库是静态数据，内容更新已有版本号机制，30 天重新下载一遍收益很低。
**建议**：改为 90~180 天，保留用户在词库广场手动"刷新"（`forceRefreshBank`，同文件 455-471）。

## 六、T5 一个"可能烧钱失控"的入口：`genExampleAudio`

- `cloudfunctions/genExampleAudio/index.js:105-106`：`exports.main` **没有任何鉴权和调用者校验**，参数 `{ mode='common', limit=50, skip }` 完全由调用方决定。
- 每次调用会：下载整份 `_common_examples.json`（2.4MB）→ 对 `limit` 条例句逐条合成 TTS → 逐条上传云存储 → 逐条写库（`95-97` 判断是否已存在）。
- 传 `skip` 递增即可**遍历全部 1.9 万条例句**；音频按整句合成，文件明显大于单词音频，云存储容量会迅速膨胀。
- 该函数**前端从不调用**（全项目 grep 无调用点），属于纯运维工具。
**改法**：沿用审计里已确立的做法——加 `ADMIN_OPENIDS` 白名单校验（参考 `cloudfunctions/batchFixExamples/index.js:92` 的实现），并把单次上限锁死（例如 `limit ≤ 200`）。

## 七、T6 `aiTest` 是个没用的 AI 入口

`cloudfunctions/aiTest/index.js` 只有一句"测试用例"性质的 AI 调用，无鉴权、无业务用途。建议删除（前端没有任何调用点）。同类建议顺带检查 `etymologyGenerate`（`aiFixExample`、`batchFixExamples` 已在本轮审计中加过白名单）。

## 八、T7 内存配置与函数清单

`cloudbaserc.json` 里 21 个函数的配置（超时/内存）：

| 函数 | 超时 | 内存 | 备注 |
|---|---|---|---|
| aiGenerateArticle | 300s | 1024MB | 长任务，合理 |
| aiContextArticle | 120s | 512MB | 长任务，合理 |
| aiStudyCoach | 60s | 1024MB | 建议核实是否需要 1024MB |
| aiDialogue / aiFixExample / batchFixExamples / aiGenerateWordDetail / aiSentenceChallenge / aiWordDetail / aiStudyReport / genExampleAudio / etymologyGenerate | 60s | 512MB | 可评估降到 256MB |
| **sendReviewReminder / sendTeamReminder / teamService / checkinReward / checkMembership** | 30s | **512MB** | **只做少量 DB 读写，256MB 甚至 128MB 足够** |
| unlockContent | 60s | 256MB | 已是低配 |
| uploadBackupString | 120s | 256MB | 已是低配 |
| initBanks | 300s | 1024MB | 管理操作，合理 |

**计费逻辑**：云函数按"调用次数 + 内存 × 执行时长（GB·秒）"计费。调用次数不变时，把 512MB 降到 256MB 就是把这部分 GB·秒**直接减半**。
⚠️ 注意：`cloudbaserc.json` 只是本地声明，**线上实际配置以控制台为准**；需要你在控制台逐函数确认（或改用 CLI 部署）。

另注：`cloudbaserc.json` 里**缺少**几个前端实际在用的函数声明（`getBank`、`getExamples`、`getWordExample`、`payCallback`、`archiveUserArticle`、`upsertReviewSubscriber`、`createOrder` 等），也就是说这些函数无法通过 CLI 带上超时/内存/环境变量配置，只能靠控制台或 IDE 右键部署。建议补齐（与成本无直接关系，但会影响部署一致性）。

## 九、T8 定时提醒函数

- `cloudfunctions/sendReviewReminder/config.json:6-10`：cron `0 */30 * * * * *` → **每 30 分钟一次 = 48 次/天 ≈ 1,440 次/月**。
- 每次执行都会**分页遍历全部订阅用户**（`index.js:29-51`），再逐个判断是否落在 ±30 分钟窗口内（`49`），命中的才发消息。
- **改法**：(a) 频率降为每 1 小时（调用减半）；(b) 更彻底——给 `review_subscribers` 加一个 30 分钟粒度的 `slot` 字段（如 `20:30`），定时任务只 `where({ subscribed: true, slot: 当前片 })` 查询，**只取真正要发的那几个人**，既不牺牲准点率，又把 DB 读取量降到最低。
- 附带收益：目前每轮都把 `lastSentDate` 逐条更新（`74-76`），改为时间片查询后只有真正发送的用户才会写库。

## 十、T9 音频链路：首次播放的云函数调用能否省掉

现状（`miniprogram/services/ttsService.js` + `cloudfunctions/ttsAudio/index.js`）：
1. 本地文件命中 → 直接播，**零云调用**（最省）。
2. 未命中 → 云端 `word_audio_cache` 查库拿 fileID/tempURL → 播放。
3. 都没有 → 调 `ttsAudio` 云函数：下载有道 mp3 → 上传云存储 → 写库 → 返回链接（`ttsAudio/index.js:84,127`）。
- 关键点：`ttsAudio` 会把**有道直链**一并返回（`directUrl`），前端在重试时已经直接用它播放（`ttsService.js:491-493`）。
- **若 `dict.youdao.com` 已在 mp 后台的"downloadFile 合法域名"里**，就可以把"首次播放"也改成直链优先：省掉每首新词的 1 次云函数调用 + 1 次云存储上传 + 1 次写库，云端的 `word_audio_cache` 只作为后台落盘/兜底。
- **需要你先在后台确认域名配置**；未确认前不建议改动默认顺序（可能变成播放失败）。

## 十一、前端调用热点（逐条核验后的明细）

以下每一条都经我直接读代码确认（不是子代理的转述），标注了证据行号。

### 11.1 语境短文：一次生成最多 100 次云函数调用（T11，单动作最大放大器）

`miniprogram/pages/practice-article/practice-article.js:577-593`：云托管 worker 模式下，页面固定 **3 秒一轮、最多 100 轮**调用 `aiContextArticle {action:'poll'}`。
- 每个用户每生成一篇语境短文，最坏情况 = **100 次云函数调用**（每次都是一次 DB 读 + 512MB 实例的 GB·秒）。
- 正常情况文章 30~120 秒出结果 → 约 10~40 次。
- **改法**：`delay = Math.min(delay * 1.6, 15000)`，并把"总时长上限"作为终止条件（而不是固定轮数）。首屏结果出现时间不变（结果一出现就停），但轮询次数降到 ~10 次以内。

### 11.2 AI 短文：90 次 DB 轮询（T12）

`miniprogram/services/aiArticleService.js:486-499`：同步调用 3 秒超时后进入 DB 轮询，`maxPolls = 90`、`delay = 3000` 固定。改法与 T11 相同（指数退避 + 命中即停）。

### 11.3 每翻一个单词都查一次音频库（T13，最高频往返）

- `miniprogram/subpkg_bank1..4/pages/study/study.js:993-999`：每次 `onRemember()` 都会 `preloadAndPrefetch(后面 3~5 个词)`。
- `miniprogram/services/ttsService.js:555-567 preloadAudio`：按 20 个一批 `DB.collection('word_audio_cache').where({word: _.in(batch)})` 查询，**但对"本地已有 fileID"的词也照查不误**。
- 对照 `ttsService.js:597-603 prefetch`：那里有"本地命中就只预取 tempURL、不查库"的短路——两条路径行为不一致，`preloadAudio` 缺了这一步。
- 另外预取窗口每次只前进 1 个词（`cursor+3 .. cursor+7`），5 个词里 4 个与上一次重叠，重复走同一批查询。
- **改法**：`preloadAudio` 循环内先 `if (_getStorage(w) && _getStorage(w).fileID) { cached++; continue }`，剩余词为空则直接返回；配合窗口去重（记录上次预取到的下标），可把"每词 1 次 DB 读"降到接近 0。

### 11.4 AI 短文生成失败会反复重跑（T14，可能烧钱）

- `study.js:1147-1150`：进入生成流程前把待办词写进 `qb_ai_pending_words`。
- 删除该 key 的地方只有两处：非会员分支（`:1164`）和生成成功分支（`:1177`）。
- **生成失败分支（`:1205`、`:1208`）没有删除** → 于是 `_checkPendingGenerate()`（`:1221-1229`，学习页每次进入都会调用）会再次读到这份待办，**自动重新发起一次 AI 短文生成**。
- 而"短文生成"是整个项目最贵的一次 AI 调用（`aiGenerateArticle`：300s 超时 / 1024MB 内存 / 长 prompt）。超时、限流、网络抖动都可能让用户陷入"每次进学习页重跑一遍"的循环。
- **改法**：失败时写入 `{ words, attempts, lastTryAt }`，`attempts >= 2` 或距上次不足 1 小时则不再自动重试（保留提示条上的手动重试入口 `onArticleBannerTap:1213`）。

### 11.5 考试页逐词预取（T15）

`miniprogram/services/examEngine.js:375` 附近对每个词单独 `ttsService.prefetch(...)` → 每词 1 次 `getTempFileURL` 或 DB 读。学习页已有批量窗口做法，考试页对齐即可（每 5 词 1~2 次）。

### 11.6 单词详解：单元素数组调用 + 不落盘（T16）

- `miniprogram/utils/wordDetailManager.js:93-96`：`data: { words: [{ word, meaning }] }`——云函数接口本身收数组，前端每次只塞 1 个词，于是"标记 N 个词 = N 次云函数调用"（`_processQueue` 最多 3 并发，`:75-82`）。
- 该文件**完全没有 `wx.setStorageSync`/`getStorageSync`**（全文件 grep 无命中）→ `_detailCache` 只在内存，`clear()` 后跨会话全部丢失，同一单词下次仍要重新请求。
- **改法**：(a) 队列防抖后一次 flush 全部待加载词；(b) 结果按词落本地缓存（`etymologyLookup.js` 已有 `etymology_ai_cache` 现成写法可抄）。

### 11.7 每次进"我的"都拉队伍摘要 / 取 openid（T17）

- `pages/profile/profile.js:97-101`：`onShow` 里直接 `this._loadTeamSummary()`，无本地缓存。
- `components/team-sheet/index.js:71`：组件 `created()` 调 `getOpenid`，而 openid 早已被 `membershipService.js:174` 缓存在 `qb_dev_openid`。
- **改法**：队伍摘要落本地并设 5 分钟 TTL；team-sheet 先读 `qb_dev_openid`。

### 11.8 备份链路每次都取 openid、每次都传两份 extras（T18）

- `utils/backupService.js:350` 的 `getOpenid()` 无缓存，`autoBackup` 每次都走一遍。
- `utils/backupService.js:782-783 _uploadExtras`：每次自动备份都无条件上传 `articles.json` + `sessions.json`，即使内容没变（云存储写操作 + 上行流量）。
- **改法**：openid 复用 `qb_dev_openid`；extras 上传前比对内容长度/哈希，未变则跳过。

### 11.9 冷启动的云端恢复检测标记位置不对（T19，小）

`app.js:599-601`：`qb_restore_check_date`（"每天只检测一次"）写在 `if (!cloud || !cloud.has ...) return` **之后**，也就是**只有云端有备份时才会被写入**。本机无数据、云端也没备份的用户每次冷启动都会重跑 `checkCloudBackup()`：`getOpenid` 云函数 + `getTempFileURL` + 甚至下载整份备份文件（`backupService.js:413`）。
**改法**：把写标记提到 `.then` 开头无条件执行。注意 `checkCloudBackup` 明确注释了"不缓存检查结果"（`:394-395`，防止云端文件被删后拿到陈旧结果），别顺手给它加结果缓存。

### 11.10 其它

- `pages/report/report.js:336` 调 `aiStudyReport`（AI 报告）+ `:434` 生成封面图并上传，属用户主动操作，频率可控。
- `quickbrush.js:191` / `quicktest.js:216,274` 同样是"每词/每题一次预取"，与 11.3 修复同一处即可连带受益。
- `utils/exampleFixer.js`、`cloudfunctions/getExamples`、`getWordExample`、`downloadExamples()` 目前**没有任何调用方**（死代码），不会产生费用，但会在审计时干扰判断，建议标注或删除。

## 十二、已经做得不错的部分（别动）

- **会员状态**：`membershipService.js:148` 有 24 小时 TTL 本地缓存，`checkMembership` 每人每天最多 1 次。
- **静态数据**（基础词表/音节表/词根表）：`staticDataLoader.js` 走云存储直连 + 版本号缓存，只在版本变化时下载。
- **公共例句库**：`wordBanks.downloadCommonExamples()` 先试云存储直连（`wordBanks.js:230-237`），云函数只作兜底；兜底路径 `initBanks` 用的是**函数包内置 JSON + require 缓存**（`initBanks/index.js:76-99`），不产生云存储读取。
- **云备份**：按 openid 固定文件名覆盖写（`uploadBackupString/index.js:37` `backup/<openid>/<filename>`），不会无限堆积；备份由学习任务触发（`backupService.js:1195`），不是每次启动。
- **恢复提示**：仅当本机无核心数据时检查，且每天最多一次（`app.js:588-596`）。
- **本会话已完成的音频降本**：学习/复习/速刷/自测/词表不再整份预下载 mp3，改为"批量预取播放链接 + 只为下一个词预落盘"。

## 十三、云函数清单与配置现状（核验结果）

### 13.1 单次调用开销较大的函数（我已逐个读代码确认）

| 云函数 | 谁在调 | 单次调用的云端开销 | 说明 |
|---|---|---|---|
| `getBank` | 每次词库下载（首次 / 30 天刷新） | **下载整份词库 JSON**（最大 2.07MB）+ 冷启动 1 次探测上传（有模块缓存） | 见 T1/T2 |
| `aiContextArticle` | 语境短文生成 + 轮询 | 每次：1 次会员库读（鉴权在 poll 之前）+ poll 时 1 次外部 HTTP | 见 T11/T21 |
| `aiWordDetail` | 每标记一个词 1 次 | 1 次批量读 + **每个词再 1 读 1 写**（N+1） | 见 T16/T24 |
| `ttsArticleAudio` | 朗读全文，每 10 句 1 次 | **循环内逐句 1 次 DB 读** + 每次 `_ensureCollection` | 见 T22 |
| `ttsAudio` | 首次播放某词的兜底 | 命中缓存：1 DB 读 + 1 `getTempFileURL`；未命中：+1 上传 +1 写库 | 全球共享缓存，设计合理 |
| `initBanks` | 公共例句分片兜底 / 静态数据兜底 | `require()` 内置 2.29MB JSON（有 require 缓存） | 见 12.3 |
| `genExampleAudio` | 仅运维手动 | 时间戳探测上传（垃圾文件）+ 全量 2.29MB 下载 + 每条 1 读 1 上传 1 写 | 见 T5/T23 |
| `sendReviewReminder` | 定时器每 30 分钟 | 每次**全表分页扫描**订阅者 | 见 T8 |

### 13.2 `cloudbaserc.json` 配置现状

- 文件结构是顶层 `functions` 数组，共 **21 个函数声明**（不是 `cloudfunction.functions`）。
- **12 个函数没有声明**：`archiveLearningSession`、`archiveUserArticle`、`createOrder`、`getBank`、`getExamples`、`getOpenid`、`getWordExample`、`payCallback`、`queryWord`、`ttsArticleAudio`、`ttsAudio`、`upsertReviewSubscriber`。其中 `getBank`、`ttsAudio`、`ttsArticleAudio` 都在热路径上，却没带上超时/内存/环境变量声明。
- **声明值与 `config.json` 冲突**的例子（`config.json` → `cloudbaserc.json`）：
  - `aiGenerateArticle`：**90s → 300s**（最危险，见 T26）
  - `initBanks`：60s/1024MB → 300s/1024MB
  - `unlockContent`：10s → 60s；`checkMembership`：10s → 30s；`sendReviewReminder`：60s → 30s
  - `aiStudyReport`：60s/**1024MB** → 60s/**512MB**；`aiTest`：30s → 60s；`aiDialogue`：30s → 60s
- **谁说了算**：云函数的实际超时/内存以**控制台**为准；`cloudbaserc.json` 与 `config.json` 只在对应部署方式下生效。所以上面这些冲突值必须先到控制台看实际值，再统一到一处。

### 13.3 包体与冷启动

`cloudfunctions/initBanks/` 目录 **23.4MB**（把 `banks/*.json` 全打在函数包里，含 2.29MB 的公共例句库）。包体越大冷启动越慢，而冷启动时间也按 GB·秒计费。
**建议**：`banks/` 目录按用途拆开（只有 `getStaticData` / `getCommonExamples` 两个 action 需要那些 JSON），或改为从云存储读取 + 模块级缓存；同时保证客户端的云存储直下路径可用（`wordBanks.js:227-241` 已有），让这个云函数只当兜底。

### 13.4 死代码 / 空目录（不产生费用，但干扰判断）

- 本地无任何调用方：`getExamples`、`getWordExample`、`sendTeamReminder`、`getFeedbacks`、`utils/exampleFixer.js`、`wordBanks.downloadExamples()`。
- 12 个空目录：`generateImage-*`×3、`hunyuanImage`、`initApp`、`seedData`、`stats`、`studyPlan`、`syncBanks`、`syncProgress`、`uploadBank`、`wordBank`。
- ⚠️ 其中 `generateImage-ujRnxk` 被 `grammarImageManager.js:57` 调用（空目录只在本地为空，云端可能存在）——**删除任何函数前请先到控制台确认云端是否存在、是否仍被调用**，本报告只覆盖仓库代码。

### 13.5 AI 侧：鉴权与缓存缺口（已逐条核验）

| 问题 | 证据 | 影响 | 改法 |
|---|---|---|---|
| **`aiGenerateArticle` 的诊断探针在鉴权之前** | `cloudfunctions/aiGenerateArticle/index.js:425`：`event.debug === true / 'true' / event.probe === true / event.debug === 'real'` 分支写在主流程鉴权之前；`debug:'real'` 还能带 `event.words` 与 `event.maxTokens`（`:429-436`） | 任意用户可调用它**直接消耗 AI 额度**（极简模式 50 token，real 模式可自定义到很大），且返回模型原文 | 探针分支加 `ADMIN_OPENIDS` 白名单（与 `batchFixExamples`/`initBanks` 同一套），或只在 `process.env.DEBUG_PROBE === '1'` 时开放 |
| **`aiGenerateWordDetail` 既没有额度校验、也没有结果缓存** | 全文件只有 `auth.requireMember(event.bankId)`（`:43`），无 `consumeQuota`；无任何 `collection` 读写（grep 无命中） | 付费功能可被会员无限刷；同一个词被不同用户反复实时生成（每次都真花 AI 钱） | 补 `consumeQuota('wordDetail', N)`；加 `wordDetailsDynamic` 表按「词 + 词性」缓存（词组成分可只影响"融入哪几个词"这一档，可降级为整词缓存） |
| **无鉴权的裸入口函数** | `ttsAudio`、`ttsArticleAudio`、`aiFixExample`、`aiStudyReport`、`aiTest`、`genExampleAudio` 都没有调用者校验（`genExampleAudio` 连 `limit` 上界都没有） | 知道函数名即可反复调用消耗 TTS / AI / 云存储 | 统一走 `authService`（额度或白名单）；`genExampleAudio` 白名单 + `limit` 锁死 |
| **音频云存储无淘汰策略** | 单词音频（`word_audio_cache` → `ttsCache/`）与例句音频（`genExampleAudio` → 另一前缀）只增不减 | 容量费用随时间线性上涨 | 控制台侧定期清理长期未播的音频（注意：删除后再次播放会重新合成，成本反而增加，建议只清理体量特别大的整句音频） |

## 十四、需要你在云控制台核对的三件事

1. **云存储容量与文件数**：`word_audio_cache` 对应的音频文件只会新增不会删除。若已达数百 MB，可考虑对"长期未播放"的音频做淘汰（要权衡：淘汰后再次播放会重新合成，反而多一次成本）。
2. **各函数线上内存/超时**是否与上表一致（尤其那 5 个 512MB 的轻量函数）。
3. **downloadFile 合法域名**是否包含有道（决定 T9）。

---

## 十五、本次已实施的改动（代码已改，待部署）

> 你的两条设计决定已尊重：**会员 AI 无限次**（原 T31）与**语境短文缓存排除本人**（原 T35）**未改动**。

### 15.1 服务端（云函数）

| 函数 | 改动 |
|---|---|
| `ttsAudio` | `reportBroken` 现在必须携带当初实际播放的 `fileID` 且与库中记录一致才允许删除（否则任何人按单词名就能把全网音频缓存删掉，逼所有用户重新合成）；`word` 增加格式与长度校验（≤40 字符、含字母、无控制字符）——原来可传超长随机串灌云存储 |
| `genExampleAudio` | 加 `ADMIN_OPENIDS` 白名单；`limit` 上限锁死 200（原来直接取 `event.limit`，传 99999 即可跑爆全库）；探测文件改为固定名 + 模块级前缀缓存（原来用 `Date.now()` 命名，每次调用新增一个永不删除的垃圾对象） |
| `aiGenerateArticle` | 诊断探针分支加管理员校验，并把 `maxTokens` 封顶 600（原来写在额度校验**之前**，任意用户可用 `debug:'real'` 零额度跑真实生成 prompt 并自定义 maxTokens） |
| `aiFixExample` | 加 `ADMIN_OPENIDS` 白名单（生产无前端调用方，属可被直调的裸 AI 接口） |
| `ttsArticleAudio` | 句子缓存改为循环前一次批量查（原来 100 句 = 100 次 DB 读）；集合存在性加模块级标记（原来每次调用一次管理面 API） |
| `getBank` | 加模块级「已解析词库」缓存（TTL 10 分钟）——原来每个分块请求都完整下载 + parse 整份词库 |
| `aiWordDetail` | 去掉写库 N+1：复用入口处已查到的 `dbMap`，20 词从 41 次 DB 操作降到 ~21 次 |
| `aiContextArticle` | `action:'poll'` 跳过重复鉴权（每篇长文最多轮询 100 次，原来等于白打 100 次会员库读） |
| `aiStudyCoach/aiProvider.js` | 尊重调用方传入的 `timeout`（原来硬编码 30s，传 40000 被忽略 → 超时后重试，第一发 token 白花） |
| `*/authService.js`（7 份） | 额度集合存在性加模块级标记（非会员每次 AI 调用少一次管理面往返） |
| `getExamples` | 探测上传改为固定名 + 模块级前缀缓存（原来每次调用一次云存储写） |
| `cloudbaserc.json` + 各函数 `config.json` | 补齐 12 个缺失声明（21 → 33）；5 个轻量函数内存 512 → 256MB（`sendReviewReminder`/`sendTeamReminder`/`teamService`/`checkinReward`/`checkMembership`）；`aiStudyCoach` 1024 → 512MB、`aiStudyReport` 1024 → 512MB；`aiGenerateArticle` timeout 300 → 60s（微信同步调用硬上限）；两侧文件现已**逐项一致**（脚本复查通过）。**注意**：`sendReviewReminder` 的 timeout 保持 60s 未砍到 30s —— 它要分页扫描全部订阅者并逐个发订阅消息，预算砍半有漏发风险 |

### 15.2 前端

| 位置 | 改动 |
|---|---|
| `services/wordBanks.js` | **词库下载改为客户端直连云存储优先**，失败才回落云函数分块（原来每块都在云函数内重下整份文件：27 个词库 = 54 次调用 + 42MB 函数内下载，实际只需 16.1MB） |
| `services/ttsService.js` | `preloadAudio` 跳过本地已有 fileID 的词（`prefetch` 早有此短路，这里漏了）——学习/速刷/自测每翻一词的 1 次 DB 读降到接近 0；`_reportBroken` 带上 `fileID` |
| `services/aiArticleService.js` | 短文任务轮询改指数退避（3s→15s 封顶 + 总时长预算），最多 90 次 → 正常 5~10 次；归档文章由 `Promise.all` 全量并发改为每批 2 个 |
| `pages/practice-article/practice-article.js` | 语境短文 worker 轮询同样改退避：**最多 100 次云函数调用 → 正常 5~10 次** |
| `services/examEngine.js` | 考试/自测页预取由逐词单条改为每 5 词批量窗口 |
| `subpkg_bank1..4/pages/study/study.js` | AI 短文生成失败后，同一批词最多自动重试 2 次（原来失败保留待办 → 每次进学习页自动重跑一次最贵的 AI 调用） |
| `app.js` | 云端恢复检测的「每天一次」标记改为无条件写入（原来只在"云端有备份"分支写，无备份用户每次冷启动重查） |
| `pages/profile/profile.js`、`components/team-sheet/index.js` | 队伍摘要加 5 分钟本地缓存；openid 先读 `qb_dev_openid`（原来每次进 profile 都打云端） |
| `utils/backupService.js` | `getOpenid` 复用本地缓存（原来每次备份都调一次云函数） |
| `utils/etymologyLookup.js` | 词根词缀改用**本地规则引擎**（与云端函数同源），不再调 `etymologyGenerate` 云函数 |

### 15.3 报告修正

- **原 T27 结论有误**：`etymologyGenerate` 并**不是 AI 函数**，它是纯规则引擎（只有前后缀/词根表，不调模型、不查库、不联网）。因此"加云端共享缓存"没有必要；真正该做的是**前端直接本地计算**（已实施），顺带省掉每次一次云函数调用。

### 15.4 主动跳过（附原因，供你决定）

| 项 | 原因 |
|---|---|
| T34 `aiProvider` 默认 `max_tokens: 4000` / 重试 3 次 | 调小有**输出被截断**的风险（部分函数要吐 20 个词的 JSON），需要真机验证实际输出长度后再改 |
| T30 `aiGenerateWordDetail` 加结果缓存 | 会影响"同一批词每次点开内容不一样"的观感，属产品取舍（成本上确实能省） |
| T22 朗读批大小 10 → 25 | 取决于单句合成耗时，需要实测；批量查库部分已先做 |
| T33 音频云存储淘汰 | 属控制台侧策略，且删除后重听会重新合成（反而多花钱），建议对体量大的整句音频单独评估 |
| T31 会员 AI 额度 / T35 语境短文允许复用自己 | **按你的设计决定保持原样** |

### 15.5 部署提醒

- 需要重新部署的云函数：`ttsAudio`、`genExampleAudio`、`aiGenerateArticle`、`aiFixExample`、`ttsArticleAudio`、`getBank`、`aiWordDetail`、`aiContextArticle`、`aiStudyCoach`、`getExamples`、以及 7 个带 `authService.js` 的 AI 函数。
- ✅ **【已完成 2026-09-14】环境变量 `ADMIN_OPENIDS` 已在 5 个函数上配好**（`genExampleAudio`、`aiFixExample`、`aiGenerateArticle`、`batchFixExamples`、`initBanks`，白名单 = 主号 openid），并同步进 `cloudbaserc.json`。
  原风险：没配的话这几个函数会直接 `return { error: '无权限' }`（`aiGenerateArticle` 只有诊断探针受影响，正常生成不受影响）。
- ✅ **【已完成 2026-09-14】`genExampleAudio` / `aiFixExample` / `aiGenerateArticle` 重新部署**：核查线上代码发现这 3 个函数当时**还没有白名单校验**（配了环境变量也不生效），已部署上线并复核。
  ⚠️ 部署踩坑：本地函数目录无 `node_modules`（.gitignore 排除），`installDependency:true` 在 COS 上传通道不生效 → 会导致 `Cannot find module 'wx-server-sdk'`；须用旧快照依赖重组上传，见 `.tcb_deploy/fix_missing_deps.js`。
- ⚠️ **`ADMIN_OPENIDS` 配好之前，开发者工具里的 `utils/exampleFixer.js`（例句修复工具）会报"无权限"** —— 现已配好，devtools 里可直接用。
- ⚠️ `cloudbaserc.json` 里没有 `permissions` 字段（例如 `createOrder` 可能需要 `auth.code2Session` 之类）。现有声明也都没有这个字段，本次没有擅自添加；若你的部署走 cloudbaserc，请确认控制台里这些函数的 API 权限已单独配好。
- ⚠️ `cloudbaserc.json` / `config.json` 只是**部署声明**，线上实际内存/超时以**云控制台**为准。本次已把两处文件对齐（脚本复查通过），仍需你在控制台核对一次，尤其是被下调内存的那几个轻量函数。
- ⚠️ `getBank` 新增模块级词库缓存（最多保留 3 个词库，TTL 10 分钟）。声明内存 256MB，正常情况下足够；若控制台看到该函数 OOM，把内存提到 512MB 即可。
- 前端改动需上传→审核→发布。

---

*本报告由代码静态审计得出，未经线上流量验证；标注"估算"处为推算值。*
