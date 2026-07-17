/**
 * Storage 空间管理 — 自动/手动清理
 * ─────────────────────────────
 * ★ 自动清理（静默）：保存文章前执行，清理过期缓存
 * ★ 手动清理：成长足迹页面入口，显示可释放空间
 * ★ 清理优先级：AI缓存>30天 → 音频>100条 → 备份临时文件 → 无笔记旧文章>50篇
 * ★ 核心学习数据（qb_*）永不清理
 */

var THRESHOLD_KB = 8 * 1024          // 8MB 触发自动清理
var AI_CACHE_TTL = 30 * 24 * 3600 * 1000  // 30天
var AUDIO_MAX = 100                   // 音频缓存上限
var ARTICLE_NO_NOTE_MAX = 50          // 无笔记文章上限

/**
 * ★ 自动清理（静默执行，不需要用户确认）
 * @returns {{cleaned:boolean, stillFull:boolean, freedKB:number}}
 */
function autoClean() {
  var info = wx.getStorageInfoSync()
  if (info.currentSize < THRESHOLD_KB) {
    return { cleaned: false, stillFull: false, freedKB: 0 }
  }

  console.log('[storageCleaner] 自动清理开始 | 当前:', info.currentSize, '/', info.limitSize, 'KB')
  var freedKB = 0

  // 1. AI缓存 > 30天
  freedKB += cleanAiCache()

  // 2. 音频缓存 > 100条
  freedKB += cleanAudioCache()

  // 3. 备份临时文件
  freedKB += cleanBackupTemp()

  // 检查是否还不够
  info = wx.getStorageInfoSync()
  var stillFull = info.currentSize >= THRESHOLD_KB

  console.log('[storageCleaner] 自动清理完成 | 释放:', freedKB, 'KB | 剩余:', info.currentSize, 'KB | 仍不足:', stillFull)

  return { cleaned: true, stillFull: stillFull, freedKB: freedKB }
}

/** 清理 AI 缓存（>30天未访问） */
function cleanAiCache() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var now = Date.now()
  var freedKB = 0
  var cleaned = 0

  // AI缓存相关 key 前缀
  var aiPrefixes = ['ai_memory_tips', 'ai_detail_cache', 'wordDetails']

  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    var isAiKey = false
    for (var p = 0; p < aiPrefixes.length; p++) {
      if (key.indexOf(aiPrefixes[p]) === 0) { isAiKey = true; break }
    }
    if (!isAiKey) continue

    try {
      var raw = wx.getStorageSync(key)
      if (!raw) continue
      var data = typeof raw === 'string' ? JSON.parse(raw) : raw
      var lastAccessed = (data && (data.lastAccessed || data.createdAt)) || 0
      if (lastAccessed && (now - lastAccessed > AI_CACHE_TTL)) {
        var size = JSON.stringify(raw).length
        wx.removeStorageSync(key)
        freedKB += Math.round(size / 1024)
        cleaned++
      }
    } catch (e) {}
  }

  if (cleaned > 0) console.log('[storageCleaner] AI缓存: 清理', cleaned, '条,', freedKB, 'KB')
  return freedKB
}

/** 清理音频缓存（>100条删多余的） */
function cleanAudioCache() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var ttsKeys = []

  for (var i = 0; i < keys.length; i++) {
    if (keys[i].indexOf('tts_addr_') === 0) ttsKeys.push(keys[i])
  }

  if (ttsKeys.length <= AUDIO_MAX) return 0

  var toRemove = ttsKeys.length - AUDIO_MAX
  var freedKB = 0

  for (var j = 0; j < toRemove; j++) {
    try {
      var raw = wx.getStorageSync(ttsKeys[j])
      var size = raw ? (typeof raw === 'string' ? raw.length : JSON.stringify(raw).length) : 0
      wx.removeStorageSync(ttsKeys[j])
      freedKB += Math.round(size / 1024)
    } catch (e) {}
  }

  console.log('[storageCleaner] 音频缓存: 删除', toRemove, '条,', freedKB, 'KB')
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

/** 清理无笔记旧文章（保留最近50篇） */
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

  // 无笔记保留最近50篇
  var keepWithoutNotes = withoutNotes.slice(0, ARTICLE_NO_NOTE_MAX)
  var removeCount = withoutNotes.length - keepWithoutNotes.length
  var freedKB = 0

  if (removeCount > 0) {
    // 计算释放空间
    for (var j = ARTICLE_NO_NOTE_MAX; j < withoutNotes.length; j++) {
      freedKB += Math.round(JSON.stringify(withoutNotes[j]).length / 1024)
    }
    var newList = withNotes.concat(keepWithoutNotes)
    newList.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
    try { wx.setStorageSync(key, newList) } catch (e) {}
    console.log('[storageCleaner] 旧文章: 删除', removeCount, '篇无笔记文章,', freedKB, 'KB')
  }

  return { removed: removeCount, freedKB: freedKB }
}

/** 计算可手动清理的空间 */
function getCleanableSize() {
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var now = Date.now()
  var detail = { aiCacheKB: 0, audioKB: 0, oldArticlesKB: 0, totalKB: 0 }

  // AI缓存
  var aiPrefixes = ['ai_memory_tips', 'ai_detail_cache', 'wordDetails']
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    var isAi = false
    for (var p = 0; p < aiPrefixes.length; p++) {
      if (key.indexOf(aiPrefixes[p]) === 0) { isAi = true; break }
    }
    if (isAi) {
      try {
        var raw = wx.getStorageSync(key)
        if (raw) {
          var data = typeof raw === 'string' ? JSON.parse(raw) : raw
          var lastAccessed = (data && (data.lastAccessed || data.createdAt)) || 0
          if (lastAccessed && (now - lastAccessed > AI_CACHE_TTL)) {
            detail.aiCacheKB += Math.round(JSON.stringify(raw).length / 1024)
          }
        }
      } catch (e) {}
    }
  }

  // 音频缓存超100条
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

  detail.totalKB = detail.aiCacheKB + detail.audioKB
  return detail
}

/**
 * ★ 手动清理（一键清空所有可清理缓存）
 */
function manualClean() {
  var freedKB = 0

  // 清空所有AI缓存（不管是否过期）
  var info = wx.getStorageInfoSync()
  var keys = info.keys || []
  var aiPrefixes = ['ai_memory_tips', 'ai_detail_cache', 'wordDetails']
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    for (var p = 0; p < aiPrefixes.length; p++) {
      if (key.indexOf(aiPrefixes[p]) === 0) {
        try {
          var size = JSON.stringify(wx.getStorageSync(key) || '').length
          wx.removeStorageSync(key)
          freedKB += Math.round(size / 1024)
        } catch (e) {}
        break
      }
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

  // 清空备份临时文件
  freedKB += cleanBackupTemp()

  console.log('[storageCleaner] 手动清理完成 | 释放:', freedKB, 'KB')
  return freedKB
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
  cleanOldArticles: cleanOldArticles,
  getCleanableSize: getCleanableSize,
  getStorageStatus: getStorageStatus
}
