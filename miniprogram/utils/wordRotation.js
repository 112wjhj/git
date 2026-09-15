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

  // ★★ 存量处理：未用词超过 80 个时，只保留前 40 个待生成，其余移到已用池（轮转机制自动回池重学）
  //   （60s 云函数上限下每篇覆盖 35-40 词，未用词池保持 40-80 规模，不积累成山）
  if (data.unusedWords.length > 80) {
    var keep = data.unusedWords.slice(0, 40)
    var rest = data.unusedWords.slice(40)
    data.unusedWords = keep
    data.usedWords = (data.usedWords || []).concat(rest)
    saveRotationData(bankId, data)
    console.log('[wordRotation] ★ 存量截流：', data.unusedWords.length + rest.length, '→ 保留', keep.length, '个待生成，其余回池轮转')
  }

  // ★ 不足阈值 → 重置（云函数 60s 上限下每篇覆盖 35-40 词，未用词不足自动回池高频轮转）
  //   ★ 修复（审计 核心域问题9）：阈值用 min(40, 总词数)——小词库（<40 词）每次生成后
  //   unused 必然 <40，原实现每次生成完立即把全部词回池、轮转机制名存实亡
  var totalWords = (data.unusedWords || []).length + (data.usedWords || []).length
  var resetThreshold = Math.min(40, Math.max(1, totalWords))
  if (data.unusedWords.length < resetThreshold && data.usedWords.length > 0) {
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

/** 只读：读取轮换数据，不创建、不写回。不存在返回 null */
function peekRotationData(bankId) {
  try {
    var data = wx.getStorageSync(getKey(bankId))
    return data || null
  } catch (e) {
    return null
  }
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

  // ★ 不足 40 个 → 重置（与 getRotationData 一致，60s 上限下每篇 35-40 词）
  if (data.unusedWords.length < 40 && data.usedWords.length > 0) {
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
  peekRotationData: peekRotationData,
  markWordsAsUsed: markWordsAsUsed,
  getProgress: getProgress
}
