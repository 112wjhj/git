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

/** 写入本地缓存 */
function saveCache(data) {
  try { wx.setStorageSync(DETAIL_CACHE_KEY, JSON.stringify(data)) } catch (e) { }
}

/** 读取本地缓存 */
function getCache() {
  try {
    const raw = wx.getStorageSync(DETAIL_CACHE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (e) { return null }
}

module.exports = { generateDetail, saveCache, getCache }
