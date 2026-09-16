const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const { callAI } = require('./aiProvider')
const got = require('got')

// ★ 长耗时生成走云托管 worker（无 60s 限制）：提交 /gen 后由前端轮询 poll
var WORKER_URL = process.env.WORKER_URL || ''
var WORKER_KEY = process.env.GEN_KEY || ''


const db = cloud.database()


// ★ 缓存配置
var CACHE_COLLECTION = 'context_article_cache'
var CACHE_TTL = 60 * 60 * 1000 // 1 小时

function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}

  // ★★ 关键修复：AI 常把真实换行符直接打在字符串值里（JSON 标准要求 \n 转义）
  //   → 把【字符串内部】的未转义换行/回车替换为 \n，再重试
  try {
    var fixedNewline = fixUnescapedNewlines(s)
    var f1 = JSON.parse(fixedNewline)
    if (f1 && typeof f1 === 'object') return f1
  } catch (e0) {}

  var m = s.match(/\{[\s\S]*\}/)
  if (m) {
    try { return JSON.parse(m[0]) } catch (e2) {}
    try {
      var fixedM = fixUnescapedNewlines(m[0])
      return JSON.parse(fixedM)
    } catch (e2b) {}
  }

  // ★ 增强：AI 可能输出多个 JSON 块或前后夹带文字。
  //   1) 按花括号平衡找到"最后的完整 JSON 块"（AI 常在结尾给完整对象）
  //   2) 逐块尝试解析（从后往前，完整块优先）
  var candidates = []
  var depth = 0, start = -1
  for (var i = 0; i < s.length; i++) {
    var ch = s[i]
    if (ch === '{') {
      if (depth === 0) start = i
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0 && start >= 0) {
        candidates.push(s.slice(start, i + 1))
        start = -1
      }
    }
  }
  // 从后往前试（完整块通常在最后）
  for (var ci = candidates.length - 1; ci >= 0; ci--) {
    try { return JSON.parse(candidates[ci]) } catch (e3) {}
  }

  // ★★ 宽容修复：AI 输出常见问题修复后重试
  //   1) 未加引号的 key（如 {title: "x"} → {"title": "x"}）
  //   2) 单引号字符串（'x' → "x"）——小心转义
  try {
    var fixed = s
      .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')  // 补 key 引号
      .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')                     // 单引号→双引号
    var f = JSON.parse(fixed)
    if (f && typeof f === 'object') return f
  } catch (e4) {}

  // 3) 宽容修复后再找完整块
  try {
    var fixed2 = s.replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3').replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
    var depth2 = 0, start2 = -1
    for (var i2 = 0; i2 < fixed2.length; i2++) {
      var ch2 = fixed2[i2]
      if (ch2 === '{') { if (depth2 === 0) start2 = i2; depth2++ }
      else if (ch2 === '}') { depth2--; if (depth2 === 0 && start2 >= 0) { try { return JSON.parse(fixed2.slice(start2, i2 + 1)) } catch (e5) {}; start2 = -1 } }
    }
  } catch (e6) {}
  return null
}

/**
 * ★★ 修复 JSON 字符串值内的未转义换行/回车（JSON.parse 的 Bad control character）
 *   AI 常直接在字符串值里打真实换行 → 遍历字符，跟踪是否在字符串内（含转义），
 *   字符串内的 \n / 
 / \t 替换为转义形式。跳过字符串外（结构符）的换行。
 */
function fixUnescapedNewlines(s) {
  var out = ''
  var inStr = false
  var escaped = false
  for (var i = 0; i < s.length; i++) {
    var ch = s[i]
    if (inStr) {
      if (escaped) { out += ch; escaped = false; continue }
      if (ch === '\\') { out += ch; escaped = true; continue }
      if (ch === '"') { out += ch; inStr = false; continue }
      if (ch === '\n') { out += '\\n'; continue }
      if (ch === '\r') { out += '\\r'; continue }
      if (ch === '\t') { out += '\\t'; continue }
      out += ch
    } else {
      if (ch === '"') { inStr = true; out += ch; continue }
      out += ch
    }
  }
  return out
}

/**
* ★ 抢救性提取：JSON 整体解析失败时，尝试用正则提取 title / content / goldenLine。
*  AI 偶发输出"标题有但 JSON 小瑕疵"（如 sentences 数组引号错误），
*  此时正文仍可用——拼一个最小可用对象，避免整篇生成作废。
*/
function trySalvageArticle(text) {
  try {
    var s = (text || '').trim()
    // ★ 抢救时尽量多提取字段：AI 完整 JSON 里偶发小瑕疵（如某个句子引号问题），
    //   但 title/content/sentences/usedWordsInArticle 都可能完好——逐个提取，最大化保留
    var t = s.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/)
    var c = s.match(/"content"\s*:\s*("(?:[^"\\]|\\.)*"|\[[\s\S]*?\])/)
    if (!c) return null
    var title = t ? t[1].replace(/\\"/g, '"').replace(/\\n/g, ' ').trim() : 'AI 语境短文'

    // content 可能是字符串或数组
    var rawContent = null
    try {
      rawContent = JSON.parse(c[1])
    } catch (e) {}
    var contentArr = []
    if (Array.isArray(rawContent)) {
      contentArr = rawContent
    } else if (typeof rawContent === 'string') {
      contentArr = rawContent.split('\n').filter(function (x) { return x.trim() })
    }
    if (contentArr.length === 0) return null

    // ★ 提取 sentences（若完好）
    var sentences = []
    try {
      var sm = s.match(/"sentences"\s*:\s*\[[\s\S]*?\]/)
      if (sm) {
        var parsedS = JSON.parse(sm[0].replace(/^"sentences"\s*:\s*/, ''))
        if (Array.isArray(parsedS)) {
          sentences = parsedS.filter(function (x) { return x && x.en })
        }
      }
    } catch (e2) {}

    // ★ 提取 usedWordsInArticle / coreWords（若完好）
    var usedWords = []
    try {
      var um = s.match(/"usedWordsInArticle"\s*:\s*\[[\s\S]*?\]/)
      if (um) {
        var parsedU = JSON.parse(um[0].replace(/^"usedWordsInArticle"\s*:\s*/, ''))
        if (Array.isArray(parsedU)) usedWords = parsedU
      }
    } catch (e3) {}

    var coreWords = []
    try {
      var cm = s.match(/"coreWords"\s*:\s*\[[\s\S]*?\]/)
      if (cm) {
        var parsedC = JSON.parse(cm[0].replace(/^"coreWords"\s*:\s*/, ''))
        if (Array.isArray(parsedC)) coreWords = parsedC
      }
    } catch (e4) {}

    return {
      title: title,
      content: contentArr,
      sentences: sentences,
      usedWordsInArticle: usedWords,
      coreWords: coreWords,
      grammarHighlights: [],
      tenseHighlights: [],
      sentencePatterns: [],
      goldenLine: '',
      goldenLineZh: '',
      _salvaged: true
    }
  } catch (e) {
    return null
  }
}

