/**
 * TTS 语音服务 — 三级缓存（localStorage → 云数据库 → 云函数代理）
 *
 * 调用频率策略（按 3000 词 × N 用户计算）：
 *   localStorage 命中     → 0 次云调用（同一设备重复播放）
 *   云数据库命中           → 0 次云调用（跨用户共享，仅一次 DB 读）
 *   云数据库未命中         → 1 次云调用（单词首次出现，写入 DB 后全平台共享）
 *
 * 理论上 3000 词词库全平台仅需 3000 次云函数调用（每个单词一生一次）。
 */
const DB = (function () {
  try { return wx.cloud.database() } catch (e) { return null }
})()

const COLLECTION = 'word_audio_cache'
const STORAGE_PREFIX = 'tts_addr_'
const THROTTLE_MS = 1500

let audioCtx = null
let _seq = 0
let _lastPlayTime = 0

// ★ 内存缓存：fileID → { url, expires }  同一次打开期间 tempURL 复用，避免重复 getTempFileURL 调用
const _tempUrlCache = new Map()
const TEMP_URL_TTL = 50 * 60 * 1000  // 50 分钟（云存储签名有效期 2 小时，保守取半）

// ==================== 内部工具 ====================

/** 销毁当前音频实例 */
function _cleanup() {
  _seq++
  if (audioCtx) {
    try { audioCtx.stop() } catch (e) {}
    try { audioCtx.destroy() } catch (e) {}
    audioCtx = null
  }
}

/** 将云存储 fileID 存入 localStorage */
function _setStorage(word, fileID) {
  try {
    wx.setStorageSync(STORAGE_PREFIX + word, JSON.stringify({ fileID, t: Date.now() }))
  } catch (e) { /* 存储满则静默失败 */ }
}

/** 从 localStorage 读取缓存（返回 {fileID, tempURL, t} 或 null） */
function _getStorage(word) {
  try {
    const raw = wx.getStorageSync(STORAGE_PREFIX + word)
    if (!raw) return null
    // 兼容旧格式（纯字符串 fileID）
    if (typeof raw === 'string' && !raw.startsWith('{')) return { fileID: raw }
    return JSON.parse(raw)
  } catch (e) {
    return null
  }
}

/**
 * ★ 获取 fileID 对应的临时播放链接（带内存缓存）
 *   同一次打开期间只调一次 getTempFileURL，后续直接复用
 */
function _getCachedTempURL(fileID) {
  const cached = _tempUrlCache.get(fileID)
  if (cached && Date.now() < cached.expires) return cached.url
  return null
}

function _setCachedTempURL(fileID, url) {
  _tempUrlCache.set(fileID, { url, expires: Date.now() + TEMP_URL_TTL })
  // 限制缓存大小，超过 200 条清掉最老的
  if (_tempUrlCache.size > 200) {
    const oldest = _tempUrlCache.keys().next().value
    _tempUrlCache.delete(oldest)
  }
}

/** 
 * ★ 预取 tempURL 到内存缓存（异步，不阻塞）
 */
async function _prefetchTempURL(fileID) {
  if (!fileID || _getCachedTempURL(fileID)) return
  return new Promise(resolve => {
    wx.cloud.getTempFileURL({
      fileList: [fileID],
      success: res => {
        const url = res.fileList[0] && res.fileList[0].tempFileURL
        if (url) _setCachedTempURL(fileID, url)
        resolve(url || null)
      },
      fail: () => resolve(null)
    })
  })
}

/**
 * 直接播放已有 URL（不调 getTempFileURL，零网络开销）
 * @returns {Promise<boolean>} 是否播放成功
 */
