/**
 * 例句批量修复工具 — 在开发者工具控制台调用
 * ──────────────────────
 * 用法：
 *   var fixer = require('./utils/exampleFixer')
 *   fixer.fixMissingExamples('cet4')  // 修复 cet4 缺失例句的单词
 *   fixer.fixWord('match', 'n. 比赛，竞赛')  // 为特定单词重新生成
 *   fixer.getStats()  // 查看修复统计
 *
 * ★ 修复后的例句写入本地 storage（qb_example_overrides），跨 session 持久化
 * ★ exampleLookup.fetchExample 会优先查覆盖表
 */
var dataManager = require('../services/dataManager')

var OVERRIDES_KEY = 'qb_example_overrides'
var BATCH_DELAY = 800  // 云函数调用间隔（ms），避免限流
var MAX_BATCH = 50     // 单次最多修复数量

/** 读取本地覆盖表 */
function _getOverrides() {
  try {
    var raw = wx.getStorageSync(OVERRIDES_KEY)
    return raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {}
  } catch (e) { return {} }
}

/** 写入本地覆盖表 */
function _saveOverrides(data) {
  try { wx.setStorageSync(OVERRIDES_KEY, data) } catch (e) {}
}

/**
 * 为单个单词生成匹配释义的例句
 * @param {string} word
 * @param {string} meaning
 * @returns {Promise<{ok:boolean, data?:{en,zh}, error?:string}>}
 */
async function fixWord(word, meaning) {
  if (!word) return { ok: false, error: '缺少 word' }
  var key = word.toLowerCase().trim()

  try {
    var res = await wx.cloud.callFunction({
      name: 'aiFixExample',
      data: { word: word, meaning: meaning || '', pos: '' },
      config: { timeout: 30000 }
    })

    if (res.result && res.result.ok && res.result.data) {
      // 写入覆盖表
      var overrides = _getOverrides()
      overrides[key] = res.result.data
      _saveOverrides(overrides)
      console.log('[exampleFixer] ✅ 修复成功:', word, '→', res.result.data.en)
      return { ok: true, data: res.result.data }
    } else {
      console.warn('[exampleFixer] ❌ 修复失败:', word, res.result && res.result.error)
      return { ok: false, error: res.result && res.result.error || '未知错误' }
    }
  } catch (e) {
    console.error('[exampleFixer] ❌ 异常:', word, e.errMsg || e.message)
    return { ok: false, error: e.errMsg || e.message }
  }
}

/**
 * 批量修复指定词库中缺失例句的单词
 * @param {string} bankId - 词库ID
 * @param {number} [limit=50] - 单次最多修复数量
 * @returns {Promise<{total:number, fixed:number, failed:number, failedWords:string[]}>}
 */
async function fixMissingExamples(bankId, limit) {
  var max = limit || MAX_BATCH
  var words = dataManager.getUnknownWords(bankId) || []
  var exampleLookup = require('./exampleLookup')

  // 确保例句库已加载
  await exampleLookup.preload(words.slice(0, 100).map(function (w) { return w.word }))

  // 找出缺失例句的单词
  var missing = []
  var overrides = _getOverrides()
  for (var i = 0; i < words.length; i++) {
    var w = words[i]
    var key = (w.word || '').toLowerCase().trim()
    if (!key) continue
    var cached = exampleLookup.getCached(w.word)
    var hasOverride = overrides[key]
    if (!cached.en && !hasOverride) {
      missing.push(w)
    }
  }

  console.log('[exampleFixer] ' + bankId + ' 缺失例句:', missing.length, '词, 本次修复:', Math.min(missing.length, max))

  var fixed = 0, failed = 0
  var failedWords = []
  var batch = missing.slice(0, max)

  for (var j = 0; j < batch.length; j++) {
    var w = batch[j]
    var result = await fixWord(w.word, w.meaning)
    if (result.ok) {
      fixed++
    } else {
      failed++
      failedWords.push(w.word)
    }
    // 延迟避免限流
    if (j < batch.length - 1) {
      await new Promise(function (r) { setTimeout(r, BATCH_DELAY) })
    }
  }

  console.log('[exampleFixer] 完成: 修复' + fixed + ', 失败' + failed)
  if (failedWords.length > 0) console.log('[exampleFixer] 失败单词:', failedWords.join(', '))

  return { total: missing.length, fixed: fixed, failed: failed, failedWords: failedWords }
}

/** 查看修复统计 */
function getStats() {
  var overrides = _getOverrides()
  var count = Object.keys(overrides).length
  console.log('[exampleFixer] 本地覆盖表:', count, '条')
  var sample = Object.keys(overrides).slice(0, 5)
  for (var i = 0; i < sample.length; i++) {
    var k = sample[i]
    console.log('  ' + k + ':', JSON.stringify(overrides[k]))
  }
  return { count: count, overrides: overrides }
}

/** 清除所有本地覆盖 */
function clearOverrides() {
  try { wx.removeStorageSync(OVERRIDES_KEY) } catch (e) {}
  console.log('[exampleFixer] 已清除本地覆盖表')
}

module.exports = {
  fixWord: fixWord,
  fixMissingExamples: fixMissingExamples,
  getStats: getStats,
  clearOverrides: clearOverrides
}
