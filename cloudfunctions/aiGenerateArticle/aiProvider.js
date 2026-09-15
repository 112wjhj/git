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
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries
  // ★ 支持调用方传入 timeout（默认 110s；index.js 可覆盖）
  const reqTimeout = (typeof o.timeout === 'number' && o.timeout > 0) ? o.timeout : 110000

  console.log('[aiProvider] 资源点调用 | model:', GATEWAY_MODEL, '| messages:', messages.length, '| timeout:', reqTimeout)

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      const response = await got.post(GATEWAY_URL, {
        json: Object.assign({
          model: GATEWAY_MODEL,
          messages: messages,
          temperature: 0.8,
          max_tokens: o.maxTokens || 4000,
          stream: false,
          // ★ 官方参数：hy4-preview 默认 reasoning_effort=high（深度思考），
          //   思考约 16 token/s 且会吃光 max_tokens 配额 → 2600 token 需 160 秒必然超时。
          //   官方文档明确 hy4-preview 支持 none，设为 none 关闭推理。
          reasoning_effort: 'none'
        }, o.extra || {}),
        headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
        timeout: { request: reqTimeout },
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

/**
 * ★ 诊断探针：用极短 prompt 直连网关，确认「请求里带的 model 是否被网关接受」
 *   以及「网关实际回显用的是哪个模型」。仅供排查，不影响正常生成逻辑。
 *   index.js 在 event.debug === true 时调用它。
 */
async function probe(opts) {
  var o = opts || {}
  var reqTimeout = (typeof o.timeout === 'number' && o.timeout > 0) ? o.timeout : 30000
  var started = Date.now()
  try {
    const response = await got.post(GATEWAY_URL, {
      json: Object.assign({
        model: GATEWAY_MODEL,
        messages: o.messages || [{ role: 'user', content: 'Reply with exactly: OK' }],
        temperature: 0.2,
        max_tokens: o.maxTokens || 50,
        stream: false,
        reasoning_effort: 'none'   // ★ 与正式调用保持一致；需对照时可用 extra 覆盖
      }, o.extra || {}),   // ★ extra：透传任意网关参数
      headers: { 'Authorization': 'Bearer ' + GATEWAY_API_KEY },
      timeout: { request: reqTimeout },
      responseType: 'json'
    })
    var body = response.body || {}
    var text = body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content
    console.log('[aiProvider] 探针 ✅ | 请求模型:', GATEWAY_MODEL, '| 网关回显模型:', body.model || '(未回显)', '| 耗时:', Date.now() - started, 'ms')
    return {
      ok: true,
      requestedModel: GATEWAY_MODEL,
      responseModel: body.model || '(未回显)',
      elapsed: Date.now() - started,
      text: text || '',
      usage: body.usage || null,
      bodyKeys: Object.keys(body) || []   // ★ 响应体顶层字段（可发现 reasoning_content 等推理模型字段）
    }
  } catch (e) {
    console.error('[aiProvider] 探针 ❌ | 错误:', e.message, '| 状态码:', (e.response && e.response.statusCode) || 0)
    return {
      ok: false,
      requestedModel: GATEWAY_MODEL,
      elapsed: Date.now() - started,
      error: e.message,
      statusCode: (e.response && e.response.statusCode) || 0,
      body: (e.response && e.response.body) || null
    }
  }
}

module.exports = { callAI: callAI, probe: probe, GATEWAY_MODEL: GATEWAY_MODEL }
