/**
 * 通用大模型调用封装（纯资源点版）
 * ─────────────────────────────
 * ★ 直接走 HTTP 网关（云资源点），稳定可控
 * ★ 超时：单次 30s，重试 2 次，指数退避 2s → 4s
 * ★ API Key：环境变量 HUNYUAN_API_KEY
 */
const got = require('got')

const GATEWAY_URL = 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'
const GATEWAY_MODEL = 'hy4-preview'
const GATEWAY_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY

async function callAI(opts) {
  if (!GATEWAY_API_KEY) throw new Error('未配置 HUNYUAN_API_KEY 环境变量')
  const o = opts || {}
  const messages = o.messages || []
  // ★ 不重试（云函数超时 60s 硬限制：重试会耗尽时间被截断，不如一次到位）
  const maxRetries = 0

  console.log('[aiProvider] 资源点调用 | messages:', messages.length)

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      const response = await got.post(GATEWAY_URL, {
        json: {
          model: GATEWAY_MODEL,
          messages: messages,
          temperature: 0.8,
          max_tokens: o.maxTokens || 2200,
          stream: false,
          // ★ 官方参数：hy4-preview 默认 reasoning_effort=high（深度思考）会导致生成超时，
          //   官方文档明确 hy4-preview 支持 none，设为 none 关闭推理
          reasoning_effort: 'none'
        },
        headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
        // ★ 55 秒内必须返回（微信云开发云函数默认超时上限 60s：留 5s 给 catch/写 DB/返回）
        timeout: { request: 55000 },
        responseType: 'json'
      })
      var elapsed = Date.now() - startTime
      var text = response.body && response.body.choices && response.body.choices[0] && response.body.choices[0].message && response.body.choices[0].message.content
      if (!text) throw new Error('AI 返回为空')
      console.log('[aiProvider] 资源点 ✅ 成功 | 耗时:', elapsed + 'ms | 文本长度:', text.length, '| 模型:', (response.body && response.body.model) || '(响应未回显 model)')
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
