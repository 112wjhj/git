/**
 * 云函数：AI 语境短文生成
 * ─────────────────────────────
 * ★ 流程：生成 → 内部审核 → 不达标带反馈重试（最多 3 次）
 * ★ 审核纯内部机制，前端不展示分数
 * ★ 重试耗尽 → 返回错误"生成遇到瓶颈"
 * ★ 配置：timeout=60s, memory=1024MB
 * ★ API Key：环境变量 AI_API_KEY
 */
const cloud = require('wx-server-sdk')
const { callAI } = require('./aiProvider')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const db = cloud.database()
const tasks = db.collection('ai_article_tasks')

// ====== 风格列表（10 种，不含言情）======
var GENRES = [
  { key: 'scifi', label: '科幻设定', desc: '未来世界与星际冒险' },
  { key: 'mystery', label: '悬疑推理', desc: '充满悬念与反转的侦探推理' },
  { key: 'travel', label: '旅行见闻', desc: '异国他乡的奇遇与发现' },
  { key: 'comedy', label: '生活喜剧', desc: '日常生活中的幽默故事' },
  { key: 'campus', label: '校园故事', desc: '校园里的青春与成长' },
  { key: 'workplace', label: '职场故事', desc: '职场中的挑战与收获' },
  { key: 'history', label: '历史奇遇', desc: '穿越时空的历史回响' },
  { key: 'fairy', label: '童话新编', desc: '奇幻纯真的童话世界' },
  { key: 'friendship', label: '友情故事', desc: '真挚动人的友情故事' },
  { key: 'family', label: '家庭温情', desc: '温暖感人的家庭故事' }
]

function trimWordList(words, max) {
  var limit = Math.min(max || 40, 40)
  if (!words || words.length <= limit) return words
  var shuffled = words.slice()
  for (var i = shuffled.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1))
    var t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t
  }
  return shuffled.slice(0, limit)
}

// ====== 课文生成 Prompt（★ 全面提升质量）======
function buildPrompt(words, genre, count, retryFeedback) {
  var wordList = words.map(function (w) {
    return w.word + (w.meaning ? '(' + w.meaning + ')' : '')
  }).join(', ')
  var wordListRaw = words.map(function (w) { return w.word }).join(', ')
  var genreText = genre.label + '（' + genre.desc + '）'

  var system = '你是一位才华横溢的英语作家，擅长用生动的故事让读者沉浸其中。你的故事要有鲜活的细节和真实的情绪变化，避免陈词滥调，像微型小说一样吸引人。你的输出必须是严格的 JSON，不要任何 Markdown 包裹。'

  var userLines = [
    '请用以下单词创作一篇英文短文。',
    '',
    '【硬性要求】',
    '1. 必须自然融入以下目标单词：' + wordList,
    '   - 覆盖率 60%-80%',
    '   - ★ 绝对不允许为了塞单词而破坏故事逻辑。宁可漏掉几个单词，也要保证故事完整自然',
    '   - 诚实列出未使用的单词',
    '',
    '2. 词汇控制：',
    '   - 非目标单词优先使用英语最常用 2000 词',
    '   - 若必须使用稍难的非目标单词，在第一次出现时用括号标注中文释义，格式如：dragonfruit (火龙果)',
    '   - 目标单词绝对不标注释义',
    '',
    '3. 文章质量（最重要）：',
    '   - 写一个真正好看的故事。有鲜活的人物、生动的细节、真实的情绪变化',
    '   - 完整的情节弧线（引入→冲突→解决），一个有记忆点的结尾',
    '   - ★ 避免陈词滥调，像微型小说一样吸引人',
    '   - 句子长短交错，有节奏感。短句（6-10词）制造张力和转折，长句（20-28词）展开描写和内心活动',
    '   - 禁止出现超过 30 词的句子',
    '   - 对话自然，情绪真实，转折合理',
    '',
    '4. 风格控制：',
    '   - 用户选择风格：' + genreText,
    '   - 若为"随机"，从以下列表随机选一个：科幻设定、悬疑推理、旅行见闻、生活喜剧、校园故事、职场故事、历史奇遇、童话新编、友情故事、家庭温情',
    '   - 默认随机不含浪漫言情',
    '',
    '5. 逐句翻译（★ 翻译质量至关重要）：',
    '   - 将文章按句拆分到 sentences 数组',
    '   - 每句的 zh 字段必须用流畅的中文重述句意，而非逐字转换',
    '   - 翻译要符合中文表达习惯，自然准确',
    '   - sentences 中的 en 字段不含任何释义，为纯英文文本',
    '   - content 字段含括号释义（非目标难词后标注）',
    ''
  ]

  // ★ 重试时加入上次的审核反馈
  if (retryFeedback) {
    userLines.push('6. 上次生成的问题反馈：' + retryFeedback)
    userLines.push('   请在本次创作中特别注意改进上述问题。')
    userLines.push('')
  }

  userLines.push('7. goldenLine 是文中一句最值得回味的话（英文），goldenLineZh 是它的中文翻译。')
  userLines.push('')
  userLines.push('【输出格式】严格 JSON：')
  userLines.push('{"title":"文章标题","content":"文章正文（非目标难词后标注中文释义）","sentences":[{"en":"英文句子（纯文本无释义）","zh":"流畅的中文翻译"}],"usedWords":["实际使用的目标单词"],"unusedWords":[{"word":"未使用词","reason":"原因"}],"goldenLine":"英文金句","goldenLineZh":"金句的中文翻译","style":"实际使用的风格","wordCount":100}')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userLines.join('\n') }
    ]
  }
}

