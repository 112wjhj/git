/**
 * Storage 空间管理 — 自动/手动清理 + 写入包装器 + 云端归档触发
 * ─────────────────────────────
 * ★ 安全写入（safeSet）：写入前检查剩余空间，不足时触发自动清理
 * ★ 自动清理（autoClean）：4 步清理 + 孤儿词库 + 学习流归档触发
 * ★ 手动清理（manualClean）：成长足迹页面入口，一键清空所有可清理缓存
 * ★ 存储分析（analyzeStorage）：列出所有 key 及大小，按降序排列
 *
 * 清理优先级：
 *   1. AI 缓存 > 30 天（qb_word_detail_cache + ai_memory_tips_*）
 *   2. 音频缓存 LRU > 100 条（tts_addr_*）
 *   3. 备份临时文件
 *   4. 无笔记 AI 文章 > 20 篇（context_articles_* + qb_ai_article_history）
 *   5. 孤儿词库（无计划/无进度/非当前的 qb_bank_*）
 *   6. 学习流残留归档（completed 的 learning_sessions_*）
 *
 * ★ 核心学习数据（qb_progress_* / qb_study_plan_* / qb_unknown_words_* / qb_hard_words_* / qb_checkin_records / qb_context_unmastered_*）永不清理
 */

var THRESHOLD_KB = 8 * 1024              // 8MB 触发自动清理
var SAFE_RESERVE_KB = 1 * 1024           // 写入前剩余不足 1MB 也触发
var AI_CACHE_TTL = 30 * 24 * 3600 * 1000 // 30 天
var AUDIO_MAX = 100                       // 音频缓存上限
var ARTICLE_NO_NOTE_MAX = 20             // 无笔记文章上限（原 50，降到 20）

// ====== 数据类别标签（供 analyzeStorage 输出友好名称）======
var CATEGORY_LABELS = {
  core_progress: '学习进度（不可清理）',
  core_plan: '学习计划（不可清理）',
  core_words: '生词列表（不可清理）',
  core_checkin: '打卡记录（不可清理）',
  core_index: '索引列表（不可清理）',
  bank_data: '词库数据',
  ai_article: 'AI 短文历史',
  ai_detail: 'AI 详解缓存（可清理）',
  audio_cache: '发音缓存（可清理）',
  session_save: '学习保存点（可清理）',
  session_log: '学习流旧数据',
  temp_cache: '临时缓存（可清理）',
  sync_queue: '同步队列',
  user_notes: '用户笔记',
  other: '其他'
}

/** key 分类规则（与清理策略对应） */
function categorize(key) {
  if (key.indexOf('qb_progress_') === 0) return 'core_progress'
  if (key.indexOf('qb_study_plan_') === 0) return 'core_plan'
  if (key.indexOf('qb_unknown_words_') === 0) return 'core_words'
  if (key.indexOf('qb_hard_words_') === 0) return 'core_words'  // ★ 难词本（不可清理）
  if (key.indexOf('qb_context_unmastered_') === 0) return 'core_words'  // ★ 语境未掌握词池（不可清理）
  if (key === 'qb_checkin_records' || key === 'qb_makeup_days') return 'core_checkin'
  // ★ 索引列表（不可清理，必须在 learning_sessions_ 之前检查）
  if (key.indexOf('learning_sessions_index_') === 0) return 'core_index'
  if (key.indexOf('ai_articles_index_') === 0) return 'core_index'
  if (key.indexOf('qb_bank_') === 0) return 'bank_data'
  if (key.indexOf('qb_ai_article_history') === 0) return 'ai_article'
  if (key === 'qb_ai_article_latest') return 'ai_article'
  if (key.indexOf('context_articles_') === 0) return 'ai_article'
  if (key === 'qb_word_detail_cache') return 'ai_detail'
  if (key.indexOf('ai_memory_tips') === 0) return 'ai_detail'
  if (key.indexOf('ai_detail_cache') === 0) return 'ai_detail'
  if (key.indexOf('tts_addr_') === 0) return 'audio_cache'
  if (key.indexOf('qb_study_save_') === 0) return 'session_save'
  if (key.indexOf('qb_review_progress_') === 0) return 'session_save'
  if (key.indexOf('temp_session_') === 0) return 'temp_cache'
  if (key.indexOf('qb_study_report_') === 0) return 'temp_cache'
  if (key.indexOf('learning_sessions_') === 0) return 'session_log'
  if (key.indexOf('qb_syncq_') === 0) return 'sync_queue'
  if (key.indexOf('user_notes_') === 0) return 'user_notes'
  return 'other'
}

// ====== AI 缓存通用判定（cleanAiCache / getCleanableSize / manualClean 复用）======
var AI_CACHE_PREFIXES = ['ai_memory_tips', 'ai_detail_cache']
var AI_CACHE_SINGLE_KEYS = ['qb_word_detail_cache']

