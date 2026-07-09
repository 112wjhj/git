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

// ==================== 内部工具 ====================

/** 销毁当前音频实例 */
function _cleanup() {
  _seq++
  if (audioCtx) {
    try { audioCtx.destroy() } catch (e) {}
    audioCtx = null
  }
}

/** 将云存储 fileID + 临时链接存入 localStorage */
function _setStorage(word, fileID, tempURL) {
  try {
    wx.setStorageSync(STORAGE_PREFIX + word, JSON.stringify({ fileID, tempURL, t: Date.now() }))
  } catch (e) { /* 存储满则静默失败 */ }
}

/** 从 localStorage 读取缓存 */
function _getStorage(word) {
  try {
    const raw = wx.getStorageSync(STORAGE_PREFIX + word)
    if (!raw) return null
    const data = typeof raw === 'string' && raw.startsWith('{') ? JSON.parse(raw) : { fileID: raw }
    return data
  } catch (e) {
    return null
  }
}

/**
 * 直接播放已有 URL（不调 getTempFileURL，零网络开销）
 * @returns {Promise<boolean>} 是否播放成功
 */
function _playFromURL(word, url, seq) {
  return new Promise(resolve => {
    if (!url) { resolve(false); return }
    audioCtx = wx.createInnerAudioContext()
    audioCtx.obeyMuteSwitch = false
    let settled = false
    const finish = (ok) => { if (!settled) { settled = true; resolve(ok) } }
    audioCtx.onError(err => { console.warn('[TTS] URL播放失败:', word, err.errCode); finish(false) })
    audioCtx.src = url
    audioCtx.play()
    setTimeout(() => finish(true), 300)
  })
}

/**
 * 通过 fileID 获取临时播放链接并播放
 * @returns {Promise<boolean>} 是否播放成功
 */
function _playFromFileID(word, fileID, seq) {
  return new Promise(resolve => {
    wx.cloud.getTempFileURL({
      fileList: [fileID],
      success: res => {
        if (_seq !== seq) { resolve(false); return }
        const url = res.fileList[0] && res.fileList[0].tempFileURL
        if (!url) { resolve(false); return }

        // ★ 若 URL 指向的文件已不存在（403），直接标记失败
        if (res.fileList[0].status === 403 || res.fileList[0].errMsg) {
          console.warn('[TTS] 云存储文件无效:', word, res.fileList[0].status, res.fileList[0].errMsg)
          resolve(false)
          return
        }

        audioCtx = wx.createInnerAudioContext()
        audioCtx.obeyMuteSwitch = false

        let settled = false
        const finish = (ok) => {
          if (settled) return
          settled = true
          resolve(ok)
        }

        audioCtx.onError(err => {
          console.warn('[TTS] 云端播放失败:', word, err.errCode)
          finish(false)
        })

        audioCtx.src = url
        audioCtx.play()

        // 300ms 宽限期：若未报错则认为播放成功启动
        setTimeout(() => {
          // 缓存临时链接，下次直接播放（零网络开销）
          _setStorage(word, fileID, url)
          finish(true)
        }, 300)
      },
      fail: err => {
        console.warn('[TTS] getTempFileURL 失败:', word, err)
        resolve(false)
      }
    })
  })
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

  // ====== L1：localStorage 缓存 ======
  const storedData = _getStorage(word)
  if (storedData && storedData.tempURL) {
    const ok = await _playFromURL(word, storedData.tempURL, seq)
    if (ok) return
    try { wx.removeStorageSync(STORAGE_PREFIX + word) } catch (e) {}
  }

  // ====== L1.5：云数据库缓存 → 客户端自己取临时链接 ======
  if (storedData && storedData.fileID) {
    const ok = await _playFromFileID(word, storedData.fileID, seq)
    if (ok) return
  }
  if (DB) {
    try {
      const { data: rows } = await DB.collection(COLLECTION).where({ word }).limit(1).get()
      if (rows && rows.length > 0 && rows[0].cloudFileID) {
        const ok = await _playFromFileID(word, rows[0].cloudFileID, seq)
        if (ok) { _setStorage(word, rows[0].cloudFileID); return }
        try { await DB.collection(COLLECTION).where({ word }).remove() } catch (e) {}
      }
    } catch (e) {}
  }

  // ====== L2：云函数（有道直链下载 + 后台缓存）======
  // 客户端超时设 15s（默认 3s 不够有道下载 + 云存储上传）
  try {
    const cfRes = await wx.cloud.callFunction({
      name: 'ttsAudio',
      data: { word },
      config: { timeout: 15000 }
    })

    if (_seq !== seq) return  // 用户已切到下一个单词

    if (!cfRes.result || cfRes.result.err || (!cfRes.result.url && !cfRes.result.directUrl)) {
      console.warn('[TTS] 云函数返回错误:', word, cfRes.result && cfRes.result.err || '')
      if (options.showError) {
        wx.showToast({ title: '发音加载失败', icon: 'none', duration: 1500 })
      }
      return
    }

    const { url: playUrl, directUrl, fileID } = cfRes.result

    // 播放：三级降级 → 云存储链接 → 客户端重取 → 有道直链兜底
    audioCtx = wx.createInnerAudioContext()
    audioCtx.obeyMuteSwitch = false

    let retries = 0
    audioCtx.onError(async err => {
      console.warn('[TTS] 播放失败:', word, err.errCode)
      retries++
      // 第1次降级：客户端重新取临时链接
      if (retries === 1 && fileID) {
        console.log('[TTS] 客户端重取临时链接:', word)
        wx.cloud.getTempFileURL({
          fileList: [fileID],
          success: res => {
            const newUrl = res.fileList[0] && res.fileList[0].tempFileURL
            if (newUrl && res.fileList[0].status !== 403) {
              audioCtx.src = newUrl
              audioCtx.play()
              return
            }
            // 客户端重取也 403 → 继续走 retries=2 降级到有道
          }
        })
        return
      }
      // 第2次降级：有道直链（慢但可靠）
      if (retries === 2 && directUrl) {
        console.log('[TTS] 降级有道直链:', word)
        audioCtx.src = directUrl
        audioCtx.play()
        return
      }
      if (options.showError) {
        wx.showToast({ title: '发音播放失败', icon: 'none', duration: 1500 })
      }
    })

    audioCtx.src = playUrl || (directUrl || '')
    audioCtx.play()

    // 后台异步：缓存 fileID + 临时链接到 localStorage
    if (fileID) _cacheToLocal(word, fileID, playUrl)

  } catch (e) {
    console.warn('[TTS] 云函数调用异常:', word, e)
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
  _setStorage(word, fileID, tempURL)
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

module.exports = { playWord, stop, preloadAudio, hasCache }
