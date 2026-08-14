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
const GATEWAY_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg1ODQxMzA5LCJhdF9oYXNoIjoidUpQbHRxRzlSenFvSVRaZVpzdXdHdyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.Xd3r7xnAtWWfgCZOolvbqbTMR9265bNE8y57RBxPrrZnca38hafU1Iyc6JHHIVWcxLmSM7bW24eM_SiQpH8s7I48XKN4zYMhIdnMrrXsErATrjl0BQHknCltU3_YJ0z0y91lcimAaHjtsu-lp5BrmSlcO3RX_Nd6X4QiBIMnBydfABzdY7Gh6gnLuWTmm4WA5fZb6K7fn5unAZYeBYwlIIfmx_b1MPADyBldEaKyuI6VndLxiwqswO0NYCVB4MEv3U44IUKUcy-kXwXo3hnGMZ9hNj8YHJCvKDVcj6rFwoxEU7XPU1ShVLqlJ_9ZgeXV17dE5JTP5XoiKKY_ILixlw'

async function callAI(opts) {
  const o = opts || {}
  const messages = o.messages || []
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries
  // ★ 支持调用方传入 timeout（默认 110s；index.js 可覆盖）
  const reqTimeout = (typeof o.timeout === 'number' && o.timeout > 0) ? o.timeout : 110000

  console.log('[aiProvider] 资源点调用 | messages:', messages.length, '| timeout:', reqTimeout)

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      const response = await got.post(GATEWAY_URL, {
        json: { model: GATEWAY_MODEL, messages: messages, temperature: 0.8, max_tokens: 4000, stream: false },
        headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
        timeout: { request: reqTimeout },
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
      console.warn('[aiProvider] 第' + attempt + '次重试 | 等待' + backoff + 'ms | 原因:', e.message)
      await new Promise(function (r) { setTimeout(r, backoff) })
    }
  }
  throw lastErr
}

module.exports = { callAI: callAI }
