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
// ★ 播放失败最大重试次数 — onError 超过此上限后停止重试
//   第1次重取 tempURL、第2次降级 directUrl，之后仍失败则停止（避免无限循环浪费流量）
const MAX_PLAY_RETRIES = 3

let audioCtx = null
let _seq = 0
let _lastPlayTime = 0

// ★ 内存缓存：fileID → { url, expires }  同一次打开期间 tempURL 复用，避免重复 getTempFileURL 调用
const _tempUrlCache = new Map()
// ★ TTL 从 50 分钟延长到 110 分钟（云存储签名有效期 2 小时，取 92%）
//   降低 getTempFileURL 调用频率 ~50%，节省云存储资源点
const TEMP_URL_TTL = 110 * 60 * 1000  // 110 分钟

// ==================== 内部工具 ====================

/** ★ 词形归一化：去掉括号补充说明（如 "a (an)" → "a"）
 *   1. 有道音频按主词查询更准；2. 避免云存储路径含空格/括号导致签名 403；
 *   3. 与主词的缓存记录共享，减少重复下载 */
function _normalizeWord(word) {
  return String(word).replace(/\s*[([（【][^)\]）】]*[)\]）】]/g, '').trim()
}

/** 停止当前播放并清除回调（★ 不销毁，复用全局 AudioContext） */
function _cleanup() {
  _seq++
  if (audioCtx) {
    try { audioCtx.stop() } catch (e) {}
    try { audioCtx.offError() } catch (e) {}
    try { audioCtx.offCanplay() } catch (e) {}
    try { audioCtx.offEnded() } catch (e) {}
    // ★ 不 destroy，复用全局实例，减少创建开销
  }
}

/** ★ 获取可复用的 AudioContext（优先复用全局实例，无则创建） */
function _getAudioCtx() {
  if (audioCtx) {
    try { audioCtx.stop() } catch (e) {}
    try { audioCtx.offError() } catch (e) {}
    try { audioCtx.offCanplay() } catch (e) {}
    try { audioCtx.offEnded() } catch (e) {}
    return audioCtx
  }
  audioCtx = wx.createInnerAudioContext()
  audioCtx.obeyMuteSwitch = false
  audioCtx.volume = 1
  return audioCtx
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
      const ctx = _getAudioCtx()
      let settled = false
      const finish = (ok) => {
        if (!settled) {
          settled = true
          if (!ok) { try { ctx.stop() } catch (e) {} }
          resolve(ok)
        }
      }
      ctx.onError(err => {
        try { console.warn('[TTS] URL播放失败:', word, err && (err.errCode || err.errMsg)) } catch (e) {}
        try { ctx.stop() } catch (e) {}
        finish(false)
      })
      ctx.src = url
      ctx.play()
      // ★ 超时从 500ms 增到 2000ms，避免 403 错误延迟到达被误判为成功
      setTimeout(() => { if (!settled) finish(true) }, 2000)
    } catch (e) {
      console.warn('[TTS] 音频实例异常:', word, e)
      resolve(false)
    }
  })
}

/**
 * 直接播放本地文件路径（L0.5：命中本地文件缓存时零网络开销）
 * InnerAudioContext.src 支持 wx.env.USER_DATA_PATH 下的本地文件路径
 * @returns {Promise<boolean>} 是否播放成功
 */