// ====== 内部审核 Prompt（★ 纯 pass/fail，不返回分数）======
function buildReviewPrompt(article) {
  var system = '你是一位资深英语文学编辑。请审核以下英语短文是否达到发布标准。你的输出必须是严格的 JSON。'

  var contentText = typeof article.content === 'string'
    ? article.content
    : (Array.isArray(article.content) ? article.content.join(' ') : '')

  var user = [
    '【审核标准】',
    '1. 故事是否自然流畅',
    '2. 情节是否合理',
    '3. 单词融入是否生硬',
    '4. 语言是否地道',
    '',
    '如果以上4点都基本达标，passed = true。',
    '如果有明显问题，passed = false，并在 feedback 中用一句话说明具体问题。',
    '',
    '【待审核文章】',
    '标题：' + (article.title || ''),
    '正文：' + contentText,
    '',
    '【输出格式】严格 JSON：',
    '{"passed":true,"feedback":"一句话评价"}'
  ].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }
}

// ====== JSON 修复 ======
function repairTruncatedJSON(str) {
  var repaired = str.replace(/,\s*$/, '')
  var openBraces = 0, openBrackets = 0, inString = false, escape = false
  for (var i = 0; i < repaired.length; i++) {
    var ch = repaired[i]
    if (escape) { escape = false; continue }
    if (ch === '\\') { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === '{') openBraces++
    else if (ch === '}') openBraces--
    else if (ch === '[') openBrackets++
    else if (ch === ']') openBrackets--
  }
  if (inString) repaired += '"'
  for (var b = 0; b < openBrackets; b++) repaired += ']'
  for (var c = 0; c < openBraces; c++) repaired += '}'
  return JSON.parse(repaired)
}

function parseJSON(rawText) {
  var text = (rawText || '').trim()
  text = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '')
  try { return JSON.parse(text) } catch (e) {
    var m = text.match(/\{[\s\S]*\}/)
    if (m) {
      try { return JSON.parse(m[0]) } catch (e2) {
        try { return repairTruncatedJSON(m[0]) } catch (e3) {
          throw new Error('JSON 解析失败（长度:' + text.length + '）')
        }
      }
    }
    throw new Error('JSON 解析失败（未找到 JSON 块）')
  }
}

function parseArticle(rawText) {
  var obj = parseJSON(rawText)
  var article = {
    title: obj.title || 'AI 专属短文',
    content: Array.isArray(obj.content)
      ? obj.content.filter(function (p) { return p && String(p).trim() })
      : (typeof obj.content === 'string' ? [obj.content] : []),
    sentences: Array.isArray(obj.sentences)
      ? obj.sentences.filter(function (s) { return s && s.en && s.zh })
      : [],
    usedWords: Array.isArray(obj.usedWords) ? obj.usedWords : (Array.isArray(obj.targetWordsUsed) ? obj.targetWordsUsed : []),
    unusedWords: Array.isArray(obj.unusedWords) ? obj.unusedWords : [],
    goldenLine: obj.goldenLine || '',
    goldenLineZh: obj.goldenLineZh || '',
    style: obj.style || ''
  }
  if (article.content.length === 0) throw new Error('AI 文章内容为空')
  return article
}

// ★ 审核解析：纯 pass/fail，审核失败时默认通过（不阻塞）
function parseReview(rawText) {
  try {
    var obj = parseJSON(rawText)
    return {
      passed: !!obj.passed,
      feedback: obj.feedback || ''
    }
  } catch (e) {
    // 审核解析失败 → 默认通过（不因审核错误阻塞文章）
    console.warn('[aiGenerateArticle] 审核解析失败，默认通过:', e.message)
    return { passed: true, feedback: '' }
  }
}

