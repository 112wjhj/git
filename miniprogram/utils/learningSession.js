/**
 * 学习流管理 — 本地有限保留 + 云端归档
 * ─────────────────────────────
 * ★ 一个学习流 = 5步：AI短文→精读→完形填空→造句→对话
 *
 * ★★ 存储策略：
 *   本地 learning_sessions_{bankId} 最多保留 20 个完整数据
 *   超出 20 个时，最早的 completed 上传到云数据库 user_sessions 集合，本地删除
 *   in_progress 的不被清理（用户正在学习）
 *   上传失败保留本地，下次启动时重试
 *   查看更早的学习流从云端按需下载
 *
 * ★ 旧数据兼容：migrateAllOldSessions 处理 learning_sessions_index_* 等旧格式
 */

var STORAGE_PREFIX = 'learning_sessions_'
var LOCAL_MAX = 20  // ★ 本地保留上限

function getKey(bankId) {
  return STORAGE_PREFIX + bankId
}

function _getStorageCleaner() {
  try { return require('./storageCleaner') } catch (e) { return null }
}

function _safeSet(key, value) {
  var sc = _getStorageCleaner()
  if (sc) sc.safeSet(key, value, { silent: true })
  else { try { wx.setStorageSync(key, value) } catch (e) {} }
}

// ====== 本地数据读写 ======

/** 获取所有学习流（本地保留的完整数据） */
function getSessions(bankId) {
  try {
    var list = wx.getStorageSync(getKey(bankId))
    if (!list) return []
    if (typeof list === 'string') list = JSON.parse(list)
    // 按创建时间倒序（最新在前）
    list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
    return list
  } catch (e) { return [] }
}

/** 获取当前未完成的学习流（取第一个 in_progress） */
function getCurrentSession(bankId) {
  var list = getSessions(bankId)
  for (var i = 0; i < list.length; i++) {
    if (list[i].status === 'in_progress') return list[i]
  }
  return null
}

