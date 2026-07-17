const rp = require('request-promise')

const AI_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const AI_KEY = process.env.HUNYUAN_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg0MTg5MTU0LCJhdF9oYXNoIjoidWxzVTFQWERTQ1NVblFUcmZtUFVydyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.MBRM9A8cCLssDqMeopcD8IJy_EYBfF5TSmerjvQPdNbJCZpu-T0FEcd0cer5j1NMkLWTcSvPv0_iWmFjBvFLW_Y71eSCq74w-8ul3DZ-5TDqDdjO5JQVwW1BGP5kG2oqwUR4KlKf8ToMyOjVfbY--fYrqq8RqXERA1WGXxyzt_8Pbl0U5V56KsapjkFULeV96JTIy9v7xukcbDVhedJ9q2i56oNXarUEHRDkru6MfvMtZG3F__bgJibE3RB0KAnl6CTqyGDCp2pgZNlP1x-EIu40tSBB6cviUPS6skkPuuhqa2cWsguNeVX42Lnl29Ujm5TCvf9G-o5DrF_Ub_PqJg'
const AI_MODEL = 'hy3'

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
    var res = await rp({
      method: 'POST',
      uri: AI_URL,
      timeout: 30000,
      headers: { 'Authorization': 'Bearer ' + AI_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt.join('\n') }
        ],
        temperature: 0.3,
        max_tokens: 2000
      })
    })

    var data = JSON.parse(res)
    var content = data.choices[0].message.content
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