/** 判断 key 是否属于 AI 缓存（可清理）*/
function _isAiCacheKey(key) {
  for (var p = 0; p < AI_CACHE_PREFIXES.length; p++) {
    if (key.indexOf(AI_CACHE_PREFIXES[p]) === 0) return true
  }
  for (var s = 0; s < AI_CACHE_SINGLE_KEYS.length; s++) {
    if (key === AI_CACHE_SINGLE_KEYS[s]) return true
  }
  return false
}

/** 从缓存对象中解析最近访问时间（取最大，兼容数组/items/单对象多种格式）*/
function _getAiCacheLastAccessed(data) {
  if (Array.isArray(data)) {
    var max = 0
    for (var i = 0; i < data.length; i++) {
      var t = (data[i] && (data[i].lastAccessed || data[i].createdAt)) || 0
      if (t > max) max = t
    }
    return max
  }
  if (data && data.items && Array.isArray(data.items)) {
    return data.lastAccessed || 0
  }
  return (data && (data.lastAccessed || data.createdAt)) || 0
}

/** 估算原始值的字节大小（避免对大对象反复 JSON.stringify 阻塞）*/
function _estimateRawSize(raw) {
  if (!raw) return 0
  try {
    return typeof raw === 'string' ? raw.length : JSON.stringify(raw).length
  } catch (e) { return 1024 }
}

// ==================== 自动清理 ====================

/**
 * ★★ 自动清理（核心入口）★★
 * @param {Object} [opts]
 * @param {boolean} [opts.force=false]  强制清理（不管阈值）
 * @returns {{ cleaned:boolean, stillFull:boolean, freedKB:number, detail:Object }}
 */
function autoClean(opts) {
  var o = opts || {}
  var info = wx.getStorageInfoSync()
  var limitKB = info.limitSize || 10240
  var freeKB = limitKB - (info.currentSize || 0)

  // 非强制模式下，剩余空间充足则跳过
  if (!o.force) {
    if (info.currentSize < THRESHOLD_KB && freeKB > SAFE_RESERVE_KB) {
      return { cleaned: false, stillFull: false, freedKB: 0, detail: {} }
    }
  }

  console.log('[storageCleaner] 自动清理开始 | 当前:', info.currentSize, '/', limitKB, 'KB | 剩余:', freeKB, 'KB | force:', !!o.force)
  var detail = { aiCache: 0, audio: 0, backupTemp: 0, tempCache: 0, oldArticles: 0, orphanBanks: 0 }
  var freedKB = 0

  // 1. AI 缓存 > 30 天
  detail.aiCache = cleanAiCache()
  freedKB += detail.aiCache

  // 2. 音频缓存 LRU > 100 条
  detail.audio = cleanAudioCache()
  freedKB += detail.audio

  // 3. 备份临时文件
  detail.backupTemp = cleanBackupTemp()
  freedKB += detail.backupTemp

  // 4. ★ 临时缓存（temp_session_* — 学习流 in_progress 临时数据，可从云端重新下载）
  detail.tempCache = cleanTempCache()
  freedKB += detail.tempCache

  // 5. 无笔记旧文章 > 20 篇（context_articles_* + qb_ai_article_history）
  try {
    var info2 = wx.getStorageInfoSync()
    var keys2 = info2.keys || []
    var bankIds = {}
    for (var i = 0; i < keys2.length; i++) {
      if (keys2[i].indexOf('context_articles_') === 0) {
        bankIds[keys2[i].replace('context_articles_', '')] = true
      }
    }
    for (var bid in bankIds) {
      var r = cleanOldArticles(bid)
      detail.oldArticles += r.freedKB
    }
    // qb_ai_article_history（aiArticleService 的历史）
    detail.oldArticles += cleanAiArticleHistory()
  } catch (e) {}
  freedKB += detail.oldArticles

  // 5. 孤儿词库（无计划/无进度/非当前的 qb_bank_*）
  detail.orphanBanks = cleanOrphanBanks()
  freedKB += detail.orphanBanks

  // 7. 学习流数量检查（超20个时归档最早的到云端）
  try {
    require('./learningSession').checkAndArchiveOnLaunch()
  } catch (e) {}

  // 检查是否还不够
  var after = wx.getStorageInfoSync()
  var stillFull = (after.limitSize - after.currentSize) < SAFE_RESERVE_KB

  console.log('[storageCleaner] 自动清理完成 | 释放:', freedKB, 'KB | 剩余:', after.currentSize, 'KB | 仍不足:', stillFull, '| 明细:', JSON.stringify(detail))

  return {
    cleaned: true,
    stillFull: stillFull,
    freedKB: freedKB,
    detail: detail
  }
}

