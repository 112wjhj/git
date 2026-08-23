const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const https = require('https')
const { callAI } = require('./aiProvider')





function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  return null
}

exports.main = async (event) => {
  var { sentence, targetWords, articleTitle, referenceSentences } = event

  // ★ 服务端鉴权（P0-3）：造句挑战为语境练习场付费功能（会员/词库解锁）
  try {
    var auth = require('./authService')
    var g = await auth.requireMember(event.bankId)
    if (!g.ok) {
      return { ok: false, error: g.error || '需开通会员', code: g.code || 'PAYWALL' }
    }
  } catch (authErr) {
    console.warn('[aiSentenceChallenge] 鉴权模块异常（放行）:', authErr.message || authErr)
  }

  if (!sentence || !targetWords || !Array.isArray(targetWords) || targetWords.length === 0) {
    return { ok: false, error: '缺少必要参数' }
  }

  var wordStr = targetWords.join(', ')

  var systemPrompt = '你是一位专业的英语教师，擅长批改学生的造句练习。你的批改准确、温和、有建设性，善于发现学生的进步并给出改进建议。'

  var userPrompt = [
    '请批改以下学生造的英语句子。',
    '',
    '【目标单词】（学生必须用上这些单词）：',
    wordStr,
    '',
    '【学生的句子】',
    sentence,
    ''
  ]

  if (articleTitle) {
    userPrompt.push('【文章标题】' + articleTitle)
    userPrompt.push('')
  }
  if (referenceSentences) {
    userPrompt.push('【文章中的参考句子】')
    userPrompt.push(referenceSentences)
    userPrompt.push('')
  }

  userPrompt.push('【批改要求】')
  userPrompt.push('1. 判断语法是否正确')
  userPrompt.push('2. 判断所有目标单词是否都用上了（大小写不敏感）')
  userPrompt.push('3. 判断用词是否恰当、句子是否自然通顺')
  userPrompt.push('4. 如果正确，给予鼓励')
  userPrompt.push('5. 如果有问题，给出具体的修改建议和示范句子')
  userPrompt.push('')
  userPrompt.push('【返回格式】严格返回 JSON（不要 markdown）：')
  userPrompt.push('{')
  userPrompt.push('  "correct": true或false,')
  userPrompt.push('  "feedback": "一句话整体评价",')
  userPrompt.push('  "grammarErrors": ["语法错误1", "语法错误2"],')
  userPrompt.push('  "wordUsage": "目标单词使用情况分析",')
  userPrompt.push('  "suggestion": "修改建议或示范句子",')
  userPrompt.push('  "score": 1到10的整数')
  userPrompt.push('}')
  userPrompt.push('')
  userPrompt.push('评分标准：10=完美，8-9=小瑕疵，6-7=基本正确但有语法问题，4-5=有明显错误，1-3=难以理解。')
  userPrompt.push('只返回 JSON。')

  console.log('[aiSentenceChallenge] 请求 | 单词:', wordStr, '| 句子长度:', sentence.length)

  try {
    var content = await callAI({ messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt.join('\\n') }] })
    var result = parseJSON(content)
    if (!result) throw new Error('JSON解析失败')

    console.log('[aiSentenceChallenge] ✅ 成功 | 分数:', result.score, '| 正确:', result.correct)

    return {
      ok: true,
      correct: result.correct !== false,
      feedback: result.feedback || '',
      grammarErrors: Array.isArray(result.grammarErrors) ? result.grammarErrors : [],
      wordUsage: result.wordUsage || '',
      suggestion: result.suggestion || '',
      score: typeof result.score === 'number' ? result.score : 5
    }
  } catch (err) {
    console.error('[aiSentenceChallenge] ❌ 失败:', err.message || err)
    return {
      ok: false,
      correct: true,
      feedback: '批改服务暂时不可用，句子已记录。',
      grammarErrors: [],
      wordUsage: '',
      suggestion: '',
      score: 6
    }
  }
}
