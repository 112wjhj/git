/**
 * 通用大模型调用封装（got 版）
 * ─────────────────────────────
 * 使用 got@11（CommonJS），API Key 从环境变量读取
 *
 * ★ 超时：单次 25s，重试 2 次，指数退避 2s → 4s
 * ★ 日志：全链路记录请求/响应/耗时
 */
const got = require('got')

// ====== 供应商配置 ======
const PROVIDERS = {
  deepseek: {
    name: 'DeepSeek',
    url: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    // ★ API Key 优先读环境变量 AI_API_KEY，回退到内置值
    apiKey: process.env.AI_API_KEY || process.env.DEEPSEEK_API_KEY || 'sk-18e419d036cd47d18933c7c03290f189'
  }
}

/**
 * 调用大模型，返回纯文本响应
 * @param {Object} opts
 * @param {string}   [opts.provider='deepseek']
 * @param {Array}    opts.messages   - [{role, content}]
 * @param {number}   [opts.timeout=25000]  - 单次请求超时 ms
 * @param {number}   [opts.maxRetries=2]   - 失败重试次数
 * @param {number}   [opts.temperature=0.8]
 * @returns {Promise<string>} 模型输出文本
 */
async function callAI(opts) {
  const o = opts || {}
  const provider = o.provider || 'deepseek'
  const messages = o.messages || []
  const timeout = o.timeout || 25000
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries
  const temperature = o.temperature == null ? 0.8 : o.temperature

  const cfg = PROVIDERS[provider] || PROVIDERS.deepseek
  const reqBody = {
    model: cfg.model,
    messages: messages,
    temperature: temperature,
    max_tokens: 4000,
    stream: false,
    response_format: { type: 'json_object' }
  }

  console.log('[aiProvider] 请求准备 | model:', cfg.model,
    '| messages:', messages.length,
    '| timeout:', timeout + 'ms',
    '| maxRetries:', maxRetries)

  // ★ 带指数退避的重试
  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      console.log('[aiProvider] HTTP请求开始 →', cfg.url)

      const response = await got.post(cfg.url, {
        json: reqBody,
        headers: { 'Authorization': 'Bearer ' + cfg.apiKey },
        timeout: { request: timeout },
        responseType: 'json'
      })

      var elapsed = Date.now() - startTime
      console.log('[aiProvider] HTTP响应 | status:', response.statusCode,
        '| 耗时:', elapsed + 'ms')

      var text = response.body &&
        response.body.choices &&
        response.body.choices[0] &&
        response.body.choices[0].message &&
        response.body.choices[0].message.content

      if (!text) {
        console.error('[aiProvider] 返回为空 | 响应:', JSON.stringify(response.body).slice(0, 500))
        throw new Error('AI 返回为空')
      }

      console.log('[aiProvider] ✅ 成功 | 文本长度:', text.length,
        '| 前100字:', text.slice(0, 100))
      return text
    } catch (e) {
      lastErr = e
      attempt++
      if (attempt > maxRetries) {
        console.error('[aiProvider] 最终失败 | 共重试', maxRetries, '次 | 错误:', e.message)
        break
      }
      // 不可重试的错误（如 401 认证失败）直接退出
      var statusCode = e.response && e.response.statusCode
      if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
        console.error('[aiProvider] 不可重试 HTTP', statusCode, ':', e.message)
        break
      }
      var backoff = 2000 * Math.pow(2, attempt - 1)
      console.warn('[aiProvider] 第' + attempt + '次重试 | 等待' + backoff + 'ms | 原因:', e.message)
      await new Promise(function (r) { setTimeout(r, backoff) })
    }
  }
  throw lastErr
}

module.exports = { callAI: callAI, PROVIDERS: PROVIDERS }
