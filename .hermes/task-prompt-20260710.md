# 七遍词小程序 - 批量修改任务

## 任务概述

对七遍词小程序进行 3 个方面的修改：
1. **TTS语音优化** — 学习页/复习页进入时批量预加载 tempURL，解决切词后语音延迟
2. **进度跨设备同步** — 利用云开发数据库，实现进度在不同设备间的同步
3. **词库名称修正** — 互换「小学核心词」和「中考核心词」名称

---

## 一、TTS 语音优化（预加载）

### 涉及文件
- `miniprogram/services/ttsService.js`
- `miniprogram/subpkg_bank1/pages/study/study.js`（和 bank2/bank3/bank4 的 study.js — 四个分包都有同名文件，全部修改）
- `miniprogram/pages/review/review.js`

### 修改内容

#### 1.1 在 ttsService.js 新增方法 `prefetchTempUrls(words)`

**功能**：批量预取一批单词的 tempURL 到内存缓存 `_tempUrlCache`。

**逻辑**：
```
输入：words = ['apple', 'book', 'cat', ...]
输出：无（仅填充缓存）

步骤：
1. 遍历 words，对每个词调用 _getStorage(word)
2. 若 storage 中有 {fileID, tempURL} 且 tempURL 未过期 → 直接 _setCachedTempURL(fileID, tempURL)
3. 若 storage 中有 fileID 但无 tempURL（或已过期）→ 收集 fileID
4. 对收集到的 fileID，调用一次 wx.cloud.getTempFileURL({ fileList: [...] }) 批量换取
   （注意：wx.cloud.getTempFileURL 支持一次传多个 fileID）
5. 将返回的 tempURL 存入内存缓存 _tempUrlCache 和 localStorage
6. 对于 storage 中完全没有记录的词 → 跳过（后续走正常 L2 云函数流程）
```

**关键约束**：
- 不触发 ttsAudio 云函数（只拿已有缓存的 tempURL，不下载新词）
- 不阻塞 UI（async 后台执行）
- 调用频率控制：不要短时间内重复调用

#### 1.2 在 study.js 的 loadWords() 末尾触发预加载

在 `loadWords()` 函数中，**在成功加载单词列表之后**，调用预加载：

```javascript
// 在 loadWords 末尾，数据加载完成后：
// 后台预加载整份单词的 tempURL
const wordsToPrefetch = this._allWords.map(w => w.word)
ttsService.prefetchTempUrls(wordsToPrefetch).catch(() => {})
```

位置：放在 `this._allWords` 赋值之后、UI 渲染完成之前或之后（async 不阻塞）。

#### 1.3 在 study.js 的 onRemember() 中预取下一个单词

在 `onRemember()` 中，当用户点击"记得了"切换到下一个单词时：
```javascript
// 在切词后，后台预取之后第 3~5 个单词的 tempURL
const prefetchStart = this._cursor + 3
const prefetchCount = 5
const upcomingWords = this._allWords
  .slice(prefetchStart, prefetchStart + prefetchCount)
  .map(w => w.word)
if (upcomingWords.length > 0) {
  ttsService.prefetchTempUrls(upcomingWords).catch(() => {})
}
```
注意：确保 `prefetchStart` 不超过数组长度。

#### 1.4 在 review.js 的 loadWords() 末尾触发预加载

与 study.js 相同逻辑，在 `loadWords()` 加载完成单词列表后，预加载这批词的 tempURL。

```javascript
// 加载完 words 后，后台预加载
const wordsToPrefetch = (this.data.words || []).map(w => w.word)
ttsService.prefetchTempUrls(wordsToPrefetch).catch(() => {})
```

位置：在 `this.setData({ words, ... })` 之后，或再往后一点。

---

## 二、进度跨设备同步

### 涉及文件
- `miniprogram/services/dataManager.js`
- `miniprogram/services/cloudSync.js`（新建）
- `miniprogram/app.js`（启动时加载云端数据）

### 2.1 新建 cloudSync.js

**功能**：封装云数据库的读写操作，提供 save/load 接口。

```javascript
// cloudSync.js 设计
const DB = wx.cloud.database()
const COLLECTION = 'user_progress'

/**
 * 保存进度到云端
 * @param {string} bankId
 * @param {object} data - { plan, progress, unknownWords }
 */
async function saveToCloud(bankId, data) {
  // 用 _openid + bankId 作为复合主键
  // 使用 set 方法（存在则覆盖，不存在则创建）
  // 每条记录结构：{ bankId, plan, progress, unknownWords, updatedAt: db.serverDate() }
}

/**
 * 从云端读取所有词库的进度
 * @returns {array} [{ bankId, plan, progress, unknownWords }]
 */
async function loadFromCloud() {
  // 查询当前用户的所有进度记录
  // 按 updatedAt 降序排序
}

/**
 * 删除云端进度（重置词库时调用）
 * @param {string} bankId
 */
async function removeFromCloud(bankId) {
  // 删除该 bankId 的记录
}

module.exports = { saveToCloud, loadFromCloud, removeFromCloud }
```

### 2.2 修改 dataManager.js