function _playFromURL(word, url, seq) {
  return new Promise(resolve => {
    if (!url) { resolve(false); return }
    // ★ URL 基本校验：避免把非 mp3 类型（如 403 HTML 页面）交给解码器
    if (typeof url !== 'string' || !url.startsWith('http')) {
      console.warn('[TTS] URL无效:', word, typeof url)
      resolve(false)
      return
    }
    try {
      audioCtx = wx.createInnerAudioContext()
      audioCtx.obeyMuteSwitch = false
      let settled = false
      const finish = (ok) => {
        if (!settled) {
          settled = true
          // ★ 播放失败时主动清理，避免残留损坏的 AudioContext
          if (!ok) {
            try { audioCtx.stop() } catch (e) {}
            try { audioCtx.destroy() } catch (e) {}
            audioCtx = null
          }
          resolve(ok)
        }
      }
      audioCtx.onError(err => {
        console.warn('[TTS] URL播放失败:', word, (err && (err.errCode || err.errMsg)) || 'unknown')
        finish(false)
      })
      // ★ 用 onCanplay 作为真正的成功信号（音频缓冲区就绪 = 解码成功）
      // 不依赖盲目的超时——超时应该在 onError 之前还是之后是不确定的
      audioCtx.onCanplay(() => {
        if (!settled) finish(true)
      })
      audioCtx.src = url
      audioCtx.play()
      // ★ 2s 兜底超时：如果 onCanplay 和 onError 都没触发（极端情况），
      // 视为失败以让 playWord 降级到 L1.5/L2
      setTimeout(() => finish(false), 2000)
    } catch (e) {
      console.warn('[TTS] 创建音频实例失败:', word, e)
      resolve(false)
    }
  })
}

/**
 * 通过 fileID 获取临时播放链接并播放
 * @returns {Promise<boolean>} 是否播放成功
 */
function _playFromFileID(word, fileID, seq) {
  return new Promise(resolve => {
    if (!fileID) { resolve(false); return }

    // ★ 先查内存缓存：同文件已获取过 tempURL，省去 getTempFileURL 调用
    const cached = _getCachedTempURL(fileID)
    if (cached && typeof cached === 'string' && cached.startsWith('http')) {
      try {
        audioCtx = wx.createInnerAudioContext()
        audioCtx.obeyMuteSwitch = false
        let settled = false
        const finish = (ok) => {
          if (!settled) {
            settled = true
            if (!ok) {
              try { audioCtx.stop() } catch (e) {}
              try { audioCtx.destroy() } catch (e) {}
              audioCtx = null
              // ★ 缓存 URL 失效，清除缓存+localStorage 中的 tempURL 标记
              _tempUrlCache.delete(fileID)
              _markTempURLStale(word)
            }
            resolve(ok)
          }
        }
        audioCtx.onError(err => {
          console.warn('[TTS] 缓存URL播放失败:', word, (err && (err.errCode || err.errMsg)) || 'unknown')
          finish(false)
        })
        audioCtx.src = cached
        audioCtx.play()
        setTimeout(() => finish(true), 400)
        return
      } catch (e) {
        console.warn('[TTS] 缓存URL创建音频失败:', word, e)
        _tempUrlCache.delete(fileID)
      }
    }

    wx.cloud.getTempFileURL({
      fileList: [fileID],
      success: res => {
        if (_seq !== seq) { resolve(false); return }
        const item = res.fileList[0]
        const url = item && item.tempFileURL

        // ★ 403 / 文件不存在 → 立刻标记失效，不再重试
        if (!url || item.status === 403 || item.status === 404) {
          console.warn('[TTS] 云存储文件无效:', word, item ? item.status : 'no-url', item && item.errMsg)
          _tempUrlCache.delete(fileID)
          _removeLocalStorageEntry(word)
          _removeDBEntry(word)
          resolve(false)
          return
        }

        // ★ 缓存到内存（同一次打开期间复用）
        _setCachedTempURL(fileID, url)

        try {
          audioCtx = wx.createInnerAudioContext()
          audioCtx.obeyMuteSwitch = false

          let settled = false
          const finish = (ok) => {
            if (settled) return
            settled = true
            if (!ok) {
              try { audioCtx.stop() } catch (e) {}
              try { audioCtx.destroy() } catch (e) {}
              audioCtx = null
              _tempUrlCache.delete(fileID)
            }
            resolve(ok)
          }

          audioCtx.onError(err => {
            console.warn('[TTS] 云端播放失败:', word, (err && (err.errCode || err.errMsg)) || 'unknown')
            finish(false)
          })

          audioCtx.src = url
          audioCtx.play()

          // 300ms 宽限期后保存 tempURL 到 localStorage
          setTimeout(() => {
            _setStorageWithTempURL(word, fileID, url)
            finish(true)
          }, 400)
        } catch (e) {
          console.warn('[TTS] 云端创建音频失败:', word, e)
          resolve(false)
        }
      },
      fail: err => {
        console.warn('[TTS] getTempFileURL 失败:', word, err.errMsg || err)
        resolve(false)
      }
    })
  })
}

