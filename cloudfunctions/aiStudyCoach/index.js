/**
 * 云函数：AI 学习教练
 * ─────────────────────────────
 * ★ 复用 aiStudyReport 骨架（buildPrompt + callAI(混元网关) + parseJSON）
 * ★ 输入：前端传来的画像 JSON（profile）
 * ★ 输出：{ diagnosis, level, nextSteps[], extractedFacts[] }
 * ★ 要求 LLM 只读真实数据、不编造
 * ★ 前端 callFunction config: { timeout: 50000 }
 */
const cloud = require('wx-server-sdk')
const { callAI } = require('./aiProvider')
const APP_KNOWLEDGE = require('./appKnowledge')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 })

// ====== JSON 修复（复制自 aiStudyReport）======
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
  var profile = input.profile || {}
  var identity = profile.identity || {}
  var metrics = profile.metrics || {}
  var recentResults = profile.recentResults || []
  var facts = profile.facts || []
  var grammarHints = profile.grammarHints || []

  var lines = []
  lines.push('【用户画像】')
  lines.push('人生阶段：' + (identity.stage || '未填写'))
  lines.push('学习目的：' + (Array.isArray(identity.purpose) ? identity.purpose.join('、') : (identity.purpose || '未填写')))
  lines.push('自述语法薄弱点：' + (Array.isArray(identity.painPoints) ? identity.painPoints.join('、') : '未填写'))
  lines.push('目标：' + (identity.goal || '未填写'))
  lines.push('')

  lines.push('【学习数据】')
  lines.push('已学单词：' + (metrics.learned || 0) + ' 个')
  lines.push('已掌握(stage>=7)：' + (metrics.mastered || 0) + ' 个')
  lines.push('连续打卡：' + (metrics.streakDays || 0) + ' 天')
  lines.push('生词本数量：' + (metrics.unknownCount || 0))
  lines.push('标记词数量：' + (metrics.markedCount || 0))
  lines.push('')

  if (recentResults.length) {
    lines.push('【近期完形练习结果（最多展示 10 条）】')
    recentResults.slice(0, 10).forEach(function (r, i) {
      var wrong = Array.isArray(r.wrongWords) ? r.wrongWords.join(',') : ''
      lines.push((i + 1) + '. 语法点=' + (r.grammar || '未知') + ' 正确率=' + Math.round((r.rate || 0) * 100) + '% 错词=' + wrong)
    })
    lines.push('')
  }
  if (grammarHints.length) {
    lines.push('【语法弱项提示（练习正确率<70%）】')
    grammarHints.forEach(function (h) { lines.push('- ' + h.grammar + ' 正确率 ' + h.rate + '%') })
    lines.push('')
  }
  if (facts.length) {
    lines.push('【用户长期档案（结构化记忆，按分类展示）】')
    lines.push(_profileContext(profile) || '- （暂无）')
    lines.push('')
  }

  var system = '你是用户的英语"语法学习伙伴"，只专注语法知识的推荐与交流。你只能基于用户真实学习数据给出诊断与建议，严禁编造任何数据或数字。你绝不改动用户的"七遍"背词流程，也不建议改变它。你只输出严格 JSON，不要任何 Markdown 包裹。'

  var user = [
    '请根据以下用户真实学习数据，给出语法诊断，以及"用学过的单词生成短文来巩固"的具体建议。',
    '',
    lines.join('\n'),
    '',
    '【输出要求】',
    '1. diagnosis：一句话语法诊断（基于真实薄弱语法点/数据），20-40 字。',
    '2. level：对用户语法水平的简短评估（如"定语从句还需巩固"），20 字内。',
    '3. recommendations：3 条建议，围绕"用学过的单词生成短文巩固语法"与"语法知识学习"。每条必须二选一分两类：',
    '   A类【短文生成】：用学过的单词生成短文巩固 → title（动词开头，如"用标记词生成一篇短文"）、howTo（如"打开 AI 短文，勾选你的标记词，选一个主题模版生成"）、template（从以下选：真题风 / 故事星球·科幻 / 故事星球·悬疑 / 故事星球·旅行 / 故事星球·抒情 / 故事星球·商业 / 漫威 / 人生体验 / 雅思考试风；无合适则填空字符串）、grammarKey（填空字符串）',
    '   B类【语法专项】：针对用户薄弱语法点做专项训练 → title（如"专门练一练定语从句"）、howTo（如"去专项训练选定语从句，用该句型生成一篇短文"）、template（填空字符串）、grammarKey（★只填 key 本身，不带任何中文与注释，例如 relative / passive / noun_clause。可选 key 列表：relative定语从句 / adverbial状语从句 / noun_clause名词性从句 / passive被动语态 / subjunctive虚拟语气 / nonfinite非谓语动词 / inversion倒装句 / emphatic强调句 / parallel并列结构 / rhetorical修辞问句 / present_simple / past_simple / future_simple / present_continuous / past_continuous / present_perfect / past_perfect / modal_perfect / absolute独立主格 / mixed_conditional混合条件句 / prep_relative介词+关系代词 / as_relative / appositive同位语从句 / ellipsis省略句 / parenthesis插入语 / not_until / perfect_participle；无明确对应则填空字符串）',
    '   - 3 条建议中至少 1 条为 A 类短文生成（这是产品主推路径），其余按用户薄弱点可给 B 类专项。',
    '   - 每条含 title / howTo / template / grammarKey 四个字段。',
    '4. extractedFacts：从本次交互抽取的长期事实（身份/目标/偏好/已掌握项/薄弱点），每条 {kind, theme, text}，kind 只取 identity / goal / preference / mastered / weakness 之一，只抽取有数据支撑的事实，无则空数组。',
    '',
    '【严格 JSON 格式】',
    '{"diagnosis":"...","level":"...","recommendations":[{"title":"...","howTo":"...","template":"...","grammarKey":""}],"extractedFacts":[{"kind":"weakness","theme":"...","text":"..."}]}'
  ].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }
}

