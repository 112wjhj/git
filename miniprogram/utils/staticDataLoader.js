/**
 * 静态数据加载器 — 云存储下载 + 本地缓存
 * ─────────────────────────────
 * 背景：basicWordMap(203KB) / syllables(94KB) / etymology(64KB) 打进主包导致主包超 1.5MB，
 *       改为云存储按需下载（每用户仅一次），本地 storage 缓存 + 内存缓存。
 *
 * ★ 三个 JSON 需上传到云存储 cloudBanks/ 目录（与词库文件同目录）：
 *   cloudBanks/basic_word_map.json / syllables_map.json / etymology_map.json
 * ★ 消费方式：
 *   - globalData.syllablesMap / etymologyMap：Object.assign 原地合并，引用不失效
 *   - 基础词表：加载完成后触发 app.buildGlobalWordMap() 重建合并
 * ★ 加载失败兜底：音节有 guessSyllables 规则兜底；词根有规则引擎兜底；基础词表缺了只是点词查义少一点
 */

var CLOUD_PREFIX = 'cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/'

// ★ 数据版本：云端 JSON 更新时 +1，客户端自动重下
var STATIC_DATA_VERSION = 1
var VERSION_KEY = 'qb_static_data_ver'

var FILES = {
  basicWords: { path: 'cloudBanks/basic_word_map.json', cacheKey: 'qb_static_basic_words' },
  syllables: { path: 'cloudBanks/syllables_map.json', cacheKey: 'qb_static_syllables' },
  etymology: { path: 'cloudBanks/etymology_map.json', cacheKey: 'qb_static_etymology' }
}

var _mem = {}  // 内存缓存

function _checkVersion() {
  try {
    var v = wx.getStorageSync(VERSION_KEY) || 0
    if (v < STATIC_DATA_VERSION) {
      for (var k in FILES) {
        try { wx.removeStorageSync(FILES[k].cacheKey) } catch (e) {}
      }
      try { wx.setStorageSync(VERSION_KEY, STATIC_DATA_VERSION) } catch (e) {}
    }
  } catch (e) {}
}

/** 同步获取（内存/本地缓存命中则返回对象，否则 null） */
function getSync(name) {
  if (_mem[name]) return _mem[name]
  var conf = FILES[name]
  if (!conf) return null
  try {
    var cached = wx.getStorageSync(conf.cacheKey)
    if (cached) {
      var data = typeof cached === 'string' ? JSON.parse(cached) : cached
      if (data && typeof data === 'object' && Object.keys(data).length > 0) {
        _mem[name] = data
        return data
      }
    }
  } catch (e) {}
  return null
}

/** 异步确保已加载（缓存 → 云存储 → 云函数兜底），返回数据或 null */
async function ensure(name) {
  var hit = getSync(name)
  if (hit) return hit
  var conf = FILES[name]
  if (!conf) return null

  // 1. 云存储直接下载（CDN 流量，最便宜）
  try {
    var res = await wx.cloud.downloadFile({ fileID: CLOUD_PREFIX + conf.path })
    if (res.statusCode === 200) {
      var content = wx.getFileSystemManager().readFileSync(res.tempFilePath, 'utf8')
      var data = JSON.parse(content)
      _cache(name, conf, data)
      console.log('[staticData] ✅ 云存储下载:', name, Object.keys(data).length, '条')
      return data
    }
  } catch (e) {
    console.warn('[staticData] 云存储下载失败，走云函数:', name, e.errMsg || e.message)
  }

  // 2. ★ 云函数兜底（initBanks 内置打包分发，不依赖云存储手动上传）
  try {
    var cfRes = await wx.cloud.callFunction({
      name: 'initBanks',
      data: { action: 'getStaticData', name: name }
    })
    if (cfRes.result && cfRes.result.ok && cfRes.result.data) {
      var cfData = cfRes.result.data
      _cache(name, conf, cfData)
      console.log('[staticData] ✅ 云函数下载:', name, Object.keys(cfData).length, '条')
      return cfData
    }
    console.warn('[staticData] 云函数返回失败:', name, cfRes.result && cfRes.result.error)
  } catch (e) {
    console.warn('[staticData] 云函数下载失败:', name, e.errMsg || e.message)
  }
  return null
}

/** 写内存 + 本地缓存 */
function _cache(name, conf, data) {
  try { wx.setStorageSync(conf.cacheKey, data) } catch (e) {}
  _mem[name] = data
}

/**
 * 启动预热（不阻塞首屏）
 * @param {object} app - App 实例（填充 globalData 用）
 */
function preloadAll(app) {
  _checkVersion()
  // 音节表 → globalData.syllablesMap（原地合并，分包页面持有的引用不失效）
  ensure('syllables').then(function (data) {
    if (data && app && app.globalData) {
      if (!app.globalData.syllablesMap) app.globalData.syllablesMap = {}
      Object.assign(app.globalData.syllablesMap, data)
    }
  })
  // 词根词缀 → globalData.etymologyMap（原地合并，etymologyLookup 调用时实时读取）
  ensure('etymology').then(function (data) {
    if (data && app && app.globalData) {
      if (!app.globalData.etymologyMap) app.globalData.etymologyMap = {}
      Object.assign(app.globalData.etymologyMap, data)
    }
  })
  // 基础词表 → 重建全局词表（buildGlobalWordMap 内部用 getSync 读取）
  ensure('basicWords').then(function (data) {
    if (data && app && typeof app.buildGlobalWordMap === 'function') {
      app.buildGlobalWordMap()
    }
  })
}

module.exports = { getSync: getSync, ensure: ensure, preloadAll: preloadAll }