/** 清除 localStorage 中的临时URL标记，保留 fileID */
function _markTempURLStale(word) {
  try {
    const storedData = _getStorage(word)
    if (storedData && storedData.fileID) {
      wx.setStorageSync(STORAGE_PREFIX + word, JSON.stringify({ fileID: storedData.fileID, t: Date.now() }))
    }
  } catch (e) {}
}

/** 彻底删除单词的 localStorage 缓存记录 */
function _removeLocalStorageEntry(word) {
  try { wx.removeStorageSync(STORAGE_PREFIX + word) } catch (e) {}
}

/** 从云数据库删除失效的音频记录 */
function _removeDBEntry(word) {
  if (!DB || !word) return
  try {
    DB.collection(COLLECTION).where({ word }).remove().catch(() => {})
  } catch (e) {}
}

/** 保存 fileID + tempURL 到 localStorage */
function _setStorageWithTempURL(word, fileID, tempURL) {
  try {
    wx.setStorageSync(STORAGE_PREFIX + word, JSON.stringify({ fileID, tempURL, t: Date.now() }))
  } catch (e) { /* 存储满则静默失败 */ }
}

// ==================== 公开方法 ====================

/**
 * 播放单词发音（三级缓存：localStorage → 数据库 → 云函数）
 * @param {string}  word         单词
 * @param {object}  [options]
 * @param {boolean} [options.throttle] 是否启用 1.5s 节流（按钮点击场景）
 * @param {boolean} [options.showError] 失败时是否弹 Toast，默认 false
 */