在以下写操作后追加云端同步（async，不 await，不阻塞 UI）：
- `saveStudyPlan(plan)` → 调用 `cloudSync.saveToCloud(bankId, data)`
- `saveProgress(progress, bankId)` → 同上
- `saveUnknownWords(words, bankId)` → 同上
- `removeStudyPlan(bankId)` → 调用 `cloudSync.removeFromCloud(bankId)`

注意：
- cloudSync 调用失败不能影响本地操作（catch 静默处理）
- 避免频繁写入（可在 setTimeout 中延迟 2 秒再同步，或只在 onHide 时同步）

**启动加载机制**（在 dataManager.js 新增）：

```javascript
/**
 * 尝试从云端恢复进度（小程序启动时调用）
 * 云端版本比本地新才覆盖，否则保留本地
 */
async function tryRestoreFromCloud() {
  const cloudData = await cloudSync.loadFromCloud()
  if (!cloudData || cloudData.length === 0) return
  
  for (const item of cloudData) {
    const { bankId, plan, progress, unknownWords, updatedAt } = item
    if (!bankId) continue
    
    // 检查本地是否存在
    const localPlan = getStudyPlan(bankId)
    const localUpdatedAt = localPlan ? localPlan.updatedAt || 0 : 0
    const cloudTime = new Date(updatedAt).getTime()
    
    if (cloudTime > localUpdatedAt) {
      // 云端更新 → 覆盖本地
      if (plan) saveStudyPlan(plan)
      if (progress) saveProgress(progress, bankId)
      if (unknownWords) saveUnknownWords(unknownWords, bankId)
    }
    // 否则保留本地（本地更新）
  }
}
```

### 2.3 修改 app.js

在 `onLaunch` 中调用云端恢复：

```javascript
// app.js onLaunch
const dataManager = require('./services/dataManager')
// 异步尝试从云端恢复进度
dataManager.tryRestoreFromCloud().catch(() => {})
```

### 2.4 离线降级

- 所有云端操作都包在 try-catch 中，失败时静默降级
- 用户始终优先读写本地 storage，云端是副本
- 无网络时功能完全正常，有网时自动同步

---

## 三、词库名称互换

### 涉及文件
1. `cloudBanks/xiaoxue.json` — 改 `name` 为 "中考核心词"
2. `cloudBanks/zhongkao.json` — 改 `name` 为 "小学核心词"
3. `cloudfunctions/initBanks/banks/xiaoxue.json` — 同上
4. `cloudfunctions/initBanks/banks/zhongkao.json` — 同上
5. `cloudfunctions/initBanks/banks/_index.json` — 互换 name 字段
6. `cloudBanks/_index.json` — 互换 name 字段
7. `miniprogram/services/wordBanks.js` — 互换 BANK_META 中 xiaoxue 和 zhongkao 的 name

### 兼容处理

在 dataManager.js 新增版本迁移：

```javascript
// 版本号
const NAME_FIX_VERSION = 1
const NAME_FIX_KEY = 'qb_name_fix_v1'

function migrateBankNames() {
  try {
    const done = wx.getStorageSync(NAME_FIX_KEY)
    if (done) return
  } catch (e) {}
  
  // 遍历所有 studyPlan，修正 xiaoxue/zhongkao 的 bankName
  const allPlans = getAllStudyPlans()
  for (const { bankId, plan } of allPlans) {
    if (bankId === 'xiaoxue' && plan.bankName === '小学核心词') {
      plan.bankName = '中考核心词'
      saveStudyPlan(plan)
    } else if (bankId === 'zhongkao' && plan.bankName === '中考核心词') {
      plan.bankName = '小学核心词'
      saveStudyPlan(plan)
    }
  }
  
  try { wx.setStorageSync(NAME_FIX_KEY, true) } catch (e) {}
}
```

在 `app.js onLaunch` 或 `dataManager` 模块初始化时调用 `migrateBankNames()`。

---

## 验证要求（子代理必须执行）

1. **JS 语法校验**：对所有修改过的 .js 文件执行 `node -c <文件路径>` 检查无语法错误
2. **JSON 格式校验**：对所有修改过的 .json 文件执行 `python -c "import json; json.load(open(...))"` 检查格式正确
3. **数据流完整性检查**：
   - 确认 `prefetchTempUrls` 方法在 `ttsService.js` 中正确导出
   - 确认 `study.js` 和 `review.js` 中正确调用
   - 确认 `cloudSync.js` 导出的函数名与 `dataManager.js` 中调用的匹配
   - 确认 `app.js` 中调用的 `tryRestoreFromCloud` 存在
4. **名称互换检查**：确认所有 7 个文件中的 name 都已互换，且 `wordBanks.js` 中的 `BANK_META` 也修改
5. 确认兼容迁移 `migrateBankNames` 已正确实现

## ⚠️ 特别注意

1. **不要改动词库的 id、文件名、fileID 路径**——只改 JSON 内部的 name 字段
2. **不要修改 exam.js**——本次不涉及
3. **所有云端操作必须 try-catch**——离线时不能崩溃
4. **不要增加新的云函数**——所有云端操作都使用客户端 SDK（`wx.cloud.database()` 和 `wx.cloud.getTempFileURL`）
5. 周知用户：修改后需要在微信开发者工具上传云函数（`initBanks` 云函数）重新初始化云端词库索引
