/**
 * 单词详解管理器
 * ─────────────────────────────
 * ★ 标记单词 → 后台预加载基础三维度（免费） → 学完后批量弹窗
 * ★ 预加载队列最多3个并行，不阻塞学习页面
 * ★ 基础三维度免费，动态两维度付费（弹窗时批量查1次）
 */

// 标记的单词列表 [{ word, meaning }]
var _markedWords = []

// 预加载缓存：word → 详解数据
var _detailCache = {}

// 预加载队列
var _queue = []
var _running = 0
var MAX_PARALLEL = 3

// ★ 动态两维度的批结果（修复竞态：基础详解迟到落缓存时补上动态结果，
//   否则该词的联想/例句区永远停在"生成中"）
// _dynState: null | 'success' | 'failed' | 'locked'
var _dynState = null
var _lastDynMap = {}

/**
 * 标记单词 + 启动后台预加载
 * @returns {boolean} 是否标记成功（false=已标记过）
 */
function markWord(word, meaning) {
  if (!word) return false
  // 去重
  for (var i = 0; i < _markedWords.length; i++) {
    if (_markedWords[i].word === word) return false
  }
  // ★ 释义兜底：页面传的 meaning 为空时，从全局词表查（用户既然要看详解，
  //   就是对词不熟，弹窗里必须能看到释义，否则看完详解也不知道词义）
  var finalMeaning = meaning || ''
  if (!finalMeaning) {
    try {
      var fm = getApp().globalData && getApp().globalData.fullWordMap
      finalMeaning = (fm && fm[word.toLowerCase()]) || ''
    } catch (e) {}
  }
  _markedWords.push({ word: word, meaning: finalMeaning })
  // 加入预加载队列
  _queue.push({ word: word, meaning: finalMeaning })
  _processQueue()
  return true
}

/**
 * ★ 取消标记单词（再次点击时调用）
 */
function unmarkWord(word) {
  if (!word) return
  // 从标记列表删除
  for (var i = 0; i < _markedWords.length; i++) {
    if (_markedWords[i].word === word) {
      _markedWords.splice(i, 1)
      break
    }
  }
  // 从缓存删除
  delete _detailCache[word]
  // 从队列删除（如果还在排队）
  for (var j = 0; j < _queue.length; j++) {
    if (_queue[j].word === word) {
      _queue.splice(j, 1)
      break
    }
  }
}

/** 处理预加载队列（最多3个并行） */
function _processQueue() {
  while (_running < MAX_PARALLEL && _queue.length > 0) {
    var item = _queue.shift()
    _running++
    _loadDetail(item.word, item.meaning)
  }
}

/** 给所有已缓存词条打标记（dynamicLocked / dynamicFailed 等） */
function _markAll(key, value) {
  for (var i = 0; i < _markedWords.length; i++) {
    var w = _markedWords[i].word
    if (_detailCache[w]) _detailCache[w][key] = value
  }
}

/** 后台加载单个词的基础三维度（免费，不消耗额度） */
function _loadDetail(word, meaning) {
  wx.cloud.callFunction({
    name: 'aiWordDetail',
    data: { words: [{ word: word, meaning: meaning }] },
    success: function (res) {
      _running--
      if (res.result && res.result.ok && res.result.data && res.result.data.length > 0) {
        var d = res.result.data[0]
        var entry = {
          word: word,
          meaning: meaning || d.meaning || '',
          root: d.root || '',
          synonymDiff: d.synonymDiff || '',
          collocations: d.collocations || '',
          memoryTip: '',
          example: '',
          exampleZh: '',
          dynamicLoaded: false,
          dynamicLocked: false,
          dynamicFailed: false,
          loaded: true
        }
        // ★ 基础详解迟到时补上本批动态结果（动态批已结束才有 _dynState）
        var dyn = _dynState === 'success' ? _lastDynMap[word.toLowerCase()] : null
        if (dyn) {
          entry.memoryTip = dyn.memoryTip || ''
          entry.example = dyn.example || ''
          entry.exampleZh = dyn.exampleZh || ''
          entry.dynamicLoaded = true
        } else if (_dynState === 'locked') {
          entry.dynamicLocked = true
        } else if (_dynState === 'failed') {
          entry.dynamicFailed = true
        }
        _detailCache[word] = entry
      } else {
        _detailCache[word] = { word: word, meaning: meaning, loaded: false }
      }
      _processQueue()
    },
    fail: function () {
      _running--
      _detailCache[word] = { word: word, meaning: meaning, loaded: false }
      _processQueue()
    }
  })
}