async function playWord(word, options = {}) {
  if (!word) return

  // ---- 节流：1.5s 内连续点击忽略 ----
  if (options.throttle) {
    const now = Date.now()
    if (now - _lastPlayTime < THROTTLE_MS) return
    _lastPlayTime = now
  }

  _cleanup()
  const seq = _seq

  // ====== L1：localStorage 缓存 → 直接播放 tempURL ======
  const storedData = _getStorage(word)
  // ★ 检查 tempURL 是否过期（云存储签名有效期 2 小时，保守取 50 分钟）
  const TEMP_URL_MAX_AGE = 50 * 60 * 1000
  if (storedData && storedData.tempURL && storedData.t && (Date.now() - storedData.t < TEMP_URL_MAX_AGE)) {
    const ok = await _playFromURL(word, storedData.tempURL, seq)
    if (ok) return
    // ★ tempURL 过期：清除缓存标记，保留 fileID 供 L1.5 用
    try {
      if (storedData.fileID) {
        _tempUrlCache.delete(storedData.fileID)
        _markTempURLStale(word)
      } else {
        _removeLocalStorageEntry(word)
      }
    } catch (e) {}
  } else if (storedData && storedData.tempURL && (!storedData.t || Date.now() - storedData.t >= TEMP_URL_MAX_AGE)) {
    // ★ tempURL 已过期，主动清除，避免下次再用过期 URL
    _markTempURLStale(word)
  }

  // ====== L1.5：localStorage/DB fileID → _playFromFileID ======
  if (storedData && storedData.fileID) {
    const ok = await _playFromFileID(word, storedData.fileID, seq)
    if (ok) return
    // ★ fileID 可能已失效（403/404），_playFromFileID 已做内部清理
    _tempUrlCache.delete(storedData.fileID)
  }
  if (DB) {
    try {
      const { data: rows } = await DB.collection(COLLECTION).where({ word }).limit(1).get()
      if (rows && rows.length > 0 && rows[0].cloudFileID) {
        const ok = await _playFromFileID(word, rows[0].cloudFileID, seq)
        if (ok) { _setStorage(word, rows[0].cloudFileID); return }
        // ★ DB 记录可能已失效，_playFromFileID 已做内部清理
        _tempUrlCache.delete(rows[0].cloudFileID)
      }
    } catch (e) {}
  }

  // ====== L2：云函数（有道直链下载 + 后台缓存）======
  try {
    const cfRes = await wx.cloud.callFunction({
      name: 'ttsAudio',
      data: { word },
      config: { timeout: 15000 }
    })

    if (_seq !== seq) return

    if (!cfRes.result || cfRes.result.err || (!cfRes.result.url && !cfRes.result.directUrl)) {
      console.warn('[TTS] 云函数返回为空:', word, cfRes.result && cfRes.result.err || '')
      if (options.showError) {
        wx.showToast({ title: '暂无发音数据', icon: 'none', duration: 1500 })
      }
      return
    }

    const { url: playUrl, directUrl, fileID } = cfRes.result

    // ★ 降级顺序：云存储链接 → 客户端重取 → 有道直链兜底
    try {
      audioCtx = wx.createInnerAudioContext()
    } catch (e) {
      console.warn('[TTS] 创建 AudioContext 失败:', word, e)
      return
    }
    audioCtx.obeyMuteSwitch = false

    let retries = 0
    audioCtx.onError(async err => {
      console.warn('[TTS] 播放失败:', word, (err && (err.errCode || err.errMsg)) || 'unknown')
      retries++
      // 第1次降级：客户端重新取临时链接
      if (retries === 1 && fileID) {
        console.log('[TTS] 客户端重取临时链接:', word)
        try {
          const res = await wx.cloud.getTempFileURL({ fileList: [fileID] })
          const item = res.fileList[0]
          const newUrl = item && item.tempFileURL
          if (newUrl && item.status !== 403 && item.status !== 404) {
            audioCtx.src = newUrl
            audioCtx.play()
            return
          }
        } catch (e) {}
      }
      // 第2次降级：有道直链（慢但可靠）
      if (retries >= 2 && directUrl) {
        console.log('[TTS] 降级有道直链:', word)
        audioCtx.src = directUrl
        audioCtx.play()
        return
      }
      if (options.showError) {
        wx.showToast({ title: '发音播放失败', icon: 'none', duration: 1500 })
      }
    })

    audioCtx.src = playUrl || directUrl || ''
    audioCtx.play()

    // 后台异步：缓存 fileID + 临时链接
    if (fileID) _cacheToLocal(word, fileID, playUrl)

  } catch (e) {
    console.warn('[TTS] 云函数调用异常:', word, e.errMsg || e.message)
    if (options.showError) {
      wx.showToast({ title: '发音服务异常', icon: 'none', duration: 1500 })
    }
  }
}

/**
 * 后台异步：缓存 fileID + 临时链接到 localStorage
 */
async function _cacheToLocal(word, fileID, tempURL) {
  if (!fileID) return
  if (tempURL) {
    _setStorageWithTempURL(word, fileID, tempURL)
  } else {
    _setStorage(word, fileID)
  }
}

/**
 * 批量预下载发音到 localStorage 缓存
 * 仅从数据库读取（不触发云函数下载），跳过无记录单词
 * @param {string[]} words
 * @param {function} onProgress (loaded, total)
 * @returns {Promise<{cached: number, skipped: number}>}
 */
