/**
 * 通用大模型调用封装（免费额度优先 + 用户确认后资源点兜底）
 * ─────────────────────────────
 * ★ 通道 1：cloud.ai() SDK（10 亿 token 免费额度，优先使用）
 * ★ 通道 2：HTTP 网关（云资源点兜底，用户确认后使用）
 * ★ 429 时返回特殊错误码，由前端弹窗提示，用户点"再次尝试"后切资源点
 * ★ 需要 wx-server-sdk >= 3.0.5-beta.1 + got
 */
const cloud = require('wx-server-sdk')
const got = require('got')

// ====== 资源点网关配置（兜底通道）======
const GATEWAY_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const GATEWAY_MODEL = 'hy3'
const GATEWAY_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg0MTg5MTU0LCJhdF9oYXNoIjoidWxzVTFQWERTQ1NVblFUcmZtUFVydyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.MBRM9A8cCLssDqMeopcD8IJy_EYBfF5TSmerjvQPdNbJCZpu-T0FEcd0cer5j1NMkLWTcSvPv0_iWmFjBvFLW_Y71eSCq74w-8ul3DZ-5TDqDdjO5JQVwW1BGP5kG2oqwUR4KlKf8ToMyOjVfbY--fYrqq8RqXERA1WGXxyzt_8Pbl0U5V56KsapjkFULeV96JTIy9v7xukcbDVhedJ9q2i56oNXarUEHRDkru6MfvMtZG3F__bgJibE3RB0KAnl6CTqyGDCp2pgZNlP1x-EIu40tSBB6cviUPS6skkPuuhqa2cWsguNeVX42Lnl29Ujm5TCvf9G-o5DrF_Ub_PqJg'

// 初始化 cloud
let _inited = false
function ensureInit() {
  if (_inited) return
  cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 })
  _inited = true
}

// ★ 标记：当前是否处于资源点模式（用户确认后切换）
let _useGateway = false

/**
 * 切换到资源点模式（用户确认后调用）
 */
function enableGateway() {
  _useGateway = true
  console.log('[aiProvider] ⚠️ 已切换到资源点模式')
}

/**
 * 切换回免费额度模式（资源点成功后可选恢复）
 */
function enableFreeTier() {
  _useGateway = false
  console.log('[aiProvider] ✅ 已恢复免费额度模式')
}

/**
 * 通道 1：cloud.ai() SDK（10 亿免费额度）
 */
async function _callFreeTier(messages) {
  ensureInit()
  const ai = cloud.ai()
  const model = ai.createModel('cloudbase')
  const result = await model.generateText({
    model: 'hy3',
    messages: messages
  })
  var text = result.text
  if (result.usage) console.log('[aiProvider] 免费额度 Token用量:', JSON.stringify(result.usage))
  if (!text) throw new Error('AI 返回为空')
  return text
}

/**
 * 通道 2：HTTP 网关（云资源点）
 */
async function _callGateway(messages) {
  const response = await got.post(GATEWAY_URL, {
    json: { model: GATEWAY_MODEL, messages: messages, temperature: 0.8, max_tokens: 4000, stream: false },
    headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
    timeout: { request: 30000 },
    responseType: 'json'
  })
  var text = response.body && response.body.choices && response.body.choices[0] && response.body.choices[0].message && response.body.choices[0].message.content
  if (!text) throw new Error('AI 返回为空')
  console.log('[aiProvider] 资源点网关 ✅ 成功 | 文本长度:', text.length)
  return text
}

/**
 * 调用大模型，返回纯文本响应
 * @param {Object} opts
 * @param {Array}  opts.messages   - [{role, content}]
 * @param {number} [opts.maxRetries=1]  - 429 不重试，直接报给前端
 * @returns {Promise<string>} 模型输出文本
 * @throws {Error} 429 时抛出带 '429' 的错误，由前端判断是否弹窗
 */
async function callAI(opts) {
  const o = opts || {}
  const messages = o.messages || []
  const maxRetries = o.maxRetries == null ? 1 : o.maxRetries

  console.log('[aiProvider] 请求准备 | messages:', messages.length, '| mode:', _useGateway ? '资源点' : '免费额度')

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()

      if (_useGateway) {
        // ★ 资源点模式
        console.log('[aiProvider] 调用资源点网关')
        var text = await _callGateway(messages)
        var elapsed = Date.now() - startTime
        console.log('[aiProvider] 资源点 ✅ 成功 | 耗时:', elapsed + 'ms | 文本长度:', text.length)
        return text
      } else {
        // ★ 免费额度模式
        console.log('[aiProvider] 调用免费额度 cloud.ai()')
        var text = await _callFreeTier(messages)
        var elapsed = Date.now() - startTime
        console.log('[aiProvider] 免费额度 ✅ 成功 | 耗时:', elapsed + 'ms | 文本长度:', text.length)
        return text
      }
    } catch (e) {
      lastErr = e
      var is429 = e.message && e.message.indexOf('429') >= 0

      if (is429 && !_useGateway) {
        // ★ 免费额度 429：不重试，直接报给前端（前端弹窗让用户确认）
        console.warn('[aiProvider] 免费额度 429，返回前端处理')
        throw e
      }

      attempt++
      if (attempt > maxRetries) {
        console.error('[aiProvider] 最终失败 | 共重试', maxRetries, '次 | 错误:', e.message)
        break
      }
      var backoff = 3000 * Math.pow(2, attempt - 1)
      console.warn('[aiProvider] 第' + attempt + '次重试 | 等待' + backoff + 'ms | 原因:', e.message)
      await new Promise(function (r) { setTimeout(r, backoff) })
    }
  }
  throw lastErr
}

module.exports = { callAI: callAI, enableGateway: enableGateway, enableFreeTier: enableFreeTier }
