/**
 * 语境未掌握词池（Context Unmastered Word Pool）
 * ─────────────────────────────
 * 独立于七遍词法（qb_progress_ 的 stage 状态）。记录用户在「语境练习场」中
 * 尚未通过语境掌握的单词，生成短文时优先选用，连续 3 次曝光且最终正确填空后
 * 移出词池，填错则保留并重置计数。
 *
 * 本地存储 key: qb_context_unmastered_{bankId} => [{ word, exposures }]
 *   - word: 小写归一化单词
 *   - exposures: 该词在生成短文中被实际使用的次数（"连续曝光"计数）
 *
 * 设计要点：
 *   1. 不前端展示独立列表，无 UI 列表，仅作为生成时的优先级来源。
 *   2. 自动播种：完形填错自动入池（见 applyClozeResults）。
 *   3. 毕业规则：exposures >= 3 且最后一次填空正确 → 移出；填错 → 保活 + 计数归零。
 */

var GRADUATE_EXPOSURES = 3            // 连续曝光达到该次数，且最后一次正确 → 毕业
var STORAGE_PREFIX = 'qb_context_unmastered_'

function _key(bankId) {
  return STORAGE_PREFIX + (bankId || '')
}

function _normalize(word) {
  return (word || '').toLowerCase().replace(/[^a-z'-]/g, '')
}

function _read(bankId) {
  try {
    var arr = wx.getStorageSync(_key(bankId))
    return Array.isArray(arr) ? arr : []
  } catch (e) {
    return []
  }
}

function _write(bankId, arr) {
  try {
    wx.setStorageSync(_key(bankId), arr)
  } catch (e) {}
}

/** 返回完整词池 [{ word, exposures }] */
function getPool(bankId) {
  return _read(bankId)
}

/** 返回词池内的单词列表（小写） */
function getPoolWords(bankId) {
  return _read(bankId).map(function (e) { return e.word })
}

/**
 * 返回按 exposures 升序（最少曝光优先）的池内词，用于生成时优先候选。
 * @param {number} limit 可选上限
 */
function getPriorityWords(bankId, limit) {
  var arr = _read(bankId).slice().sort(function (a, b) {
    return (a.exposures || 0) - (b.exposures || 0)
  })
  if (limit && arr.length > limit) arr = arr.slice(0, limit)
  return arr.map(function (e) { return e.word })
}

/** 该词是否已在池内 */
function isInPool(bankId, word) {
  var w = _normalize(word)
  if (!w) return false
  return _read(bankId).some(function (e) { return e.word === w })
}

/** 加入词池（幂等：已在池内则不动） */
function addWord(bankId, word) {
  var w = _normalize(word)
  if (!w) return
  var arr = _read(bankId)
  if (!arr.some(function (e) { return e.word === w })) {
    arr.push({ word: w, exposures: 0 })
    _write(bankId, arr)
  }
}

/** ★ 批量播种：把标记词（或任意词列表）增量补入词池。幂等：已在池内不动，不覆盖已有 exposures。用于初始/增量同步标记词。 */
function seedMarkedWords(bankId, words) {
  if (!Array.isArray(words)) return
  for (var i = 0; i < words.length; i++) {
    if (words[i]) addWord(bankId, words[i])
  }
}

/** 移出词池 */
function removeWord(bankId, word) {
  var w = _normalize(word)
  if (!w) return
  var arr = _read(bankId).filter(function (e) { return e.word !== w })
  _write(bankId, arr)
}

/** 重置某词曝光计数（填错时打破"连续"） */
function resetExposure(bankId, word) {
  var w = _normalize(word)
  if (!w) return
  var arr = _read(bankId)
  var changed = false
  arr.forEach(function (e) {
    if (e.word === w) { e.exposures = 0; changed = true }
  })
  if (changed) _write(bankId, arr)
}

/**
 * 生成短文成功后调用：对实际出现在文章中的池内词累加曝光。
 * @param {Array<string>} usedWordsInArticle 云函数返回的"文章实际使用单词"
 */
function incrementExposureForUsed(bankId, usedWordsInArticle) {
  if (!Array.isArray(usedWordsInArticle) || usedWordsInArticle.length === 0) return
  var hit = {}
  usedWordsInArticle.forEach(function (w) {
    var lw = _normalize(w)
    if (lw) hit[lw] = true
  })
  var arr = _read(bankId)
  var changed = false
  arr.forEach(function (e) {
    if (hit[e.word]) { e.exposures = (e.exposures || 0) + 1; changed = true }
  })
  if (changed) _write(bankId, arr)
}

/**
 * 完形提交后调用：自动播种（填错入池）+ 毕业（填对且 exposures>=3 移除）+ 重置（填错计数归零）。
 * @param {Array<{word:string, correct:boolean}>} results 每个空的作答结果
 */
function applyClozeResults(bankId, results) {
  if (!Array.isArray(results)) return
  var pool = _read(bankId)
  var map = {}
  pool.forEach(function (e) { map[e.word] = e })

  results.forEach(function (r) {
    var w = _normalize(r && r.word)
    if (!w) return
    if (r.correct) {
      var entry = map[w]
      if (entry && (entry.exposures || 0) >= GRADUATE_EXPOSURES) {
        // 已达标且本次填对 → 毕业移出
        delete map[w]
      }
      // 未达曝光阈值：保留（计数已在生成时累加）
    } else {
      // 填错：确保入池 + 计数归零（打破"连续"）
      if (!map[w]) map[w] = { word: w, exposures: 0 }
      map[w].exposures = 0
    }
  })

  var next = Object.keys(map).map(function (k) { return map[k] })
  _write(bankId, next)
}

module.exports = {
  STORAGE_PREFIX: STORAGE_PREFIX,
  GRADUATE_EXPOSURES: GRADUATE_EXPOSURES,
  getPool: getPool,
  getPoolWords: getPoolWords,
  getPriorityWords: getPriorityWords,
  isInPool: isInPool,
  addWord: addWord,
  seedMarkedWords: seedMarkedWords,
  removeWord: removeWord,
  resetExposure: resetExposure,
  incrementExposureForUsed: incrementExposureForUsed,
  applyClozeResults: applyClozeResults
}