async function preloadAudio(words, onProgress) {
  if (!words || words.length === 0) return { cached: 0, skipped: 0 }
  if (!DB) {
    console.warn('[TTS] 预载失败：数据库不可用')
    return { cached: 0, skipped: words.length }
  }

  let cached = 0, skipped = 0
  const batchSize = 20

  for (let i = 0; i < words.length; i += batchSize) {
    const batch = words.slice(i, i + batchSize)

    try {
      const { data: rows } = await DB.collection(COLLECTION)
        .where({ word: DB.command.in(batch) })
        .get()

      for (const row of rows) {
        _setStorage(row.word, row.cloudFileID)
        cached++
      }
      skipped += batch.length - rows.length
    } catch (e) {
      skipped += batch.length
    }

    if (onProgress) onProgress(Math.min(i + batchSize, words.length), words.length)
  }

  return { cached, skipped }
}

/** 检查单词是否有本地缓存记录 */
function hasCache(word) {
  return !!_getStorage(word)
}

/** 停止播放 */
function stop() {
  _cleanup()
}

/**
 * 预取单词音频 URL 到内存缓存（异步，不阻塞当前播放）
 * 调用时机：当前单词播放时，预取下一个单词的 tempURL
 * @param {string} word
 */
async function prefetch(word) {
  if (!word) return
  // L1: localStorage 中有 fileID，预取它的 tempURL
  const storedData = _getStorage(word)
  const fileID = storedData && storedData.fileID
  if (fileID) {
    await _prefetchTempURL(fileID)
    return
  }
  // L2: 查 DB
  if (DB) {
    try {
      const { data: rows } = await DB.collection(COLLECTION).where({ word }).limit(1).get()
      if (rows && rows.length > 0 && rows[0].cloudFileID) {
        _setStorage(word, rows[0].cloudFileID)
        await _prefetchTempURL(rows[0].cloudFileID)
      }
    } catch (e) {}
  }
}

/**
 * 批量预取单词 tempURL 到内存/磁盘缓存（异步，不阻塞 UI）
 * 遍历 words，对已在 localStorage 有 fileID 的词执行 tempURL 预取，
 * 对缺失 tempURL 的 fileID 合并一次 getTempFileURL 批量换取。
 * 完全无记录的词跳过（不触发云函数）。
 * @param {string[]} words 单词数组
 */
async function prefetchTempUrls(words) {
  if (!words || words.length === 0) return
  const pendingFileIDs = []
  for (const word of words) {
    const storedData = _getStorage(word)
    if (!storedData || !storedData.fileID) continue
    // 已有有效 tempURL → 直接入内存缓存
    if (storedData.tempURL && _getCachedTempURL(storedData.fileID)) continue
    if (storedData.tempURL) {
      _setCachedTempURL(storedData.fileID, storedData.tempURL)
      continue
    }
    // 有 fileID 但无 tempURL → 收集后批量换取
    if (!_getCachedTempURL(storedData.fileID)) {
      pendingFileIDs.push({ word, fileID: storedData.fileID })
    }
  }
  if (pendingFileIDs.length === 0) return
  // 批量 getTempFileURL
  try {
    const fileList = pendingFileIDs.map(p => p.fileID)
    const res = await wx.cloud.getTempFileURL({ fileList })
    if (!res || !res.fileList) return
    for (let i = 0; i < res.fileList.length; i++) {
      const item = res.fileList[i]
      const url = item.tempFileURL
      if (!url) continue
      _setCachedTempURL(item.fileID, url)
      // 写回 localStorage 以备下次打开复用
      const p = pendingFileIDs[i]
      if (p) _setStorageWithTempURL(p.word, item.fileID, url)
    }
  } catch (e) {
    console.warn('[TTS] prefetchTempUrls 批量取链接失败:', e)
  }
}

module.exports = { playWord, stop, preloadAudio, hasCache, prefetch, prefetchTempUrls }