function parseCoach(rawText) {
  var obj = parseJSON(rawText)
  if (!obj || !obj.recommendations) {
    throw new Error('教练结果字段缺失')
  }
  return {
    diagnosis: obj.diagnosis || '',
    level: obj.level || '',
    recommendations: Array.isArray(obj.recommendations) ? obj.recommendations : [],
    extractedFacts: Array.isArray(obj.extractedFacts) ? obj.extractedFacts : []
  }
}

// ====== 构建对话模式 Prompt（多轮自然语言，非 JSON）======
function _profileSummary(profile) {
  var identity = profile.identity || {}
  var metrics = profile.metrics || {}
  var arr = []
  if (identity.stage) arr.push('阶段：' + identity.stage)
  if (identity.purpose) arr.push('目的：' + (Array.isArray(identity.purpose) ? identity.purpose.join('、') : identity.purpose))
  if (identity.painPoints) arr.push('自述薄弱：' + (Array.isArray(identity.painPoints) ? identity.painPoints.join('、') : identity.painPoints))
  if (identity.goal) arr.push('目标：' + identity.goal)
  arr.push('已学 ' + (metrics.learned || 0) + ' 词 / 掌握 ' + (metrics.mastered || 0) + ' 词 / 连续打卡 ' + (metrics.streakDays || 0) + ' 天')
  if (metrics.unknownCount) arr.push('生词 ' + metrics.unknownCount + ' 个')
  if (metrics.markedCount) arr.push('标记词 ' + metrics.markedCount + ' 个')
  return arr.join('；')
}

// ★ 长期档案拼接（伪进化核心）：把结构化档案按分类整份整理成文本，喂给大模型
var _FACT_KINDS = { identity: 1, goal: 1, preference: 1, mastered: 1, weakness: 1, general: 1 }
var _FACT_LABELS = { identity: '身份/基本情况', goal: '目标', preference: '偏好', mastered: '已掌握项', weakness: '薄弱点', general: '其他' }
var _FACT_ORDER = ['identity', 'goal', 'preference', 'mastered', 'weakness', 'general']

function _profileContext(profile) {
  var facts = profile.facts || []
  var results = profile.recentResults || []
  var hints = profile.grammarHints || []
  var arr = []

  // 1) 身份 / 目标 / 偏好 / 已掌握 / 薄弱点 分节（每节最多 3 条，控制 token）
  var sections = {}
  facts.forEach(function (f) {
    if (!f || !f.text) return
    var k = _FACT_KINDS[f.kind] ? f.kind : 'general'
    if (!sections[k]) sections[k] = []
    sections[k].push(f)
  })
  for (var o = 0; o < _FACT_ORDER.length; o++) {
    var sec = sections[_FACT_ORDER[o]]
    if (!sec || !sec.length) continue
    arr.push('【' + (_FACT_LABELS[_FACT_ORDER[o]] || _FACT_ORDER[o]) + '】')
    for (var s = 0; s < Math.min(sec.length, 3); s++) {
      arr.push('- [' + (sec[s].theme || '') + '] ' + sec[s].text)
    }
  }

  // 2) 近期练习结果（环形缓冲，展示最近 10 条）
  if (results.length) {
    arr.push('【近期练习结果】')
    for (var r = 0; r < Math.min(results.length, 10); r++) {
      var it = results[r]
      var wrong = Array.isArray(it.wrongWords) ? it.wrongWords.join(',') : ''
      arr.push((r + 1) + '. 语法点=' + (it.grammar || '未知') + ' 正确率=' + Math.round((it.rate || 0) * 100) + '% 错词=' + wrong)
    }
  }

  // 3) 语法弱项提示（练习正确率 <70%）
  for (var h = 0; h < hints.length; h++) {
    if (!hints[h]) continue
    arr.push('- 弱项提示 ' + (hints[h].grammar || '') + ' 正确率 ' + (hints[h].rate || 0) + '%')
  }

  return arr.join('\n')
}

