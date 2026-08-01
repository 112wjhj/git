/**
 * AI 例句生成云函数 — 为指定单词生成符合释义的地道例句
 *
 * ★ 输入：{ word: "match", meaning: "n. 比赛，竞赛；对手", pos: "n." }
 * ★ 输出：{ ok: true, data: { en: "Our team won the match.", zh: "我们队赢了比赛。" } }
 *
 * ★ 校验：
 *   1. 例句必须包含该单词（或其变形）
 *   2. 返回格式必须为 { en, zh }
 *   3. 例句不能为空或过短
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



/** JSON 容错解析 */
function parseJSON(text) {
  var s = (text || '').trim()
  s = s.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/, '').trim()
  try { return JSON.parse(s) } catch (e) {}
  var m = s.match(/\{[\s\S]*\}/)
  if (m) { try { return JSON.parse(m[0]) } catch (e2) {} }
  return null
}

/** 校验例句是否包含目标单词（含变形） */
function validateExample(word, en) {
  if (!en || typeof en !== 'string') return false
  if (en.length < 10) return false  // 过短
  var w = word.toLowerCase().trim()
  // 精确匹配单词（含变形：复数、过去式等取词根前4字符匹配）
  var re = new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\w*\\b', 'i')
  if (re.test(en)) return true
  // 变形匹配：取词根（前4字符）
  if (w.length >= 4) {
    var stem = w.substring(0, Math.min(4, w.length - 1))
    var re2 = new RegExp('\\b' + stem + '\\w*\\b', 'i')
    if (re2.test(en)) return true
  }
  return false
}

exports.main = async (event) => {
  const { word, meaning, pos } = event
  if (!word || typeof word !== 'string') {
    return { ok: false, error: '缺少 word 参数' }
  }

  var prompt = '请为单词 "' + word + '" 生成一条地道的英语例句。\n\n'
  prompt += '释义：' + (meaning || '(无)') + '\n'
  if (pos) prompt += '词性：' + pos + '\n'
  prompt += '\n要求：\n'
  prompt += '1. 例句必须准确体现上述释义，不能有歧义\n'
  prompt += '2. 例句必须包含单词 "' + word + '"（可以用其变形形式如复数、过去式等）\n'
  prompt += '3. 例句自然、地道、常用，不能生造\n'
  prompt += '4. 例句长度适中（10-20个词）\n'
  prompt += '5. 附带中文翻译\n\n'
  prompt += '输出格式（严格JSON，不要其他内容）：\n'
  prompt += '{"en": "英文例句", "zh": "中文翻译"}'

  try {
    var content = await callDeepSeek([{ role: 'user', content: prompt }], 0.7)
    if (!content) {
      return { ok: false, error: 'AI 返回为空' }
    }

    var parsed = parseJSON(content)
    if (!parsed || !parsed.en || !parsed.zh) {
      return { ok: false, error: 'AI 返回格式错误', raw: content.substring(0, 200) }
    }

    // 校验例句包含该单词
    if (!validateExample(word, parsed.en)) {
      console.log('[aiFixExample] 例句校验失败：不包含单词', word, '|', parsed.en)
      return { ok: false, error: '例句不包含目标单词', data: parsed }
    }

    return { ok: true, data: { en: parsed.en.trim(), zh: parsed.zh.trim() } }
  } catch (e) {
    console.error('[aiFixExample] 异常:', e.message || e)
    return { ok: false, error: e.message || 'AI 调用失败' }
  }
}
