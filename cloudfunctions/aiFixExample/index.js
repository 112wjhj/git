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
const { callAI } = require('./aiProvider')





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

// ★ 安全加固（云成本审计）：本函数每次调用都会真实调用 AI 网关，而它在生产里没有任何
//   前端调用方（只有开发者工具里的 utils/exampleFixer.js 会用到）——属于"能被任意客户端
//   直调的裸 AI 接口"。与 batchFixExamples 一致，改为仅管理员可用（环境变量 ADMIN_OPENIDS）。
const ADMIN_OPENIDS = (process.env.ADMIN_OPENIDS || '').split(',').map(function (s) { return s.trim() }).filter(Boolean)

exports.main = async (event) => {
  const callerOpenid = (cloud.getWXContext() || {}).OPENID || ''
  if (!ADMIN_OPENIDS.length || ADMIN_OPENIDS.indexOf(callerOpenid) < 0) {
    console.warn('[aiFixExample] 非管理员调用被拒:', callerOpenid ? callerOpenid.slice(0, 8) : '(无 openid)')
    return { ok: false, error: '无权限' }
  }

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
    var content = await callAI({ messages: [{ role: 'user', content: prompt }] })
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