/**
 * 获取已加载完成的详解列表（含未加载完的占位）
 * @returns {Array} 详解数据数组
 */
function getLoadedDetails() {
  var result = []
  for (var i = 0; i < _markedWords.length; i++) {
    var w = _markedWords[i].word
    var detail = _detailCache[w]
    if (detail) {
      result.push(detail)
    } else {
      result.push({ word: w, meaning: _markedWords[i].meaning, loaded: false })
    }
  }
  return result
}

/** 获取标记数量 */
function getMarkedCount() {
  return _markedWords.length
}

/**
 * 批量加载动态两维度（付费）
 * 在弹窗显示后调用
 * @param {string} [bankId] - 当前词库 ID（词库解锁判断用）
 * @returns {Promise<Array>} 更新后的详解数据
 */
async function loadDynamic(bankId) {
  // ★ 会员判断：非会员不调用 AI 动态生成，全部锁定，避免无效云调用
  var membershipService = require('../services/membershipService')
  if (!membershipService.canAccess('wordDetailAi', bankId).ok) {
    for (var li = 0; li < _markedWords.length; li++) {
      var lw = _markedWords[li].word
      if (_detailCache[lw]) _detailCache[lw].dynamicLocked = true
    }
    return getLoadedDetails()
  }

  var words = _markedWords.map(function (w) { return { word: w.word, meaning: w.meaning } })
  if (words.length === 0) return []

  try {
    var res = await wx.cloud.callFunction({
      name: 'aiGenerateWordDetail',
      // ★ bankId 必传：云函数 requireMember(bankId) 依赖它做词库解锁判定，
      //   缺失时仅解锁词库（非会员）的用户会被服务端误判 PAYWALL
      data: { words: words, wordGroup: words.map(function (w) { return w.word }), bankId: bankId || '' }
    })
    if (res.result && res.result.success && res.result.data) {
      var dynMap = {}
      res.result.data.forEach(function (d) { dynMap[d.word.toLowerCase()] = d })
      // ★ 记录本批结果：基础详解迟到的词条落地时补合并（见 _loadDetail）
      _dynState = 'success'
      _lastDynMap = dynMap
      // 合并到缓存
      for (var i = 0; i < _markedWords.length; i++) {
        var w = _markedWords[i].word
        var dyn = dynMap[w.toLowerCase()]
        if (dyn && _detailCache[w]) {
          _detailCache[w].memoryTip = dyn.memoryTip || ''
          _detailCache[w].example = dyn.example || ''
          _detailCache[w].exampleZh = dyn.exampleZh || ''
          _detailCache[w].dynamicLoaded = true
          // ★ 复位锁定/失败标记：付费成功后重新加载的场景，否则残留的
          //   dynamicLocked 会让已解锁内容继续显示半透明锁定样式
          _detailCache[w].dynamicLocked = false
          _detailCache[w].dynamicFailed = false
        }
      }
    } else if (res.result && res.result.code === 'PAYWALL') {
      // 服务端鉴权未通过（本地会员缓存与云端不一致等）→ 锁定并引导付费，不能停在"生成中"
      _dynState = 'locked'
      _markAll('dynamicLocked', true)
    } else {
      console.warn('[wordDetailManager] 动态生成失败:', res.result && res.result.error)
      _dynState = 'failed'
      _markAll('dynamicFailed', true)
    }
  } catch (e) {
    console.warn('[wordDetailManager] 动态加载失败:', e.message)
    _dynState = 'failed'
    _markAll('dynamicFailed', true)
  }

  return getLoadedDetails()
}

/** 清空（学完弹窗关闭后调用） */
function clear() {
  _markedWords = []
  _detailCache = {}
  _queue = []
  _running = 0
  _dynState = null
  _lastDynMap = {}
}

module.exports = {
  markWord: markWord,
  unmarkWord: unmarkWord,
  getLoadedDetails: getLoadedDetails,
  getMarkedCount: getMarkedCount,
  loadDynamic: loadDynamic,
  clear: clear
}
