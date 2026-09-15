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

var lifeStories = require('../utils/lifeStories.js')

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
  { key: 'family', label: '家庭温情', emoji: '🏠', desc: '温暖感人的家庭故事' },
  { key: 'academic', label: '学术议论', emoji: '📚', desc: '严谨的学术论述与思辨' },
  { key: 'lyrical', label: '抒情散文', emoji: '🌙', desc: '细腻深情的散文诗篇' },
  { key: 'business', label: '商业报道', emoji: '📊', desc: '商业分析与财经报道' },
  // ★ 热点主题（漫威英雄）：所有用户可用，免费每日 1 次 + 分享解锁；kaoyan/ielts 会员专属
  { key: 'marvel', label: '漫威英雄', emoji: '🦸', desc: '以漫威英雄为主角的原创冒险（钢铁侠/蜘蛛侠/美队/雷神等）·支持选角色', hot: true, hasRoles: true },
  // ★ 人生体验：随机体验一段别人的人生（本地身边人 / 国外历史人物，内置身份剧本库）
  { key: 'life', label: '人生体验', emoji: '🎭', desc: '随机体验一段别人的人生，代入感拉满', life: true },
  { key: 'kaoyan', label: '考研真题风', emoji: '🎓', desc: '贴近考研英语真题的学术长难句风格', vipOnly: true },
  { key: 'ielts', label: '雅思考试风', emoji: '🛫', desc: '贴近雅思阅读/写作的学术语篇风格', vipOnly: true }
]

// ====== ★ 风格分组（仅前端选择器折叠用；选中后仍是底层 genreKey，云函数 GENRES 无需改动）======
// 把普通故事类风格折叠进「故事星球」；漫威英雄 / 人生体验 也做成分组（点击展开图标网格面板）
var GENRE_GROUPS = [
  {
    key: 'story',
    label: '故事星球',
    emoji: '🌟',
    desc: '科幻/悬疑/旅行/喜剧/校园/职场/友情/家庭/历史/童话/学术/抒情/商业',
    type: 'genre',
    subKeys: ['scifi', 'mystery', 'travel', 'comedy', 'campus', 'workplace', 'history', 'fairy', 'friendship', 'family', 'academic', 'lyrical', 'business']
  },
  {
    key: 'marvel',
    label: '漫威英雄',
    emoji: '🦸',
    desc: '钢铁侠/蜘蛛侠/美队/雷神/奇异博士/黑豹/银河护卫队',
    type: 'marvel'
  },
  {
    key: 'life',
    label: '人生体验',
    emoji: '🎭',
    desc: '换一种人生，体验别人的故事（25 个身份剧本）',
    type: 'life'
  }
]

// 返回分组定义（subs 已从 GENRES / MARVEL_ROLES / LIFE_STORIES 解析），供选择器渲染
function getGenreGroups() {
  var map = {}
  GENRES.forEach(function (g) { map[g.key] = g })
  var lifeList = (lifeStories.LIFE_STORIES || [])
  return GENRE_GROUPS.map(function (g) {
    var subs = []
    if (g.type === 'marvel') {
      subs = (MARVEL_ROLES || []).map(function (r) {
        return { key: r.key, label: r.label, emoji: r.emoji, en: r.en, desc: r.desc, iconImg: r.iconImg, iconBg: r.iconBg }
      })
    } else if (g.type === 'life') {
      subs = lifeList.map(function (s) {
        return { key: s.key, label: s.label, emoji: s.emoji, desc: s.desc, type: s.type, mood: s.mood }
      })
    } else {
      subs = g.subKeys.map(function (k) { return map[k] }).filter(Boolean)
    }
    return { key: g.key, label: g.label, emoji: g.emoji, desc: g.desc, type: g.type, subs: subs }
  })
}

// ====== ★ 智能风格匹配关键词配置 ======
// 每个风格对应一组关键词，用户选词命中越多 → 该风格匹配度越高
var GENRE_KEYWORDS = {
  'scifi': ['robot', 'digital', 'virtual', 'artificial', 'future', 'technology', 'algorithm',
    'cyber', 'space', 'galaxy', 'planet', 'computer', 'machine', 'electronic', 'satellite',
    'laser', 'data', 'network', 'engine', 'innovation', 'experiment'],
  'mystery': ['shadow', 'whisper', 'secret', 'disappear', 'mysterious', 'hidden', 'detective',
    'crime', 'murder', 'suspect', 'evidence', 'clue', 'dark', 'midnight', 'silent', 'danger',
    'threat', 'unknown', 'puzzle', 'investigation'],
  'history': ['revolution', 'empire', 'dynasty', 'reform', 'constitution', 'ancient', 'kingdom',
    'war', 'battle', 'emperor', 'king', 'queen', 'knight', 'castle', 'invasion', 'civilization',
    'heritage', 'tradition', 'ancestor', 'colonial'],
  'campus': ['student', 'teacher', 'exam', 'homework', 'classroom', 'library', 'campus', 'lesson',
    'study', 'knowledge', 'graduation', 'textbook', 'scholarship', 'lecture', 'professor',
    'academic', 'semester', 'degree'],
  'comedy': ['funny', 'laugh', 'joke', 'humor', 'silly', 'ridiculous', 'awkward', 'embarrassing',
    'hilarious', 'comedy', 'amusing', 'ridiculous', 'absurd', 'prank'],
  'workplace': ['office', 'meeting', 'boss', 'employee', 'salary', 'career', 'corporate',
    'negotiate', 'deadline', 'project', 'colleague', 'interview', 'promotion', 'management',
    'professional', 'conference'],
  'family': ['mother', 'father', 'sister', 'brother', 'children', 'home', 'dinner', 'weekend',
    'kitchen', 'garden', 'breakfast', 'family', 'grandmother', 'grandfather', 'household',
    'relative', 'marriage', 'parent'],
  'fairy': ['magic', 'dragon', 'fairy', 'princess', 'prince', 'castle', 'forest', 'witch',
    'spell', 'enchanted', 'kingdom', 'wonderful', 'dream', 'wand', 'crown', 'legend'],
  'travel': ['journey', 'adventure', 'explore', 'mountain', 'beach', 'island', 'foreign',
    'culture', 'tourist', 'passport', 'landscape', 'horizon', 'destination', 'voyage',
    'wilderness', 'scenic'],
  'friendship': ['friend', 'trust', 'loyal', 'companion', 'together', 'support', 'share',
    'bond', 'friendship', 'partner', 'teammate', 'cooperation', 'harmony'],
  'academic': ['hypothesis', 'analysis', 'methodology', 'empirical', 'theory', 'significant',
    'concept', 'research', 'data', 'experiment', 'conclusion', 'evidence', 'perspective',
    'fundamental', 'principle', 'argument', 'thesis', 'rationale', 'implication', 'paradigm'],
  'lyrical': ['emotion', 'depression', 'anxiety', 'passion', 'sentiment', 'melancholy',
    'sorrow', 'joy', 'tears', 'heart', 'soul', 'lonely', 'nostalgia', 'tender', 'longing',
    'grief', 'warmth', 'memory', 'whisper', 'gentle'],
  'business': ['investment', 'revenue', 'market', 'strategy', 'profit', 'business', 'finance',
    'economy', 'trade', 'corporation', 'consumer', 'growth', 'venture', 'dividend',
    'shareholder', 'merger', 'budget', 'forecast']
}

