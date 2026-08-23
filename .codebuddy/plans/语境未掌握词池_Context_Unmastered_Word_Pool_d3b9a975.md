---
name: 语境未掌握词池 Context Unmastered Word Pool
overview: 实现"语境未掌握词池"功能：在语境练习场（及语法专项练习，因其复用同一生成入口）中，自动追踪用户尚未在语境中掌握的单词，生成短文时优先使用这些词，连续 3 次曝光且最终正确填空后移出词池，填错则保留并重置计数。词池数据本地存储、不前端展示，并纳入存储清理保护。核心改动：新增 contextPool 工具模块、practice-article 传参给云函数、aiContextArticle 云函数优先选词、practice-cloze 提交时回写词池。
todos:
  - id: create-context-pool
    content: 新建 miniprogram/utils/contextPool.js：词池存储(qb_context_unmastered_{bankId})与 getPool/getPoolWords/addWord/removeWord/incrementExposureForUsed/applyClozeResults 逻辑
    status: completed
  - id: cloud-priority
    content: 修改 cloudfunctions/aiContextArticle/index.js：解构 priorityWords，候选集池内词优先并入并按 exposures 升序，Prompt 增加优先使用段落，重新部署云函数
    status: completed
    dependencies:
      - create-context-pool
  - id: article-integration
    content: 修改 practice-article.js：onGenerate 前取词池词作 priorityWords 传参，生成成功分支调用 incrementExposureForUsed 累加曝光
    status: completed
    dependencies:
      - create-context-pool
  - id: cloze-writeback
    content: 修改 practice-cloze.js：onSubmit 算完 results 后构造每空对错列表并调用 applyClozeResults 自动播种/毕业/重置
    status: completed
    dependencies:
      - create-context-pool
  - id: storage-protection
    content: 修改 storageCleaner.js：categorize 与孤儿清理跳过名单保护 qb_context_unmastered_ 前缀，确保永不清理
    status: completed
  - id: changelog
    content: 修改 changelog.js：新增 2.0.12 条目说明语境未掌握词池功能
    status: completed
  - id: review
    content: 使用 [skill:code-review-and-quality] 对所有改动文件做代码评审并核对回归
    status: completed
    dependencies:
      - cloud-priority
      - article-integration
      - cloze-writeback
      - storage-protection
      - changelog
---

## 用户需求概述

实现"语境未掌握词池"功能，让语境练习场（及复用同一生成入口的语法专项练习）在生成短文时有意识优先选用用户尚未在语境中掌握的单词，并通过完形填空的填写结果自动校准，形成"反复暴露在语境中 → 掌握后毕业"的闭环。

## 核心功能

- **隐藏式词池（不前端展示）**：本地按词库维护一份"语境未掌握词"清单，存储为 `qb_context_unmastered_{bankId}`（结构 `[{ word, exposures }]`），无独立 UI 列表、不进入七遍词法的学习状态。
- **自动播种**：用户在完形填空中填错的词自动进入词池（零 UI、自举式积累，契合"不前端展示"）。
- **优先选词**：生成短文时把词池内的词作为 `priorityWords` 传给云函数，AI 优先把这些词编入文章。
- **连续曝光计数**：每篇生成且实际被使用的池内词 `exposures++`。
- **毕业/重置规则**：完形提交时，每个空若填错 → 确保入池且 `exposures` 归零（打破连续）；若填对且 `exposures >= 3` → 移出词池（毕业），否则保留。
- **数据保护**：新存储 key 纳入 storageCleaner 核心数据保护（与 `qb_hard_words_` 同级别，永不被清理），并在备份链路默认可备份。
- **更新日志**：新增 2.0.12 条目说明该功能。

## 技术栈

- 微信小程序原生框架（WXML/WXSS/JS），本地存储 `wx.getStorageSync/setStorageSync`。
- 云函数 `aiContextArticle`（Node.js + wx-server-sdk + aiProvider），需重新部署。
- 现有模块范式复用：`wordRotation.js`（词池轮换）、`storageCleaner.js`（qb_hard_words_ 保护写法）、`backupService.js`（`qb_` 前缀默认备份）。

## 实现方案

### 关键决策

1. **词池独立于七遍词法**：词池只记录"语境未掌握"，与 `qb_progress_` 的 stage/7遍状态完全解耦，不读写进度表。
2. **选词优先靠"并入候选集"而非仅 Prompt**：现有云函数 AI 只能从传入的 `unusedWords` 列表选词。池内词可能已轮转到 `usedWords`，若只加 Prompt 约束 AI 会无词可选。因此前端把池内词与 `unusedWords` 合并为候选集（池内词排前），再走上限截断，确保池内词必然入选。
3. **自动播种而非手动标记**：满足"不前端展示"且零额外 UI；后续若需要，可在单词点按弹窗加"标为语境未掌握"入口（本期不做）。
4. **曝光即"在文章中实际出现"**：以云函数返回的 `usedWordsInArticle` 为准累加 `exposures`，而非"生成请求包含"，避免 AI 未实际使用却计数。

### 性能与可靠性

- 词池为小数组（按词库，上限约数十），所有操作 O(n)，无性能风险。
- 存储读写走 `wx.getStorageSync` 同步接口，与项目现有 `wordRotation`/`storageCleaner` 一致。
- 云函数候选合并后总长仍受 `MAX_COVERAGE_WORDS=50` 约束，不增加 AI 生成超时风险；池内词优先占位，剩余额度给普通未使用词。

### 实现要点（防回归）

- `practice-article.js` 仅在生成成功分支（`r.ok && r.data` 且 `wordRotation.markWordsAsUsed` 之后）累加曝光，避免生成失败也计数。
- `practice-cloze.js` 在 `onSubmit` 已算完 `results` 后遍历 `blankWords` 构造 `[{word: blankWords[i].answer, correct: results[i].correct}]`，调用 `applyClozeResults`；`this.data.bankId` 在 onLoad 已三重兜底，可直接使用。
- `storageCleaner.categorize()` 新增 `qb_context_unmastered_` 返回保护类别，孤儿词库清理跳过名单同步包含此前缀（参考 `qb_hard_words_` 写法）。

## 架构与数据流

```mermaid
flowchart TD
    A[practice-article 生成] -->|getPoolWords bankId| B(contextPool)
    B -->|priorityWords| C[aiContextArticle 云函数]
    C -->|usedWordsInArticle| D[生成成功分支]
    D -->|incrementExposureForUsed| B
    E[practice-cloze 提交] -->|results per blank| F[onSubmit]
    F -->|applyClozeResults bankId, list| B
    B -.->|自动播种/毕业/重置| B
```

## Agent Extensions

### Skill

- **code-review-and-quality**
- Purpose: 实现完成后对所有改动文件做多维度代码评审，确认无悬挂引用、逻辑正确、符合现有范式
- Expected outcome: 输出评审结论，确认词池逻辑、云函数选词、存储保护均正确且未破坏既有功能