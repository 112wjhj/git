/**
 * 例句查询工具 · 统一入口（本地 JSON 查找，不再调用云函数）
 *
 * 设计：
 * - 所有词库（小学/专升本/原有全部词库）统一使用同一套查询逻辑
 * - 从 wordBanks.downloadCommonExamples() 下载整份公共例句库到本地
 * - 例句库以单词小写文本为 key，加载后缓存在 wx.setStorageSync（键名 qb_common_examples）
 * - 后续优先读取本地缓存，不发起网络请求
 * - 引入版本号机制，例句库更新时用户自动重新下载
 *
 * 调用链：
 *   _updateCurrentExample(cw)
 *     → fetchExample(cw.word)
 *       → 内存缓存命中 → 直接返回
 *       → 缓存未命中 → 从本地 storage 或下载公共例句库 → 保存内存缓存 → 返回
 */

/**
 * 例句库版本号 — 升级后强制重新下载
 * v1→v2：修复 _common_examples.json 的 "en|zh" 字符串未解析为对象 {en,zh} 的 bug
 * @type {number}
 */
const EXAMPLE_VERSION = 2
const EXAMPLE_VERSION_KEY = 'qb_example_version'

/** 本地内存缓存：{ wordLower: { en, zh } } */
const _cache = {}

/** 公共例句库已加载到内存的 flag */
let _commonLoaded = false

/** 加载中的 Promise（防并发重复加载） */
let _loadingPromise = null

/**
 * 将单条例句值统一解析为 { en, zh } 对象
 * 支持两种输入：
 *   "Joan is absolutely right.|琼绝对正确。"  → { en: "Joan is absolutely right.", zh: "琼绝对正确。" }
 *   { en: "...", zh: "..." }                 → 原样返回
 */
function _parseEntry(val) {
  if (!val) return { en: '', zh: '' }
  if (typeof val === 'object' && val.en !== undefined && val.zh !== undefined) {
    return val
  }
  if (typeof val === 'string') {
    const idx = val.indexOf('|')
    if (idx > 0) {
      return { en: val.substring(0, idx).trim(), zh: val.substring(idx + 1).trim() }
    }
  }
  return { en: '', zh: '' }
}

/**
 * 将整份原始数据 { word: "en|zh", ... } 转为 { word: {en, zh}, ... }
 */
function _convertData(rawData) {
  if (!rawData || typeof rawData !== 'object') return {}
  const converted = {}
  let sampleCount = 0
  for (const [key, val] of Object.entries(rawData)) {
    const parsed = _parseEntry(val)
    converted[key] = parsed
    if (sampleCount < 3 && parsed.en) {
      console.log(`[exampleLookup] 样本解析: "${key}" → en="${parsed.en.substring(0, 30)}..." zh="${parsed.zh.substring(0, 30)}..."`)
      sampleCount++
    }
  }
  console.log(`[exampleLookup] 格式转换完成: ${Object.keys(converted).length} 条 → ${Object.values(converted).filter(v => v.en).length} 条有效`)
  return converted
}

/**
 * 检查版本号，必要时清除旧缓存
 */
function _checkVersion() {
  try {
    const cachedVer = wx.getStorageSync(EXAMPLE_VERSION_KEY) || 0
    if (cachedVer < EXAMPLE_VERSION) {
      console.log(`[exampleLookup] 例句库版本升级 ${cachedVer} → ${EXAMPLE_VERSION}，清除旧缓存`)
      try { wx.removeStorageSync('qb_common_examples') } catch (e) {}
      try { wx.setStorageSync(EXAMPLE_VERSION_KEY, EXAMPLE_VERSION) } catch (e) {}
      // 同时清空内存缓存
      Object.keys(_cache).forEach(k => delete _cache[k])
      _commonLoaded = false
    }
  } catch (e) {
    // storage 不可用时忽略
  }
}

/**
 * 确保公共例句库已加载到内存
 * @returns {Promise<Object>} 例句库对象 { wordLower: { en, zh } }
 */
