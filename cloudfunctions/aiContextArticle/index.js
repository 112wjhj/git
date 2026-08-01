const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const https = require('https')

function callDeepSeek(messages, temperature) {
  return new Promise(function (resolve, reject) {
    var apiKey = process.env.DEEPSEEK_API_KEY || 'sk-1fbdef133afd4008bd355308b1653b3a'
    var reqBody = JSON.stringify({ model: 'deepseek-chat', messages: messages, temperature: temperature || 0.8, stream: false })
    var req = https.request({
      hostname: 'api.deepseek.com',
      path: '/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey }
    }, function (res) {
      var data = ''
      res.on('data', function (chunk) { data += chunk })
      res.on('end', function () {
        try {
          var parsed = JSON.parse(data)
          if (parsed.error) { reject(new Error(parsed.error.message)); return }
          if (!parsed.choices || !parsed.choices[0]) { reject(new Error('AI返回空')); return }
          if (parsed.usage) console.log('Token用量：', parsed.usage.total_tokens)
          resolve(parsed.choices[0].message.content)
        } catch (e) { reject(new Error('JSON解析失败: ' + e.message)) }
      })
    })
    req.on('error', reject)
    req.write(reqBody)
    req.end()
  })
}


const db = cloud.database()


// ★ 缓存配置
var CACHE_COLLECTION = 'context_article_cache'
var CACHE_TTL = 60 * 60 * 1000 // 1 小时

function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  return null
}

/**
 * ★ 查缓存：bankId + genre → 最近1小时内的文章
 * ★★ 修复：排除当前用户（excludeOpenid），避免同一用户的不同学习流复用自己的文章
 *   不同用户之间仍可共享缓存（减少 AI 并发压力）
 *
 *   ★ 实现方式：查询最近10条，在代码中遍历排除当前用户的文章
 *   （不用 db.command.neq，因为旧记录没有 ownerOpenid 字段，neq 会误匹配）
 */
async function getCache(bankId, genre, excludeOpenid) {
  try {
    var cutoff = Date.now() - CACHE_TTL
    var res = await db.collection(CACHE_COLLECTION)
      .where({ bankId: bankId, genre: genre, createdAt: db.command.gte(cutoff) })
      .orderBy('createdAt', 'desc')
      .limit(10)  // ★ 多取几条，代码中过滤后取第一条
      .get()

    if (res.data && res.data.length > 0) {
      // ★ 在代码中遍历，排除当前用户的文章
      for (var i = 0; i < res.data.length; i++) {
        var item = res.data[i]
        // 兼容新旧字段：ownerOpenid（新）或 _openid（系统自动注入）
        var ownerOpenid = item.ownerOpenid || item._openid || ''
        if (ownerOpenid !== excludeOpenid) {
          console.log('[aiContextArticle] 📦 缓存命中（来自其他用户）| bankId:', bankId, '| genre:', genre, '| owner:', ownerOpenid ? ownerOpenid.slice(0, 8) : 'unknown')
          return item.article
        }
      }
      // 所有缓存都是当前用户的 → 不复用，调 AI 重新生成
      console.log('[aiContextArticle] 缓存存在但全为当前用户，不复用 | bankId:', bankId, '| genre:', genre, '| 缓存数:', res.data.length)
    }
  } catch (e) {
    console.warn('[aiContextArticle] getCache 异常:', e.message || e)
  }
  return null
}