/** 清理 AI 缓存（>30 天未访问）— ★ 修复前缀 BUG */
function cleanAiCache() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var now = Date.now()
  var freedKB = 0
  var cleaned = 0

  // ★ 覆盖所有真实存在的 AI 缓存 key：前缀匹配 + 单 key 匹配
  function tryCleanKey(key) {
    try {
      var raw = wx.getStorageSync(key)
      if (!raw) return
      var data = typeof raw === 'string' ? JSON.parse(raw) : raw
      var lastAccessed = _getAiCacheLastAccessed(data)
      if (lastAccessed && (now - lastAccessed > AI_CACHE_TTL)) {
        var size = _estimateRawSize(raw)
        wx.removeStorageSync(key)
        freedKB += Math.round(size / 1024)
        cleaned++
      }
    } catch (e) {}
  }

  for (var i = 0; i < keys.length; i++) {
    if (_isAiCacheKey(keys[i])) tryCleanKey(keys[i])
  }

  if (cleaned > 0) console.log('[storageCleaner] AI缓存: 清理', cleaned, '条,', freedKB, 'KB')
  return freedKB
}

/** 清理音频缓存（>100 条删最老的，按 t 字段排序）— ★ 修复 LRU BUG */
function cleanAudioCache() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var ttsEntries = []

  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf('tts_addr_') === 0) {
      try {
        var raw = wx.getStorageSync(keys[i])
        var t = 0
        if (raw) {
          var data = typeof raw === 'string' ? JSON.parse(raw) : raw
          t = (data && data.t) || 0
        }
        ttsEntries.push({
          key: keys[i],
          t: t,
          size: raw ? (typeof raw === 'string' ? raw.length : JSON.stringify(raw).length) : 0
        })
      } catch (e) {
        ttsEntries.push({ key: keys[i], t: 0, size: 0 })
      }
    }
  }

  if (ttsEntries.length <= AUDIO_MAX) return 0

  // ★ 修复：按访问时间升序，删最老的
  ttsEntries.sort(function (a, b) { return a.t - b.t })
  var toRemove = ttsEntries.length - AUDIO_MAX
  var freedKB = 0

  for (var j = 0; j < toRemove; j++) {
    try {
      wx.removeStorageSync(ttsEntries[j].key)
      freedKB += Math.round(ttsEntries[j].size / 1024)
    } catch (e) {}
  }

  console.log('[storageCleaner] 音频缓存: 删除', toRemove, '条(LRU),', freedKB, 'KB')
  return freedKB
}

/** 清理备份临时文件 */
function cleanBackupTemp() {
  var freedKB = 0
  try {
    var fs = wx.getFileSystemManager()
    var path = wx.env.USER_DATA_PATH + '/backup.json'
    var stat = fs.statSync(path)
    if (stat && stat.size > 0) {
      freedKB = Math.round(stat.size / 1024)
      fs.unlinkSync(path)
      console.log('[storageCleaner] 备份临时文件: 释放', freedKB, 'KB')
    }
  } catch (e) {}
  return freedKB
}

/**
 * ★ 清理临时缓存（temp_session_* — 学习流 in_progress 临时数据）
 * 这些数据可从云端重新下载，清理后不影响功能
 * ★ 同时清理 qb_study_report_* 30 天前的报告缓存（每月一份，避免累积）
 */
function cleanTempCache() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var freedKB = 0
  var cleaned = 0

  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf('temp_session_') === 0) {
      try {
        var raw = wx.getStorageSync(keys[i]) || ''
        var size = typeof raw === 'string' ? raw.length : JSON.stringify(raw).length
        wx.removeStorageSync(keys[i])
        freedKB += Math.round(size / 1024)
        cleaned++
      } catch (e) {}
    }
  }

  // ★ 学习报告缓存：清理 30 天前生成的（每月一份，旧月份过期丢弃）
  var now = Date.now()
  var REPORT_TTL = 30 * 24 * 3600 * 1000
  for (var j = 0; j < keys.length; j++) {
    if (keys[j].indexOf('qb_study_report_') === 0) {
      try {
        var data = wx.getStorageSync(keys[j])
        if (data && data.generatedAt && (now - data.generatedAt > REPORT_TTL)) {
          var size2 = JSON.stringify(data).length
          wx.removeStorageSync(keys[j])
          freedKB += Math.round(size2 / 1024)
          cleaned++
        }
      } catch (e) {}
    }
  }

  if (cleaned > 0) {
    console.log('[storageCleaner] 临时缓存: 清理', cleaned, '条,', freedKB, 'KB')
  }
  return freedKB
}

