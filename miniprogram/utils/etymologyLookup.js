/**
 * 词根词缀查找工具 — 三层优先级
 *   1. 静态 etymologyMap（app.globalData 中，启动时加载）
 *   2. AI 缓存（本地 Storage key: etymology_ai_cache）
 *   3. AI 实时生成（云函数 etymologyGenerate）
 *
 * 用法：
 *   const info = await etymologyLookup.lookup('concept')
 *   if (info) { 显示 info.root + info.meaning }
 */
const CACHE_KEY = 'etymology_ai_cache'

/** 获取 AI 缓存 */
function getAICache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch (e) { return {} }
}

/** 写入 AI 缓存 */
function _setAICache(cache) {
  try { wx.setStorageSync(CACHE_KEY, JSON.stringify(cache)) } catch (e) {}
}

/**
 * 三层查找词根词缀
 * @param {string} word 单词
 * @returns {Promise<{root:string, meaning:string}|null>}
 */
async function lookup(word) {
  if (!word) return null
  const key = word.toLowerCase().trim()

  // 第一层：静态数据
  const app = getApp()
  if (app && app.globalData && app.globalData.etymologyMap) {
    const hit = app.globalData.etymologyMap[key]
    if (hit) return hit
  }

  // 第二层：AI 缓存
  const cache = getAICache()
  if (cache[key]) return cache[key]

  // 第三层：AI 实时生成
  try {
    const res = await wx.cloud.callFunction({
      name: 'etymologyGenerate',
      data: { word: key }
    })
    const result = res.result
    if (result && result.ok && result.data) {
      // 写入缓存
      cache[key] = result.data
      _setAICache(cache)
      return result.data
    }
  } catch (e) {
    // 静默降级：AI 调用失败不抛异常
    console.warn('[etymologyLookup] AI 调用失败:', e.errMsg || e.message)
  }

  return null
}

/**
 * 同步查找（仅查静态数据，不调用 AI）
 * 用于不需要等待的场景
 */
function lookupSync(word) {
  if (!word) return null
  const key = word.toLowerCase().trim()
  const app = getApp()
  if (app && app.globalData && app.globalData.etymologyMap) {
    return app.globalData.etymologyMap[key] || null
  }
  return null
}

/** 预热加载：对当前页的单词批量查询 AI，展示更流畅 */
async function preload(words) {
  if (!words || words.length === 0) return
  const cache = getAICache()
  const toFetch = []
  const app = getApp()
  const staticMap = (app && app.globalData && app.globalData.etymologyMap) ? app.globalData.etymologyMap : {}

  for (const w of words) {
    const key = (w.word || w).toLowerCase().trim()
    if (!key) continue
    if (staticMap[key]) continue
    if (cache[key]) continue
    toFetch.push(key)
  }

  // 每次只取 5 个，防止并发过多
  const batch = toFetch.slice(0, 5)
  for (const key of batch) {
    try {
      const res = await wx.cloud.callFunction({
        name: 'etymologyGenerate',
        data: { word: key }
      })
      const result = res.result
      if (result && result.ok && result.data) {
        cache[key] = result.data
      }
    } catch (e) { /* 静默降级 */ }
  }
  _setAICache(cache)
}

/** 清除 AI 缓存（调试用） */
function clearCache() {
  try { wx.removeStorageSync(CACHE_KEY) } catch (e) {}
}

module.exports = { lookup, lookupSync, preload, clearCache }