/**
 * ★ 查缓存：bankId + genre → 最近1小时内的文章
 * ★★ 修复：排除当前用户（excludeOpenid），避免同一用户的不同学习流复用自己的文章
 *   不同用户之间仍可共享缓存（减少 AI 并发压力）
 *
 *   ★ 实现方式：查询最近10条，在代码中遍历排除当前用户的文章
 *   （不用 db.command.neq，因为旧记录没有 ownerOpenid 字段，neq 会误匹配）
 */
async function getCache(bankId, genre, excludeOpenid, genMode, targetWords) {
  try {
    var cutoff = Date.now() - CACHE_TTL
    var res = await db.collection(CACHE_COLLECTION)
      .where({ bankId: bankId, genre: genre, genMode: genMode || 'coverage', createdAt: db.command.gte(cutoff) })
      .orderBy('createdAt', 'desc')
      .limit(10)  // ★ 多取几条，代码中过滤后取第一条
      .get()

    // ★ 修复（审计 AI短文域一般7）：目标词覆盖率校验——缓存文章必须覆盖当前用户
    //   请求目标词（unusedWords）的足够比例，否则"用别人的单词生成的文章"练了个寂寞，
    //   还会污染当前用户轮换池（markWordsAsUsed 把陌生词塞进轮换）
    var targetSet = {}
    if (targetWords && targetWords.length > 0) {
      for (var ti = 0; ti < targetWords.length; ti++) {
        var tw = String(targetWords[ti] || '').toLowerCase().trim()
        if (tw) targetSet[tw] = true
      }
    }
    function _coverage(item) {
      if (!targetWords || targetWords.length === 0) return 1  // 无目标词要求 → 直接可用
      var used = (item && item.article && item.article.usedWords) || []
      if (!used.length) return 0
      var hit = 0
      for (var ui = 0; ui < used.length; ui++) {
        if (targetSet[String(used[ui] || '').toLowerCase().trim()]) hit++
      }
      return hit / targetWords.length
    }

    if (res.data && res.data.length > 0) {
      // ★ 在代码中遍历，排除当前用户的文章，并校验目标词覆盖率
      for (var i = 0; i < res.data.length; i++) {
        var item = res.data[i]
        // 兼容新旧字段：ownerOpenid（新）或 _openid（系统自动注入）
        var ownerOpenid = item.ownerOpenid || item._openid || ''
        if (ownerOpenid === excludeOpenid) continue
        var cov = _coverage(item)
        if (cov >= 0.5) {  // ★ 覆盖率 ≥50% 才复用（专八大词库词多，宽松阈值）
          console.log('[aiContextArticle] 📦 缓存命中 | bankId:', bankId, '| genre:', genre, '| owner:', ownerOpenid ? ownerOpenid.slice(0, 8) : 'unknown', '| 覆盖率:', Math.round(cov * 100) + '%')
          return item.article
        }
        console.log('[aiContextArticle] 缓存覆盖率不足，忽略 | 覆盖率:', Math.round(cov * 100) + '%', '| 目标词:', targetWords.length)
      }
      // 所有缓存都是当前用户的或覆盖率不足 → 不复用，调 AI 重新生成
      console.log('[aiContextArticle] 缓存存在但不可复用 | bankId:', bankId, '| genre:', genre, '| 缓存数:', res.data.length)
    }
  } catch (e) {
    console.warn('[aiContextArticle] getCache 异常:', e.message || e)
  }
  return null
}

/** ★ 存缓存（带 sessionId 和 ownerOpenid，供按需清理和排除） */
async function setCache(bankId, genre, article, sessionId, openid, genMode) {
  try {
    await db.collection(CACHE_COLLECTION).add({
      data: {
        bankId: bankId,
        genre: genre,
        genMode: genMode || 'coverage',
        article: article,
        sessionId: sessionId || '',
        ownerOpenid: openid || '',  // ★ 自定义字段，用于查询时排除当前用户
        createdAt: Date.now()
      }
    })
    console.log('[aiContextArticle] 📦 缓存已存储 | bankId:', bankId, '| genre:', genre, '| sessionId:', sessionId || '(无)', '| owner:', openid ? openid.slice(0, 8) : 'unknown')
  } catch (e) {
    // 集合不存在时自动创建后重试
    if (e.errCode === -502005) {
      try { await db.createCollection(CACHE_COLLECTION) } catch (e2) {}
      try {
        await db.collection(CACHE_COLLECTION).add({
          data: {
            bankId: bankId,
            genre: genre,
            genMode: genMode || 'coverage',
            article: article,
            sessionId: sessionId || '',
            ownerOpenid: openid || '',
            createdAt: Date.now()
          }
        })
      } catch (e3) {}
    }
  }
}

/** ★ 清理过期缓存（概率触发，避免每次都清理） */
async function cleanExpiredCache() {
  if (Math.random() > 0.1) return // 10% 概率执行
  try {
    var cutoff = Date.now() - CACHE_TTL
    await db.collection(CACHE_COLLECTION)
      .where({ createdAt: db.command.lt(cutoff) })
      .remove()
  } catch (e) {}
}