/** 创建新学习流 */
function createSession(bankId) {
  var session = {
    sessionId: 'ls_' + Date.now(),
    bankId: bankId,
    status: 'in_progress',
    currentStep: 1,
    article: null,
    notes: {},
    cloze: { completed: false, sets: [] },
    sentence: { completed: false, challenges: [] },
    dialogue: { completed: false, history: [] },
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
  _saveSession(bankId, session)
  console.log('[learningSession] 创建学习流:', session.sessionId)

  // ★ 创建后检查数量，超出上限时归档最早的
  _checkAndArchive(bankId)

  return session
}

/** 更新学习流（合并字段并保存） */
function updateSession(bankId, sessionId, updates) {
  var list = getSessions(bankId)
  for (var i = 0; i < list.length; i++) {
    if (list[i].sessionId === sessionId) {
      Object.assign(list[i], updates)
      list[i].updatedAt = Date.now()
      break
    }
  }
  _safeSet(getKey(bankId), JSON.stringify(list))
  console.log('[learningSession] 更新学习流:', sessionId, '| 步骤:', updates.currentStep || '?')
}

/** 保存文章到学习流（第1步完成） */
function saveArticle(bankId, sessionId, article) {
  updateSession(bankId, sessionId, {
    article: {
      title: article.title || '',
      content: article.content || '',
      sentences: article.sentences || [],
      coreWords: article.coreWords || [],
      usedWords: article.usedWords || [],
      grammarHighlights: article.grammarHighlights || [],
      tenseHighlights: article.tenseHighlights || [],
      sentencePatterns: article.sentencePatterns || [],
      usedWordBanks: article.usedWordBanks || null,   // ★ 跨词库：词→所属词库映射（完形词池归位用）
      requestedClozeWords: article.requestedClozeWords || [],   // ★ 阅读页指定的完形练习词（进入完形优先挖空）
      genre: article.genre || null,
      lifeStory: article.lifeStory || null,
      bankId: bankId || ''  // ★ 内嵌 bankId：学习流恢复时子页面（完形填空等）依赖它定位存储键
    },
    currentStep: 2
  })
}

/** 保存笔记到学习流（第2步完成） */
function saveNotes(bankId, sessionId, notes) {
  updateSession(bankId, sessionId, {
    notes: notes,
    currentStep: 3
  })
}

/** 保存完形填空结果（第3步完成） */
function saveCloze(bankId, sessionId, clozeData) {
  updateSession(bankId, sessionId, {
    cloze: { completed: true, sets: clozeData || [] },
    currentStep: 4
  })
}

/** 保存造句结果（第4步完成） */
function saveSentence(bankId, sessionId, sentenceData) {
  updateSession(bankId, sessionId, {
    sentence: { completed: true, challenges: sentenceData || [] },
    currentStep: 5
  })
}

/**
 * ★ 完成学习流（第5步完成）
 * 更新状态 → 检查数量 → 超限归档
 */
function completeSession(bankId, sessionId) {
  // ★ 修复（审计 AI短文域一般10）：合并保留已有 dialogue（含 history 对话内容）——
  //   原来用 {completed:true} 整体替换会把第 5 步对话历史全部清空，回看已完成学习流看不到对话
  var existing = null
  try {
    var list = getSessions(bankId)
    for (var i = 0; i < list.length; i++) {
      if (list[i].sessionId === sessionId) { existing = list[i]; break }
    }
  } catch (e) {}
  var dialoguePatch = { completed: true }
  if (existing && existing.dialogue && typeof existing.dialogue === 'object') {
    for (var k in existing.dialogue) dialoguePatch[k] = existing.dialogue[k]
  }
  updateSession(bankId, sessionId, {
    dialogue: dialoguePatch,
    status: 'completed',
    currentStep: 5,
    completedAt: Date.now()
  })
  console.log('[learningSession] 学习流完成:', sessionId)

  // ★ 完成后检查数量，超出上限时归档最早的
  _checkAndArchive(bankId)
}

/** 内部：保存单个 session（创建时用） */
function _saveSession(bankId, session) {
  var list = getSessions(bankId)
  list.unshift(session)
  _safeSet(getKey(bankId), JSON.stringify(list))
}

// ====== 数量检测 + 云端归档 ======

/**
 * ★★ 检查本地数量，超出上限时上传最早的 completed 到云端 ★★
 *
 * 流程：
 *   1. 统计本地学习流数量
 *   2. 如果 > LOCAL_MAX，找出最早的 completed
 *   3. 逐个上传到云端 user_sessions 集合
 *   4. 上传成功后从本地删除
 *   5. 上传失败保留本地，下次启动时重试
 */
// ★ 模块级归档锁：防止 onLaunch/onHide/定时/创建/完成 并发触发重复归档
var _archiving = false

function _checkAndArchive(bankId) {
  // ★ 并发防护：已有归档流程在跑，跳过本次触发
  if (_archiving) {
    console.log('[learningSession] 归档进行中，跳过并发触发:', bankId)
    return
  }
  _archiving = true

  var releaseLock = function () { _archiving = false }

  try {
    var list = getSessions(bankId)
    if (list.length <= LOCAL_MAX) { releaseLock(); return }

    // 分离 in_progress 和 completed
    var inProgress = []
    var completed = []
    for (var i = 0; i < list.length; i++) {
      if (list[i].status === 'in_progress') {
        inProgress.push(list[i])
      } else {
        completed.push(list[i])
      }
    }

    // completed 按创建时间正序（最早的在前）
    completed.sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0) })

    // 需要清理的数量
    var toRemoveCount = list.length - LOCAL_MAX
    if (toRemoveCount <= 0) { releaseLock(); return }

    // 取最早的 toRemoveCount 个 completed
    var toArchive = completed.slice(0, toRemoveCount)
    if (toArchive.length === 0) {
      // 没有 completed 可清理（全是 in_progress），跳过
      console.log('[learningSession] 本地超限但无可归档的 completed | in_progress:', inProgress.length)
      releaseLock()
      return
    }

    console.log('[learningSession] 本地超限 | 总数:', list.length, '| 上限:', LOCAL_MAX, '| 待归档:', toArchive.length)

    // 逐个上传云端，成功后从本地删除
    var remaining = toArchive.length
    var archivedIds = []

    toArchive.forEach(function (session) {
      _uploadToCloud(session, function (ok) {
        if (ok) {
          archivedIds.push(session.sessionId)
          console.log('[learningSession] 归档成功:', session.sessionId)
        } else {
          console.warn('[learningSession] 归档失败，保留本地:', session.sessionId)
        }
        remaining--
        if (remaining === 0) {
          // 全部完成后，从本地删除已归档的
          if (archivedIds.length > 0) {
            _removeFromLocal(bankId, archivedIds)
          }
          // ★ 所有上传完成，释放归档锁（上传是异步回调，锁不能在函数返回时释放）
          releaseLock()
          console.log('[learningSession] 归档流程结束，锁已释放')
        }
      })
    })
  } catch (e) {
    // 同步异常也要释放锁，避免锁死后续归档
    console.warn('[learningSession] _checkAndArchive 异常:', e && e.message || e)
    releaseLock()
  }
}

