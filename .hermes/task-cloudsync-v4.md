# 七遍词小程序 — 云端进度同步（v4）

## 子代理工作方式

**开始工作前先加载以下 skill**，用 `skill_view(name)` 逐一尝试加载。加载成功则获取规范指导，加载失败（已知字节损坏问题）则凭经验按本提示词要求执行。

可用的 coding/wechat 相关 skill 列表：
- `wechat-miniprogram-development` — 微信小程序开发总纲
- `wechat-miniprogram-subagent-prompt-checklist` — 子代理提示词检查清单
- `wechat-miniprogram-batch-edit` — 微信小程序批量修改与数据流验证
- `wechat-cloud-optimization` — 云开发优化（云函数调用、缓存策略）
- `software-development-workflow` — 开发流程（从计划到审查）
- `subagent-prompt-writing` — 子代理提示词撰写规范
- `subagent-delegation-workflow` — 子代理委派工作流
- `miniprogram-batch-audit` — 小程序批量排查工作流
- `skill-wechat-cloud-tts` — TTS 缓存策略
- `third-party-coding-agents` — 第三方编码代理编排

## 背景

跨设备进度同步多次实现但从未真正工作过。前 v1 有 DB 初始化时机 bug（模块加载时执行 wx.cloud.database()，早于 wx.cloud.init()），v2 引入了 openid 依赖和 debounce/dirty 等过度工程，均未生效。本次完全重写，一步到位。

## 需求

手机 A 在七遍词中学习后，换手机 B 打开小程序，能自动同步到最新进度。同时支持多微信号互不干扰。

## 实现方案

### 0. 新建云函数 getOpenId

路径：cloudfunctions/getOpenId/

index.js：
```javascript
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
exports.main = async () => {
  const { OPENID } = cloud.getWXContext()
  return { openid: OPENID }
}
```

package.json：
```json
{
  "name": "getOpenId",
  "version": "1.0.0",
  "main": "index.js",
  "dependencies": { "wx-server-sdk": "~2.6.3" }
}
```

### 1. cloudSync.js（全部重写）

路径：miniprogram/services/cloudSync.js

```javascript
const COLLECTION = 'user_progress'

function _getDB() {
  try { return wx.cloud.database() } catch (e) { return null }
}

let _cachedOpenId = null
async function _getOpenId() {
  if (_cachedOpenId) return _cachedOpenId
  try {
    const { result } = await wx.cloud.callFunction({ name: 'getOpenId' })
    if (result && result.openid) {
      _cachedOpenId = result.openid
      return result.openid
    }
  } catch (e) {}
  try { return wx.getStorageSync('qb_openid') || null } catch (e) { return null }
}

function _docId(bankId, openid) {
  return bankId + '_' + openid
}

async function saveToCloud(bankId, data) {
  const DB = _getDB()
  if (!DB || !bankId || !data) return
  try {
    const openid = await _getOpenId()
    if (!openid) return
    await DB.collection(COLLECTION).doc(_docId(bankId, openid)).set({
      data: { bankId, plan: data.plan || null, progress: data.progress || null, unknownWords: data.unknownWords || null, updatedAt: DB.serverDate() }
    })
  } catch (e) {
    console.warn('[cloudSync] saveToCloud 失败:', bankId, e.errMsg || e.message)
  }
}

async function loadFromCloud() {
  const DB = _getDB()
  if (!DB) return []
  try {
    const openid = await _getOpenId()
    if (!openid) return []
    const { data: rows } = await DB.collection(COLLECTION).where({ _openid: openid }).get()
    return (rows || []).map(r => ({ bankId: r.bankId, plan: r.plan, progress: r.progress, unknownWords: r.unknownWords, updatedAt: r.updatedAt }))
  } catch (e) {
    console.warn('[cloudSync] loadFromCloud 失败:', e.errMsg || e.message)
    return []
  }
}

async function removeFromCloud(bankId) {
  const DB = _getDB()
  if (!DB || !bankId) return
  try {
    const openid = await _getOpenId()
    if (!openid) return
    await DB.collection(COLLECTION).doc(_docId(bankId, openid)).remove()
  } catch (e) {
    console.warn('[cloudSync] removeFromCloud 失败:', bankId, e.errMsg || e.message)
  }
}

module.exports = { saveToCloud, loadFromCloud, removeFromCloud }
```

