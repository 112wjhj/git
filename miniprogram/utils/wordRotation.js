/**
 * 单词轮换管理 — 语境练习场去重机制
 * ─────────────────────────────
 * 每次生成文章只使用"未使用"组单词，用完标记为"已使用"。
 * 未使用不足 50 个时，全部重置，开始新一轮。
 *
 * Storage key: context_practice_words_{bankId}
 * 数据结构: { usedWords, unusedWords, totalWords, round }
 */

var STORAGE_PREFIX = 'context_practice_words_'

function getKey(bankId) {
  return STORAGE_PREFIX + bankId
}

/** 获取轮换数据（不存在则初始化） */
function getRotationData(bankId, allWords) {
  var key = getKey(bankId)
  var data = null
  try { data = wx.getStorageSync(key) } catch (e) {}

  if (!data) {
    data = {
      usedWords: [],
      unusedWords: (allWords || []).slice(),
      totalWords: (allWords || []).length,
      round: 1
    }
    saveRotationData(bankId, data)
  }

  // 不足 50 个 → 重置
  if (data.unusedWords.length < 50 && data.usedWords.length > 0) {
    data.unusedWords = data.unusedWords.concat(data.usedWords)
    data.usedWords = []
    data.round++
    saveRotationData(bankId, data)
    console.log('[wordRotation] 重置！进入第', data.round, '轮')
  }

  return data
}

function saveRotationData(bankId, data) {
  try { wx.setStorageSync(getKey(bankId), data) } catch (e) {}
}

/** 生成文章后，将使用的单词标记为已使用 */
function markWordsAsUsed(bankId, words) {
  var data = getRotationData(bankId, [])
  if (!data) return null

  var wordSet = {}
  ;(words || []).forEach(function (w) {
    if (w) wordSet[w.toLowerCase()] = true
  })

  // 从 unusedWords 移除
  data.unusedWords = data.unusedWords.filter(function (w) {
    return !wordSet[w.toLowerCase()]
  })

  // 加入 usedWords
  ;(words || []).forEach(function (w) {
    if (w && data.usedWords.indexOf(w) === -1) {
      data.usedWords.push(w)
    }
  })

  // 不足 50 个 → 重置
  if (data.unusedWords.length < 50 && data.usedWords.length > 0) {
    data.unusedWords = data.unusedWords.concat(data.usedWords)
    data.usedWords = []
    data.round++
    console.log('[wordRotation] 重置！进入第', data.round, '轮')
  }

  saveRotationData(bankId, data)
  return getProgressFromData(data)
}

/** 获取进度信息 */
function getProgress(bankId, allWords) {
  var data = getRotationData(bankId, allWords)
  return getProgressFromData(data)
}

function getProgressFromData(data) {
  var used = data.usedWords.length
  var total = data.totalWords || (data.usedWords.length + data.unusedWords.length)
  var percent = total > 0 ? Math.round((used / total) * 100) : 0
  return {
    used: used,
    total: total,
    percent: percent,
    round: data.round,
    unusedWords: data.unusedWords,
    usedWords: data.usedWords
  }
}

module.exports = {
  getRotationData: getRotationData,
  markWordsAsUsed: markWordsAsUsed,
  getProgress: getProgress
}