/** 清理 AI 文章历史（aiArticleService 的 qb_ai_article_history）— 保留最近 20 篇 */
function cleanAiArticleHistory() {
  var KEY = 'qb_ai_article_history'
  var list = []
  try { list = wx.getStorageSync(KEY) || [] } catch (e) {}
  if (list.length <= ARTICLE_NO_NOTE_MAX) return 0

  // ★ 分离有笔记和无笔记：有笔记的永久保留
  var notesKey = 'user_notes_'
  var allNotes = {}
  try {
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf(notesKey) === 0) {
        try {
          var notes = wx.getStorageSync(keys[i]) || {}
          for (var t in notes) {
            if (notes[t] && Object.keys(notes[t]).length > 0) allNotes[t] = true
          }
        } catch (e) {}
      }
    }
  } catch (e) {}

  var withNotes = []
  var withoutNotes = []
  for (var j = 0; j < list.length; j++) {
    var item = list[j]
    var title = (item && item.title) || ''
    var hasNotes = !!allNotes[title] || (item && item.hasNotes)
    if (hasNotes) {
      withNotes.push(item)
    } else {
      withoutNotes.push(item)
    }
  }

  // 无笔记保留最近 20 篇
  var keepWithoutNotes = withoutNotes.slice(0, ARTICLE_NO_NOTE_MAX)
  var removeCount = withoutNotes.length - keepWithoutNotes.length
  if (removeCount <= 0) return 0

  // ★ 注意：被清理的文章如果已归档（archived=true），本地是轻量索引，不应被删
  //   这里只删未归档的完整文章
  var trulyRemove = withoutNotes.slice(ARTICLE_NO_NOTE_MAX).filter(function (item) {
    return !item.archived
  })
  var archivedKeep = withoutNotes.slice(ARTICLE_NO_NOTE_MAX).filter(function (item) {
    return item.archived
  })

  // ★ 修正：freedKB 只累计真正删除（未归档）的字节，保留的归档文章（archivedKeep）不计入
  var freedKB = 0
  for (var k = 0; k < trulyRemove.length; k++) {
    try {
      freedKB += Math.round(JSON.stringify(trulyRemove[k]).length / 1024)
    } catch (e) {}
  }

  var newList = withNotes.concat(keepWithoutNotes).concat(archivedKeep)
  newList.sort(function (a, b) { return (b.createdAt || b.date || 0) - (a.createdAt || a.date || 0) })
  try { wx.setStorageSync(KEY, newList) } catch (e) {}

  console.log('[storageCleaner] AI文章历史: 删除', trulyRemove.length, '篇无笔记文章,', freedKB, 'KB')
  return freedKB
}

/** 清理无笔记旧文章（context_articles_* 旧版兼容）— 保留最近 20 篇 */
function cleanOldArticles(bankId) {
  var key = 'context_articles_' + bankId
  var list = []
  try { list = wx.getStorageSync(key) || [] } catch (e) {}
  if (list.length <= ARTICLE_NO_NOTE_MAX) return { removed: 0, freedKB: 0 }

  // 分离有笔记和无笔记的
  var notesKey = 'user_notes_' + bankId
  var allNotes = {}
  try { allNotes = wx.getStorageSync(notesKey) || {} } catch (e) {}

  var withNotes = []
  var withoutNotes = []
  for (var i = 0; i < list.length; i++) {
    var article = list[i]
    var title = article.title || ''
    var hasNotes = allNotes[title] && Object.keys(allNotes[title]).length > 0
    if (hasNotes) withNotes.push(article)
    else withoutNotes.push(article)
  }

  // 无笔记保留最近 20 篇
  var keepWithoutNotes = withoutNotes.slice(0, ARTICLE_NO_NOTE_MAX)
  var removeCount = withoutNotes.length - keepWithoutNotes.length
  var freedKB = 0

  if (removeCount > 0) {
    for (var j = ARTICLE_NO_NOTE_MAX; j < withoutNotes.length; j++) {
      freedKB += Math.round(JSON.stringify(withoutNotes[j]).length / 1024)
    }
    var newList = withNotes.concat(keepWithoutNotes)
    newList.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
    try { wx.setStorageSync(key, newList) } catch (e) {}
    console.log('[storageCleaner] context_articles 旧文章: 删除', removeCount, '篇,', freedKB, 'KB')
  }

  return { removed: removeCount, freedKB: freedKB }
}

/**
 * ★ 清理孤儿词库（无学习计划、无进度、非当前词库的 qb_bank_*）
 * 从 app.js 移植并统一收口
 *
 * ★ 数据安全（P0）：
 *   - 受保护词库（qb_current_bank / qb_study_plan_* / qb_progress_* 存在）整体跳过删除
 *   - 即使确认孤儿，qb_unknown_words_*（用户生词本）与 qb_hard_words_*（难词本）也【不删除】——
 *     宁可保留，不可误删核心数据
 *   - 仅 qb_syncq_*（同步队列，临时数据）随词库一并清理
 * @returns {number} 释放的 KB
 */