### 2. dataManager.js — 修改云同步集成部分

#### 2.1 _syncToCloud 函数

找到 function _syncToCloud(bankId)，替换为：

```javascript
function _syncToCloud(bankId) {
  if (!isCloudSyncEnabled()) return
  const plan = getStudyPlan(bankId)
  const progress = getProgress(bankId)
  const unknownWords = getUnknownWords(bankId)
  cloudSync.saveToCloud(bankId, { plan, progress, unknownWords }).catch(() => {})
}
```

#### 2.2 flushCloudSync

```javascript
function flushCloudSync() {
  if (!isCloudSyncEnabled()) return Promise.resolve()
  return Promise.resolve()
}
```

#### 2.3 清理 v2 残留

删除：cloudSync.markDirty、cloudSync.flushAll、cloudSync.setDataSupplier、v2 版的 _ensureOpenId/_getOpenId

#### 2.4 确认开关函数

isCloudSyncEnabled / setCloudSyncEnabled 保留不动

#### 2.5 确认 tryRestoreFromCloud

```javascript
async function tryRestoreFromCloud() {
  if (!isCloudSyncEnabled()) return
  try {
    const remoteRecords = await cloudSync.loadFromCloud()
    if (!remoteRecords || remoteRecords.length === 0) return
    for (const rec of remoteRecords) {
      if (!rec.bankId || !rec.plan) continue
      const localPlan = getStudyPlan(rec.bankId)
      if (!localPlan) {
        saveStudyPlan(rec.plan); if (rec.progress) saveProgress(rec.progress, rec.bankId); if (rec.unknownWords) saveUnknownWords(rec.unknownWords, rec.bankId)
        continue
      }
      const remoteTime = new Date(rec.updatedAt || 0).getTime()
      const localTime = localPlan.updatedAt || 0
      if (remoteTime > localTime) {
        const prev = _currentBankId
        saveStudyPlan(rec.plan); if (rec.progress) saveProgress(rec.progress, rec.bankId); if (rec.unknownWords) saveUnknownWords(rec.unknownWords, rec.bankId)
        _currentBankId = prev
      }
    }
  } catch (e) { console.warn('[dataManager] tryRestoreFromCloud 失败:', e) }
}
```

#### 2.6 导出列表确认

module.exports 包含：tryRestoreFromCloud, flushCloudSync, isCloudSyncEnabled, setCloudSyncEnabled

### 3. app.js

onLaunch 中 wx.cloud.init() 之后确认有：dataManager.tryRestoreFromCloud().catch(() => {})
onHide 中确认有：dataManager.flushCloudSync()

## 验证要求

### 语法校验
node -c <所有修改/新建的 .js 文件>

### 函数导出检查
cloudSync.js 导出 saveToCloud, loadFromCloud, removeFromCloud
dataManager.js module.exports 包含 4 个新函数

### 数据流链路检查（逐条确认）
1. saveStudyPlan → _syncToCloud → cloudSync.saveToCloud
2. saveProgress → _syncToCloud → cloudSync.saveToCloud
3. saveUnknownWords → _syncToCloud → cloudSync.saveToCloud
4. removeStudyPlan → cloudSync.removeFromCloud
5. onLaunch → tryRestoreFromCloud → cloudSync.loadFromCloud

### 负向检查
- 没有模块级 const DB = XXX
- 没有 cloudSync.markDirty / flushAll / setDataSupplier
- 没有 v2 版的 _ensureOpenId / _getOpenId

### 云函数文件检查
- cloudfunctions/getOpenId/index.js 存在且语法正确
- cloudfunctions/getOpenId/package.json 存在

## 特别注意

1. 只修改 cloudSync.js 和 dataManager.js，不要碰其他页面文件
2. 新建 getOpenId 云函数是必须的
3. 不要修改 app.js 中已有的 wx.cloud.init 配置
4. 所有 try-catch 静默降级，不阻塞 UI
5. _currentBankId 在覆盖进度时先保存再恢复