// ====== ★ 漫威英雄角色列表（marvel 风格专属，免费热点）======
// ★ IP 提示：角色名属迪士尼/漫威版权，用于商业付费存在侵权风险，
//   仅生成原创故事、禁止复述电影台词/漫画原文；收到投诉可在后台一键下架该风格。
// ★ 视觉字段：theme = 全屏阅读器渐变主题（bgTop/bgBottom）；iconBg = 面板卡片底色
var MARVEL_ROLES = [
  { key: 'auto', en: 'Auto', label: '智能匹配', emoji: '✨', desc: '根据单词自动挑选最合适的英雄', theme: { bgTop: '#1a1a2e', bgBottom: '#16213e' }, iconBg: '#1a1a2e' },
  { key: 'ironman', en: 'Iron Man', label: '钢铁侠', emoji: '🤖', desc: '科技天才·战甲·发明家', theme: { bgTop: '#7f1d1d', bgBottom: '#dc2626' }, iconBg: '#b91c1c' },
  { key: 'spider', en: 'Spider-Man', label: '蜘蛛侠', emoji: '🕷️', iconImg: '/images/icons/spider_red.png', desc: '攀爬荡跃·青年·责任与牺牲', theme: { bgTop: '#991b1b', bgBottom: '#1d4ed8' }, iconBg: '#dc2626' },
  { key: 'captain', en: 'Captain America', label: '美国队长', emoji: '🛡️', desc: '领袖·盾牌·守护与正义', theme: { bgTop: '#1e3a8a', bgBottom: '#2563eb' }, iconBg: '#1d4ed8' },
  { key: 'thor', en: 'Thor', label: '雷神', emoji: '⚡', desc: '雷霆战锤·神话勇士·力量', theme: { bgTop: '#1e1b4b', bgBottom: '#4f46e5' }, iconBg: '#4338ca' },
  { key: 'strange', en: 'Doctor Strange', label: '奇异博士', emoji: '🔮', desc: '魔法·维度·时间与秘术', theme: { bgTop: '#3b0764', bgBottom: '#9333ea' }, iconBg: '#7e22ce' },
  { key: 'panther', en: 'Black Panther', label: '黑豹', emoji: '🐆', desc: '国王·部落·科技与丛林', theme: { bgTop: '#0f172a', bgBottom: '#334155' }, iconBg: '#1f2937' },
  { key: 'guardians', en: 'Guardians of the Galaxy', label: '银河护卫队', emoji: '🚀', desc: '宇宙·星际冒险·团队', theme: { bgTop: '#0c4a6e', bgBottom: '#0ea5e9' }, iconBg: '#0369a1' }
]

// ★ 角色↔单词关键词：命中越多越适合该角色（与 GENRE_KEYWORDS 同思路）
var MARVEL_ROLE_KEYWORDS = {
  'ironman': ['technology','innovation','machine','iron','suit','armor','engineer','robot','weapon','genius','invent','design','circuit','system','laboratory','create','device','chip'],
  'spider': ['climb','swing','leap','web','jump','agile','youth','young','responsibility','balance','sense','rescue','quick','rooftop','street'],
  'captain': ['strength','power','protect','shield','leader','justice','freedom','brave','soldier','command','loyal','duty','honor','defend','stand'],
  'thor': ['thunder','hammer','lightning','warrior','realm','glory','battle','mighty','storm','honor','god','legend','strike','powerful'],
  'strange': ['mystic','dimension','magic','spell','time','portal','ancient','ritual','sorcery','reality','mystery','universe','clock','symbol'],
  'panther': ['king','tribe','jungle','claw','stealth','kingdom','wisdom','tradition','warrior','forest','royal','nation','ancestor','masked'],
  'guardians': ['galaxy','cosmic','universe','space','star','planet','adventure','crew','alien','voyage','orbit','nebula','frontier','team']
}

/** ★ 漫威角色智能匹配：根据单词命中数挑最合适的英雄；无命中返回 auto */
function matchMarvelRole(words) {
  if (!words || !words.length) return MARVEL_ROLES[0]
  var lc = words.map(function (w) { return (w.word || w || '').toLowerCase() })
  var best = null, bestScore = 0
  for (var rk in MARVEL_ROLE_KEYWORDS) {
    var kws = MARVEL_ROLE_KEYWORDS[rk], sc = 0
    for (var ki = 0; ki < kws.length; ki++) {
      for (var wi = 0; wi < lc.length; wi++) {
        if (lc[wi] && lc[wi].indexOf(kws[ki]) >= 0) { sc++; break }
      }
    }
    if (sc > bestScore) { bestScore = sc; best = rk }
  }
  if (!best || bestScore < 1) return MARVEL_ROLES[0]
  for (var ri = 0; ri < MARVEL_ROLES.length; ri++) {
    if (MARVEL_ROLES[ri].key === best) return MARVEL_ROLES[ri]
  }
  return MARVEL_ROLES[0]
}