function cleanOrphanBanks() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var freedKB = 0

  // 收集受保护词库
  var protectedBanks = {}
  try {
    var cur = wx.getStorageSync('qb_current_bank')
    if (cur) {
      var curObj = typeof cur === 'string' ? JSON.parse(cur) : cur
      if (curObj && curObj.bankId) protectedBanks[curObj.bankId] = true
    }
  } catch (e) {}

  // ★ P1-6 修复：自定义词库列表 qb_custom_banks 里的词库一律保护——
  //   自定义词库是用户本地导入的，云端无副本（备份服务注释自认"丢失即永久丢失"），
  //   而导入动作不创建学习计划，若不保护会在"未开始学习"时被孤儿清理误删。
  try {
    var customList = wx.getStorageSync('qb_custom_banks')
    if (customList) {
      var customArr = typeof customList === 'string' ? JSON.parse(customList) : customList
      if (Array.isArray(customArr)) {
        customArr.forEach(function (c) { if (c && c.bankId) protectedBanks[c.bankId] = true })
      }
    }
  } catch (e) {}

  for (var i = 0; i < keys.length; i++) {
    var k = keys[i]
    if (k.indexOf('qb_study_plan_') === 0) {
      protectedBanks[k.replace('qb_study_plan_', '')] = true
    }
    if (k.indexOf('qb_progress_') === 0) {
      protectedBanks[k.replace('qb_progress_', '')] = true
    }
  }

  var removed = []
  for (var j = 0; j < keys.length; j++) {
    var k2 = keys[j]
    // ★ P1-6 修复：自定义词库（qb_bank_custom_*）与标记词词本（qb_bank_marked_*）永不参与孤儿清理，
    //   无论是否在学习（云端无副本，误删即永久丢失）
    if (k2.indexOf('qb_bank_custom_') === 0 || k2.indexOf('qb_bank_marked_') === 0) continue
    if (k2.indexOf('qb_bank_') === 0 && k2.indexOf('_version') === -1) {
      // ★ 大词库分块 key（qb_bank_{id}__N）：归并到主词库 id 判断保护状态
      var bid = k2.replace('qb_bank_', '').replace(/__\d+$/, '')
      if (protectedBanks[bid]) continue
      try {
        var raw = wx.getStorageSync(k2) || ''
        var size = typeof raw === 'string' ? raw.length : JSON.stringify(raw).length
        wx.removeStorageSync(k2)
        freedKB += Math.round(size / 1024)
        removed.push(bid)
        // ★ 数据安全（P0）：qb_unknown_words_*（用户生词本）与 qb_hard_words_*（难词本）是核心数据，
        //   即使词库已确认孤儿也【不删除】——宁可保留，不可误删用户生词
        //   qb_syncq_*（同步队列）是临时数据，可随孤儿词库一并清理
        try { wx.removeStorageSync('qb_syncq_' + bid) } catch (e) {}
      } catch (e) {}
    }
  }

  if (removed.length > 0) {
    console.log('[storageCleaner] 孤儿词库清理: 删除', removed.join(','), '| 释放', freedKB, 'KB')
  }
  return freedKB
}

// ==================== 手动清理 ====================