/** ★ 存缓存（带 sessionId 和 ownerOpenid，供按需清理和排除） */
async function setCache(bankId, genre, article, sessionId, openid) {
  try {
    await db.collection(CACHE_COLLECTION).add({
      data: {
        bankId: bankId,
        genre: genre,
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
  var { bankId, genre, unusedWords, usedWords, sessionId } = event

  var words = unusedWords || event.wordList || []
  if (!words || !Array.isArray(words) || words.length === 0) {
    return { ok: false, error: '缺少未使用单词列表' }
  }

  // ★ 获取当前用户 openid（用于缓存排除）
  var wxCtx = cloud.getWXContext()
  var openid = (wxCtx && wxCtx.OPENID) || ''

  // ★ 1. 查缓存（排除当前用户，避免同一用户复用自己的文章）
  var cached = await getCache(bankId, genre, openid)
  if (cached) {
    // 异步清理过期缓存
    cleanExpiredCache()
    return { ok: true, data: cached, cached: true }
  }

  // 2. 缓存未命中 → 调 AI 生成
  var unusedStr = words.slice(0, 500).join(', ')
  var usedList = usedWords || []
  var usedStr = usedList.slice(0, 200).join(', ')

  var genreMap = {
    story: '故事（有情节、人物、冲突和结局）',
    news: '新闻报道（客观简洁，有导语和正文）',
    science: '科普文章（解释原理，逻辑清晰）',
    essay: '散文（抒情优美，有画面感）',
    argument: '议论文（有论点、论据、论证过程）',
    daily: '日常叙事（生活化场景，对话自然）'
  }
  var genreText = genreMap[genre] || genreMap.story

  var systemPrompt = '你是一位专业的英语文学作家和英语教育专家。你擅长用生动、地道的英语创作各类体裁的文章，同时深谙英语学习者的认知规律。你的文章读起来像正式发表的专业文章，流畅自然，绝不会有生硬堆砌词汇的痕迹。你还擅长分析单词的常用度，能在文章中巧妙地让高频词构建骨架、低频词自然客串。'

  var userPrompt = [
    '基于以下"未使用"单词列表，创作一篇高质量的英语' + genreText + '。',
    '',
    '【核心原则】',
    '1. 文章质量是第一优先级。写一篇真正好看、地道、自然的文章',
    '2. 只能从以下"未使用"单词列表中选择词库单词融入文章',
    '3. 你需要自己分析单词常用度：高频词多用，低频词少用或不用',
    '4. 巧妙融入，绝不生硬堆砌，流畅度和自然度第一',
    '5. 文章长度 500-1000 词，结构完整',
    '6. 为后续完形填空和造句提供素材，选择核心单词作为出题重点',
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
    '【未使用单词列表（只能从中选）】',
    unusedStr,
    ''
  ]

  if (usedStr) {
    userPrompt.push('【已使用单词（请避开，不要再用）】')
    userPrompt.push(usedStr)
    userPrompt.push('')
  }

  userPrompt.push('【输出要求】严格返回 JSON（不要 markdown 包裹）：')
  userPrompt.push('{')
  userPrompt.push('  "title": "文章标题（英文）",')
  userPrompt.push('  "content": "文章正文纯文本，按段落用换行分隔",')
  userPrompt.push('  "sentences": [{"en": "英文句子", "zh": "流畅的中文翻译"}],')
  userPrompt.push('  "coreWords": [')
  userPrompt.push('    {"word": "单词", "frequency": "high/medium/low", "reason": "语法解释：该词在句中的语法作用/时态意义/语境重要性（如：过去式，因为描述过去的事；名词，因为前面有冠词an）", "pos": "noun/verb/adjective/adverb等"}')
  userPrompt.push('  ],')
  userPrompt.push('  "usedWordsInArticle": ["文章中实际使用的词库单词（小写）"],')
  userPrompt.push('  "grammarHighlights": [{"sentence": "英文句子", "grammar": "语法名称", "explanation": "用法说明", "example": "一个例句"}],')
  userPrompt.push('  "tenseHighlights": [{"sentence": "英文句子", "tense": "时态名称", "explanation": "使用场景", "example": "一个例句"}],')
  userPrompt.push('  "sentencePatterns": [{"sentence": "英文句子", "pattern": "句型名称", "structure": "结构公式", "analysis": "本句分析", "example": "一个例句"}]')
  userPrompt.push('}')
  userPrompt.push('')
  userPrompt.push('- sentences：按句号拆分，每句提供中文翻译')
  userPrompt.push('- coreWords：15-20 个核心词库单词，标注常用度(frequency)、语法解释(reason：说明该词在句中的语法作用/时态/语境)、词性(pos)，综合常用度+语境适配+词性多样性选择')
  userPrompt.push('- usedWordsInArticle：文章中实际使用的所有词库单词（小写）')
  userPrompt.push('- grammarHighlights：2-3 个语法结构，含用法说明和例句')
  userPrompt.push('- tenseHighlights：2-3 个时态用法，含使用场景和例句')
  userPrompt.push('- sentencePatterns：1-3 个核心句型（强调句/倒装句/虚拟语气/定语从句等），含结构公式、本句分析和例句')
  userPrompt.push('')
  userPrompt.push('只返回 JSON。')

  console.log('[aiContextArticle] 请求 | genre:', genre, '| 未使用:', words.length, '| 已使用:', usedList.length)

  // ★ 带重试的请求（429 限流时自动等待重试）
  var maxRetries = 2
  var lastErr = null
  var res = null

  for (var attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      res = await callDeepSeek([
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt.join('\n') }
      ], 0.8)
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
    if (!result) throw new Error('JSON解析失败: ' + (content || '').slice(0, 100))

    var usedInArticle = result.usedWordsInArticle || []
    var coverage = words.length > 0 ? Math.round((usedInArticle.length / words.length) * 1000) / 10 : 0
    if (!result.wordCount && result.content) {
      result.wordCount = result.content.split(/\s+/).length
    }

    console.log('[aiContextArticle] ✅ 成功 | 标题:', result.title,
      '| 用词:', usedInArticle.length, '| 覆盖率:', coverage + '%',
      '| 核心词:', (result.coreWords || []).length)

    var articleData = {
      title: result.title || 'AI 语境短文',
      content: result.content || '',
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
    await setCache(bankId, genre, articleData, sessionId, openid)
    // 异步清理过期缓存
    cleanExpiredCache()

    return { ok: true, data: articleData, cached: false }
  } catch (err) {
    console.error('[aiContextArticle] ❌ 失败:', err.message || err)
    return { ok: false, error: '生成失败：' + (err.message || '请稍后重试') }
  }
}