var CACHE_KEY = 'qb_ai_article_latest'   // 最新一篇文章
var HISTORY_KEY = 'qb_ai_article_history' // 历史记录列表

// ★ 引入存储清理器（写入前自动检查空间）
var storageCleaner = require('../utils/storageCleaner')

// ★ 本地保留无笔记文章的上限（原 50，降到 20）
var LOCAL_NO_NOTE_MAX = 20

// ====== ★ 按 bankId 索引管理（分层存储） ======
var ARTICLE_INDEX_PREFIX = 'ai_articles_index_'

function _getArticleIndexKey(bankId) {
  return ARTICLE_INDEX_PREFIX + bankId
}

/** 获取指定词库的文章索引列表 */
function _getArticleIndex(bankId) {
  if (!bankId) return []
  try {
    var raw = wx.getStorageSync(_getArticleIndexKey(bankId))
    if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw
    return []
  } catch (e) { return [] }
}

/** 保存文章索引 */
function _saveArticleIndex(bankId, index) {
  if (!bankId) return
  try {
    storageCleaner.safeSet(_getArticleIndexKey(bankId), JSON.stringify(index), { silent: true })
  } catch (e) {}
}

/** 添加/更新索引条目 */
function _addToArticleIndex(bankId, item) {
  if (!bankId || !item.articleId) return
  var index = _getArticleIndex(bankId)
  var existing = -1
  for (var i = 0; i < index.length; i++) {
    if (index[i].articleId === item.articleId) { existing = i; break }
  }
  if (existing >= 0) {
    for (var k in item) index[existing][k] = item[k]
  } else {
    index.unshift({
      articleId: item.articleId,
      title: item.title || '',
      createdAt: item.createdAt || Date.now(),
      hasNotes: item.hasNotes || false,
      source: item.source || 'local'
    })
  }
  _saveArticleIndex(bankId, index)
}

/** 更新索引条目的 source（归档后从 local → cloud） */
function _updateArticleIndexSource(bankId, articleId, source) {
  if (!bankId || !articleId) return
  var index = _getArticleIndex(bankId)
  for (var i = 0; i < index.length; i++) {
    if (index[i].articleId === articleId) {
      index[i].source = source
      break
    }
  }
  _saveArticleIndex(bankId, index)
}

/** 获取指定词库的文章索引（公开方法，供页面调用） */
function getArticleIndex(bankId) {
  return _getArticleIndex(bankId)
}

/**
 * ★ 旧数据迁移：把 qb_ai_article_history 中的旧数据添加到按 bankId 的索引
 * 启动时调用
 */
function migrateArticleIndex() {
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []
    if (hist.length === 0) return false

    var dataManager = require('./dataManager')
    var bankId = dataManager.getCurrentBankId()
    if (!bankId) return false

    // 检查是否已迁移（索引已有数据则跳过）
    var existing = _getArticleIndex(bankId)
    if (existing.length > 0) return false

    console.log('[aiArticle] 迁移文章索引:', bankId, '|', hist.length, '篇')
    for (var i = 0; i < hist.length; i++) {
      var item = hist[i]
      _addToArticleIndex(bankId, {
        articleId: 'art_' + (item.createdAt || item.date || Date.now()) + '_' + i,
        title: item.title || '',
        createdAt: item.createdAt || item.date || Date.now(),
        hasNotes: !!item.hasNotes,
        source: item.archived ? 'cloud' : 'local'
      })
    }
    console.log('[aiArticle] 索引迁移完成:', bankId)
    return true
  } catch (e) {
    console.warn('[aiArticle] 索引迁移异常:', e.message)
    return false
  }
}

// ====== 跨页传递缓存（模块级变量，避免文章内容走 URL 超长）======
var _transferCache = {}

/** 每日盲盒：按日期稳定轮换文体（同一天主题不变） */
function getTodayGenre() {
  // ★ 优化：用本地年月日整数索引，避免 getTime()/86400000 受时区与毫秒精度影响导致的"提前/滞后跳变"
  var d = new Date()
  var dayKey = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
  var dayIndex = dayKey % GENRES.length
  return GENRES[dayIndex]
}

function getAllGenres() {
  // ★ 排序：人生体验（主推，固定最前）→ 热门主题（hot，如漫威英雄）→ 会员专属（VIP 徽章）→ 普通风格
  var first = []
  var hot = []
  var vip = []
  var normal = []
  for (var i = 0; i < GENRES.length; i++) {
    var g = GENRES[i]
    if (g.key === 'life') first.push(g)
    else if (g.vipOnly) vip.push(g)
    else if (g.hot) hot.push(g)
    else normal.push(g)
  }
  return first.concat(hot).concat(vip).concat(normal)
}

/**
 * ★★ 智能风格匹配 ★★
 * 根据用户选择的单词列表，自动判断最适合的文体风格
 *
 * @param {Array} words - [{word, meaning}] 用户选中的单词
 * @returns {Object} { genreKey, genreLabel, hitKeywords, hitCount }
 *   - genreKey:    匹配到的风格 key（如 'mystery'）
 *   - genreLabel:  风格中文名（如 '悬疑推理'）
 *   - hitKeywords: 命中的关键词列表（如 ['shadow', 'secret']）
 *   - hitCount:    命中数
 *   - allScores:   所有风格的命中数（用于调试/展示）
 */