/** 计算可手动清理的空间 */
function getCleanableSize() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var now = Date.now()
  var detail = { aiCacheKB: 0, audioKB: 0, oldArticlesKB: 0, totalKB: 0 }

  // AI 缓存（复用通用判定）
  for (var i = 0; i < keys.length; i++) {
    if (_isAiCacheKey(keys[i])) {
      try {
        var raw = wx.getStorageSync(keys[i])
        if (raw) {
          var data = typeof raw === 'string' ? JSON.parse(raw) : raw
          var lastAccessed = _getAiCacheLastAccessed(data)
          if (lastAccessed && (now - lastAccessed > AI_CACHE_TTL)) {
            detail.aiCacheKB += Math.round(_estimateRawSize(raw) / 1024)
          }
        }
      } catch (e) {}
    }
  }

  // 音频缓存超 100 条
  var ttsCount = 0
  var ttsSize = 0
  for (var j = 0; j < keys.length; j++) {
    if (keys[j].indexOf('tts_addr_') === 0) {
      ttsCount++
      try {
        var raw2 = wx.getStorageSync(keys[j])
        ttsSize += raw2 ? (typeof raw2 === 'string' ? raw2.length : JSON.stringify(raw2).length) : 0
      } catch (e) {}
    }
  }
  if (ttsCount > AUDIO_MAX) {
    detail.audioKB = Math.round(ttsSize / ttsCount * (ttsCount - AUDIO_MAX) / 1024)
  }

  // 旧文章（context_articles_* + qb_ai_article_history）
  // ★ 修正：之前 detail.oldArticlesKB 声明后从未赋值，导致 totalKB 少算
  //   估算逻辑与 cleanOldArticles / cleanAiArticleHistory 实际清理保持一致：
  //   - context_articles_*：无笔记、超 20 篇的部分全部可删（无归档区分）
  //   - qb_ai_article_history：无笔记、超 20 篇且未归档（archived=true 的轻量索引保留）
  try {
    // context_articles_<bankId>
    for (var a = 0; a < keys.length; a++) {
      if (keys[a].indexOf('context_articles_') === 0) {
        try {
          var artList = wx.getStorageSync(keys[a]) || []
          if (artList.length > ARTICLE_NO_NOTE_MAX) {
            var bid2 = keys[a].replace('context_articles_', '')
            var notesMap = {}
            try { notesMap = wx.getStorageSync('user_notes_' + bid2) || {} } catch (e) {}
            var withoutNotes = []
            for (var ai = 0; ai < artList.length; ai++) {
              var art = artList[ai]
              var artTitle = (art && art.title) || ''
              if (!(notesMap[artTitle] && Object.keys(notesMap[artTitle]).length > 0)) {
                withoutNotes.push(art)
              }
            }
            if (withoutNotes.length > ARTICLE_NO_NOTE_MAX) {
              for (var ai2 = ARTICLE_NO_NOTE_MAX; ai2 < withoutNotes.length; ai2++) {
                detail.oldArticlesKB += Math.round(JSON.stringify(withoutNotes[ai2]).length / 1024)
              }
            }
          }
        } catch (e) {}
      }
    }
    // qb_ai_article_history：只累计真正删除（无笔记、超 20 篇、未归档）的字节
    try {
      var aiHist = wx.getStorageSync('qb_ai_article_history') || []
      if (Array.isArray(aiHist) && aiHist.length > ARTICLE_NO_NOTE_MAX) {
        // 有笔记的永久保留（与 cleanAiArticleHistory 相同判定）
        var allNotesMap = {}
        try {
          var infoN = wx.getStorageInfoSync()
          var keysN = infoN.keys || []
          for (var nk = 0; nk < keysN.length; nk++) {
            if (keysN[nk].indexOf('user_notes_') === 0) {
              try {
                var notesData = wx.getStorageSync(keysN[nk]) || {}
                for (var t3 in notesData) {
                  if (notesData[t3] && Object.keys(notesData[t3]).length > 0) allNotesMap[t3] = true
                }
              } catch (e) {}
            }
          }
        } catch (e) {}
        var withoutNotesHist = []
        for (var hi = 0; hi < aiHist.length; hi++) {
          var hItem = aiHist[hi]
          var hTitle = (hItem && hItem.title) || ''
          if (!(allNotesMap[hTitle] || (hItem && hItem.hasNotes))) {
            withoutNotesHist.push(hItem)
          }
        }
        if (withoutNotesHist.length > ARTICLE_NO_NOTE_MAX) {
          for (var hi2 = ARTICLE_NO_NOTE_MAX; hi2 < withoutNotesHist.length; hi2++) {
            var hItem2 = withoutNotesHist[hi2]
            if (!hItem2.archived) {
              detail.oldArticlesKB += Math.round(JSON.stringify(hItem2).length / 1024)
            }
          }
        }
      }
    } catch (e) {}
  } catch (e) {}

  detail.totalKB = detail.aiCacheKB + detail.audioKB + detail.oldArticlesKB
  return detail
}

/**
 * ★ 手动清理（一键清空所有可清理缓存）
 * 注意：不清理核心数据（qb_progress_* / qb_study_plan_* / qb_unknown_words_* / qb_checkin_records）
 */
function manualClean() {
  var freedKB = 0

  // 清空所有 AI 缓存（不管是否过期，复用通用判定）
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  for (var i = 0; i < keys.length; i++) {
    if (_isAiCacheKey(keys[i])) {
      try {
        var size = _estimateRawSize(wx.getStorageSync(keys[i]))
        wx.removeStorageSync(keys[i])
        freedKB += Math.round(size / 1024)
      } catch (e) {}
    }
  }

  // 清空所有音频缓存
  for (var j = 0; j < keys.length; j++) {
    if (keys[j].indexOf('tts_addr_') === 0) {
      try {
        var raw = wx.getStorageSync(keys[j])
        var size = raw ? (typeof raw === 'string' ? raw.length : JSON.stringify(raw).length) : 0
        wx.removeStorageSync(keys[j])
        freedKB += Math.round(size / 1024)
      } catch (e) {}
    }
  }

  // 清空学习保存点（中途退出恢复用，可丢弃）
  for (var m = 0; m < keys.length; m++) {
    if (keys[m].indexOf('qb_study_save_') === 0 || keys[m].indexOf('qb_review_progress_') === 0) {
      try {
        var raw3 = wx.getStorageSync(keys[m]) || ''
        var size3 = typeof raw3 === 'string' ? raw3.length : JSON.stringify(raw3).length
        wx.removeStorageSync(keys[m])
        freedKB += Math.round(size3 / 1024)
      } catch (e) {}
    }
  }

  // 清空备份临时文件
  freedKB += cleanBackupTemp()

  // ★ 清空临时缓存（temp_session_*）
  freedKB += cleanTempCache()

  // 触发一次自动清理（处理旧文章、孤儿词库等）
  var autoRes = autoClean({ force: true })
  freedKB += autoRes.freedKB

  console.log('[storageCleaner] 手动清理完成 | 释放:', freedKB, 'KB')
  return freedKB
}

