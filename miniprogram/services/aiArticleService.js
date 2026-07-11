/**
 * AI 语境短文服务
 * ─────────────────────────────
 * ★ 职责：
 *   1. 调用 aiGenerateArticle 云函数生成文章
 *   2. 本地缓存文章 + 历史记录
 *   3. 每日盲盒文体主题轮换（按日期稳定）
 *   4. 文章高亮预处理（生词分段标记，供阅读器渲染）
 *   5. 跨页数据传递（模块级缓存，避免 URL 传参超长）
 */

// ====== 每日盲盒文体（与云函数 GENRES 保持一致）======
var GENRES = [
  { key: 'scifi', label: '科幻设定', emoji: '🚀', desc: '未来世界与星际冒险' },
  { key: 'mystery', label: '悬疑推理', emoji: '🔍', desc: '充满悬念与反转的侦探推理' },
  { key: 'travel', label: '旅行见闻', emoji: '✈️', desc: '异国他乡的奇遇与发现' },
  { key: 'comedy', label: '生活喜剧', emoji: '😂', desc: '日常生活中的幽默故事' },
  { key: 'campus', label: '校园故事', emoji: '🎓', desc: '校园里的青春与成长' },
  { key: 'workplace', label: '职场故事', emoji: '💼', desc: '职场中的挑战与收获' },
  { key: 'history', label: '历史奇遇', emoji: '📜', desc: '穿越时空的历史回响' },
  { key: 'fairy', label: '童话新编', emoji: '🧚', desc: '奇幻纯真的童话世界' },
  { key: 'friendship', label: '友情故事', emoji: '🤝', desc: '真挚动人的友情故事' },
  { key: 'family', label: '家庭温情', emoji: '🏠', desc: '温暖感人的家庭故事' }
]

var CACHE_KEY = 'qb_ai_article_latest'   // 最新一篇文章
var HISTORY_KEY = 'qb_ai_article_history' // 历史记录列表

// ====== 跨页传递缓存（模块级变量，避免文章内容走 URL 超长）======
var _transferCache = {}

/** 每日盲盒：按日期稳定轮换文体（同一天主题不变） */
function getTodayGenre() {
  var d = new Date()
  var dayIndex = Math.floor(d.getTime() / (24 * 3600 * 1000)) % GENRES.length
  return GENRES[dayIndex]
}

function getAllGenres() {
  return GENRES
}

/**
 * ★ 异步生成文章（云函数 + DB 轮询）
 * ─────────────────────────────
 * 1. 本地生成 taskId，调云函数传 { taskId, words, genreKey, count }
 * 2. 云函数 3 秒内返回 → 直接用（快速路径）
 * 3. 客户端 3 秒超时 → 直接查 DB 每 2 秒一次，最多 30 秒
 * 4. 云函数端不受客户端超时影响，继续生成并写入 DB
 *
 * @param {Array} words - [{word, meaning}]
 * @param {Object} opts - { genreKey?, count? }
 * @param {Function} [onProgress] - 回调(poll, maxPolls)
 * @returns {Promise<{ok, data?, error?}>}
 */
async function generateArticle(words, opts, onProgress) {
  var o = opts || {}
  var genreKey = o.genreKey || getTodayGenre().key
  var taskId = 'ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)

  console.log('[aiArticleService] 开始生成 | words:', words.length, '| taskId:', taskId)

  // ====== 第一次调用：尝试 3 秒内同步完成 ======
  try {
    var res = await wx.cloud.callFunction({
      name: 'aiGenerateArticle',
      data: { taskId: taskId, words: words, genreKey: genreKey, count: o.count }
    })

    if (res && res.result && res.result.ok && res.result.status === 'done') {
      console.log('[aiArticleService] ✅ 同步完成')
      var syncData = {
        article: res.result.article,
        genre: res.result.genre,
        generatedAt: res.result.generatedAt,
        inputWords: words
      }
      cacheArticle(syncData)
      return { ok: true, data: syncData }
    }

    // 明确失败
    if (res && res.result && !res.result.ok && res.result.error) {
      console.log('[aiArticleService] 同步失败:', res.result.error)
      return { ok: false, error: res.result.error }
    }

    // pending → 进入 DB 轮询
    console.log('[aiArticleService] 同步返回 pending，进入DB轮询')
  } catch (e) {
    // 3 秒超时（正常情况），云函数继续运行，进入 DB 轮询
    console.log('[aiArticleService] 同步超时(正常)，进入DB轮询:', e.message)
  }

  // ====== DB 轮询（直接查数据库，不走云函数，无 3 秒限制）======
  var db = wx.cloud.database()
  var taskCollection = db.collection('ai_article_tasks')
  var maxPolls = 30  // 30 × 2s = 60s 上限（含审核+重试，需要更长等待）
  var delay = 2000

  for (var i = 0; i < maxPolls; i++) {
    if (onProgress) onProgress(i + 1, maxPolls)

    await new Promise(function (resolve) { setTimeout(resolve, delay) })

    try {
      var taskRes = await taskCollection.doc(taskId).get()
      var task = taskRes.data

      if (task && task.status === 'done') {
        console.log('[aiArticleService] ✅ 轮询完成 | 轮次:', i + 1, '| 总等待:', (i + 1) * 2, '秒')
        var pollData = {
          article: task.article,
          genre: task.genre,
          generatedAt: task.generatedAt,
          inputWords: words
        }
        cacheArticle(pollData)
        return { ok: true, data: pollData }
      }

      if (task && task.status === 'failed') {
        console.log('[aiArticleService] ❌ 轮询发现失败:', task.error)
        return { ok: false, error: task.error || '生成失败' }
      }

      // pending 或任务还没创建，继续等
      console.log('[aiArticleService] 轮询', i + 1, '/', maxPolls, '| pending')
    } catch (e) {
      // 任务可能还没创建（云函数冷启动），继续等
      console.log('[aiArticleService] 轮询', i + 1, '| 查询异常(可能任务未创建):', e.errMsg || e.message)
    }
  }

  console.log('[aiArticleService] ❌ 30秒超时')
  return { ok: false, error: '生成超时（30秒），请稍后重试' }
}

