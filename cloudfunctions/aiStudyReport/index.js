/**
 * 云函数：AI 学习报告生成
 * ─────────────────────────────
 * ★ 简化版：纯同步调 AI 返回，不依赖 DB 集合
 * ★ 云函数 config: timeout=60s, memory=1024MB
 * ★ AI 调用 timeout=40s（保证整体在 60s 内完成）
 * ★ 前端 callFunction config: { timeout: 50000 }
 */
const cloud = require('wx-server-sdk')
const { callAI } = require('./aiProvider')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 })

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

// ====== 构建 Prompt ======
function buildPrompt(input) {
  var stats = input.stats || {}
  var dailyStats = input.dailyStats || []
  var monthLabel = input.monthLabel || '本月'
  var daysInMonth = input.daysInMonth || 30

  var dataLines = [
    '【用户本月学习数据】',
    '报告月份：' + monthLabel,
    '本月已过天数：' + daysInMonth + ' 天',
    '本月学习天数：' + (stats.studyDays || 0) + ' 天',
    '本月新学单词数：' + (stats.newWords || 0) + ' 个',
    '本月日均学习词数：' + (stats.avgPerDay || 0) + ' 个',
    '本月单日峰值：' + (stats.peakDay ? stats.peakDay.date + ' 学了 ' + stats.peakDay.count + ' 个' : '无'),
    '当前连续打卡天数：' + (stats.streakDays || 0) + ' 天',
    '本月 AI 为用户创作的短文篇数：' + (stats.articlesGenerated || 0) + ' 篇',
    '本月 AI 短文累计使用单词数：' + (stats.totalUsedWords || 0) + ' 个（用户输入的目标词中实际被用上的）',
    '本月 AI 短文词覆盖率：' + (stats.coverageRate || 0) + '%（AI 用了多少输入词）',
    '累计已学单词数：' + (stats.totalLearned || 0) + ' 个',
    '累计已掌握单词数：' + (stats.totalMastered || 0) + ' 个（stage=7）'
  ]

  if (stats.genreDistribution && stats.genreDistribution.length > 0) {
    var genreText = stats.genreDistribution.map(function (g) {
      return g.label + ' ' + g.count + ' 篇'
    }).join('、')
    dataLines.push('本月 AI 短文风格分布：' + genreText)
  } else {
    dataLines.push('本月 AI 短文风格分布：暂无')
  }

  var activeDays = dailyStats.filter(function (d) { return d.count > 0 })
  if (activeDays.length > 0) {
    var dailyText = activeDays.map(function (d) {
      return d.date + '(新学 ' + d.newCount + ' 复习 ' + d.reviewCount + ')'
    }).join('，')
    dataLines.push('本月每日学习明细：' + dailyText)
  } else {
    dataLines.push('本月每日学习明细：暂无学习记录')
  }

  var system = '你是一位温暖、专业、有人情味的英语学习导师，擅长根据学生的学习数据写出鼓励性、有洞察力的学习报告。你的文字要像写信给一位你关心的学生，真诚、有温度，避免空洞口号，避免说教。你的输出必须是严格的 JSON，不要任何 Markdown 包裹。'

  var user = [
    '请根据以下学生的学习数据，撰写一份本月学习报告，分 4 页呈现。',
    '',
    dataLines.join('\n'),
    '',
    '【写作要求】',
    '1. 整体基调：温暖、真诚、有洞察力。像一个了解学生的导师写给学生的"月度小结信"。',
    '2. 严禁编造数据：所有数字必须以上面提供的数据为准，不要新增、夸大或缩小任何数字。',
    '3. 段落简短：每页 2-3 段，每段 60-120 字，避免冗长。',
    '4. 鼓励语要具体：基于学生的真实表现给出鼓励，不要"加油""你最棒"这种空话。',
    '5. 建议要可执行：3 条具体的学习建议，结合学生本月数据，每条 30-60 字。',
    '',
    '【4 页内容设计】',
    '第 1 页「本月概览」(icon: 📊)：',
    '   - 用一段话总结本月整体表现（学习天数、新学词数、连续打卡）',
    '   - 用一段话点评学习态度或节奏',
    '   - 鼓励语：基于本月坚持的具体表现',
    '',
    '第 2 页「学习节奏」(icon: 📈)：',
    '   - 用一段话分析学习节奏（哪些天最活跃、是否有规律、单日峰值）',
    '   - 用一段话指出节奏上的优点或可优化处',
    '   - 鼓励语：基于节奏特征',
    '',
    '第 3 页「AI 短文回顾」(icon: ✍️)：',
    '   - 用一段话总结本月 AI 为用户创作的短文情况（篇数、风格、累计使用单词数、词覆盖率）',
    '   - 用一段话点评阅读体验的亮点或建议下月尝试的风格方向',
    '   - 鼓励语：基于短文阅读带来的语言输入',
    '   - 如果本月未阅读 AI 短文（articlesGenerated=0），改写为鼓励尝试的话，不要写空话',
    '',
    '第 4 页「鼓励 & 建议」(icon: 💡)：',
    '   - 用一段话肯定本月的整体努力，与累计已学/已掌握词数对比',
    '   - 用一段话展望下个月的可能性',
    '   - 鼓励语：最有温度的总结鼓励',
    '   - suggestions：3 条具体可执行的下月学习建议',
    '',
    '【coverPrompt 字段】',
    '   - 生成一段英文+中文混合的 AI 生图 prompt，描述本月学习报告的氛围',
    '   - 视觉元素：温暖晨光、书本、知识、坚持、成长的意象',
    '   - 风格：水彩画，柔和色调，竖版比例，无文字无字母',
    '   - 示例："warm morning light through library windows, stacked books, glowing particles, watercolor style, soft pastel tones, vertical 3:4 ratio, no text no letters"',
    '',
    '【输出格式】严格 JSON：',
    '{"pages":[{"title":"本月概览","icon":"📊","paragraphs":["段落1","段落2"],"encourage":"鼓励语"},' +
    '{"title":"学习节奏","icon":"📈","paragraphs":["段落1","段落2"],"encourage":"鼓励语"},' +
    '{"title":"AI 短文成绩","icon":"✍️","paragraphs":["段落1","段落2"],"encourage":"鼓励语"},' +
    '{"title":"鼓励 & 建议","icon":"💡","paragraphs":["段落1","段落2"],"encourage":"鼓励语"}],' +
    '"suggestions":["建议1","建议2","建议3"],' +
    '"coverPrompt":"生图 prompt"}'
  ].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }
}

