/**
 * AI 单词详解（动态两维度）— 联想记忆 + 融入难词组的联动例句
 *
 * ★ 策略：实时生成，付费查看。
 *   - memoryTip：联想记忆，每次不一样（temperature 0.9 增加多样性）
 *   - example/exampleZh：地道例句，融入当前难词组中的其他单词，形成交叉记忆
 *
 * ★ 输入：{ words: [{word, meaning}], wordGroup: [整组难词列表] }
 * ★ 输出：{ success, data: [{word, memoryTip, example, exampleZh}] }
 *
 * ★ 联动例句策略：把用户当前这组难词（8-15个）作为 wordGroup 传入，
 *   AI 为每个目标词生成例句时，尽量使用 wordGroup 中的其他单词造句，
 *   让用户在一个例句里看到多个刚学的难词，形成交叉记忆。
 */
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



/** JSON 容错解析（去 markdown 包裹、提取 JSON 数组/对象） */
function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\[[\s\S]*\]/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e3) {} }
  return null
}

exports.main = async (event) => {
  const { words, wordGroup } = event
  if (!words || !Array.isArray(words) || words.length === 0) {
    return { success: false, error: '缺少 words' }
  }

  const batch = words.slice(0, 15)
  // 难词组（去重、转小写、排除空值）
  const groupRaw = (wordGroup || []).map(w => (typeof w === 'string' ? w : w.word)).filter(w => w).map(w => w.toLowerCase().trim())
  const groupSet = Array.from(new Set(groupRaw))
  const groupStr = groupSet.length > 0 ? groupSet.join(', ') : '（无其他难词）'

  const wordList = batch.map((w, i) =>
    (i + 1) + '. ' + w.word + '（释义：' + (w.meaning || '').substring(0, 40) + '）'
  ).join('\n')

  // ★ Prompt 核心：例句融入难词组联动
  const prompt = [
    '你是英语词汇教学专家。请为以下每个单词生成「联想记忆」和「地道例句」，只返回纯 JSON 数组，不要额外文字。',
    '',
    '【难词组】（用户正在学习的这组难词）：',
    groupStr,
    '',
    '【要求】',
    '1. memoryTip：生动有趣的联想记忆法，基于发音/拼写/词根，一句话，要让人印象深刻、有画面感。',
    '2. example：一条地道英文例句。**尽量融入上面难词组中的1-2个其他单词**（不能是目标词本身），形成交叉记忆。',
    '   - 融入的单词必须是难词组里的，不能乱加难词组之外的生词',
    '   - 例句必须自然地道，融入的单词不能生硬堆砌',
    '   - 如果无法自然融入，不强求，保证例句质量优先',
    '3. exampleZh：例句的中文翻译。',
    '',
    'JSON数组格式，每个元素：',
    '{"word":"目标单词","memoryTip":"联想记忆","example":"英文例句","exampleZh":"中文翻译"}',
    '',
    '单词列表：', wordList
  ].join('\n')

  console.log('[aiGenerateWordDetail] 请求', batch.length, '词 | 难词组:', groupSet.join(','))

  try {
    var content = await callDeepSeek([{ role: 'user', content: prompt }], 0.9)
    const result = parseJSON(content)
    if (!result || !Array.isArray(result)) {
      throw new Error('JSON解析失败: ' + (content || '').slice(0, 100))
    }

    // 按 word 匹配回传
    const out = batch.map(w => {
      const key = w.word.toLowerCase().trim()
      const item = result.find(d => d.word && d.word.toLowerCase().trim() === key)
      return {
        word: w.word,
        memoryTip: (item && item.memoryTip) || '',
        example: (item && item.example) || '',
        exampleZh: (item && item.exampleZh) || ''
      }
    })

    console.log('[aiGenerateWordDetail] ✅ 成功 |', out.length, '词')
    return { success: true, data: out }
  } catch (err) {
    console.error('[aiGenerateWordDetail] ❌ 失败:', err.message || err)
    return { success: false, error: '生成失败：' + (err.message || '请稍后重试') }
  }
}