function matchGenre(words) {
  if (!words || words.length === 0) {
    var fallback = getTodayGenre()
    return { genreKey: fallback.key, genreLabel: fallback.label, hitKeywords: [], hitCount: 0, allScores: {} }
  }

  // 统计每种风格的命中数
  var scores = {}
  var hitWords = {}  // genreKey → [matched words]
  // ★ 优化：预构建每种风格的关键词集合（Set 查找 O(1)，避免三重嵌套循环）
  var genreSets = {}
  for (var gk in GENRE_KEYWORDS) {
    scores[gk] = 0
    hitWords[gk] = []
    var set = Object.create(null)
    var kws = GENRE_KEYWORDS[gk]
    for (var ki = 0; ki < kws.length; ki++) set[kws[ki]] = true
    genreSets[gk] = set
  }

  for (var i = 0; i < words.length; i++) {
    var w = (words[i].word || '').toLowerCase().replace(/[^a-z]/g, '')
    if (!w) continue
    for (var gk2 in genreSets) {
      if (genreSets[gk2][w]) {
        scores[gk2]++
        hitWords[gk2].push(w)
        break  // 一个词在一种风格中只计一次
      }
    }
  }

  // 找到命中数最高的风格
  var bestKey = null
  var bestScore = 0
  var tiedKeys = []
  for (var key in scores) {
    if (scores[key] > bestScore) {
      bestScore = scores[key]
      bestKey = key
      tiedKeys = [key]
    } else if (scores[key] === bestScore && bestScore > 0) {
      tiedKeys.push(key)
    }
  }

  // 无命中 → 返回每日盲盒
  if (bestScore === 0 || !bestKey) {
    var fb = getTodayGenre()
    return { genreKey: fb.key, genreLabel: fb.label, hitKeywords: [], hitCount: 0, allScores: scores }
  }

  // 命中数相同 → 随机选一个
  if (tiedKeys.length > 1) {
    bestKey = tiedKeys[Math.floor(Math.random() * tiedKeys.length)]
  }

  // 查找风格标签
  var label = bestKey
  for (var gi = 0; gi < GENRES.length; gi++) {
    if (GENRES[gi].key === bestKey) {
      label = GENRES[gi].label
      break
    }
  }

  return {
    genreKey: bestKey,
    genreLabel: label,
    hitKeywords: hitWords[bestKey],
    hitCount: bestScore,
    allScores: scores
  }
}

/**
 * ★ 异步生成文章（云函数 + DB 轮询）
 * ─────────────────────────────
 * 1. 本地生成 taskId，调云函数传 { taskId, words, genreKey, count }
 * 2. 云函数 3 秒内返回 → 直接用（快速路径）
 * 3. 客户端 10 秒超时 → 直接查 DB 每 3 秒一次，最多 60 秒
 * 4. 云函数端不受客户端超时影响，继续生成并写入 DB
 *
 * @param {Array} words - [{word, meaning}]
 * @param {Object} opts - { genreKey?, count? }
 * @param {Function} [onProgress] - 回调(poll, maxPolls)
 * @returns {Promise<{ok, data?, error?}>}
 */
var _generating = false  // ★ 防抖标志
var _lastCallTime = 0    // ★ 上次 AI 调用时间（用于间隔控制）
var MIN_CALL_INTERVAL = 8000  // ★ 最小调用间隔 8 秒（避免 429 限流）