// ==================== 安全写入包装器 ====================

// ★ 修复（审计 S11）：空间不足时每次写入都触发全量清理（含 cleanOrphanBanks 孤儿词库扫描），
//   低端机在存储紧张时每次 setData 都卡。加 60s 节流：窗口内只清一次。
var _lastAutoCleanAt = 0
var _AUTO_CLEAN_THROTTLE = 60 * 1000

/**
 * ★★ 安全写入 Storage — 写入前自动检查空间，不足时触发清理 ★★
 *
 * 使用方式（替换原来的 wx.setStorageSync）：
 *   var storageCleaner = require('../utils/storageCleaner')
 *   storageCleaner.safeSet('key', value)
 *
 * @param {string} key
 * @param {*} value
 * @param {Object} [opts]
 * @param {boolean} [opts.silent=true]  写入失败不弹 Toast
 * @returns {{ ok:boolean, error?:string, cleaned?:Object }}
 */
function safeSet(key, value, opts) {
  var o = opts || {}
  var silent = o.silent !== false

  // 1. 估算写入大小
  var valueBytes = 0
  try {
    var str = typeof value === 'string' ? value : JSON.stringify(value)
    valueBytes = str.length
  } catch (e) {
    valueBytes = 1024 // 兜底
  }

  // 2. 检查剩余空间
  var info = wx.getStorageInfoSync()
  var limitKB = info.limitSize || 10240
  var freeKB = limitKB - (info.currentSize || 0)
  var freeBytes = freeKB * 1024

  // 3. 剩余不足（写完后剩余 < 256KB）→ 触发自动清理（60s 节流）
  //    ★ 原 1MB reserve 太大，导致剩余 1MB 时任何写入都失败
  if (freeBytes - valueBytes < 256 * 1024) {
    var now = Date.now()
    var cleanRes = null
    if (now - _lastAutoCleanAt > _AUTO_CLEAN_THROTTLE) {
      _lastAutoCleanAt = now
      cleanRes = autoClean({ force: true })
    } else {
      console.log('[storageCleaner] 空间不足但 60s 内已清理过，跳过重复清理 | key:', key)
    }

    // 清理后重新检查
    var info2 = wx.getStorageInfoSync()
    var freeKB2 = (info2.limitSize || 10240) - (info2.currentSize || 0)
    var freeBytes2 = freeKB2 * 1024
    // ★ 只有真的写不下（剩余 < 写入大小）才报失败
    if (freeBytes2 < valueBytes + 1024) {
      if (!silent) {
        wx.showToast({
          title: '存储空间不足，请在「成长足迹」清理缓存',
          icon: 'none',
          duration: 3000
        })
      }
      console.error('[storageCleaner] safeSet 失败: 空间不足 | key:', key, '| 需:', valueBytes, 'B | 剩余:', freeBytes2, 'B')
      return { ok: false, error: 'storage_full', cleaned: cleanRes ? cleanRes.detail : null }
    }
  }

  // 4. 执行写入
  try {
    wx.setStorageSync(key, value)
    return { ok: true }
  } catch (e) {
    console.error('[storageCleaner] safeSet 写入异常:', key, e.message || e)
    return { ok: false, error: e.message || 'write_error' }
  }
}

// ==================== 存储分析 ====================

/**
 * ★ 存储空间分析 — 列出所有 key 及大小，按降序排列
 *
 * ★ 性能优化：对大对象（>500 个属性/元素）不做完整 JSON.stringify，
 *   改用估算值（属性数 × 200 字节），避免阻塞 UI 线程。
 *   小对象仍用 JSON.stringify 精确计算。
 *
 * @returns {{
 *   totalKB: number,
 *   limitKB: number,
 *   percent: number,
 *   keyCount: number,
 *   entries: Array<{ key: string, bytes: number, kb: string, category: string, estimated?: boolean }>,
 *   byCategory: Object<string, { count: number, kb: number, label: string }>
 * }}
 */
