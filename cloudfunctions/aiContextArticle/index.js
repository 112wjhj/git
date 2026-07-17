const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const rp = require('request-promise')
const db = cloud.database()

// ★ 微信云开发 AI 网关 + hy3
const AI_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const AI_KEY = process.env.HUNYUAN_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg0MTg5MTU0LCJhdF9oYXNoIjoidWxzVTFQWERTQ1NVblFUcmZtUFVydyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.MBRM9A8cCLssDqMeopcD8IJy_EYBfF5TSmerjvQPdNbJCZpu-T0FEcd0cer5j1NMkLWTcSvPv0_iWmFjBvFLW_Y71eSCq74w-8ul3DZ-5TDqDdjO5JQVwW1BGP5kG2oqwUR4KlKf8ToMyOjVfbY--fYrqq8RqXERA1WGXxyzt_8Pbl0U5V56KsapjkFULeV96JTIy9v7xukcbDVhedJ9q2i56oNXarUEHRDkru6MfvMtZG3F__bgJibE3RB0KAnl6CTqyGDCp2pgZNlP1x-EIu40tSBB6cviUPS6skkPuuhqa2cWsguNeVX42Lnl29Ujm5TCvf9G-o5DrF_Ub_PqJg'
const AI_MODEL = 'hy3'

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

/** ★ 查缓存：bankId + genre → 最近1小时内的文章 */
async function getCache(bankId, genre) {
  try {
    var cutoff = Date.now() - CACHE_TTL
    var res = await db.collection(CACHE_COLLECTION)
      .where({ bankId: bankId, genre: genre, createdAt: db.command.gte(cutoff) })
      .orderBy('createdAt', 'desc')
      .limit(1)
      .get()
    if (res.data && res.data.length > 0) {
      console.log('[aiContextArticle] 📦 缓存命中 | bankId:', bankId, '| genre:', genre)
      return res.data[0].article
    }
  } catch (e) {
    // 集合不存在时静默
  }
  return null
}

/** ★ 存缓存 */
async function setCache(bankId, genre, article) {
  try {
    await db.collection(CACHE_COLLECTION).add({
      data: { bankId: bankId, genre: genre, article: article, createdAt: Date.now() }
    })
    console.log('[aiContextArticle] 📦 缓存已存储 | bankId:', bankId, '| genre:', genre)
  } catch (e) {
    // 集合不存在时自动创建后重试
    if (e.errCode === -502005) {
      try { await db.createCollection(CACHE_COLLECTION) } catch (e2) {}
      try {
        await db.collection(CACHE_COLLECTION).add({
          data: { bankId: bankId, genre: genre, article: article, createdAt: Date.now() }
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
  var { bankId, genre, unusedWords, usedWords } = event

  var words = unusedWords || event.wordList || []
  if (!words || !Array.isArray(words) || words.length === 0) {
    return { ok: false, error: '缺少未使用单词列表' }
  }

  // ★ 1. 查缓存
  var cached = await getCache(bankId, genre)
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
    '每个核心单词的 reason 字段要说明选择理由，如"高频词，与文章主题高度相关"或"用法丰富，适合完形填空出题"',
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
  userPrompt.push('    {"word": "单词", "frequency": "high/medium/low", "reason": "选择理由（一句话）", "pos": "noun/verb/adjective/adverb等"}')
  userPrompt.push('  ],')
  userPrompt.push('  "usedWordsInArticle": ["文章中实际使用的词库单词（小写）"],')
  userPrompt.push('  "grammarHighlights": [{"sentence": "英文句子", "grammar": "语法名称", "explanation": "用法说明", "example": "一个例句"}],')
  userPrompt.push('  "tenseHighlights": [{"sentence": "英文句子", "tense": "时态名称", "explanation": "使用场景", "example": "一个例句"}],')
  userPrompt.push('  "sentencePatterns": [{"sentence": "英文句子", "pattern": "句型名称", "structure": "结构公式", "analysis": "本句分析", "example": "一个例句"}]')
  userPrompt.push('}')
  userPrompt.push('')
  userPrompt.push('- sentences：按句号拆分，每句提供中文翻译')
  userPrompt.push('- coreWords：15-20 个核心词库单词，标注常用度(frequency)、选择原因(reason)、词性(pos)，综合常用度+语境适配+词性多样性选择')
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
      res = await rp({
        method: 'POST',
        uri: AI_URL,
        timeout: 60000,
        headers: { 'Authorization': 'Bearer ' + AI_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt.join('\n') }
          ],
          temperature: 0.8,
          max_tokens: 8000
        })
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
    var data = JSON.parse(res)
    var content = data.choices[0].message.content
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

    // ★ 3. 存缓存
    await setCache(bankId, genre, articleData)
    // 异步清理过期缓存
    cleanExpiredCache()

    return { ok: true, data: articleData, cached: false }
  } catch (err) {
    console.error('[aiContextArticle] ❌ 失败:', err.message || err)
    return { ok: false, error: '生成失败：' + (err.message || '请稍后重试') }
  }
}