// ====== 主函数 ======
exports.main = async function (event, context) {
  var T0 = Date.now()
  console.log('[aiGenerateArticle] ===== 开始 =====')

  var taskId = event.taskId || ('ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8))
  var words = event.words
  var genreKey = event.genreKey
  var count = event.count || 30

  if (!words || !Array.isArray(words) || words.length === 0) {
    return { ok: false, error: '缺少单词列表' }
  }
  if (words.length < 3) {
    return { ok: false, error: '至少需要 3 个单词' }
  }

  var openid = cloud.getWXContext().OPENID
  console.log('[aiGenerateArticle] taskId:', taskId, '| words:', words.length, '| genre:', genreKey, '| count:', count)

  // ====== 创建 DB 任务 ======
  var dbAvailable = true
  try {
    await tasks.add({
      data: { _id: taskId, _openid: openid, status: 'generating', createdAt: Date.now(), words: words, genreKey: genreKey, count: count }
    })
  } catch (e) {
    console.warn('[aiGenerateArticle] DB不可用:', e.message)
    dbAvailable = false
  }

  // ====== 生成 + 内部审核 + 重试 ======
  try {
    var trimmed = trimWordList(words, count)
    var genre
    if (genreKey) {
      for (var i = 0; i < GENRES.length; i++) {
        if (GENRES[i].key === genreKey) { genre = GENRES[i]; break }
      }
    }
    if (!genre) genre = GENRES[Math.floor(Math.random() * GENRES.length)]

    var maxAttempts = 3  // 最多 3 次尝试（2 次重试）
    var article = null
    var passed = false
    var retryFeedback = ''

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      var T1 = Date.now()
      console.log('[aiGenerateArticle] 第' + (attempt + 1) + '次生成 →')

      // ★ 生成（重试时带入反馈）
      var promptData = buildPrompt(trimmed, genre, count, retryFeedback || undefined)
      var rawText = await callAI({
        provider: 'deepseek',
        messages: promptData.messages,
        timeout: 25000,
        maxRetries: 1
      })
      article = parseArticle(rawText)
      console.log('[aiGenerateArticle] ← 生成完成 | 耗时:', Date.now() - T1, 'ms | 标题:', article.title)

      // ★ 内部审核（纯 pass/fail，无分数）
      var T2 = Date.now()
      var reviewPrompt = buildReviewPrompt(article)
      var reviewRaw = await callAI({
        provider: 'deepseek',
        messages: reviewPrompt.messages,
        timeout: 15000,
        maxRetries: 0,
        temperature: 0.3
      })
      var review = parseReview(reviewRaw)
      console.log('[aiGenerateArticle] ← 审核完成 | 耗时:', Date.now() - T2, 'ms | 通过:', review.passed)

      if (review.passed) {
        passed = true
        console.log('[aiGenerateArticle] ✅ 审核通过')
        break
      }

      // 未通过 → 设置反馈用于下次重试
      retryFeedback = review.feedback || '质量未达标'
      console.warn('[aiGenerateArticle] ⚠️ 审核未通过，反馈:', retryFeedback)
    }

    // ★ 重试耗尽仍未通过 → 返回错误
    if (!passed) {
      console.warn('[aiGenerateArticle] ❌ 重试耗尽，未通过审核')
      if (dbAvailable) {
        try { await tasks.doc(taskId).update({ data: { status: 'failed', error: '生成遇到瓶颈，请尝试更换单词或风格' } }) } catch (e) {}
      }
      return { ok: false, error: '生成遇到瓶颈，请尝试更换单词或风格', taskId: taskId }
    }

    var result = {
      article: article,
      genre: { key: genre.key, label: genre.label },
      generatedAt: Date.now()
    }

    // 写入 DB
    if (dbAvailable) {
      try {
        await tasks.doc(taskId).update({
          data: {
            status: 'done',
            article: result.article,
            genre: result.genre,
            generatedAt: result.generatedAt
          }
        })
      } catch (e) { console.warn('[aiGenerateArticle] DB写入失败:', e.message) }
    }

    console.log('[aiGenerateArticle] ✅ 全部完成 | 总耗时:', Date.now() - T0, 'ms')
    return {
      ok: true, status: 'done', taskId: taskId,
      article: result.article, genre: result.genre,
      generatedAt: result.generatedAt
    }
  } catch (e) {
    console.error('[aiGenerateArticle] ❌ 失败 | 耗时:', Date.now() - T0, 'ms | 错误:', e.message)
    if (dbAvailable) {
      try { await tasks.doc(taskId).update({ data: { status: 'failed', error: e.message } }) } catch (e2) {}
    }
    return { ok: false, error: e.message || '生成失败', taskId: taskId }
  }
}