async function _ensureExamplesLoaded() {
  if (_commonLoaded) return _cache

  if (_loadingPromise) return _loadingPromise

  _loadingPromise = (async () => {
    _checkVersion()

    // 1. 从 wx.setStorageSync 读取缓存
    try {
      const stored = wx.getStorageSync('qb_common_examples')
      if (stored && typeof stored === 'object' && Object.keys(stored).length > 0) {
        console.log('[exampleLookup] 📖 storage 缓存命中:', Object.keys(stored).length, '条')
        // ⚠️ 旧版缓存可能是 "en|zh" 字符串格式，统一转为 {en,zh} 对象
        const converted = _convertData(stored)
        Object.assign(_cache, converted)
        _commonLoaded = true
        return _cache
      }
    } catch (e) {}

    // 2. 缓存未命中，通过 wordBanks 下载
    const wordBanks = require('../services/wordBanks')
    console.log('[exampleLookup] ⬇️ 下载公共例句库...')
    const data = await wordBanks.downloadCommonExamples()
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      console.log('[exampleLookup] ✅ 公共例句库下载成功:', Object.keys(data).length, '条')
      // ⚠️ _common_examples.json 原始值是 "en|zh" 字符串，需要解析为 {en,zh}
      const converted = _convertData(data)
      Object.assign(_cache, converted)
      _commonLoaded = true
      return _cache
    }

    console.warn('[exampleLookup] ⚠️ 公共例句库加载失败，例句不可用')
    _commonLoaded = true // 标记已尝试过，避免反复重试
    return _cache
  })()

  try {
    return await _loadingPromise
  } finally {
    _loadingPromise = null
  }
}

/**
 * 按单词文本查询例句（本地 JSON 查找，不发起云函数请求）
 * @param {string} word - 单词原文
 * @returns {Promise<{en: string, zh: string}>}
 */
async function fetchExample(word) {
  if (!word || typeof word !== 'string') {
    return { en: '', zh: '' }
  }

  const key = word.toLowerCase().trim()
  if (!key) return { en: '', zh: '' }

  // 1. 内存缓存命中
  if (_cache[key]) {
    return _parseEntry(_cache[key])
  }

  // 2. 从本地缓存/下载加载例句库
  await _ensureExamplesLoaded()

  // 3. 再次检查（刚加载完成）
  if (_cache[key]) {
    return _parseEntry(_cache[key])
  }

  // 4. 单词在例句库中不存在，缓存空结果避免重复查找
  _cache[key] = { en: '', zh: '' }
  return { en: '', zh: '' }
}

/**
 * 同步查询本地缓存（不发起网络请求/异步加载）
 * 用于页面快速渲染，未命中返回空
 */
function getCached(word) {
  if (!word) return { en: '', zh: '' }
  const key = word.toLowerCase().trim()
  const val = _cache[key]
  return val ? _parseEntry(val) : { en: '', zh: '' }
}

/**
 * 清除所有本地缓存
 */
function clearCache() {
  Object.keys(_cache).forEach(k => delete _cache[k])
  _commonLoaded = false
  try { wx.removeStorageSync('qb_common_examples') } catch (e) {}
}

/**
 * 预热一组单词的例句（仅做本地缓存预填充，不发起网络请求）
 * 例句库已整体加载时无需额外操作
 * @param {string[]} words - 单词数组
 */
async function preload(words) {
  if (!words || !words.length) return

  // 先确保例句库已加载
  if (!_commonLoaded) {
    await _ensureExamplesLoaded()
  }

  // 未命中缓存的单词，标记为空结果避免下次重复查找
  const toMark = [...new Set(words)]
    .filter(w => w && !_cache[w.toLowerCase().trim()])

  for (const w of toMark.slice(0, 50)) {
    const key = w.toLowerCase().trim()
    if (!_cache[key]) {
      _cache[key] = { en: '', zh: '' }
    }
  }
}

module.exports = { fetchExample, getCached, clearCache, preload }