async function generateArticle(words, opts, onProgress) {
  var o = opts || {}   // ★ 必须在函数开头定义：426 行的间隔检查(!o._retried)要用到 o

  // ★ 防抖：生成中禁止重复调用
  if (_generating) {
    console.log('[aiArticleService] ⚠️ 已有生成任务进行中，跳过')
    return { ok: false, error: '正在生成中，请稍候' }
  }

  // ★ 最小调用间隔控制：避免快速连续调用触发 429
  var now = Date.now()
  var elapsed = now - _lastCallTime
  if (!o._retried && elapsed < MIN_CALL_INTERVAL) {
    var waitMs = MIN_CALL_INTERVAL - elapsed
    console.log('[aiArticleService] ⏳ 间隔不足，需等待 ' + Math.ceil(waitMs / 1000) + ' 秒')
    return { ok: false, error: '请稍候 ' + Math.ceil(waitMs / 1000) + ' 秒再生成（避免限流）', waitMs: waitMs }
  }
  _generating = true
  _lastCallTime = now

  var genreKey = o.genreKey || getTodayGenre().key
  var role = o.role || ''  // ★ 漫威风格的角色（其余风格忽略）
  var taskId = 'ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)

  console.log('[aiArticleService] 开始生成 | words:', words.length, '| taskId:', taskId)

  // ====== 第一次调用：尝试同步完成（设置 10 秒超时，给云函数冷启动留余量）======
  try {
    var res = await wx.cloud.callFunction({
      name: 'aiGenerateArticle',
      data: { taskId: taskId, words: words, genreKey: genreKey, role: role, lifeStory: o.lifeStory || null, count: o.count, grammar: o.grammar, bankName: o.bankName || '', useGateway: !!o.useGateway },
      config: { timeout: 60000 }  // ★ 60秒同步等待（云函数 37-60s 生成，10s 太短必然超时进轮询）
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
      _generating = false
      return { ok: true, data: syncData }
    }

    // 明确失败
    if (res && res.result && !res.result.ok && res.result.error) {
      console.log('[aiArticleService] 同步失败:', res.result.error)
      // ★ 超时类错误自动重试一次（兜底网关偶发慢/冷启动/限流）
      var isTimeoutErr = /超时|timeout|Timeout/i.test(res.result.error)
      if (isTimeoutErr && !o._retried) {
        console.log('[aiArticleService] 超时，3秒后自动重试一次')
        _generating = false
        await new Promise(function (r) { setTimeout(r, 3000) })
        return generateArticle(words, Object.assign({}, opts, { _retried: true }))
      }
      _generating = false
      // ★ P1-8：透传服务端 code（PAYWALL/QUOTA），供调用方（study/review/ai-article-entry）友好提示
      return { ok: false, error: res.result.error, code: res.result.code || '' }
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
  var maxPolls = 90  // 轮数上限（真正的终止条件是下面的总时长预算）
  var delay = 3000
  // ★ 云成本审计：原来是固定 3 秒 × 最多 90 轮 = 最多 90 次 DB 读。
  //   改为指数退避（3s → 15s 封顶）+ 总时长预算：结果一出现立刻停，正常只要 5~10 轮。
  var deadline = Date.now() + 270 * 1000

  for (var i = 0; i < maxPolls; i++) {
    if (onProgress) onProgress(i + 1, maxPolls)

    await new Promise(function (resolve) { setTimeout(resolve, delay) })
    delay = Math.min(Math.round(delay * 1.6), 15000)
    if (Date.now() > deadline) break

    try {
      var taskRes = await taskCollection.doc(taskId).get()
      var task = taskRes.data

      if (task && task.status === 'done') {
        console.log('[aiArticleService] ✅ 轮询完成 | 轮次:', i + 1, '| 总等待:', (i + 1) * 3, '秒')
        var pollData = {
          article: task.article,
          genre: task.genre,
          generatedAt: task.generatedAt,
          inputWords: words
        }
        cacheArticle(pollData)
        _generating = false
        return { ok: true, data: pollData }
      }

      if (task && task.status === 'failed') {
        console.log('[aiArticleService] ❌ 轮询发现失败:', task.error)
        _generating = false
        return { ok: false, error: task.error || '生成失败' }
      }

      // pending 或任务还没创建，继续等
      console.log('[aiArticleService] 轮询', i + 1, '/', maxPolls, '| pending')
    } catch (e) {
      // 任务可能还没创建（云函数冷启动），继续等
      console.log('[aiArticleService] 轮询', i + 1, '| 查询异常(可能任务未创建):', e.errMsg || e.message)
    }
  }

  console.log('[aiArticleService] ❌ 270秒超时')
  _generating = false
  return { ok: false, error: '生成超时，请稍后重试' }
}

/**
 * ★★ 缓存最新文章 + 写入历史记录（云端化版）★★
 *
 * 策略：
 *   1. 写入最新一篇（CACHE_KEY，秒开用）
 *   2. 写入历史头部（HISTORY_KEY）
 *   3. 触发归档检查：无笔记文章超过 20 篇时，把最老的归档到云端 user_articles
 *   4. 有笔记的永久保留本地，不归档
 */
function cacheArticle(data) {
  // ★ 写入前主动清理
  try { storageCleaner.autoClean({ force: false }) } catch (e) {}

  // 写最新一篇
  storageCleaner.safeSet(CACHE_KEY, data, { silent: true })

  // 写历史头部
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []
    var articleId = 'art_' + data.generatedAt
    var newItem = {
      articleId: articleId,
      title: data.article.title,
      genre: data.genre.label,
      genreKey: data.genre.key,
      date: data.generatedAt,
      createdAt: data.generatedAt,
      article: data.article,
      inputWords: data.inputWords,
      hasNotes: false,        // ★ 新增标记，归档检查时更新
      archived: false,        // ★ 新增：未归档
      archivedId: ''          // ★ 新增：归档后的云端 ID
    }
    hist.unshift(newItem)
    storageCleaner.safeSet(HISTORY_KEY, hist, { silent: true })

    // ★ 更新按 bankId 的索引
    try {
      var dataManager = require('./dataManager')
      var bankId = dataManager.getCurrentBankId()
      if (bankId) {
        _addToArticleIndex(bankId, {
          articleId: articleId,
          title: data.article.title,
          createdAt: data.generatedAt,
          hasNotes: false,
          source: 'local'
        })
      }
    } catch (e) {}

    // ★ 异步触发归档检查（不阻塞当前流程）
    _archiveOldArticlesIfNeeded()

    // ★ 异步生成封面图（不阻塞当前流程）
    try { _generateCoverImage(data) } catch (e) {}
  } catch (e) {
    console.warn('[aiArticle] cacheArticle 写历史失败:', e.message)
  }
}

// ====== ★ AI 封面图生成 ======
var GENRE_COVER_PROMPTS = {
  'scifi': '未来城市天际线，星际飞船，霓虹灯光，宇宙星空',
  'mystery': '暗色街道，放大镜，神秘剪影，月光下的雾气',
  'travel': '壮丽山川风景，背包客剪影，世界地图纹理，远方的地平线',
  'comedy': '彩色气球，笑脸元素，阳光明媚的街道，欢乐氛围',
  'campus': '校园建筑，梧桐树，书本和毕业帽，青春活力',
  'workplace': '现代办公楼，城市天际线，公文包和领带，商务氛围',
  'history': '古代城堡，羊皮卷轴，铠甲和盾牌，复古地图',
  'fairy': '魔法森林，水晶城堡，萤火虫和星星，奇幻童话',
  'friendship': '两人握手的剪影，阳光下的桥梁，温暖色调',
  'family': '温馨家庭场景，餐桌上的暖光，窗边的花朵',
  'academic': '古典图书馆，书架和论文，老花镜和羽毛笔',
  'lyrical': '月光下的花朵，雨滴和花瓣，细腻柔美的意境',
  'business': '上升的图表，城市商业区，金币和天平'
}

/**
 * ★ 异步为文章生成封面图
 * 1. 根据标题+文体构造 prompt
 * 2. 调 generateImage-ujRnxk 生图
 * 3. 下载 → 上传云存储 → 更新历史记录中的 coverImage 字段
 */
function _generateCoverImage(data) {
  var title = (data.article && data.article.title) || 'AI 短文'
  var genreKey = data.genre ? data.genre.key : ''
  var genreLabel = data.genre ? data.genre.label : ''
  var genreDesc = GENRE_COVER_PROMPTS[genreKey] || '英语学习主题插画，书本和知识元素'

  var prompt = '为英语短文《' + title + '》生成一张精美封面图。\n'
  prompt += '文体风格：' + genreLabel + '\n'
  prompt += '视觉元素：' + genreDesc + '\n'
  prompt += '要求：水彩画风格，精致唯美，竖版比例（3:4），色调与文体氛围匹配，无文字无字母\n'

  console.log('[aiArticle] 开始生成封面图:', title, '|', genreLabel)

  wx.cloud.callFunction({
    name: 'generateImage-ujRnxk',
    data: { prompt: prompt }
  }).then(function (res) {
    if (!res.result || !res.result.success || !res.result.imageUrl) {
      console.warn('[aiArticle] 封面图AI生图失败')
      return
    }
    // 下载图片
    wx.downloadFile({
      url: res.result.imageUrl,
      success: function (dl) {
        // 上传云存储持久化
        wx.cloud.uploadFile({
          cloudPath: 'article_covers/' + data.generatedAt + '.png',
          filePath: dl.tempFilePath,
          success: function (up) {
            // 更新历史记录中的 coverImage
            _updateCoverImage(data.generatedAt, up.fileID)
            // 更新最新缓存
            try {
              var cached = wx.getStorageSync(CACHE_KEY)
              if (cached && cached.generatedAt === data.generatedAt) {
                cached.coverImage = up.fileID
                storageCleaner.safeSet(CACHE_KEY, cached, { silent: true })
              }
            } catch (e) {}
            console.log('[aiArticle] ✅ 封面图已生成:', up.fileID)
          },
          fail: function () { console.warn('[aiArticle] 封面图上传失败') }
        })
      },
      fail: function () { console.warn('[aiArticle] 封面图下载失败') }
    })
  }).catch(function (e) {
    console.warn('[aiArticle] 封面图生成异常:', e.message || e)
  })
}

/** 更新历史记录中某篇文章的封面图 */
function _updateCoverImage(generatedAt, fileID) {
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []
    for (var i = 0; i < hist.length; i++) {
      if (hist[i].date === generatedAt || hist[i].createdAt === generatedAt) {
        hist[i].coverImage = fileID
        break
      }
    }
    storageCleaner.safeSet(HISTORY_KEY, hist, { silent: true })
  } catch (e) {}
}

/**
 * ★★ 归档检查：无笔记文章超过 20 篇时，把最老的归档到云端 ★★
 *
 * 策略（用户确认）：
 *   - 有笔记的：永久保留本地，不归档
 *   - 无笔记的：本地保留最近 20 篇
 *   - 超出 20 篇的无笔记文章：异步归档云端，本地转为轻量索引（删 article/inputWords，留 archivedId）
 */
function _archiveOldArticlesIfNeeded() {
  try {
    var hist = wx.getStorageSync(HISTORY_KEY) || []

    // ★ 收集所有 user_notes_* 的 title 集合（一次读取，避免每篇查一次）
    var allNoteTitles = {}
    var info = wx.getStorageInfoSync()
    var keys = info.keys || []
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf('user_notes_') === 0) {
        try {
          var notes = wx.getStorageSync(keys[i]) || {}
          for (var t in notes) {
            if (notes[t] && Object.keys(notes[t]).length > 0) {
              allNoteTitles[t] = true
            }
          }
        } catch (e) {}
      }
    }

    // 标记每篇是否有笔记，并分类
    var withNotes = []
    var withoutNotes = []
    for (var j = 0; j < hist.length; j++) {
      var item = hist[j]
      var hasNotes = !!allNoteTitles[item.title] || !!item.hasNotes
      item.hasNotes = hasNotes
      if (hasNotes) {
        withNotes.push(item)
      } else {
        withoutNotes.push(item)
      }
    }

    // 无笔记超过 20 篇 → 把超出部分的归档
    if (withoutNotes.length <= LOCAL_NO_NOTE_MAX) return

    var toArchive = withoutNotes.slice(LOCAL_NO_NOTE_MAX)  // 最老的
    var keepWithoutNotes = withoutNotes.slice(0, LOCAL_NO_NOTE_MAX)  // 最近的 20 篇

    console.log('[aiArticle] 触发归档 | 有笔记:', withNotes.length, '| 无笔记本地保留:', keepWithoutNotes.length, '| 待归档:', toArchive.length)

    // 异步归档（不阻塞）
    _doArchiveBatch(toArchive, function (archivedItems) {
      // 归档完成后，本地重组：有笔记 + 无笔记保留 + 已归档的轻量索引
      var newHist = withNotes.concat(keepWithoutNotes).concat(archivedItems)
      // 按 createdAt 倒序
      newHist.sort(function (a, b) { return (b.createdAt || b.date || 0) - (a.createdAt || a.date || 0) })
      storageCleaner.safeSet(HISTORY_KEY, newHist, { silent: true })

      // ★ 更新按 bankId 的索引：归档成功的条目 source 改为 'cloud'
      try {
        var dataManager = require('./dataManager')
        var bankId = dataManager.getCurrentBankId()
        if (bankId) {
          for (var ai = 0; ai < archivedItems.length; ai++) {
            if (archivedItems[ai].archived && archivedItems[ai].articleId) {
              _updateArticleIndexSource(bankId, archivedItems[ai].articleId, 'cloud')
            }
          }
        }
      } catch (e) {}

      console.log('[aiArticle] 归档完成 | 本地保留:', newHist.length, '| 已归档转轻量索引:', archivedItems.length)
    })
  } catch (e) {
    console.warn('[aiArticle] 归档检查异常:', e.message)
  }
}