function analyzeStorage() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var entries = []

  // ★ 大对象阈值：超过此属性数用估算而非 JSON.stringify
  var ESTIMATE_THRESHOLD = 500
  var ESTIMATE_AVG_BYTES = 200  // 每个属性/元素平均字节数（保守估算）

  for (var i = 0; i < keys.length; i++) {
    var k = keys[i]
    try {
      var raw = wx.getStorageSync(k)
      var bytes = 0
      var estimated = false

      if (raw) {
        if (typeof raw === 'string') {
          // 字符串：直接用 length（dataManager.set 存的就是 JSON 字符串）
          bytes = raw.length
        } else if (Array.isArray(raw)) {
          // 数组：大数组用估算，小数组精确计算
          if (raw.length > ESTIMATE_THRESHOLD) {
            bytes = raw.length * ESTIMATE_AVG_BYTES
            estimated = true
          } else {
            bytes = JSON.stringify(raw).length
          }
        } else if (typeof raw === 'object') {
          // 对象：大对象用估算，小对象精确计算
          var keyCount = Object.keys(raw).length
          if (keyCount > ESTIMATE_THRESHOLD) {
            bytes = keyCount * ESTIMATE_AVG_BYTES
            estimated = true
          } else {
            bytes = JSON.stringify(raw).length
          }
        } else {
          bytes = String(raw).length
        }
      }

      entries.push({
        key: k,
        bytes: bytes,
        kb: (bytes / 1024).toFixed(2) + ' KB',
        category: categorize(k),
        estimated: estimated
      })
    } catch (e) {
      entries.push({ key: k, bytes: 0, kb: '0 KB', category: categorize(k), estimated: false })
    }
  }

  // 按字节降序
  entries.sort(function (a, b) { return b.bytes - a.bytes })

  // 按类别汇总
  var byCategory = {}
  for (var j = 0; j < entries.length; j++) {
    var cat = entries[j].category
    if (!byCategory[cat]) byCategory[cat] = { count: 0, kb: 0 }
    byCategory[cat].count++
    byCategory[cat].kb += entries[j].bytes / 1024
  }
  // 转成友好格式
  var byCatOut = {}
  for (var c in byCategory) {
    byCatOut[c] = {
      count: byCategory[c].count,
      kb: Math.round(byCategory[c].kb * 10) / 10,
      label: CATEGORY_LABELS[c] || c
    }
  }

  return {
    totalKB: info.currentSize || 0,
    limitKB: info.limitSize || 10240,
    percent: Math.round((info.currentSize || 0) / (info.limitSize || 10240) * 100),
    keyCount: keys.length,
    entries: entries,
    byCategory: byCatOut
  }
}

/** 友好打印到控制台（开发调试用） */
function logStorageReport() {
  var r = analyzeStorage()
  console.log('========== Storage 空间报告 ==========')
  console.log('总计: ' + r.totalKB + ' KB / ' + r.limitKB + ' KB (' + r.percent + '%) | ' + r.keyCount + ' 个 key')
  console.log('--- 按类别 ---')
  for (var c in r.byCategory) {
    var item = r.byCategory[c]
    console.log('  ' + item.label + ': ' + item.count + ' 项, ' + item.kb + ' KB')
  }
  console.log('--- Top 20 大户 (~ 为估算值) ---')
  for (var i = 0; i < Math.min(20, r.entries.length); i++) {
    var e = r.entries[i]
    var mark = e.estimated ? ' ~' : ''
    console.log('  ' + (i + 1) + '. ' + e.key + mark + ': ' + e.kb + ' [' + e.category + ']')
  }
  console.log('======================================')
}

/** 获取当前 Storage 使用情况 */
function getStorageStatus() {
  var info = wx.getStorageInfoSync()
  return {
    currentKB: info.currentSize || 0,
    limitKB: info.limitSize || 10240,
    percent: Math.round((info.currentSize || 0) / (info.limitSize || 10240) * 100),
    keyCount: (info.keys || []).length
  }
}

module.exports = {
  autoClean: autoClean,
  manualClean: manualClean,
  cleanAiCache: cleanAiCache,
  cleanAudioCache: cleanAudioCache,
  cleanBackupTemp: cleanBackupTemp,
  cleanTempCache: cleanTempCache,
  cleanOldArticles: cleanOldArticles,
  cleanAiArticleHistory: cleanAiArticleHistory,
  cleanOrphanBanks: cleanOrphanBanks,
  getCleanableSize: getCleanableSize,
  getStorageStatus: getStorageStatus,
  analyzeStorage: analyzeStorage,
  logStorageReport: logStorageReport,
  safeSet: safeSet
}
