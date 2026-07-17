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

var GENRE_ROLES = {
  story: { role: '故事中的主角', scene: '故事发生后的对话' },
  news: { role: '一名记者', scene: '新闻编辑室' },
  science: { role: '一位科学家', scene: '学术讨论' },
  essay: { role: '文章作者', scene: '读者交流会' },
  argument: { role: '反方辩手', scene: '友好辩论' },
  daily: { role: '故事中的朋友', scene: '日常闲聊' }
}

exports.main = async (event) => {
  var { articleTitle, articleContent, coreWords, genre, dialogueHistory, userMessage } = event

  var words = coreWords || []
  var wordStr = words.join(', ')
  var genreInfo = GENRE_ROLES[genre] || GENRE_ROLES.story

  // 构建对话历史文本
  var historyText = ''
  if (dialogueHistory && dialogueHistory.length > 0) {
    historyText = dialogueHistory.map(function (m) {
      return (m.role === 'user' ? 'Student' : 'You') + ': ' + m.content
    }).join('\n')
  }

  var systemPrompt = '你是一位英语对话伙伴和语言教练。你在扮演"' + genreInfo.role + '"的角色，场景是"' + genreInfo.scene + '"。' +
    '你在和一位英语学习者进行对话，话题基于一篇关于"' + (articleTitle || '未命名文章') + '"的文章。' +
    '你的对话风格自然友好，像真实对话一样。' +
    '你需要在对话中自然地使用以下核心单词：' + wordStr + '。' +
    '如果学习者犯了语法错误，你要友好地纠正，先给出正确表达，再继续对话。' +
    '每次回复控制在 2-4 句话，推动对话发展，不要一句话终结话题。'

  var userPrompt = ''

  if (!userMessage || dialogueHistory.length === 0) {
    // 第一轮：AI 发起对话
    userPrompt = [
      '请开始对话。作为' + genreInfo.role + '，用英语说第一句话引入话题。',
      '第一句话要自然地使用 1-2 个核心单词。',
      '不要说"让我们开始对话"之类的元话语，直接进入角色说话。',
      '',
      '【文章摘要】',
      (articleContent || '').substring(0, 500),
      '',
      '【核心单词】',
      wordStr,
      '',
      '返回 JSON：{"aiResponse": "你的英文回复", "correction": null, "usedWords": ["你用的核心单词"], "userUsedWords": [], "grammarTips": ""}'
    ].join('\n')
  } else {
    // 后续轮次
    userPrompt = [
      '学习者说了："' + userMessage + '"',
      '',
      '【对话历史】',
      historyText,
      '',
      '请回复学习者。要求：',
      '1. 自然回应，推动对话',
      '2. 尽量使用核心单词',
      '3. 如果学习者有语法错误，在 correction 字段给出正确句子',
      '4. 在 grammarTips 字段简要解释错误原因（如无错误为空）',
      '5. 检查学习者用了哪些核心单词，填入 userUsedWords',
      '',
      '【核心单词】',
      wordStr,
      '',
      '返回 JSON：{"aiResponse": "你的英文回复", "correction": "纠正后的句子或null", "usedWords": ["你用的核心单词"], "userUsedWords": ["学习者用的核心单词"], "grammarTips": "语法解释或空"}'
    ].join('\n')
  }

  console.log('[aiDialogue] 请求 | 轮次:', dialogueHistory ? dialogueHistory.length : 0, '| 单词数:', words.length)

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
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.8,
        max_tokens: 1000
      })
    })

    var data = JSON.parse(res)
    var content = data.choices[0].message.content
    var result = parseJSON(content)
    if (!result) {
      // JSON 解析失败，直接用文本作为回复
      result = { aiResponse: content, correction: null, usedWords: [], userUsedWords: [], grammarTips: '' }
    }

    console.log('[aiDialogue] ✅ 成功 | 回复长度:', (result.aiResponse || '').length)

    return {
      ok: true,
      aiResponse: result.aiResponse || 'Sorry, could you say that again?',
      correction: result.correction && result.correction !== 'null' ? result.correction : null,
      usedWords: Array.isArray(result.usedWords) ? result.usedWords : [],
      userUsedWords: Array.isArray(result.userUsedWords) ? result.userUsedWords : [],
      grammarTips: result.grammarTips || ''
    }
  } catch (err) {
    console.error('[aiDialogue] ❌ 失败:', err.message || err)
    return {
      ok: false,
      aiResponse: 'Sorry, I seem to have lost my train of thought. Could you repeat that?',
      correction: null,
      usedWords: [],
      userUsedWords: [],
      grammarTips: ''
    }
  }
}