/** 上传单个 session 到云端（upsert，旧版兼容 archive） */
function _uploadToCloud(session, callback) {
  wx.cloud.callFunction({
    name: 'archiveLearningSession',
    data: { action: 'upsert', session: session },
    success: function (res) {
      var result = res.result || {}
      if (result.ok) {
        if (callback) callback(true)
        return
      }
      // 旧版兼容
      if (result.error === 'invalid action') {
        _uploadViaArchive(session, callback)
        return
      }
      console.warn('[learningSession] 上传失败:', session.sessionId, '|', result.error)
      if (callback) callback(false)
    },
    fail: function (e) {
      console.warn('[learningSession] 上传异常:', session.sessionId, e && e.errMsg)
      if (callback) callback(false)
    }
  })
}

/** 旧版兼容：通过 archive action 上传 */
function _uploadViaArchive(session, callback) {
  wx.cloud.callFunction({
    name: 'archiveLearningSession',
    data: { action: 'archive', session: session },
    success: function (res) {
      var result = res.result || {}
      if (callback) callback(result.ok)
    },
    fail: function () { if (callback) callback(false) }
  })
}

/** 从本地删除已归档的 session */
function _removeFromLocal(bankId, sessionIds) {
  var list = getSessions(bankId)
  var idSet = {}
  for (var i = 0; i < list.length; i++) idSet[list[i].sessionId] = true
  var found = []
  var notFound = []
  for (var j = 0; j < sessionIds.length; j++) {
    if (idSet[sessionIds[j]]) {
      found.push(sessionIds[j])
    } else {
      // ★ 修复：sessionId 未找到时不再静默 — 记录并继续处理剩余项
      notFound.push(sessionIds[j])
      console.warn('[learningSession] 本地未找到 sessionId（可能已被清理），跳过:', sessionIds[j])
    }
  }
  var filtered = list.filter(function (s) {
    return found.indexOf(s.sessionId) < 0
  })
  _safeSet(getKey(bankId), JSON.stringify(filtered))
  console.log('[learningSession] 本地删除已归档:', found.length, '条 | 未找到:', notFound.length, '| 剩余:', filtered.length)
  // ★ 返回统计：删除数 / 未找到列表 / 剩余数
  return { removed: found.length, notFound: notFound, remaining: filtered.length }
}

// ====== 按需下载（云端历史）======

/**
 * ★ 从云端加载更多历史学习流（用户点击"加载更多"时）
 * @returns {Promise<{list: Array, total: number}>}
 */