/** 缓存最新文章 + 写入历史记录 */
function cacheArticle(data) {
  try { wx.setStorageSync(CACHE_KEY, data) } catch (e) {}
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []
    hist.unshift({
      title: data.article.title,
      genre: data.genre.label,
      genreKey: data.genre.key,
      date: data.generatedAt,
      article: data.article,
      inputWords: data.inputWords
    })
    if (hist.length > 50) hist = hist.slice(0, 50)
    wx.setStorageSync(HISTORY_KEY, hist)
  } catch (e) {}
}

function getCachedArticle() {
  try { return wx.getStorageSync(CACHE_KEY) || null } catch (e) { return null }
}

function getHistory() {
  try { return wx.getStorageSync(HISTORY_KEY) || [] } catch (e) { return [] }
}

// ====== 跨页传递 ======

/** 存入传递缓存，返回短 key 用于 URL 传参 */
function putToTransfer(data) {
  var k = 'art_' + Date.now() + '_' + Math.floor(Math.random() * 100000)
  _transferCache[k] = data
  return k
}

/** 从传递缓存取出（页面 onLoad 调用） */
function getFromTransfer(k) {
  return _transferCache[k] || null
}

// ====== 高亮预处理 ======

/** 转义正则特殊字符 */
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * ★ 将文本中的 (中文释义) 拆分为独立片段
 * AI 在生词后标注括号释义，如 "mystery (神秘)" 
 * 这里把 "(神秘)" 拆出来加 annotation 标记，前端用小号灰色样式
 */
function splitAnnotations(text) {
  if (!text) return [{ text: '', highlight: false }]
  var re = /\s*\([^)]*[\u4e00-\u9fa5][^)]*\)/g
  var segments = []
  var lastIndex = 0
  var m
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, m.index), highlight: false })
    }
    segments.push({ text: m[0], highlight: false, annotation: true })
    lastIndex = m.index + m[0].length
  }
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), highlight: false })
  }
  if (segments.length === 0) {
    segments.push({ text: text, highlight: false })
  }
  return segments
}

/**
 * 将一段文字按生词拆分为高亮片段
 * ★ 非高亮段进一步用 splitAnnotations 拆出 (中文释义)
 * @param {string} paragraph
 * @param {Set} wordSet - 小写单词集合
 * @returns {Array} [{text, highlight, annotation?, word?}]
 */
function buildHighlightSegments(paragraph, wordSet) {
  if (!wordSet || wordSet.size === 0 || !paragraph) {
    return splitAnnotations(paragraph || '')
  }
  // 按长度降序排列，优先匹配长词（避免短词子串误匹配）
  var words = Array.from(wordSet).filter(Boolean).sort(function (a, b) {
    return b.length - a.length
  })
  var escaped = words.map(escapeRegExp)
  var re = new RegExp('\\b(' + escaped.join('|') + ')\\b', 'gi')

  var segments = []
  var lastIndex = 0
  var m
  while ((m = re.exec(paragraph)) !== null) {
    if (m.index > lastIndex) {
      // ★ 非高亮段：进一步拆出 (中文释义)
      segments = segments.concat(splitAnnotations(paragraph.slice(lastIndex, m.index)))
    }
    segments.push({ text: m[0], highlight: true, word: m[0].toLowerCase() })
    lastIndex = m.index + m[0].length
    // 防止零宽匹配死循环
    if (m.index === re.lastIndex) re.lastIndex++
  }
  if (lastIndex < paragraph.length) {
    segments = segments.concat(splitAnnotations(paragraph.slice(lastIndex)))
  }
  return segments
}