exports.main = async (event) => {
  var { bankId, genre, unusedWords, usedWords, sessionId, useGateway, mode, grammar, priorityWords, bankName } = event
  var role = event.role || ''  // ★ 漫威风格的角色 key（auto 或具体英雄）

  // ★ 服务端鉴权（P0-3）：语境练习场为付费功能（会员/词库解锁）
  //   ★ 云成本审计：轮询分支（action==='poll'）不需要再鉴权一次 —— 生成本身已经鉴权过，
  //     而每篇长文最多轮询 100 次，之前等于白打 100 次会员库读。
  if (event.action !== 'poll') {
    try {
      var auth = require('./authService')
      var g = await auth.requireMember(bankId)
      if (!g.ok) {
        return { ok: false, error: g.error || '需开通会员', code: g.code || 'PAYWALL' }
      }
    } catch (authErr) {
      console.warn('[aiContextArticle] 鉴权模块异常（放行）:', authErr.message || authErr)
    }
  }

  // ★ 轮询分支：云托管 worker 生成完成后，前端轮询本函数取结果
  if (event.action === 'poll') {
    if (!WORKER_URL) return { ok: false, error: 'WORKER_URL 未配置' }
    var pollTaskId = event.taskId || ''
    if (!pollTaskId) return { ok: false, error: '缺少 taskId' }
    try {
      var pollRes = await got.get(WORKER_URL.replace(/\/+$/, '') + '/task?taskId=' + encodeURIComponent(pollTaskId), { timeout: { request: 10000 }, responseType: 'json' })
      var pollBody = pollRes.body || {}
      if (pollBody.status === 'done') {
        return await articleFromRaw((pollBody.data && pollBody.data.raw) || '', {
          bankId: event.bankId, genre: event.genre, sessionId: event.sessionId,
          openid: (cloud.getWXContext() && cloud.getWXContext().OPENID) || '',
          genMode: (event.mode === 'beauty') ? 'beauty' : 'coverage',
          effectiveWords: (pollBody.meta && pollBody.meta.effectiveWords) || []
        })
      }
      if (pollBody.status === 'failed') return { ok: false, error: pollBody.error || '生成失败，请重试' }
      return { ok: true, pending: true, taskId: pollTaskId }
    } catch (pollErr) {
      return { ok: false, error: '查询生成状态失败：' + ((pollErr && pollErr.message) || pollErr) }
    }
  }

  // ★ 纯网关模式：aiProvider.callAI 已直接走资源点，无需 enableGateway 开关

  // ★ 生成模式：coverage（单词覆盖优先，默认）/ beauty（故事优美优先）
  var genMode = (mode === 'beauty') ? 'beauty' : 'coverage'

  // ★ 专项训练：指定句型/时态（v2.3 支持多选，逗号分隔，如 "modal_perfect,absolute,mixed_conditional"）
  var specialGrammar = grammar || ''
  var grammarKeys = specialGrammar
    ? String(specialGrammar).split(',').map(function (k) { return k.trim() }).filter(Boolean)
    : []
  var GRAMMAR_LABEL_MAP = {
    'relative': '定语从句', 'adverbial': '状语从句', 'passive': '被动语态',
    'subjunctive': '虚拟语气', 'inversion': '倒装句', 'emphatic': '强调句',
    'nonfinite': '非谓语动词', 'noun_clause': '名词性从句', 'parallel': '并列结构',
    'rhetorical': '修辞问句',
    'present_simple': '一般现在时', 'past_simple': '一般过去时',
    'present_perfect': '现在完成时', 'past_perfect': '过去完成时',
    'present_continuous': '现在进行时', 'past_continuous': '过去进行时',
    'present_perfect_continuous': '现在完成进行时', 'future_simple': '一般将来时',
    'passive_voice': '被动语态为主', 'active_voice': '主动语态为主',
    // ★ 高级篇（四六级/考研/雅思高频高阶语法）
    'modal_perfect': '情态动词+完成式', 'absolute': '独立主格结构',
    'mixed_conditional': '混合条件句', 'prep_relative': '介词+关系代词',
    'as_relative': 'as引导定语从句', 'appositive': '同位语从句',
    'ellipsis': '省略句', 'parenthesis': '插入语',
    'not_until': 'not until结构', 'perfect_participle': '分词完成式'
  }
  // 时态类（全文统一时态）vs 句式类（大量使用该句型）
  var TENSE_KEYS = ['present_simple', 'past_simple', 'present_perfect', 'past_perfect',
    'present_continuous', 'past_continuous', 'present_perfect_continuous', 'future_simple',
    'active_voice', 'passive_voice']
  // ★ 高级篇：语法点较复杂，需要"刻意突出 + 上下文解释"而非单纯堆砌
  var ADVANCED_KEYS = ['modal_perfect', 'absolute', 'mixed_conditional', 'prep_relative',
    'as_relative', 'appositive', 'ellipsis', 'parenthesis', 'not_until', 'perfect_participle']
  var specialGrammarLabels = grammarKeys.map(function (k) { return GRAMMAR_LABEL_MAP[k] || k })
  var specialGrammarLabel = specialGrammarLabels.join('、')
  // 时态模式：仅当单选且为时态时成立（多选时态无意义）
  var isTenseMode = grammarKeys.length === 1 && TENSE_KEYS.indexOf(grammarKeys[0]) >= 0
  var isAdvancedMode = grammarKeys.length > 0 && grammarKeys.every(function (k) { return ADVANCED_KEYS.indexOf(k) >= 0 })

  var rawWords = unusedWords || event.wordList || []

  // ★★ 语境未掌握词池：优先候选词（前端传 priorityWords）
  //   池内词是用户尚未在语境中掌握的单词，生成时优先编入文章，实现"反复曝光→掌握毕业"。
  var priorityList = (Array.isArray(priorityWords) ? priorityWords : [])
    .map(function (w) { return (w || '').toLowerCase().replace(/[^a-z'-]/g, '') })
    .filter(Boolean)
  var prioritySet = {}
  var priorityDedup = []
  priorityList.forEach(function (w) {
    if (!prioritySet[w]) { prioritySet[w] = true; priorityDedup.push(w) }
  })

  if ((!rawWords || !Array.isArray(rawWords) || rawWords.length === 0) && priorityDedup.length === 0) {
    return { ok: false, error: '缺少未使用单词列表' }
  }

  // ★ 候选集：优先词排前（保证入选，截断时也不丢），再补未使用词（去重）
  var seen = {}
  priorityDedup.forEach(function (w) { seen[w] = true })
  var baseWords = (rawWords || []).filter(function (w) {
    var lw = (w || '').toLowerCase().replace(/[^a-z'-]/g, '')
    if (seen[lw]) return false
    seen[lw] = true
    return true
  })
  var effectiveWords = priorityDedup.concat(baseWords)

  // ★★ 单词数量上限（修复：coverage 模式单词太多 → 生成超时/网络异常）
  //   一篇 500-1000 词文章覆盖 80%+ 单词是有物理上限的——单词越多 AI 生成越慢，
  //   几十上百个词会让 AI 在超时时间内根本写不完。
  //   → coverage 模式最多 50 个（每 20-30 词出现 1 个目标词，合理且可完成）；
  //     超出部分保留在 unusedWords 里，下次轮转继续（前端 wordRotation 本来就支持分批）
  // ★★ 单词数量上限（★ 学习流以背单词为目的：覆盖率优先，尽量多覆盖）
  //   ⚠️ 微信云开发默认云函数超时上限 = 60 秒（平台硬限制）；AI 网关不稳定（35-70 秒波动），
  //   实测 80 词候选在慢时段会超 50s → 50 词候选 + 缩短文章后实测稳定 25-35 秒。
  //   → AI 自主挑选自然融入（可能 20-40 个），生成快且覆盖高。
  var MAX_COVERAGE_WORDS = 50
  if (genMode === 'coverage' && effectiveWords.length > MAX_COVERAGE_WORDS) {
    effectiveWords = effectiveWords.slice(0, MAX_COVERAGE_WORDS)
    console.log('[aiContextArticle] ★ coverage 候选过多', effectiveWords.length, '→ 截取前', MAX_COVERAGE_WORDS, '个（优先词已前置保留）')
  } else if (genMode === 'beauty' && effectiveWords.length > 40) {
    // ★ beauty 模式（故事优美优先）：候选少些，保证文笔
    effectiveWords = effectiveWords.slice(0, 40)
    console.log('[aiContextArticle] ★ beauty 候选过多', effectiveWords.length, '→ 截取前 40 个')
  }

  // ★ 获取当前用户 openid（用于缓存排除）
  var wxCtx = cloud.getWXContext()
  var openid = (wxCtx && wxCtx.OPENID) || ''

  // ★ 1. 查缓存（排除当前用户，避免同一用户复用自己的文章；按生成模式区分；校验目标词覆盖率）
  var cached = await getCache(bankId, genre, openid, genMode, effectiveWords)
  if (cached) {
    // 异步清理过期缓存
    cleanExpiredCache()
    return { ok: true, data: cached, cached: true }
  }

  // 2. 缓存未命中 → 调 AI 生成
  var unusedStr = effectiveWords.slice(0, 500).join(', ')
  // ★ 优先词即使已用过也要复用 → 从"已使用(避开)"列表里剔除，避免 AI 误避
  var usedList = (usedWords || []).filter(function (w) { return !prioritySet[(w || '').toLowerCase()] })
  var usedStr = usedList.slice(0, 200).join(', ')

  var genreMap = {
    story: '故事（有情节、人物、冲突和结局）',
    news: '新闻报道（客观简洁，有导语和正文）',
    science: '科普文章（解释原理，逻辑清晰）',
    essay: '散文（抒情优美，有画面感）',
    argument: '议论文（有论点、论据、论证过程）',
    daily: '日常叙事（生活化场景，对话自然）',
    // ★ 前端 13 种文体风格：每种映射到真实体裁描述，杜绝"样子货"
    scifi: '科幻设定故事（未来世界、星际冒险、科技想象，充满惊奇感）',
    mystery: '悬疑推理故事（充满悬念与反转，侦探破案或谜题解开）',
    travel: '旅行见闻（异国他乡的奇遇与发现，场景描写生动，有游记感）',
    comedy: '生活喜剧（日常生活中的幽默故事，语言轻松诙谐，有笑点）',
    campus: '校园故事（校园里的青春与成长，人物对话自然，有校园气息）',
    workplace: '职场故事（职场中的挑战与收获，办公室场景真实，有职场张力）',
    history: '历史奇遇（穿越时空或历史背景下的传奇经历，有历史厚重感）',
    fairy: '童话新编（奇幻纯真的童话世界，想象力丰富，结局温暖）',
    friendship: '友情故事（真挚动人的友情故事，情感细腻，有共鸣）',
    family: '家庭温情（温暖感人的家庭故事，亲情主题，细节动人）',
    academic: '学术议论（严谨的学术论述与思辨，逻辑严密，有学术论文感）',
    lyrical: '抒情散文（细腻深情的散文诗篇，语言优美，意象丰富）',
    business: '商业报道（商业分析与财经报道，数据客观，有财经新闻感）',
    kaoyan: '考研英语真题风格的学术文章（句式贴近考研阅读真题，多用长难句、学术词汇，风格严谨正式）',
    ielts: '雅思考试风格的学术文章（贴近雅思阅读和写作 Task 2 的学术语篇，逻辑严密，衔接词丰富，正式书面语）',
    // ★ 语境练习场·按词库真题风（四级/六级/高考）
    cet4exam: '大学英语四级（CET-4）真题风格的阅读文章（贴近四级阅读真题：篇章主题典型、句式规范、难度适合四级水平，逻辑清晰）',
    cet6exam: '大学英语六级（CET-6）真题风格的阅读文章（贴近六级阅读真题：长难句更多、词汇更高级、论证更复杂）',
    gaokaoexam: '高考英语真题风格的阅读文章（贴近高考英语阅读理解：篇章地道、题目导向明显、难度适中，兼顾记叙文和说明文）',
  }
// ====== ★ 漫威英雄角色（marvel 风格专属）======
// ★ IP 红线：角色名属迪士尼/漫威版权，仅生成原创剧情，严禁复述电影台词/漫画原文。
var MARVEL_ROLE_GUIDES = {
  'ironman': '主角是钢铁侠 Tony Stark：天才发明家、战甲飞行与掌心炮。第二人称"You are Tony Stark"，展现科技天才与责任担当。★原创剧情，禁复述电影台词。',
  'spider': '主角是蜘蛛侠 Peter Parker：攀爬、射蛛丝、感知危险，信奉"能力越大责任越大"。第二人称，青年气息与牺牲精神。★原创剧情，禁复述电影台词。',
  'captain': '主角是美国队长 Steve Rogers：超级战士、领袖、振金盾牌、正义与自由。第二人称，领袖气质与守护。★原创剧情，禁复述电影台词。',
  'thor': '主角是雷神 Thor：雷神之锤、召唤雷霆、神话勇士、守护王国。第二人称，史诗基调与成长。★原创剧情，禁复述电影台词。',
  'strange': '主角是奇异博士 Doctor Strange：魔法、维度、时间循环、传送门。第二人称，奇幻秘术与智慧牺牲。★原创剧情，禁复述电影台词。',
  'panther': '主角是黑豹 T\'Challa：瓦坎达国王、振金战衣、部落守护者。第二人称，王者与丛林。★原创剧情，禁复述电影台词。',
  'guardians': '主角是银河护卫队：星际小队、宇宙冒险、吵闹却讲义气。第二人称，星际冒险与团队羁绊。★原创剧情，禁复述电影台词。'
}

var MARVEL_ROLE_KEYWORDS = {
  'ironman': ['technology','innovation','machine','iron','suit','armor','engineer','robot','weapon','genius','invent','design','circuit','system','laboratory','create','device','chip'],
  'spider': ['climb','swing','leap','web','jump','agile','youth','young','responsibility','balance','sense','rescue','quick','rooftop','street'],
  'captain': ['strength','power','protect','shield','leader','justice','freedom','brave','soldier','command','loyal','duty','honor','defend','stand'],
  'thor': ['thunder','hammer','lightning','warrior','realm','glory','battle','mighty','storm','honor','god','legend','strike','powerful'],
  'strange': ['mystic','dimension','magic','spell','time','portal','ancient','ritual','sorcery','reality','mystery','universe','clock','symbol'],
  'panther': ['king','tribe','jungle','claw','stealth','kingdom','wisdom','tradition','warrior','forest','royal','nation','ancestor','masked'],
  'guardians': ['galaxy','cosmic','universe','space','star','planet','adventure','crew','alien','voyage','orbit','nebula','frontier','team']
}

/** ★ 漫威角色服务端匹配（与前端 matchMarvelRole 同逻辑）*/
function matchMarvelRoleServer(words) {
  if (!words || !words.length) return ''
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
  return (best && bestScore >= 1) ? best : ''
}


    genreMap.marvel = '漫威英雄冒险故事（以漫威英雄为主角的原创冒险；★版权红线：严禁复述电影台词/漫画原文，剧情必须原创，角色性格与原著一致）'
  var genreText = genreMap[genre] || genreMap.story
  // ★ 漫威风格：把所选角色的设定 guide 拼进 genreText
  if (genre === 'marvel') {
    var mRoleKey = ''
    if (role && role !== 'auto' && MARVEL_ROLE_GUIDES[role]) mRoleKey = role
    if (!mRoleKey) mRoleKey = matchMarvelRoleServer(unusedWords || [])
    if (mRoleKey && MARVEL_ROLE_GUIDES[mRoleKey]) {
      genreText = genreText + ' 【角色设定】' + MARVEL_ROLE_GUIDES[mRoleKey]
      console.log('[aiContextArticle] 漫威角色:', mRoleKey)
    }
  }
var systemPrompt = '你是一位资深的英语学习内容编辑，为「精读 → 填词 → 造句 → 口语对话」的学习流生产语料。你写的是经得起逐句分析的英文：句子地道、有信息量、结构清晰，方便拆句、挖空出题与模仿造句，而不只是好看的散文。' +
  '★ 你服务的是通过阅读巩固词汇的中国学生：他们需要"能读懂的文学性"——句子可以长、可以有从句嵌套与倒装，但用词必须克制在常用范围内，超纲词一律括号标中文释义；难度来自句式结构与表达，绝不来自生僻词堆砌。' +
  '★ 你擅长分析单词常用度：高频词构建骨架，目标词在关键位置自然出现，绝不生硬堆砌。' +
  '★ 你需要高效产出（用户在等待结果）：直接动笔、一次成型，不反复推敲。你的速度底线是不牺牲指定的语法/时态训练要求与【语言难度基准】。'

  // ★ 语言难度基准：按词库名称锚定语法/句式水平（与 aiGenerateArticle 同一套映射）
  var LEVEL_STYLES = [
    { keys: ['考研', '专八'], label: '考研/专八',
      techniques: '虚拟语气、倒装句、强调句（It is... that...）、分词短语作状语、独立主格、同位语从句、插入语',
      tenseNote: '时态必须丰富：至少用到过去完成时、过去进行时、虚拟条件句中的两种，禁止全文单一一般过去时/一般现在时' },
    { keys: ['雅思', '托福', 'GRE'], label: '雅思/托福',
      techniques: '让步状语从句（Although/Even though）、定语从句链、分词短语、插入语、平行结构',
      tenseNote: '叙事中至少交替使用一般过去时与过去完成时/过去进行时' },
    { keys: ['六级'], label: '大学英语六级',
      techniques: '定语从句、名词性从句、非谓语动词、with 复合结构、被动语态、现在完成时',
      tenseNote: '至少使用现在完成时或过去完成时一次' },
    { keys: ['四级', '高考'], label: '高考/四级',
      techniques: '定语从句、宾语从句、状语从句、非谓语动词、with 复合结构',
      tenseNote: '至少使用一种完成时或进行时' },
    { keys: ['中考'], label: '中考',
      techniques: '宾语从句、状语从句、并列句',
      tenseNote: '时态准确、句式通顺即可' }
  ]
  var levelLabel = '通用中高级（大学四六级之间）'
  var levelTechniques = '定语从句、状语从句、非谓语动词、插入语、现在完成时'
  var levelTenseNote = '至少使用一种完成时或进行时，避免全文单一时态'
  for (var lv = 0; lv < LEVEL_STYLES.length; lv++) {
    var lvHit = false
    for (var lvk = 0; lvk < LEVEL_STYLES[lv].keys.length; lvk++) {
      if ((bankName || '').indexOf(LEVEL_STYLES[lv].keys[lvk]) >= 0) {
        levelLabel = LEVEL_STYLES[lv].label
        levelTechniques = LEVEL_STYLES[lv].techniques
        levelTenseNote = LEVEL_STYLES[lv].tenseNote
        lvHit = true
        break
      }
    }
    if (lvHit) break
  }

  var userPrompt = [
    '基于以下"未使用"单词列表，创作一篇高质量的英语' + genreText + '。',
    '',
    '【核心原则】',
    (genMode === 'beauty'
      ? '1. 故事完整性和文笔优美是第一优先级。从单词列表中自主挑选 8-15 个最能自然融入故事的单词使用，绝不为了塞词破坏剧情'
      : '1. 单词覆盖是目标（语境背词场景）：在自己最大能力限度内，尽量多地把词库单词自然融入文章，能用多少就用多少，不必求全；【★ 绝不为了凑覆盖率牺牲流畅度或拖慢生成】——每个词都必须自然融入句子，塞不进去的果断放弃，宁可少用也要保证文章通顺、生成快速'),
    '2. 只能从以下"未使用"单词列表中选择词库单词融入文章',
    '3. 你需要自己分析单词常用度：高频词多用，低频词少用或不用',
    (genMode === 'beauty'
      ? '4. 巧妙融入，绝不生硬堆砌，流畅度和自然度第一；未使用的单词不必全部列出'
      : '4. 融入时自然优先，能融入多少就融入多少——生硬堆砌是绝对禁止的，宁缺毋滥；目标是在快速完成的前提下最大化覆盖'),
    '',
    '【★★ 不可突破的底线：把一件事讲清楚（高于单词覆盖与文采）】',
    '- 动笔前先定好一句话故事（谁 + 在哪儿 + 想要什么 + 遇到什么麻烦 + 最后怎么样），全篇只讲这一件事。',
    '- 判据：读完能用一句中文说出"发生了什么"；每一段都在推进这件事——不是为了塞词、不是为了抒情而存在的段落。',
    '- 因果：每个转折和结局都要有前文交代过的原因，禁止凭空冒出人物、情绪、巧合或新的冲突；时间顺序顺着走，读者不需要回头猜。',
    '- 禁止强行升华：不写格言、不写道理、不写总结陈词；结尾可以留余味，但余味必须来自"刚才那件事本身"，不是放之四海皆准的大道理。',
    '- 标题必须能看出具体发生了什么（禁止 Reflections / A Meaningful Day 这类空泛标题）。',
    '5. 英文正文目标 300-500 词，结构完整、可独立阅读。★正文必须完整写进 content（与 sentences 逐句英文一致，两处都不得缩写或省略）——不要因为还要输出逐句数据就把正文写短，正文篇幅是第一要求',
    '6. 为后续完形填空和造句提供素材，选择核心单词作为出题重点',
    '',
    '【词汇与文笔（与单词覆盖同等重要，同样不可牺牲）】',
    '   - 候选词少（如 10-15 个）时，正文同样要写够 300 词+：让目标词在情节推进中【自然重复出现】以覆盖足够篇幅，同时用常用词充实内容，不得因目标词少就整体缩水',
    '   - 目标单词自然融入：一个句子里最多出现 1 个目标生词，禁止连续堆词；塞不进去的词果断放弃，留待下次轮转',
    '   - 稍难的非目标单词首次出现时括号标中文释义：elaborate (精心制作的)——精读时一眼能懂，不打断阅读',
    '   - 写作提示（可借鉴，不必全部照做）：用动作和细节呈现情绪，比直说感受更有画面感；若有对话可带一点言外之意；结尾收在一个画面或余味上，不要总结说教',
    (specialGrammar
      ? (isTenseMode
        ? '★ 专项训练指令（最重要）：本文是【' + specialGrammarLabel + '】的专项训练材料。全文必须统一使用该时态（贯穿始终，包括叙述、描写、对话），让读者在语境中反复接触该时态的动词形式和用法；tenseHighlights 里要重点标注这些时态；核心单词优先选择用在该时态句子中的单词'
        : (grammarKeys.length > 1
          ? '★ 专项训练指令（最重要）：本文是【' + specialGrammarLabel + '】的多语法点专项训练材料（考试高频语法）。请在这些语法点之间【自然穿插使用】，每个语法点至少出现 3 次且清晰可辨；grammarHighlights 里【逐一标注】每个语法点出现的句子（grammar 字段填对应的语法名称），并解释其构成和含义；核心单词优先选择用在这些语法点句子中的单词'
          : (isAdvancedMode
            ? '★ 专项训练指令（最重要）：本文是【' + specialGrammarLabel + '】的专项训练材料（考试高频高阶语法）。全文使用该语法点 5 次以上，且每次出现都要自然融入故事、便于读者在语境中体会结构；grammarHighlights 里重点标注并解释该语法点的构成和含义；核心单词优先选择用在该语法点句子中的单词'
            : '★ 专项训练指令（最重要）：本文是【' + specialGrammarLabel + '】的专项训练材料。文章必须大量使用该句型/语法（每段至少 2-3 处，全文 8 处以上），让读者在语境中反复接触；grammarHighlights 里要重点标注这些句型；核心单词优先选择用在该句型中的单词')))
      : ''),
    '',
    '【语言难度基准：' + levelLabel + '】（★ 语法与句式按该考试阅读文章的水准执行，不因追求速度退化为简单句）',
    '   - 自然融入以下结构各 1-2 处：' + levelTechniques,
    (isTenseMode ? '' : '   - ' + levelTenseNote),
    '',
    '【核心单词选择规则（重要）】',
    '从文章中使用的词库单词中选择 15-20 个作为核心单词，选择时综合考虑以下维度：',
    '1. 常用度：高频词优先（日常英语最高频使用的词），中频词适量，低频词少选',
    '2. 语境适配度：优先选择与文章主题高度相关、在文中作用重要的单词',
    '3. 词性多样性：名词、动词、形容词、副词各占一定比例，避免全是一种词性',
    '4. 教学价值：优先选择值得学习者重点掌握的单词（用法丰富、搭配多、易混淆）',
    '每个核心单词的 reason 字段要写详细的语法解释：说明该词在句中的语法作用、时态意义或语境重要性。例如："过去式went，因为段落描述过去发生的事，go是不规则动词"或"名词analysis，因为前面有冠词an，需要名词而非动词analyze"或"副词quickly修饰动词ran，表示动作方式"',
    '每个核心单词的 pos 字段标注词性（noun/verb/adjective/adverb/preposition/conjunction等）',
    '',
    (priorityDedup.length > 0
      ? '【★★ 优先使用单词（用户语境未掌握，必须重点覆盖）】\n' + priorityDedup.join(', ') + '\n这些单词是用户尚未在语境中掌握的单词，请务必尽量全部、自然融入文章——即使它们出现在"已使用"列表也照用不误。其余普通单词从下面的列表补足。'
      : ''),
    '【未使用单词列表（只能从中选）】',
    unusedStr,
    ''
  ]

  if (usedStr) {
    userPrompt.push('【已使用单词（请避开，不要再用）】')
    userPrompt.push(usedStr)
    userPrompt.push('')
  }

  // ★ 速度要求（★ 仅在 60s 云函数同步兜底路径注入，见下方 fallbackMessages；
  //   云托管 worker 无 60s 限制，不带"尽快/宁可朴实"以免模型缩短正文）

  userPrompt.push('【输出要求】严格返回 JSON（不要 markdown 包裹）：')
  userPrompt.push('{')
  userPrompt.push('  "title": "文章标题（英文）",')
  userPrompt.push('  "content": "文章正文纯文本，按段落用换行分隔",')
  userPrompt.push('  "sentences": [{"en": "英文句子", "zh": "流畅的中文翻译", "analysis": "整句精讲（中文，详见下方「句子精讲」要求；无话可讲的简单句填空字符串""）"}],')
  userPrompt.push('  "coreWords": [')
  userPrompt.push('    {"word": "单词", "frequency": "high/medium/low", "reason": "语法解释：该词在句中的语法作用/时态意义/语境重要性（如：过去式，因为描述过去的事；名词，因为前面有冠词an）", "pos": "noun/verb/adjective/adverb等"}')
  userPrompt.push('  ],')
  userPrompt.push('  "usedWordsInArticle": ["文章中实际使用的词库单词（小写）"],')
  userPrompt.push('  "grammarHighlights": [{"sentence": "英文句子", "grammar": "语法名称", "phrase": "句中该语法的具体搭配短语（必须原样摘抄自句子，如 must have studied / With the exam approaching），用于前端词组级高亮", "explanation": "用法说明", "example": "一个例句"}],')
  userPrompt.push('  "tenseHighlights": [{"sentence": "英文句子", "tense": "时态名称", "explanation": "使用场景", "example": "一个例句"}],')
  userPrompt.push('  "sentencePatterns": [{"sentence": "英文句子", "pattern": "句型名称", "structure": "结构公式", "analysis": "本句分析", "example": "一个例句"}],')
  userPrompt.push('  "goldenLine": "文末一句最有画面感的具体句子（写人/动作/物件/场景，不是格言、不是情绪总结，可分享可收藏）",')
  userPrompt.push('  "goldenLineZh": "金句的中文翻译（戳中情绪）"')
  userPrompt.push('}')
  userPrompt.push('')
  userPrompt.push('- sentences：按句号拆分，每句提供中文翻译')
  userPrompt.push('- sentences 的 analysis = 整句精讲（中文，60-120字）。它是"一句话的精讲"，作用是带读者把这句话真正读懂，内容必须与语法/时态/句型卡片【不重复】：')
  userPrompt.push('   · 语法、时态、句型已在 grammarHighlights / tenseHighlights / sentencePatterns 中单独成卡，句子精讲里【禁止】再复述那些卡片已讲的内容（如禁止写成"本句使用了同位语从句/一般过去时/强调句结构"这类标签式陈述）')
  userPrompt.push('   · 精讲应从"读懂这句英文本身"出发：点出主干是谁做了什么 → 再讲修饰成分/从句在句中的功能与作用对象 → 长难句如何断句、先读哪部分 → 关键的词义辨析/固定搭配/翻译注意点，让读者看完能独立理解并复述这句话')
  userPrompt.push('   · 只为确实值得精讲的句子写 analysis（含语法点/固定搭配/长难句/精彩表达）；普通过渡句填空字符串""（不硬凑、不逐句都写，控制总长度避免拖慢生成）')
  userPrompt.push('- coreWords：15-20 个核心词库单词，标注常用度(frequency)、语法解释(reason：说明该词在句中的语法作用/时态/语境)、词性(pos)，综合常用度+语境适配+词性多样性选择')
  userPrompt.push('- usedWordsInArticle：文章中实际使用的所有词库单词（小写）')
  userPrompt.push('- goldenLine：文末一句最有画面感的具体句子（写人/动作/物件/场景）——不是格言、不是感悟总结；读者看了会想截图/收藏/分享')
  userPrompt.push('- goldenLineZh：goldenLine 的中文翻译，同样要戳中情绪')
  userPrompt.push('只返回 JSON。')

  console.log('[aiContextArticle] 请求 | genre:', genre, '| 未使用:', rawWords.length, '| 优先词:', priorityDedup.length, '| 候选:', effectiveWords.length, '| 已使用:', usedList.length)

  // ★ 构造给模型的消息（worker 提交与回退同步共用）
  var wMessages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt.join('\n') }
  ]

  // ★ 优先提交云托管 worker（无 60s 限制）：成功即返回 pending，由前端轮询
  if (WORKER_URL) {
    var taskId = 'task_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10)
    try {
      await got.post(WORKER_URL.replace(/\/+$/, '') + '/gen', {
        json: { taskId: taskId, messages: wMessages, maxTokens: 6000, meta: { effectiveWords: effectiveWords } },
        headers: { 'x-gen-key': WORKER_KEY || '', 'x-api-key': (process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY) || '' },
        timeout: { request: 35000 },   // ★ 35s：给云托管冷启动（缩到 0 后首请求拉起容器）留足时间，避免误判提交失败而回退同步
        responseType: 'json'
      })
      console.log('[aiContextArticle] 📨 已提交云托管 worker | task:', taskId)
      return { ok: true, pending: true, taskId: taskId, cached: false }
    } catch (submitErr) {
      console.warn('[aiContextArticle] ⚠️ 提交 worker 失败，回退云函数内生成:', (submitErr && submitErr.message) || submitErr)
    }
  }

  // ★ 同步兜底专用消息：worker 通道不带速度要求（正文写长），兜底必须在 60s 内完成 → 补一条速度要求
  var fallbackMessages = wMessages.concat([{
    role: 'user',
    content: '【速度要求（★ 重要）】本通道有 60 秒超时限制：请高效完成创作，一次成型、不要反复斟酌修改，在保证基本质量的前提下尽快输出完整 JSON，宁可篇幅略短也必须在时限内完成。'
  }])

  // ★ 不重试（云函数 60s 超时硬限制：外层循环重试会耗尽时间被截断，一次到位；
  //   429 限流时前端会提示重试，比云函数内傻等更合理）
  var maxRetries = 0
  var lastErr = null
  var res = null

  for (var attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      res = await callAI({
        messages: fallbackMessages,
        maxTokens: 1300   // ★ 回退路径：云函数 60s 限制下保持短输出；完整长文由云托管 worker 承担
      })
      break
    } catch (e) {
      lastErr = e
      var msg = (e.message || '').toLowerCase()
      var is429 = msg.indexOf('429') >= 0 || msg.indexOf('rate') >= 0 || msg.indexOf('busy') >= 0 || msg.indexOf('capacity') >= 0
      if (is429 && attempt < maxRetries) {
        var wait = 3000 * Math.pow(2, attempt)
        console.log('[aiContextArticle] 429限流，第' + (attempt + 1) + '次重试，等待' + wait + 'ms')
        await new Promise(function (r) { setTimeout(r, wait) })
      } else {
        break
      }
    }
  }

  if (!res) {
    var errStr = (lastErr && lastErr.message) || '未知错误'
    var is429Final = errStr.indexOf('429') >= 0 || errStr.indexOf('rate') >= 0
    return {
      ok: false,
      error: is429Final ? 'AI服务繁忙，请等待10秒后重试' : '生成失败：' + errStr
    }
  }

  try {
    var content = res
    var result = parseJSON(content)
    if (!result) {
      // ★ 容错：AI 可能返回了标题/内容但 JSON 有瑕疵（常见：sentences 某句引号问题）。
      //   尽力提取 title/content，避免整篇浪费；实在提取不到才报错
      console.warn('[aiContextArticle] ⚠️ JSON 解析失败 | 原文前300字:', (content || '').slice(0, 300).replace(/\n/g, '\\n'))
      var salvage = trySalvageArticle(content)
      if (salvage) {
        console.warn('[aiContextArticle] ⚠️ JSON 解析失败，但成功抢救出标题/内容')
        result = salvage
      } else {
        throw new Error('JSON解析失败: ' + (content || '').slice(0, 200))
      }
    }

    var usedInArticle = result.usedWordsInArticle || []
    var coverage = effectiveWords.length > 0 ? Math.round((usedInArticle.length / effectiveWords.length) * 1000) / 10 : 0
    if (!result.wordCount) {
      // ★ 正文词数以「逐句英文」为准（页面按 sentences 逐句渲染），避免被 content 中的中文注释/摘要拉低
      var wc = 0
      if (Array.isArray(result.sentences)) {
        result.sentences.forEach(function (s) {
          if (s && s.en) wc += s.en.trim().split(/\s+/).filter(Boolean).length
        })
      }
      if (wc > 0) result.wordCount = wc
      else if (result.content) {
        if (typeof result.content === 'string') {
          result.wordCount = result.content.split(/\s+/).length
        } else if (Array.isArray(result.content)) {
          result.wordCount = result.content.join(' ').split(/\s+/).length
        }
      }
    }

    console.log('[aiContextArticle] ✅ 成功 | 标题:', result.title,
      '| 用词:', usedInArticle.length, '| 覆盖率:', coverage + '%',
      '| 核心词:', (result.coreWords || []).length)

    // ★ content 规范化：AI 可能返回字符串（\n 分隔）或数组（段落列表）→ 统一为数组
    var rawContent = result.content
    var contentArr
    if (Array.isArray(rawContent)) {
      contentArr = rawContent
    } else if (typeof rawContent === 'string') {
      contentArr = rawContent.split('\n').filter(function (x) { return x.trim() })
    } else {
      contentArr = []
    }

    var articleData = {
      title: result.title || 'AI 语境短文',
      content: contentArr,
      sentences: Array.isArray(result.sentences) ? result.sentences.filter(function (s) { return s && s.en && s.zh }) : [],
      coreWords: Array.isArray(result.coreWords) ? result.coreWords.filter(function (c) { return c && c.word }) : [],
      usedWordsInArticle: usedInArticle,
      usedWords: usedInArticle,
      coverage: coverage,
      wordCount: result.wordCount || 0,
      grammarHighlights: Array.isArray(result.grammarHighlights) ? result.grammarHighlights : [],
      tenseHighlights: Array.isArray(result.tenseHighlights) ? result.tenseHighlights : [],
      sentencePatterns: Array.isArray(result.sentencePatterns) ? result.sentencePatterns : []
    }

    // ★ 3. 存缓存（带 sessionId 和 openid）
    await setCache(bankId, genre, articleData, sessionId, openid, genMode)
    // 异步清理过期缓存
    cleanExpiredCache()

    return { ok: true, data: articleData, cached: false }
  } catch (err) {
    console.error('[aiContextArticle] ❌ 失败:', err.message || err)
    return { ok: false, error: '生成失败：' + (err.message || '请稍后重试') }
  }
}

/**
 * ★ 解析 AI 原文 → articleData + 写缓存 + 返回
 *   供两条路径共用：① worker 轮询（poll）取回原文后调用 ② 云函数内同步生成（回退）也可改用它
 */
async function articleFromRaw(content, ctx) {
  try {
    var result = parseJSON(content)
    if (!result) {
      // ★ 容错：AI 可能返回了标题/内容但 JSON 有瑕疵（常见：sentences 某句引号问题）
      console.warn('[aiContextArticle] ⚠️ JSON 解析失败 | 原文前300字:', (content || '').slice(0, 300).replace(/\n/g, '\\n'))
      var salvage = trySalvageArticle(content)
      if (salvage) {
        console.warn('[aiContextArticle] ⚠️ JSON 解析失败，但成功抢救出标题/内容')
        result = salvage
      } else {
        throw new Error('JSON解析失败: ' + (content || '').slice(0, 200))
      }
    }

    var effective = ctx.effectiveWords || []
    var usedInArticle = result.usedWordsInArticle || []
    var coverage = effective.length > 0 ? Math.round((usedInArticle.length / effective.length) * 1000) / 10 : 0
    if (!result.wordCount) {
      var wc = 0
      if (Array.isArray(result.sentences)) {
        result.sentences.forEach(function (s) {
          if (s && s.en) wc += s.en.trim().split(/\s+/).filter(Boolean).length
        })
      }
      if (wc > 0) result.wordCount = wc
      else if (result.content) {
        if (typeof result.content === 'string') {
          result.wordCount = result.content.split(/\s+/).length
        } else if (Array.isArray(result.content)) {
          result.wordCount = result.content.join(' ').split(/\s+/).length
        }
      }
    }

    console.log('[aiContextArticle] ✅ 成功 | 标题:', result.title,
      '| 用词:', usedInArticle.length, '| 覆盖率:', coverage + '%',
      '| 核心词:', (result.coreWords || []).length)

    var rawContent = result.content
    var contentArr
    if (Array.isArray(rawContent)) {
      contentArr = rawContent
    } else if (typeof rawContent === 'string') {
      contentArr = rawContent.split('\n').filter(function (x) { return x.trim() })
    } else {
      contentArr = []
    }

    var articleData = {
      title: result.title || 'AI 语境短文',
      content: contentArr,
      sentences: Array.isArray(result.sentences) ? result.sentences.filter(function (s) { return s && s.en && s.zh }) : [],
      coreWords: Array.isArray(result.coreWords) ? result.coreWords.filter(function (c) { return c && c.word }) : [],
      usedWordsInArticle: usedInArticle,
      usedWords: usedInArticle,
      coverage: coverage,
      wordCount: result.wordCount || 0,
      grammarHighlights: Array.isArray(result.grammarHighlights) ? result.grammarHighlights : [],
      tenseHighlights: Array.isArray(result.tenseHighlights) ? result.tenseHighlights : [],
      sentencePatterns: Array.isArray(result.sentencePatterns) ? result.sentencePatterns : []
    }

    await setCache(ctx.bankId, ctx.genre, articleData, ctx.sessionId, ctx.openid, ctx.genMode)
    cleanExpiredCache()

    return { ok: true, data: articleData, cached: false }
  } catch (err) {
    console.error('[aiContextArticle] ❌ 失败:', err.message || err)
    return { ok: false, error: '生成失败：' + (err.message || '请稍后重试') }
  }
}