async function getArchivedSessions(bankId, skip, limit) {
  try {
    var res = await wx.cloud.callFunction({
      name: 'archiveLearningSession',
      data: { action: 'list', bankId: bankId, skip: skip || 0, limit: limit || 20 }
    })
    if (res.result && res.result.ok) {
      return { list: res.result.list, total: res.result.total }
    }
    return { list: [], total: 0 }
  } catch (e) { return { list: [], total: 0 } }
}

/**
 * ★ 从云端下载单个学习流完整数据（用户点击历史条目时）
 * @returns {Promise<Object|null>}
 */
async function getArchivedSessionDetail(sessionId) {
  try {
    var res = await wx.cloud.callFunction({
      name: 'archiveLearningSession',
      data: { action: 'get', sessionId: sessionId }
    })
    if (res.result && res.result.ok && res.result.session) {
      return res.result.session
    }
  } catch (e) {
    console.warn('[learningSession] 云端下载失败:', sessionId)
  }
  return null
}

// ====== 步骤信息 ======

function getStepName(step) {
  var names = ['', 'AI 短文', '精读', '完形填空', '造句挑战', '情景对话']
  return names[step] || ''
}

function getStepPage(step) {
  var pages = ['', '/pages/practice-article/practice-article', '/pages/practice-article/practice-article', '/pages/practice-cloze/practice-cloze', '', '']
  return pages[step] || ''
}

// ====== 启动时检查归档（重试上次失败的）======

/**
 * ★ 启动时检查：本地数量是否超限，超限则重试归档
 * 在 app.js onLaunch 中调用
 */
function checkAndArchiveOnLaunch() {
  try {
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(STORAGE_PREFIX) === 0) {
        var bid = keys[i].replace(STORAGE_PREFIX, '')
        // 检查是否超限
        var list = getSessions(bid)
        if (list.length > LOCAL_MAX) {
          console.log('[learningSession] 启动检查: 词库', bid, '超限', list.length, '/', LOCAL_MAX, '，触发归档')
          _checkAndArchive(bid)
        }
      }
    }
  } catch (e) {
    console.warn('[learningSession] checkAndArchiveOnLaunch 异常:', e.message)
  }
}

// ====== 旧数据迁移 ======

/**
 * ★ 旧数据迁移：清理上一轮改造产生的 learning_sessions_index_* 等旧格式 key
 * 旧索引数据已不需要（新方案本地存完整数据，不需要索引）
 */
function migrateAllOldSessions() {
  try {
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    var cleaned = 0
    for (var i = 0; i < keys.length; i++) {
      // 清理旧版索引 key（learning_sessions_index_*）
      if (keys[i].indexOf('learning_sessions_index_') === 0) {
        try { wx.removeStorageSync(keys[i]); cleaned++ } catch (e) {}
      }
      // 清理旧版临时缓存 key（temp_session_*）
      if (keys[i].indexOf('temp_session_') === 0) {
        try { wx.removeStorageSync(keys[i]); cleaned++ } catch (e) {}
      }
    }
    if (cleaned > 0) {
      console.log('[learningSession] 旧数据清理: 删除', cleaned, '个旧格式 key')
    }
  } catch (e) {
    console.warn('[learningSession] migrateAllOldSessions 异常:', e.message)
  }
}

module.exports = {
  getSessions: getSessions,
  getCurrentSession: getCurrentSession,
  createSession: createSession,
  updateSession: updateSession,
  saveArticle: saveArticle,
  saveNotes: saveNotes,
  saveCloze: saveCloze,
  saveSentence: saveSentence,
  completeSession: completeSession,
  getStepName: getStepName,
  getStepPage: getStepPage,
  // 云端历史
  getArchivedSessions: getArchivedSessions,
  getArchivedSessionDetail: getArchivedSessionDetail,
  // 启动检查
  checkAndArchiveOnLaunch: checkAndArchiveOnLaunch,
  migrateAllOldSessions: migrateAllOldSessions
}