/**
 * ★ 将句子按空格拆分为单词级 token，每个单词可独立点击查词
 * ─────────────────────────────
 * 与 buildHighlightSegments 的区别：
 *   buildHighlightSegments 按生词正则拆分，非生词整段不可点
 *   buildWordTokens 按空格拆分，每个单词都可点查词
 *
 * @param {string} sentence - 英文句子
 * @param {Set} wordSet - 学习单词集合（小写）
 * @returns {Array} [{text, word, highlight}]
 *   text: 显示文本（含标点）
 *   word: 干净单词（小写，无标点，用于查词）
 *   highlight: 是否为学习单词
 */
function buildWordTokens(sentence, wordSet) {
  if (!sentence) return []
  var parts = sentence.split(/\s+/)
  var tokens = []
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]
    if (!part) continue
    // 去除首尾标点，得到干净单词用于查词
    var cleanWord = part.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '').toLowerCase()
    var highlight = !!(cleanWord && wordSet && wordSet.has(cleanWord))
    tokens.push({
      text: part,
      word: cleanWord || part.toLowerCase(),
      highlight: highlight
    })
  }
  return tokens
}

/**
 * 将文章预处理为阅读器可渲染的结构
 * @param {Object} data - generateArticle 返回的 data
 * @returns {Object} { title, paragraphs, usedWords, unusedWords, goldenLine, genre, meaningMap }
 *   paragraphs: Array<Array<{text, highlight, word?}>>
 */
function prepareForReader(data) {
  var article = data.article
  var inputWords = data.inputWords || []
  var wordSet = new Set()
  var meaningMap = {}
  for (var i = 0; i < inputWords.length; i++) {
    var w = inputWords[i]
    if (w && w.word) {
      wordSet.add(w.word.toLowerCase())
      meaningMap[w.word.toLowerCase()] = w.meaning || ''
    }
  }
  // 也把 AI 标记的 usedWords 加入高亮集合
  var usedWords = article.usedWords || []
  for (var j = 0; j < usedWords.length; j++) {
    if (usedWords[j]) wordSet.add(String(usedWords[j]).toLowerCase())
  }

  // ====== 逐句模式（新数据有 sentences 字段）======
  var sentences = []
  var hasSentences = Array.isArray(article.sentences) && article.sentences.length > 0
  if (hasSentences) {
    sentences = article.sentences.map(function (s) {
      return {
        tokens: buildHighlightSegments(s.en, wordSet),
        zh: s.zh || ''
      }
    })
  }

  // ====== 段落模式（旧数据兼容，无 sentences 时回退）======
  var paragraphs = (article.content || []).map(function (para) {
    return buildHighlightSegments(para, wordSet)
  })

  return {
    title: article.title || 'AI 专属短文',
    hasSentences: hasSentences,
    sentences: sentences,
    paragraphs: paragraphs,
    usedWords: usedWords,
    unusedWords: article.unusedWords || [],
    goldenLine: article.goldenLine || '',
    goldenLineZh: article.goldenLineZh || '',
    genre: data.genre,
    meaningMap: meaningMap
  }
}

/** 获取历史记录详情（含完整文章，用于回看） */
function getHistoryDetail(index) {
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []
    return hist[index] || null
  } catch (e) { return null }
}

// ====== 成就图鉴系统 ======

var COLLECTION_KEY = 'qb_ai_genre_collection'
/** 将生成的文章风格加入图鉴收集 */
function addGenreToCollection(genreKey) {
  if (!genreKey) return
  try {
    var col = wx.getStorageSync(COLLECTION_KEY) || {}
    col[genreKey] = true
    wx.setStorageSync(COLLECTION_KEY, col)
  } catch (e) {}
}

/** 获取已收集的风格 Map */
function getGenreCollection() {
  try {
    return wx.getStorageSync(COLLECTION_KEY) || {}
  } catch (e) {
    return {}
  }
}

/** 获取已收集风格数 */
function getCollectionCount() {
  var col = getGenreCollection()
  return Object.keys(col).filter(function (k) { return col[k] }).length
}

/** 获取成就信息（纯收集进度，无皮肤） */
function getAchievementInfo() {
  var count = getCollectionCount()
  return {
    collectionCount: count,
    totalGenres: GENRES.length,
    genreCollection: getGenreCollection()
  }
}

module.exports = {
  getTodayGenre: getTodayGenre,
  getAllGenres: getAllGenres,
  generateArticle: generateArticle,
  cacheArticle: cacheArticle,
  getCachedArticle: getCachedArticle,
  getHistory: getHistory,
  getHistoryDetail: getHistoryDetail,
  putToTransfer: putToTransfer,
  getFromTransfer: getFromTransfer,
  prepareForReader: prepareForReader,
  addGenreToCollection: addGenreToCollection,
  getGenreCollection: getGenreCollection,
  getCollectionCount: getCollectionCount,
  getAchievementInfo: getAchievementInfo
}
