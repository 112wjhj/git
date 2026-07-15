/**
 * 例句音频服务 — 预生成音频 + 云存储 + 本地持久化缓存
 *
 * 播放流程（三层）：
 *   L1  本地缓存命中（saveFile 持久化路径）→ 直接播放，零网络请求
 *   L2  云数据库查 fileID → wx.cloud.downloadFile → saveFile 持久化 → 播放
 *   L3  下载失败 → 提示"音频加载失败"
 *
 * 缓存策略：LRU，上限 200 条（可配置），超过时删最久未使用。
 * 缓存 key：audio_cache_{word}，值为 { path, t }
 * LRU 索引：audio_lru_index，值为 [word1, word2, ...]（末尾为最近使用）
 *
 * 与 ttsService 联动：复用全局 audioCtx 单例，确保同一时刻只播放一个音频。
 *   - 播放例句前先 ttsService.stop() 停止单词发音
 *   - 播放单词发音时 ttsService 内部会 _cleanup()，自动停掉例句
 */

var ttsService = require('./ttsService')

var DB = (function () {
  try { return wx.cloud.database() } catch (e) { return null }
})()

var COLLECTION = 'example_audio'
var CACHE_PREFIX = 'audio_cache_'
var LRU_KEY = 'audio_lru_index'
var MAX_CACHE = 200

/** 播放序列号：快速连续点击时，旧播放的回调自动作废 */
var _playingSeq = 0

// ==================== LRU 缓存管理 ====================

function _getLRU() {
  try { return wx.getStorageSync(LRU_KEY) || [] } catch (e) { return [] }
}

function _setLRU(list) {
  try { wx.setStorageSync(LRU_KEY, list) } catch (e) {}
}

/** 获取本地缓存路径，无则返回 null */
function _getCachedPath(word) {
  try {
    var raw = wx.getStorageSync(CACHE_PREFIX + word)
    if (!raw) return null
    if (typeof raw === 'string') return raw  // 兼容旧格式
    return raw.path || null
  } catch (e) { return null }
}

/** 写入缓存路径并更新 LRU 索引，超出上限时淘汰最久未使用 */
function _setCachedPath(word, path) {
  try {
    wx.setStorageSync(CACHE_PREFIX + word, JSON.stringify({ path: path, t: Date.now() }))
  } catch (e) { return }

  var list = _getLRU()
  var i = list.indexOf(word)
  if (i >= 0) list.splice(i, 1)
  list.push(word)

  while (list.length > MAX_CACHE) {
    var old = list.shift()
    _removeCachedPath(old)
  }
  _setLRU(list)
}

/** 删除缓存：清除 Storage + 删除本地文件 */
function _removeCachedPath(word) {
  try {
    var raw = wx.getStorageSync(CACHE_PREFIX + word)
    if (raw && typeof raw === 'object' && raw.path) {
      wx.getFileSystemManager().unlink({ filePath: raw.path, fail: function () {} })
    }
    wx.removeStorageSync(CACHE_PREFIX + word)
  } catch (e) {}
}

/** 更新 LRU 访问顺序（移到末尾） */
function _touchLRU(word) {
  var list = _getLRU()
  var i = list.indexOf(word)
  if (i >= 0) {
    list.splice(i, 1)
    list.push(word)
    _setLRU(list)
  }
}

// ==================== 播放逻辑 ====================

/**
 * 使用全局 audioCtx 播放本地文件
 * @param {string} filePath  本地文件路径（saveFile 持久化或 tempFilePath）
 * @param {number} seq       播放序列号
 * @param {object} cb        回调 { onPlay, onEnded, onError }
 */
function _playFile(filePath, seq, cb) {
  if (seq !== _playingSeq) return

  var ctx = ttsService.getAudioCtx()

  ctx.onError(function () {
    if (seq !== _playingSeq) return
    if (cb.onError) cb.onError('播放失败')
  })

  ctx.onEnded(function () {
    if (seq !== _playingSeq) return
    if (cb.onEnded) cb.onEnded()
  })

  ctx.src = filePath
  ctx.play()

  // play() 调用后立即通知"开始播放"（取消 loading 状态）
  if (seq === _playingSeq && cb.onPlay) cb.onPlay()

  // 超时保护：30 秒后强制结束（防止 onEnded 不触发）
  setTimeout(function () {
    if (seq === _playingSeq) {
      if (cb.onEnded) cb.onEnded()
    }
  }, 30000)
}

/**
 * 播放例句音频
 * @param {string} word       单词文本
 * @param {object} [callbacks]
 *   @param {function} [callbacks.onLoading]  开始加载
 *   @param {function} [callbacks.onPlay]     开始播放
 *   @param {function} [callbacks.onEnded]    播放结束
 *   @param {function} [callbacks.onError]    出错，参数为错误消息
 */