/**
 * 批量归档到云端，归档成功后把本地条目转为轻量索引（删 article/inputWords）
 * @param {Array} items - 待归档的文章列表
 * @param {Function} callback - 全部完成后的回调（传入处理后的 items）
 */
async function _doArchiveBatch(items, callback) {
  if (!items || items.length === 0) { callback([]); return }

  // 复制一份，避免修改原数组
  var workingItems = items.slice()

  // ★ 云成本审计：原来是 Promise.all 全量并发 —— 几十篇未归档文章会同时打出几十个
  //   云函数调用（易被限流，也会造成瞬时并发高峰）。改为每批 2 个串行推进。
  var ARCHIVE_CONCURRENCY = 2
  for (var ci = 0; ci < workingItems.length; ci += ARCHIVE_CONCURRENCY) {
    await Promise.all(workingItems.slice(ci, ci + ARCHIVE_CONCURRENCY).map(function (item, k) {
      var idx = ci + k
      // 已归档过的跳过（保留轻量索引）
      if (item.archived && item.archivedId) {
        return Promise.resolve()
      }

      return new Promise(function (resolve) {
        wx.cloud.callFunction({
          name: 'archiveUserArticle',
          data: {
            action: 'archive',
            article: {
              title: item.title,
              genre: item.genre,
              genreKey: item.genreKey,
              date: item.date,
              createdAt: item.createdAt,
              article: item.article,        // 完整内容
              inputWords: item.inputWords,
              bankId: item.bankId || ''
            }
          },
          success: function (res) {
            if (res.result && res.result.ok && res.result.archivedId) {
              // ★ 转为轻量索引：删除大块内容，保留 archivedId
              workingItems[idx].archived = true
              workingItems[idx].archivedId = res.result.archivedId
              delete workingItems[idx].article
              delete workingItems[idx].inputWords
            }
            resolve()
          },
          fail: function () {
            // 归档失败：保留本地完整内容，下次再试
            resolve()
          }
        })
      })
    }))
  }

  callback(workingItems)
}