function parseReport(rawText) {
  var obj = parseJSON(rawText)
  if (!obj || !Array.isArray(obj.pages) || obj.pages.length === 0) {
    throw new Error('报告 pages 字段缺失或为空')
  }
  var pages = obj.pages.map(function (p, i) {
    return {
      title: p.title || '第' + (i + 1) + '页',
      icon: p.icon || '📝',
      paragraphs: Array.isArray(p.paragraphs) ? p.paragraphs.filter(function (s) { return s && String(s).trim() }) : [],
      encourage: p.encourage || ''
    }
  })
  return {
    pages: pages,
    suggestions: Array.isArray(obj.suggestions) ? obj.suggestions.filter(function (s) { return s && String(s).trim() }) : [],
    coverPrompt: obj.coverPrompt || ''
  }
}

// ====== 主函数 ======
exports.main = async function (event, context) {
  var T0 = Date.now()
  console.log('[aiStudyReport] ===== 开始 =====')

  var input = event || {}
  if (!input.stats) {
    return { ok: false, error: '缺少学习数据 stats' }
  }

  var useGateway = !!input.useGateway  // ★ 用户确认后走资源点
  if (useGateway) {
    require('./aiProvider').enableGateway()
  }

  var openid = cloud.getWXContext().OPENID
  console.log('[aiStudyReport] openid:', openid, '| monthLabel:', input.monthLabel, '| studyDays:', input.stats.studyDays, '| newWords:', input.stats.newWords)

  try {
    var promptData = buildPrompt(input)
    console.log('[aiStudyReport] 开始调 AI | messages:', promptData.messages.length)
    var rawText = await callAI({
      provider: 'hunyuan',
      messages: promptData.messages,
      timeout: 40000,
      maxRetries: 1,
      temperature: 0.85
    })
    console.log('[aiStudyReport] AI 返回 | 文本长度:', rawText.length, '| 耗时:', Date.now() - T0, 'ms')

    var report = parseReport(rawText)
    console.log('[aiStudyReport] ✅ 报告解析成功 | 页数:', report.pages.length, '| 建议:', report.suggestions.length, '| 总耗时:', Date.now() - T0, 'ms')

    return {
      ok: true,
      report: report,
      generatedAt: Date.now()
    }
  } catch (e) {
    console.error('[aiStudyReport] ❌ 失败 | 耗时:', Date.now() - T0, 'ms | 错误:', e.message, '| 堆栈:', e.stack)
    var errMsg = e.message || '生成失败'
    if (errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('TimeoutError') >= 0) {
      errMsg = 'AI 响应超时，请稍后重试'
    } else if (errMsg.indexOf('429') >= 0) {
      errMsg = 'AI 服务繁忙，请稍后重试'
    } else if (errMsg.indexOf('JSON') >= 0 || errMsg.indexOf('parse') >= 0) {
      errMsg = 'AI 返回格式异常，请重试'
    } else if (errMsg.indexOf('401') >= 0 || errMsg.indexOf('Unauthorized') >= 0) {
      errMsg = 'API Key 无效，请联系管理员'
    } else if (errMsg.indexOf('connect') >= 0 || errMsg.indexOf('ETIMEDOUT') >= 0 || errMsg.indexOf('ECONNRESET') >= 0) {
      errMsg = '网络连接失败，请稍后重试'
    }
    return { ok: false, error: errMsg }
  }
}