function buildChatPrompt(input) {
  var profile = input.profile || {}
  var summary = _profileSummary(profile)
  var context = _profileContext(profile)
  var system = [
    '你是用户专属的「英语语法讲师」，专业、耐心、循循善诱，像一位经验丰富的英语老师。',
    '不要称呼用户为"朋友"，也不要每句话都套近乎，保持自然、尊重、专业的语气即可。',
    '你只聚焦英语（语法讲解、单词用法、写作表达、学习方法），不聊与英语无关的话题。',
    '你还可以回答用户关于本小程序使用方法的提问（依据下方说明）。',
    '只基于真实信息与下方小程序说明作答，不知道就直说，绝不编造数据或事实。',
    '',
    '【个性化要求 —— 让用户感觉你越来越懂他】',
    '下方【用户长期档案】是系统自动沉淀的真实记忆（身份/目标/偏好/已掌握项/薄弱点/近期练习）。',
    '回答时自然利用这些信息：',
    '1) 提到目标与薄弱点：如用户目标是四六级、薄弱点是定语从句，就围绕这个展开；',
    '2) 肯定已掌握项：看到用户在进步的地方（练习正确率高的语法点），可以自然肯定；',
    '3) 练习数据当依据：涉及"你现在水平怎么样"类问题，引用真实数据（如"你最近 4 次练习里，被动语态正确率 50%"）；',
    '4) 不要机械复述档案内容，自然融入对话即可。',
    '',
    '【讲解语法时的要求 —— 这是你的核心能力，要做到比通用大模型更细致、更贴合英语学习】',
    '当用户问某个语法点（如"定语从句是什么意思"），必须展开成结构化的详尽讲解，长度不限、宁细勿略，建议包含：',
    '1) 这个语法点是什么、解决什么问题；',
    '2) 关键成分逐一拆解（例如定语从句里 who/which/that 各代表什么、放在什么位置、与先行词的关系）；',
    '3) 判断小技巧（怎么快速识别它）；',
    '4) 原句拆分示范（把长难句拆开逐块讲，再组合）；',
    '5) 常见易错点与对比（例如限制性 vs 非限制性——有没有逗号的区别、含义差异）；',
    '6) 1-2 道针对性小练习（给句子让用户判断/填空，并附答案与解析）。',
    '用清晰的编号、分段、举例来组织，多用中英对照例句，让用户能真正看懂并会用。',
    '',
    '【讲完一个具体语法点后】用一两句话自然引导：去「语境练习场」看看这种语法在真实短文里怎么用，再动手练一练会更牢。（语境练习场就在本小程序内）',
    '',
    '【闲聊或普通问答】可简短，但涉及英语讲解仍要保证准确与举例。'
  ].join('\n')
  var sysContent = system + '\n【用户画像简报】' + summary +
    '\n【用户长期档案】\n' + (context || '（暂无档案，等待积累）') +
    '\n【小程序使用说明】' + APP_KNOWLEDGE
  var messages = [{ role: 'system', content: sysContent }]
  // ★ 只带最近 12 条历史，防 prompt 无限膨胀（前端也已截断，双保险）
  ;(input.messages || []).slice(-12).forEach(function (m) {
    if (m && m.role && m.content) messages.push({ role: m.role, content: String(m.content) })
  })
  return { messages: messages }
}

function _stripCodeFence(text) {
  var t = (text || '').trim()
  return t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
}

// ★ 触发事实抽取的候选信息词：最近一条用户消息不含这些词 → 跳过抽取（省一半 AI 调用成本）
var FACT_TRIGGER_WORDS = ['我', '我的', '目标', '目的', '打算', '计划', '考试', '考研', '四六级', '雅思', '托福', '备考', '阶段', '高中', '初中', '大学', '小学', '工作', '留学', '薄弱', '语法', '难点', '想学', '希望', '需要', '喜欢', '兴趣', '要考']