/** ★ 从云端拉取归档文章详情（点击历史条目时调用） */
async function getArchivedArticleDetail(archivedId) {
  try {
    var res = await wx.cloud.callFunction({
      name: 'archiveUserArticle',
      data: { action: 'get', archivedId: archivedId }
    })
    if (res.result && res.result.ok) return res.result.article
    return null
  } catch (e) { return null }
}

/** ★ 拉取归档列表（历史页面上滑加载更多时调用） */
async function getArchivedArticleList(skip, limit) {
  try {
    var res = await wx.cloud.callFunction({
      name: 'archiveUserArticle',
      data: { action: 'list', skip: skip || 0, limit: limit || 20 }
    })
    if (res.result && res.result.ok) {
      return { list: res.result.list, total: res.result.total }
    }
    return { list: [], total: 0 }
  } catch (e) { return { list: [], total: 0 } }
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
  // ★ 清理超过 20 条的旧缓存（防内存泄漏）
  var keys = Object.keys(_transferCache)
  if (keys.length > 20) {
    for (var i = 0; i < keys.length - 10; i++) delete _transferCache[keys[i]]
  }
  var k = 'art_' + Date.now() + '_' + Math.floor(Math.random() * 100000)
  _transferCache[k] = data
  return k
}

/** 从传递缓存取出（页面 onLoad 调用，取出后删除防泄漏） */
function getFromTransfer(k) {
  var data = _transferCache[k] || null
  if (data) delete _transferCache[k]
  return data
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
 * @returns {Object} { title, paragraphs, sentences, ... }
 */

/**
 * ★ 将纯文本拆分为单词数组
 * 每个 word: { text, space, word, grammarType, tenseType }
 *   text: 原始单词（如 "Hello"）
 *   space: 单词后的标点/空格（如 ", "）
 *   word: 小写清洗后用于查词（如 "hello"）
 *   grammarType: 语法名称或 null
 *   tenseType: 时态名称或 null
 */
function _splitContentIntoWords(text) {
  if (!text) return []
  var words = []
  // ★ 修复（审计 AI短文域 轻微16）：单词单元包含撇号与连字符（don't / well-known），
  //   原来 ([a-zA-Z]+) 会把 don't 拆成 don + t，点击 t 查词查到错误单词
  var regex = /([a-zA-Z]+(?:['-][a-zA-Z]+)*)([^a-zA-Z]*)/g
  var match
  while ((match = regex.exec(text)) !== null) {
    words.push({
      text: match[1],
      space: match[2] || '',
      word: match[1].toLowerCase(),
      grammarType: null,
      tenseType: null
    })
  }
  // 处理开头可能有非字母字符（如中文释义前缀）
  var leadMatch = text.match(/^([^a-zA-Z]+)/)
  if (leadMatch && words.length > 0) {
    words[0].space = leadMatch[1] + words[0].space
  } else if (leadMatch) {
    // 纯非字母文本，作为一个空 word 项
    words.push({ text: '', space: leadMatch[1], word: '', grammarType: null, tenseType: null })
  }
  return words
}

/**
 * ★ 在 token 数组中标记匹配句子的单词
 * 匹配规则：忽略大小写和标点差异，只比较纯字母序列
 * 只标记第一次出现
 *
 * @param {Array} tokens - _splitContentIntoWords 返回的数组
 * @param {string} sentence - 要匹配的句子
 * @param {string} field - 'grammar' 或 'tense'
 * @param {string} value - 语法/时态名称
 */
function _markTokens(tokens, sentence, field, value) {
  if (!tokens || !sentence || !field || !value) return

  // 将句子也拆分为纯字母序列
  var sentenceWords = []
  var sRegex = /([a-zA-Z']+)/g
  var sMatch
  while ((sMatch = sRegex.exec(sentence)) !== null) {
    sentenceWords.push(sMatch[1].toLowerCase())
  }
  if (sentenceWords.length === 0) return

  // 在 tokens 中查找连续匹配的单词序列
  for (var i = 0; i < tokens.length; i++) {
    if (!tokens[i].word) continue  // 跳过非单词 token
    // 检查从 i 开始是否连续匹配 sentenceWords
    var matched = true
    var matchCount = 0
    for (var j = 0; j < sentenceWords.length; j++) {
      // 在 tokens 中跳过非单词 token，找下一个单词
      var ti = i + matchCount
      while (ti < tokens.length && !tokens[ti].word) ti++
      if (ti >= tokens.length) { matched = false; break }
      if (tokens[ti].word !== sentenceWords[j]) { matched = false; break }
      matchCount = ti - i + 1
    }
    if (matched && matchCount >= sentenceWords.length) {
      // 标记匹配范围内的所有单词 token
      var endIdx = i + matchCount
      for (var k = i; k < endIdx && k < tokens.length; k++) {
        if (tokens[k].word) {
          if (field === 'grammar') {
            tokens[k].grammarType = value
          } else if (field === 'tense' && !tokens[k].grammarType) {
            // grammar 优先，已有 grammarType 时不覆盖
            tokens[k].tenseType = value
          }
        }
      }
      return  // 只标记第一次出现
    }
  }
}

function prepareForReader(data) {
  var article = data.article
  var inputWords = data.inputWords || []
  var meaningMap = {}
  var wordSet = new Set()
  for (var i = 0; i < inputWords.length; i++) {
    var w = inputWords[i]
    if (w && w.word) {
      var wLower = w.word.toLowerCase()
      meaningMap[wLower] = w.meaning || ''
      wordSet.add(wLower)
    }
  }
  var usedWords = article.usedWords || []

  // ====== ★ 以 sentences 为段落，每句拆词 + 语法/时态标记 ======
  var rawSentences = article.sentences || []
  var grammarHighlights = article.grammarHighlights || []
  var tenseHighlights = article.tenseHighlights || []

  // 构建语法/时态查找表: sentence_en(小写) → type
  var grammarMap = {}
  for (var gi = 0; gi < grammarHighlights.length; gi++) {
    var gh = grammarHighlights[gi]
    if (gh.sentence && gh.grammar) {
      grammarMap[gh.sentence.trim().toLowerCase()] = gh.grammar
    }
  }
  var tenseMap = {}
  for (var ti = 0; ti < tenseHighlights.length; ti++) {
    var th = tenseHighlights[ti]
    if (th.sentence) {
      var tName = th.tense || th.grammar || ''
      if (tName) tenseMap[th.sentence.trim().toLowerCase()] = tName
    }
  }

  // 遍历 sentences，构建段落数据
  var paragraphs = []
  for (var si = 0; si < rawSentences.length; si++) {
    var s = rawSentences[si]
    var en = s.en || ''
    var zh = s.zh || ''
    var enLower = en.trim().toLowerCase()

    // 查找语法/时态标记
    var gType = grammarMap[enLower] || null
    var tType = (!gType) ? (tenseMap[enLower] || null) : null

    // 拆词
    var words = _splitContentIntoWords(en)

    // 标记每个单词
    for (var wi = 0; wi < words.length; wi++) {
      // ★ 句子级标记：语法/时态
      if (gType) {
        words[wi].grammarType = gType
      } else if (tType) {
        words[wi].tenseType = tType
      }
      // ★ 单词级标记：用户选词（与语法/时态可共存）
      words[wi].isInputWord = wordSet.has(words[wi].word)
    }

    paragraphs.push({
      en: en,
      zh: zh,
      words: words,
      showZh: false
    })
  }

  // 兜底：如果 AI 没返回 sentences，用 content 按句号拆分
  if (paragraphs.length === 0 && article.content) {
    var contentText = typeof article.content === 'string' ? article.content : article.content.join('\n')
    var sentTexts = contentText.split(/([.!?]+)/)
    var combined = []
    for (var ci = 0; ci < sentTexts.length - 1; ci += 2) {
      combined.push((sentTexts[ci] || '') + (sentTexts[ci + 1] || ''))
    }
    if (combined.length === 0) combined.push(contentText)
    for (var cii = 0; cii < combined.length; cii++) {
      var cText = combined[cii].trim()
      if (!cText) continue
      paragraphs.push({
        en: cText,
        zh: '',
        words: _splitContentIntoWords(cText),
        showZh: false
      })
    }
  }

  // 语法列表
  var grammarList = []
  for (var gli = 0; gli < grammarHighlights.length; gli++) {
    if (grammarHighlights[gli].sentence && grammarHighlights[gli].grammar) {
      grammarList.push({ type: grammarHighlights[gli].grammar, sentence: grammarHighlights[gli].sentence })
    }
  }
  var tenseList = []
  for (var tli = 0; tli < tenseHighlights.length; tli++) {
    var tName2 = tenseHighlights[tli].tense || tenseHighlights[tli].grammar || ''
    if (tenseHighlights[tli].sentence && tName2) {
      tenseList.push({ type: tName2, sentence: tenseHighlights[tli].sentence })
    }
  }

  console.log('[prepareForReader] 段落:', paragraphs.length, '| 语法:', grammarList.length, '| 时态:', tenseList.length)

  return {
    title: article.title || 'AI 专属短文',
    paragraphs: paragraphs,
    usedWords: usedWords,
    unusedWords: article.unusedWords || [],
    goldenLine: article.goldenLine || '',
    goldenLineZh: article.goldenLineZh || '',
    genre: data.genre,
    meaningMap: meaningMap,
    grammarList: grammarList,
    tenseList: tenseList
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
  getGenreGroups: getGenreGroups,
  matchGenre: matchGenre,
  MARVEL_ROLES: MARVEL_ROLES,
  matchMarvelRole: matchMarvelRole,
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
  getAchievementInfo: getAchievementInfo,
  // ★ 云端归档相关
  getArchivedArticleDetail: getArchivedArticleDetail,
  getArchivedArticleList: getArchivedArticleList,
  archiveOldArticlesIfNeeded: _archiveOldArticlesIfNeeded,
  // ★ 按 bankId 索引管理
  getArticleIndex: getArticleIndex,
  migrateArticleIndex: migrateArticleIndex
}
