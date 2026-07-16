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
const rp = require('request-promise')

// ★ 微信云开发 AI 网关 + hy3（小程序成长计划免费额度），与 aiGenerateArticle 一致
const AI_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const AI_KEY = process.env.HUNYUAN_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg0MTg5MTU0LCJhdF9oYXNoIjoidWxzVTFQWERTQ1NVblFUcmZtUFVydyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.MBRM9A8cCLssDqMeopcD8IJy_EYBfF5TSmerjvQPdNbJCZpu-T0FEcd0cer5j1NMkLWTcSvPv0_iWmFjBvFLW_Y71eSCq74w-8ul3DZ-5TDqDdjO5JQVwW1BGP5kG2oqwUR4KlKf8ToMyOjVfbY--fYrqq8RqXERA1WGXxyzt_8Pbl0U5V56KsapjkFULeV96JTIy9v7xukcbDVhedJ9q2i56oNXarUEHRDkru6MfvMtZG3F__bgJibE3RB0KAnl6CTqyGDCp2pgZNlP1x-EIu40tSBB6cviUPS6skkPuuhqa2cWsguNeVX42Lnl29Ujm5TCvf9G-o5DrF_Ub_PqJg'
const AI_MODEL = 'hy3'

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
    const res = await rp({
      method: 'POST',
      uri: AI_URL,
      timeout: 45000,
      headers: {
        'Authorization': 'Bearer ' + AI_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.9
      })
    })

    const data = JSON.parse(res)
    const content = data.choices[0].message.content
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