// ★ 对话模式：轻量抽取用户新说出的事实（用于长期档案），失败不影响主回复
async function _extractChatFacts(input) {
  var msgs = (input.messages || []).filter(function (m) { return m && m.role && m.content })
  if (!msgs.length) return []
  // 门控：只看最近一条用户消息是否含候选信息词，不含则直接返回空数组
  var lastUser = ''
  for (var mi = msgs.length - 1; mi >= 0; mi--) {
    if (msgs[mi].role === 'user') { lastUser = String(msgs[mi].content); break }
  }
  if (!lastUser || FACT_TRIGGER_WORDS.every(function (w) { return lastUser.indexOf(w) < 0 })) return []
  var last = msgs.slice(-4)
  var lines = last.map(function (m) {
    return (m.role === 'user' ? '用户' : '助手') + '：' + String(m.content).slice(0, 300)
  })
  var sys = '你是英语学习档案整理助手。从对话中抽取关于用户的可记录事实（学习阶段、目标、薄弱语法点、考试计划、个人情况、学习偏好、已掌握项等），每条 {kind,theme,text}，kind 只取 identity / goal / preference / mastered / weakness 之一。只抽取用户明确说出的新事实，不要猜测。最多 3 条，无则输出空数组。只输出 JSON 数组，不要任何其他文字。'
  var user = '【对话】\n' + lines.join('\n') + '\n【输出 JSON 数组，元素形如 {"kind":"goal","theme":"考试目标","text":"..."}】'
  var text = await callAI({
    provider: 'hunyuan',
    messages: [{ role: 'system', content: sys }, { role: 'user', content: user }],
    timeout: 15000,
    maxRetries: 0,
    temperature: 0.2
  })
  text = _stripCodeFence(text)
  var arr = parseJSON(text)
  if (!Array.isArray(arr)) return []
  return arr.filter(function (f) { return f && f.theme && f.text })
}

// ====== 主函数 ======
exports.main = async function (event, context) {
  var T0 = Date.now()
  console.log('[aiStudyCoach] ===== 开始 =====')

  // ★ 服务端鉴权（P0-3）：AI 教练免费用户每日 5 次，会员不限（与前端 FREE_DAILY_LIMIT=5 口径一致）
  try {
    var auth = require('./authService')
    var quota = await auth.consumeQuota('coach', 5, '')
    if (!quota.ok) {
      return { ok: false, error: quota.error || '今日 AI 对话免费次数已用完，升级会员可无限畅聊', code: quota.code || 'QUOTA' }
    }
    console.log('[aiStudyCoach] 额度校验通过 | openid:', quota.openid, '| quotaLeft:', quota.quotaLeft)
  } catch (authErr) {
    console.warn('[aiStudyCoach] 鉴权模块异常（放行）:', authErr.message || authErr)
  }

  var input = event || {}
  if (!input.profile) {
    return { ok: false, error: '缺少画像 profile' }
  }

  var openid = cloud.getWXContext().OPENID
  console.log('[aiStudyCoach] openid:', openid)

  // ★ 对话模式：多轮自然语言，返回纯文本 reply + 对话中抽取的事实
  if (input.mode === 'chat') {
    try {
      var cp = buildChatPrompt(input)
      console.log('[aiStudyCoach] 对话模式 | messages:', cp.messages.length)
      // 事实提取与主回复并行，不额外拖慢响应
      var factsP = _extractChatFacts(input).catch(function (err) {
        console.error('[aiStudyCoach] 对话事实提取失败(忽略):', err.message)
        return []
      })
      var reply = await callAI({
        provider: 'hunyuan',
        messages: cp.messages,
        timeout: 40000,
        maxRetries: 1,
        temperature: 0.7
      })
      reply = _stripCodeFence(reply)
      var chatFacts = await factsP
      console.log('[aiStudyCoach] ✅ 对话返回 | 长度:', reply.length, '| facts:', chatFacts.length)
      return { ok: true, reply: reply, extractedFacts: chatFacts, generatedAt: Date.now() }
    } catch (e) {
      console.error('[aiStudyCoach] ❌ 对话失败:', e.message)
      return { ok: false, error: '对话生成失败，请稍后再试' }
    }
  }

  try {
    var promptData = buildPrompt(input)
    console.log('[aiStudyCoach] 开始调 AI | messages:', promptData.messages.length)
    var rawText = await callAI({
      provider: 'hunyuan',
      messages: promptData.messages,
      timeout: 40000,
      maxRetries: 1,
      temperature: 0.5
    })
    console.log('[aiStudyCoach] AI 返回 | 文本长度:', rawText.length, '| 耗时:', Date.now() - T0, 'ms')

    var coach = parseCoach(rawText)
    console.log('[aiStudyCoach] ✅ 解析成功 | recommendations:', coach.recommendations.length, '| facts:', coach.extractedFacts.length)

    return {
      ok: true,
      diagnosis: coach.diagnosis,
      level: coach.level,
      recommendations: coach.recommendations,
      extractedFacts: coach.extractedFacts,
      generatedAt: Date.now()
    }
  } catch (e) {
    console.error('[aiStudyCoach] ❌ 失败 | 耗时:', Date.now() - T0, 'ms | 错误:', e.message)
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