function playExample(word, callbacks) {
  var cb = callbacks || {}
  if (!word) return

  var w = word.toLowerCase().trim()
  if (!w) return

  var seq = ++_playingSeq

  // 停止当前单词发音
  ttsService.stop()

  if (cb.onLoading) cb.onLoading()

  // ====== L1: 本地缓存命中 ======
  var cachedPath = _getCachedPath(w)
  if (cachedPath) {
    _touchLRU(w)
    _playFile(cachedPath, seq, cb)
    return
  }

  // ====== L2: 云数据库查 fileID → 下载 → 播放 ======
  if (!DB) {
    if (seq === _playingSeq && cb.onError) cb.onError('音频服务不可用')
    return
  }

  DB.collection(COLLECTION).where({ word: w }).limit(1).get({
    success: function (res) {
      if (seq !== _playingSeq) return  // 已切换到其他例句

      var fileID = res.data && res.data.length > 0 ? res.data[0].fileID : null
      if (!fileID) {
        if (cb.onError) cb.onError('暂无音频')
        return
      }

      _downloadAndPlay(fileID, w, seq, cb)
    },
    fail: function () {
      if (seq === _playingSeq && cb.onError) cb.onError('查询失败')
    }
  })
}

/** 下载音频 → saveFile 持久化 → 播放 */
function _downloadAndPlay(fileID, word, seq, cb) {
  wx.cloud.downloadFile({
    fileID: fileID,
    success: function (res) {
      if (seq !== _playingSeq) return
      var tempPath = res.tempFilePath
      if (!tempPath) {
        if (cb.onError) cb.onError('下载失败')
        return
      }

      // 保存为持久化文件（下次播放零网络）
      wx.getFileSystemManager().saveFile({
        tempFilePath: tempPath,
        success: function (saveRes) {
          if (seq !== _playingSeq) return
          _setCachedPath(word, saveRes.savedFilePath)
          _playFile(saveRes.savedFilePath, seq, cb)
        },
        // saveFile 失败（存储满等）→ 用临时路径直接播放
        fail: function () {
          if (seq !== _playingSeq) return
          _playFile(tempPath, seq, cb)
        }
      })
    },
    fail: function () {
      if (seq === _playingSeq && cb.onError) cb.onError('音频下载失败')
    }
  })
}

/** 停止例句播放 */
function stopExample() {
  _playingSeq++
  ttsService.stop()
}

/**
 * 预下载例句音频到本地缓存（批量，不播放）
 * 用于后台预载，提高缓存命中率
 * @param {string[]} words  单词数组
 * @param {function} [onProgress]  进度回调 (loaded, total)
 */
function preloadExamples(words, onProgress) {
  if (!words || words.length === 0) return Promise.resolve({ cached: 0, skipped: 0 })
  if (!DB) return Promise.resolve({ cached: 0, skipped: words.length })

  var cached = 0, skipped = 0
  var batchSize = 20

  return new Promise(function (resolve) {
    var i = 0
    function _next() {
      if (i >= words.length) {
        resolve({ cached: cached, skipped: skipped })
        return
      }
      var batch = words.slice(i, i + batchSize)
      // 过滤已有本地缓存的
      var need = batch.filter(function (w) {
        return w && !_getCachedPath(w.toLowerCase().trim())
      })
      if (need.length === 0) {
        skipped += batch.length
        i += batchSize
        if (onProgress) onProgress(Math.min(i, words.length), words.length)
        _next()
        return
      }

      DB.collection(COLLECTION).where({
        word: DB.command.in(need.map(function (w) { return w.toLowerCase().trim() }))
      }).get({
        success: function (res) {
          var pending = (res.data || []).length
          var done = 0
          if (pending === 0) {
            skipped += batch.length
            i += batchSize
            if (onProgress) onProgress(Math.min(i, words.length), words.length)
            _next()
            return
          }
          res.data.forEach(function (row) {
            if (!row.fileID) { done++; _checkDone(); return }
            wx.cloud.downloadFile({
              fileID: row.fileID,
              success: function (dl) {
                wx.getFileSystemManager().saveFile({
                  tempFilePath: dl.tempFilePath,
                  success: function (sv) { _setCachedPath(row.word, sv.savedFilePath); cached++ },
                  fail: function () { cached++ },
                  complete: function () { done++; _checkDone() }
                })
              },
              fail: function () { done++; _checkDone() }
            })
          })
          function _checkDone() {
            if (done >= pending) {
              skipped += batch.length - pending
              i += batchSize
              if (onProgress) onProgress(Math.min(i, words.length), words.length)
              _next()
            }
          }
        },
        fail: function () {
          skipped += batch.length
          i += batchSize
          if (onProgress) onProgress(Math.min(i, words.length), words.length)
          _next()
        }
      })
    }
    _next()
  })
}

/** 检查单词例句音频是否有本地缓存 */
function hasCache(word) {
  if (!word) return false
  return !!_getCachedPath(word.toLowerCase().trim())
}

/** 获取当前缓存数量 */
function getCacheCount() {
  return _getLRU().length
}

/** 清除所有例句音频缓存 */
function clearAllCache() {
  var list = _getLRU()
  list.forEach(function (w) { _removeCachedPath(w) })
  _setLRU([])
}

module.exports = {
  playExample: playExample,
  stopExample: stopExample,
  preloadExamples: preloadExamples,
  hasCache: hasCache,
  getCacheCount: getCacheCount,
  clearAllCache: clearAllCache,
  MAX_CACHE: MAX_CACHE
}