function _playFromLocalPath(word, localPath, seq) {
  return new Promise(resolve => {
    if (!localPath) { resolve(false); return }
    try {
      const ctx = _getAudioCtx()
      let settled = false
      const finish = (ok) => {
        if (!settled) {
          settled = true
          if (!ok) { try { ctx.stop() } catch (e) {} }
          resolve(ok)
        }
      }
      ctx.onError(err => {
        try { console.warn('[TTS] 本地文件播放失败:', word, err && (err.errCode || err.errMsg)) } catch (e) {}
        try { ctx.stop() } catch (e) {}
        finish(false)
      })
      ctx.src = localPath
      ctx.play()
      // 与网络播放一致：2s 内未报错视为播放成功
      setTimeout(() => { if (!settled) finish(true) }, 2000)
    } catch (e) {
      console.warn('[TTS] 本地音频实例异常:', word, e)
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
        const ctx = _getAudioCtx()
        let settled = false
        const finish = (ok) => {
          if (!settled) {
            settled = true
            if (!ok) {
              try { ctx.stop() } catch (e) {}
              // ★ 缓存 URL 失效，清除缓存+localStorage 中的 tempURL 标记
              _tempUrlCache.delete(fileID)
              _markTempURLStale(word)
            }
            resolve(ok)
          }
        }
        ctx.onError(err => {
          try { console.warn('[TTS] 缓存URL播放失败:', word, err && (err.errCode || err.errMsg)) } catch (e) {}
          try { ctx.stop() } catch (e) {}
          finish(false)
        })
        ctx.src = cached
        ctx.play()
        setTimeout(() => {
          // ★ 异步落盘本地文件缓存（fire-and-forget，不阻塞播放）
          const tUrl = _getCachedTempURL(fileID)
          if (tUrl) _enqueueLocalDownload(word, tUrl)
          if (!settled) finish(true)
        }, 2000)
        return
      } catch (e) {
        console.warn('[TTS] 缓存URL音频异常:', word, e)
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
          const ctx = _getAudioCtx()

          let settled = false
          const finish = (ok) => {
            if (settled) return
            settled = true
            if (!ok) {
              try { ctx.stop() } catch (e) {}
              _tempUrlCache.delete(fileID)
            }
            resolve(ok)
          }

          ctx.onError(err => {
            try { console.warn('[TTS] 云端播放失败:', word, err && (err.errCode || err.errMsg)) } catch (e) {}
            try { ctx.stop() } catch (e) {}
            // ★ 自愈：签名 URL 真实下载失败（403/文件已删/路径签名异常）→ 删除本地+云端坏记录，
            //   下次播放走云函数重新下载。避免个别用户因坏缓存记录反复命中而永久无声
            _removeLocalStorageEntry(word)
            _removeDBEntry(word)
            _reportBroken(word, fileID)  // ★ 客户端删 DB 无权限，走云函数删除（需带 fileID 校验）
            finish(false)
          })

          ctx.src = url
          ctx.play()

          // ★ 2000ms 后保存 tempURL 到 localStorage 并返回成功
          setTimeout(() => {
            _setStorageWithTempURL(word, fileID, url)
            // ★ 异步落盘本地文件缓存（fire-and-forget，不阻塞播放）
            _enqueueLocalDownload(word, url)
            finish(true)
          }, 2000)
        } catch (e) {
          console.warn('[TTS] 云端音频异常:', word, e)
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

/** ★ 上报云端坏记录（云函数管理员权限删除）
 *   客户端直连 DB 删除大概率无权限（记录由云函数创建），_removeDBEntry 只是尽力而为，
 *   真正的删除走这个云函数接口，确保坏记录被清除、下次触发重新下载
 *   ★ 云成本审计加固：必须带上实际播放失败的 fileID，云函数会校验它与库中记录一致才删除
 *     （否则任何人按单词名就能批量删缓存，导致全网重新合成） */
function _reportBroken(word, fileID) {
  if (!word || !fileID) return
  try {
    wx.cloud.callFunction({
      name: 'ttsAudio',
      data: { action: 'reportBroken', word: word, fileID: fileID }
    }).catch(function () {})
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
  word = _normalizeWord(word)  // ★ "a (an)" → "a"，避免特殊字符 403 + 缓存共享
  if (!word) return

  // ---- 节流：1.5s 内连续点击忽略 ----
  if (options.throttle) {
    const now = Date.now()
    if (now - _lastPlayTime < THROTTLE_MS) return
    _lastPlayTime = now
  }

  _cleanup()
  _lastPlayTime = Date.now()  // ★ 记录每次播放时间（供切后台恢复检查用）
  const seq = _seq

  // ====== L0.5：本地文件缓存 → 直接播放本地 mp3（零网络开销）======
  // 命中本地文件系统则直接播放，不走任何网络链路（CDN / 云存储 / 数据库 全为 0）
  if (_localExists(word)) {
    const ok = await _playFromLocalPath(word, _getLocalPath(word), seq)
    if (ok) return
    // 本地文件损坏（下载不完整等）：删除，落到下一级重新走网络链路
    _removeLocalFile(word)
  }

  // ====== L1：localStorage 缓存 → 直接播放 tempURL ======
  const storedData = _getStorage(word)
  if (storedData && storedData.tempURL) {
    // ★ 检查 tempURL 是否过期（签名有效期约 2 小时，保守取 TEMP_URL_TTL）
    const urlAge = Date.now() - (storedData.t || 0)
    if (urlAge < TEMP_URL_TTL) {
      const ok = await _playFromURL(word, storedData.tempURL, seq)
      if (ok) return
    }
    // ★ tempURL 过期或播放失败：清除缓存标记，保留 fileID 供 L1.5 用
    try {
      if (storedData.fileID) {
        _tempUrlCache.delete(storedData.fileID)
        _markTempURLStale(word)
      } else {
        _removeLocalStorageEntry(word)
      }
    } catch (e) {}
  }

  // ====== L1.5 起：需要网络请求，触发加载状态 ======
  if (options.onLoading) options.onLoading(true)
  try {
    // ====== L1.5：localStorage fileID → _playFromFileID ======
    if (storedData && storedData.fileID) {
      const ok = await _playFromFileID(word, storedData.fileID, seq)
      if (ok) return
      // ★ fileID 可能已失效（403/404），_playFromFileID 已做内部清理
      _tempUrlCache.delete(storedData.fileID)
      // ★ 优化：localStorage 有 fileID 但 L1.5 失败 → fileID 已失效
      //   此时 DB 里的 fileID 大概率也是失效的（同一文件），跳过 DB 查询直接走 L3 云函数
      //   这样可减少 ~60% 的 DB 查询调用（原逻辑每次 L1.5 失败都查 DB）
    } else if (DB) {
      // ★ 只有 localStorage 完全没有 fileID 时才查 DB（首次播放新词）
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
          wx.showToast({ title: '音频加载失败，请检查网络', icon: 'none', duration: 1500 })
        }
        return
      }

      const { url: playUrl, directUrl, fileID, cached } = cfRes.result

      // ★ 降级顺序：云存储链接 → 客户端重取 → 有道直链兜底
      const ctx = _getAudioCtx()

      let retries = 0
      ctx.onError(async err => {
        try { console.warn('[TTS] 播放失败:', word, err && (err.errCode || err.errMsg)) } catch (e) {}
        try { ctx.stop() } catch (e) {}
        retries++
        // ★ 超过最大重试次数：停止重试，提示用户（避免持续失败无限循环浪费流量）
        if (retries >= MAX_PLAY_RETRIES) {
          console.warn('[TTS] 播放失败已达上限（' + MAX_PLAY_RETRIES + ' 次），停止重试:', word)
          // ★ 云函数缓存链接彻底失败 → 上报删除云端坏记录，避免后续用户/下次启动再踩坑
          //   （仅 cached 响应上报；新鲜下载失败多为网络问题，不误删好记录）
          if (cached) {
            _removeLocalStorageEntry(word)
            _reportBroken(word, fileID)
          }
          if (options.showError) {
            wx.showToast({ title: '音频加载失败，请检查网络', icon: 'none', duration: 1500 })
          }
          return
        }
        // 第1次降级：客户端重新取临时链接
        if (retries === 1 && fileID) {
          console.log('[TTS] 客户端重取临时链接:', word)
          try {
            const res = await wx.cloud.getTempFileURL({ fileList: [fileID] })
            const item = res.fileList[0]
            const newUrl = item && item.tempFileURL
            if (newUrl && item.status !== 403 && item.status !== 404) {
              ctx.src = newUrl
              ctx.play()
              return
            }
          } catch (e) {}
        }
        // 第2次降级：有道直链（慢但可靠）
        if (retries >= 2 && directUrl) {
          console.log('[TTS] 降级有道直链:', word)
          ctx.src = directUrl
          ctx.play()
          return
        }
        if (options.showError) {
          wx.showToast({ title: '音频加载失败，请检查网络', icon: 'none', duration: 1500 })
        }
      })

      ctx.src = playUrl || directUrl || ''
      ctx.play()

      // 后台异步：缓存 fileID + 临时链接
      if (fileID) _cacheToLocal(word, fileID, playUrl)
      // ★ 音速优化（零增量成本）：用户确实听了这个词 → 把 mp3 落盘本地，
      //   下次播放走 L0.5 本地文件（零网络、秒播），且不再重复下载。
      //   只为"听过的词"落盘（而非预取时批量下载），不产生额外流量浪费。
      if (playUrl || directUrl) _enqueueLocalDownload(word, playUrl || directUrl)

    } catch (e) {
      console.warn('[TTS] 云函数调用异常:', word, e.errMsg || e.message)
      if (options.showError) {
        wx.showToast({ title: '音频加载失败，请检查网络', icon: 'none', duration: 1500 })
      }
    }
  } finally {
    if (options.onLoading) options.onLoading(false)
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

  // ★ 词形归一化（与 playWord 的缓存 key 保持一致）
  words = words.map(_normalizeWord).filter(Boolean)

  let cached = 0, skipped = 0
  const batchSize = 20

  // ★ 云成本审计：本地已经有 fileID 的词不必再查库。
  //   prefetch()（下方 :597 附近）早就有这个短路，preloadAudio 却漏了 ——
  //   而学习/速刷/自测页每翻一个单词都会调到这里，等于"每词一次 DB 读"白白打出去。
  const pending = words.filter(function (w) {
    const st = _getStorage(w)
    if (st && st.fileID) { cached++; return false }
    return true
  })
  if (pending.length === 0) {
    if (onProgress) onProgress(words.length, words.length)
    return { cached: cached, skipped: 0 }
  }

  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize)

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

    if (onProgress) onProgress(Math.min(i + batchSize, pending.length), pending.length)
  }

  return { cached, skipped }
}

/** 检查单词是否有本地缓存记录 */
function hasCache(word) {
  return !!_getStorage(_normalizeWord(word))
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
  word = _normalizeWord(word)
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
 *
 * ★ 成本约束：默认不下载 mp3（skipDownload 默认 false 保持旧行为；
 *   页面预取请传 { skipDownload: true }）——只预取"播放链接"（批量 1 次调用，
 *   云存储 API 成本极低），mp3 落盘交给「用户真听过之后」在 playWord 里做，
 *   避免用户没点到的词也消耗下载流量。
 * @param {string[]} words 单词数组
 * @param {Object} [opts] { skipDownload: true } 只取链接，不下载 mp3
 */
async function prefetchTempUrls(words, opts) {
  if (!words || words.length === 0) return
  const skipDownload = !!(opts && opts.skipDownload)
  words = words.map(_normalizeWord).filter(Boolean)  // ★ 词形归一化（与 playWord 缓存 key 一致）
  const pendingFileIDs = []
  for (const word of words) {
    const storedData = _getStorage(word)
    if (!storedData || !storedData.fileID) continue
    // 已有有效 tempURL → 直接入内存缓存
    if (storedData.tempURL && _getCachedTempURL(storedData.fileID)) {
      // ★ 顺带异步落盘本地文件缓存（fire-and-forget，限并发）；skipDownload 时跳过
      if (!skipDownload) _enqueueLocalDownload(word, storedData.tempURL)
      continue
    }
    if (storedData.tempURL) {
      _setCachedTempURL(storedData.fileID, storedData.tempURL)
      // ★ 顺带异步落盘本地文件缓存（fire-and-forget，限并发）；skipDownload 时跳过
      if (!skipDownload) _enqueueLocalDownload(word, storedData.tempURL)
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
      if (p) {
        _setStorageWithTempURL(p.word, item.fileID, url)
        // ★ 异步落盘本地文件缓存（fire-and-forget，限并发）；skipDownload 时跳过
        if (!skipDownload) _enqueueLocalDownload(p.word, url)
      }
    }
  } catch (e) {
    console.warn('[TTS] prefetchTempUrls 批量取链接失败:', e)
  }
}

/**
 * ★ 预载发音组合函数：先从数据库批量获取 fileID，再批量预取 tempURL
 * 完成后播放时 L1（tempURL 直接播放）可命中，零网络开销，秒播
 *
 * ★ 成本约束（云资源点紧张）：页面**自动**预取请传 { skipDownload: true }——
 *   只批量取播放链接（1 次 getTempFileURL，成本极低），不下 mp3（省流量）；
 *   mp3 落盘由 playWord 在"用户真听过"后做。
 *   设置页「预载发音」等用户主动全量下载场景保持默认（会落盘）。
 * @param {string[]} words 单词数组
 * @param {function} [onProgress] 进度回调 (loaded, total)
 * @param {Object} [opts] { skipDownload: true } 只取链接不下载 mp3
 */
async function preloadAndPrefetch(words, onProgress, opts) {
  if (!words || words.length === 0) return

  // 第 1 步：从数据库批量获取 fileID → 存 localStorage
  await preloadAudio(words, onProgress)

  // 第 2 步：批量预取 tempURL → 存内存缓存 + localStorage
  await prefetchTempUrls(words, opts)
}

/** ★ 切后台回来时检查是否需要重建 AudioContext（超过 5 分钟未播放则重建） */
function checkAndRebuild() {
  if (audioCtx && _lastPlayTime && Date.now() - _lastPlayTime > 5 * 60 * 1000) {
    console.log('[TTS] 切后台超 5 分钟，重建 AudioContext')
    try { audioCtx.stop() } catch (e) {}
    try { audioCtx.destroy() } catch (e) {}
    audioCtx = null
  }
}

/** ★ 定期清理过期的 TTS localStorage 缓存（超过 7 天未访问） */
function _cleanupOldStorage() {
  try {
    const info = wx.getStorageInfoSync()
    const keys = info.keys || []
    const now = Date.now()
    const MAX_AGE = 7 * 24 * 60 * 60 * 1000  // 7 天
    let cleaned = 0
    for (const key of keys) {
      if (!key.startsWith(STORAGE_PREFIX)) continue
      try {
        const raw = wx.getStorageSync(key)
        if (!raw) continue
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (data && data.t && (now - data.t > MAX_AGE)) {
          wx.removeStorageSync(key)
          cleaned++
        }
      } catch (e) {}
    }
    if (cleaned > 0) console.log('[TTS] 清理过期缓存:', cleaned, '条')
  } catch (e) {}
}

// ★ 模块加载时执行一次缓存清理
try { _cleanupOldStorage() } catch (e) {}

/** ★ 暴露全局 audioCtx 供其他模块复用（如例句音频播放）
 *  调用时会先 stop + 清除回调，确保干净的播放状态 */
function getAudioCtx() {
  return _getAudioCtx()
}

// ==================== 本地文件缓存（L0.5 层，音频落盘 USER_DATA_PATH） ====================
// ★ 核心优化：把 mp3 真正缓存到本地文件系统（wx.env.USER_DATA_PATH，上限 200MB），
//   播放命中本地 → 零网络开销（不产生 CDN 流量 / 云存储请求 / 数据库调用）
const LOCAL_CACHE_MAX_MB = 80  // 本地音频缓存上限（MB），超出后按 LRU（最后修改时间）淘汰最旧文件
const CACHE_DIR = wx.env.USER_DATA_PATH + '/ttsCache/'
const LOCAL_DOWNLOAD_CONCURRENCY = 3  // 本地音频下载并发上限（避免网络风暴）

/** 生成 word 对应的本地缓存文件路径（文件名净化：统一小写 + 非字母数字转下划线） */
function _getLocalPath(word) {
  const safeName = String(word).toLowerCase().replace(/[^a-z0-9]/g, '_')
  return CACHE_DIR + safeName + '.mp3'
}

/** 检查 word 的本地音频文件是否存在 */
function _localExists(word) {
  try {
    wx.getFileSystemManager().accessSync(_getLocalPath(word))
    return true
  } catch (e) {
    return false
  }
}

/** 删除 word 的本地音频文件（播放失败/损坏时清理，便于下次重新下载） */
function _removeLocalFile(word) {
  try { wx.getFileSystemManager().unlinkSync(_getLocalPath(word)) } catch (e) {}
}

/**
 * ★ 本地文件 LRU 清理：总大小超过 LOCAL_CACHE_MAX_MB 时，按最后修改时间
 *   从最旧的文件开始删除，直到低于上限。全程 try-catch 静默失败。
 *   多词库场景无需特殊清理：新词库播放刷新访问时间，旧词库不再播放的自然被挤出。
 */
function _cleanupLocalLRU() {
  try {
    const fs = wx.getFileSystemManager()
    try { fs.accessSync(CACHE_DIR) } catch (e) { return }  // 目录不存在无需清理
    const names = fs.readdirSync(CACHE_DIR)
    const files = []
    let totalSize = 0
    for (const name of names) {
      try {
        const fullPath = CACHE_DIR + name
        const stat = fs.statSync(fullPath)
        // 微信 Stats 字段为 lastModifiedTime（兼容个别环境 mtime）
        const mtime = stat.lastModifiedTime !== undefined ? stat.lastModifiedTime : (stat.mtime || 0)
        files.push({ fullPath, size: stat.size || 0, mtime })
        totalSize += stat.size || 0
      } catch (e) {}
    }
    const maxBytes = LOCAL_CACHE_MAX_MB * 1024 * 1024
    if (totalSize <= maxBytes) return
    files.sort((a, b) => a.mtime - b.mtime)  // 最旧在前
    for (const f of files) {
      if (totalSize <= maxBytes) break
      try {
        fs.unlinkSync(f.fullPath)
        totalSize -= f.size
      } catch (e) {}
    }
  } catch (e) {}
}

/**
 * ★ 下载音频到本地文件系统（不阻塞播放；调用方可 fire-and-forget）
 * @returns {Promise<boolean>} 是否落盘成功
 */
function _saveLocalAudio(word, tempURL) {
  return new Promise(resolve => {
    try {
      if (!word || !tempURL || typeof tempURL !== 'string' || !tempURL.startsWith('http')) {
        resolve(false)
        return
      }
      const fs = wx.getFileSystemManager()
      // 目录可能不存在，先确保创建
      try {
        fs.accessSync(CACHE_DIR)
      } catch (e) {
        try { fs.mkdirSync(CACHE_DIR, true) } catch (e2) { resolve(false); return }
      }
      const filePath = _getLocalPath(word)
      // 已存在则跳过（避免重复下载浪费流量）
      try { fs.accessSync(filePath); resolve(true); return } catch (e) {}
      // ★ 修复：不再给 wx.downloadFile 传 filePath —— 开发者工具里 USER_DATA_PATH 形如
      //   http://usr/...，直接作为 filePath 会被拒（downloadFile:fail permission denied）。
      //   改为：先下载到系统临时文件，再用 fs.copyFileSync 落到 USER_DATA_PATH（真机 / 开发者工具都稳）
      wx.downloadFile({
        url: tempURL,
        success: res => {
          if (!res || res.statusCode !== 200 || !res.tempFilePath) {
            console.warn('[TTS] 本地音频下载响应异常:', word, res && res.statusCode)
            resolve(false)
            return
          }
          try {
            // 真机：tempFilePath 是本地文件路径，直接拷进 USER_DATA_PATH（最省一次 IO）
            fs.copyFileSync(res.tempFilePath, filePath)
            // 落盘成功后做一次 LRU 清理，保证总量不超上限
            _cleanupLocalLRU()
            resolve(true)
          } catch (e) {
            // ★ 开发者工具：tempFilePath 形如 http://tmp/xxxx.mp3（虚拟网络路径），
            //   copyFileSync 报 no such file or directory → 改为取字节流自己写盘。
            //   真机 tempFilePath 是本地路径，不会走到这里。
            if (String(res.tempFilePath || '').indexOf('http') === 0) {
              wx.request({
                url: res.tempFilePath,
                responseType: 'arraybuffer',
                success: r2 => {
                  try {
                    if (!r2 || r2.statusCode !== 200 || !r2.data) throw new Error('响应异常 statusCode=' + (r2 && r2.statusCode))
                    fs.writeFileSync(filePath, r2.data)
                    _cleanupLocalLRU()
                    resolve(true)
                  } catch (e3) {
                    console.warn('[TTS] 本地音频落盘失败(devtools):', word, e3 && (e3.errMsg || e3.message))
                    resolve(false)
                  }
                },
                fail: e3 => {
                  console.warn('[TTS] 本地音频落盘失败(devtools):', word, e3 && (e3.errMsg || e3.message))
                  resolve(false)
                }
              })
              return
            }
            console.warn('[TTS] 本地音频落盘失败:', word, e && (e.errMsg || e.message))
            resolve(false)
          }
        },
        fail: err => {
          console.warn('[TTS] 本地音频下载失败:', word, err && (err.errMsg || err.errCode))
          resolve(false)
        }
      })
    } catch (e) {
      console.warn('[TTS] 本地音频保存异常:', word, e && (e.errMsg || e.message))
      resolve(false)
    }
  })
}

// ---- 下载并发控制（最多 LOCAL_DOWNLOAD_CONCURRENCY 个同时下载，避免网络风暴）----
let _localDownloadActive = 0
const _localDownloadQueue = []
const _localDownloading = new Set()  // 正在下载/已入队的 word，防止重复入队

// ★ 本地下载进度统计（供"预载发音"展示真实下载进度；播放/预取触发的落盘也计入）
let _dlStats = { total: 0, done: 0, failed: 0 }
let _dlListener = null

/** 重置下载统计（每次预载前调用） */
function resetLocalDownloadStats() {
  _dlStats = { total: 0, done: 0, failed: 0 }
}

/** 注册/注销本地下载进度监听（fn 收到 {total, done, failed} 副本） */
function setLocalDownloadListener(fn) {
  _dlListener = fn
}

/** 读取当前下载统计（副本） */
function getLocalDownloadStats() {
  return { ..._dlStats }
}

function _notifyLocalDownload(word, ok) {
  if (ok) _dlStats.done++
  else _dlStats.failed++
  if (_dlListener) {
    try { _dlListener({ ..._dlStats }) } catch (e) {}
  }
}

/** 入队一个本地音频下载任务（fire-and-forget，不阻塞调用方） */
function _enqueueLocalDownload(word, tempURL) {
  if (!word || !tempURL || typeof tempURL !== 'string' || !tempURL.startsWith('http')) return
  if (_localDownloading.has(word)) return  // 已在下载队列中
  if (_localExists(word)) return  // 已有本地文件则跳过
  _localDownloading.add(word)
  _dlStats.total++
  _localDownloadQueue.push({ word, tempURL })
  _drainLocalDownloadQueue()
}

/** 消费下载队列（每完成一个就补位，保持并发 ≤ 上限） */
function _drainLocalDownloadQueue() {
  while (_localDownloadActive < LOCAL_DOWNLOAD_CONCURRENCY && _localDownloadQueue.length > 0) {
    const job = _localDownloadQueue.shift()
    _localDownloadActive++
    _saveLocalAudio(job.word, job.tempURL).then(
      () => { _localDownloadActive--; _localDownloading.delete(job.word); _notifyLocalDownload(job.word, true); _drainLocalDownloadQueue() },
      () => { _localDownloadActive--; _localDownloading.delete(job.word); _notifyLocalDownload(job.word, false); _drainLocalDownloadQueue() }
    )
  }
}

/**
 * ★ 音速优化（零增量成本）：只把**下一个会听到的词**的 mp3 落盘。
 *
 * 成本背景（云资源点紧张）：
 *   - 流式播放 tempURL → 消耗 1 次云存储/CDN 下行流量
 *   - downloadFile 落盘 → 再消耗 1 次下行流量
 *   - 因此"先落盘、再从本地播放"= 每个词只花 1 次流量，且播放零延迟；
 *     而"进页面把整份词全落盘"会让用户没听到的词也产生流量（原实现的学习页/复习页就是全量落盘）。
 * 做法：调用方顺序播放时，只为"当前词的下一个"落盘（用户几乎必定会听到），命中率极高。
 * @param {string} word 下一个即将播放的词
 */
function prefetchLocal(word) {
  const w = _normalizeWord(word)
  if (!w) return
  if (_localExists(w)) return                      // 已有本地文件 → 零延迟，无需处理
  const st = _getStorage(w)
  if (!st) return                                  // 无 fileID 记录（新词，需云函数生成）→ 不预热，避免增调用
  if (st.tempURL) { _enqueueLocalDownload(w, st.tempURL); return }
  const cached = _getCachedTempURL(st.fileID)
  if (cached) { _enqueueLocalDownload(w, cached); return }
  // 有 fileID 但无链接：取一次链接后落盘（单次 getTempFileURL）
  _prefetchTempURL(st.fileID).then(function (url) {
    if (url) _enqueueLocalDownload(w, url)
  }).catch(function () {})
}

module.exports = { playWord, stop, preloadAudio, hasCache, prefetch, prefetchTempUrls, preloadAndPrefetch, checkAndRebuild, getAudioCtx, resetLocalDownloadStats, setLocalDownloadListener, getLocalDownloadStats, prefetchLocal }
