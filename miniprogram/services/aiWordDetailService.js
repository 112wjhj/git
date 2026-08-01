/**
 * AI 单词详解服务
 * 输入单词列表，返回每个单词的深度讲解（词根+联想记忆+例句）
 */
const DETAIL_CACHE_KEY = 'qb_word_detail_cache'

/** 从 AI 云函数获取单词详解 */
async function generateDetail(words) {
  if (!words || words.length === 0) return { ok: false, data: [] }

  try {
    const res = await wx.cloud.callFunction({
      name: 'aiWordDetail',
      data: { words: words.map(w => ({ word: w.word, meaning: w.meaning, status: w.status || 'unknown' })) }
    })
    const result = res.result
    if (result && result.ok && result.data) {
      return { ok: true, data: result.data }
    }
    return { ok: false, data: [], error: result ? result.error : 'unknown' }
  } catch (e) {
    console.error('[aiWordDetail] 调用失败:', e.errMsg || e.message)
    return { ok: false, data: [], error: e.errMsg || e.message }
  }
}

/**
 * ★ 写入本地缓存 — 加 lastAccessed 时间戳，供 storageCleaner 清理判断
 *   新格式：{ items: [...], lastAccessed: timestamp }
 *   storageCleaner 已兼容新格式（取 data.lastAccessed）
 */
function saveCache(data) {
  var storageCleaner = require('../utils/storageCleaner')
  var payload = {
    items: data,
    lastAccessed: Date.now()
  }
  storageCleaner.safeSet(DETAIL_CACHE_KEY, JSON.stringify(payload), { silent: true })
}

/**
 * ★ 读取本地缓存 — 兼容旧格式（纯数组/JSON 字符串）和新格式（{items, lastAccessed}）
 */
function getCache() {
  try {
    const raw = wx.getStorageSync(DETAIL_CACHE_KEY)
    if (!raw) return null
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    // 新格式
    if (parsed && parsed.items) return parsed.items
    // 旧格式（纯数组）
    return parsed
  } catch (e) { console.error('[aiWordDetail] JSON解析失败:', e && e.message || e); return null }
}

module.exports = { generateDetail, saveCache, getCache }
