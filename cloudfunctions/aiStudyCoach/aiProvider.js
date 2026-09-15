/**
 * 通用大模型调用封装（纯资源点版）
 * ─────────────────────────────
 * ★ 直接走 HTTP 网关（云资源点），稳定可控
 * ★ 超时：单次 30s，重试 2 次，指数退避 2s → 4s
 * ★ API Key：环境变量 HUNYUAN_API_KEY
 */
const got = require('got')

const GATEWAY_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const GATEWAY_MODEL = 'hy3'
const GATEWAY_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY

async function callAI(opts) {
  if (!GATEWAY_API_KEY) throw new Error('未配置 HUNYUAN_API_KEY 环境变量')
  const o = opts || {}
  const messages = o.messages || []
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries

  console.log('[aiProvider] 资源点调用 | messages:', messages.length)

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      const response = await got.post(GATEWAY_URL, {
        json: { model: GATEWAY_MODEL, messages: messages, temperature: o.temperature == null ? 0.8 : o.temperature, max_tokens: o.maxTokens || 4000, stream: false },
        headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
        // ★ 云成本审计：原来硬编码 30s，调用方传的 o.timeout（如 aiStudyCoach 传 40000）
        //   被忽略 → 30 秒超时后重试，第一发的 token 已经花掉，等于双付。改为尊重传入值。
        timeout: { request: o.timeout || 30000 },
        responseType: 'json'
      })
      var elapsed = Date.now() - startTime
      var text = response.body && response.body.choices && response.body.choices[0] && response.body.choices[0].message && response.body.choices[0].message.content
      if (!text) throw new Error('AI 返回为空')
      console.log('[aiProvider] 资源点 ✅ 成功 | 耗时:', elapsed + 'ms | 文本长度:', text.length)
      return text
    } catch (e) {
      lastErr = e
      attempt++
      if (attempt > maxRetries) { console.error('[aiProvider] 最终失败:', e.message); break }
      var statusCode = e.response && e.response.statusCode
      if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) break
      var backoff = 2000 * Math.pow(2, attempt - 1)
      console.warn('[aiProvider] 第' + attempt + '次重试 | 等待 ' + backoff + 'ms | 原因:', e.message)
      await new Promise(function (r) { setTimeout(r, backoff) })
    }
  }
  throw lastErr
}

module.exports = { callAI: callAI }
