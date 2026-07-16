/**
 * 通用大模型调用封装（got 版）
 * ─────────────────────────────
 * 使用 got@11（CommonJS），API Key 从环境变量读取
 *
 * ★ 当前供应商：腾讯混元（经微信云开发 AI 网关，OpenAI 兼容）
 * ★ 免费额度绑定云开发环境 cloud1-d8gj73kil262dd09a
 * ★ 超时：单次 25s，重试 2 次，指数退避 2s → 4s
 * ★ 日志：全链路记录请求/响应/耗时
 * ★ API Key：环境变量 HUNYUAN_API_KEY
 */
const got = require('got')

// ====== 供应商配置 ======
const PROVIDERS = {
  hunyuan: {
    name: '混元',
    // ★ 微信云开发 AI 网关（OpenAI 兼容），免费额度绑定云开发环境
    url: 'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions',
    model: 'hy3',
    // ★ API Key 优先读环境变量 HUNYUAN_API_KEY，回退到内置值
    apiKey: process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY || 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjlkMWRjMzFlLWI0ZDAtNDQ4Yi1hNzZmLWIwY2M2M2Q4MTQ5OCJ9.eyJhdWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJleHAiOjI1MzQwMjMwMDc5OSwiaWF0IjoxNzg0MTg5MTU0LCJhdF9oYXNoIjoidWxzVTFQWERTQ1NVblFUcmZtUFVydyIsInByb2plY3RfaWQiOiJjbG91ZDEtZDhnajcza2lsMjYyZGQwOWEiLCJtZXRhIjp7InBsYXRmb3JtIjoiQXBpS2V5In0sImFkbWluaXN0cmF0b3JfaWQiOiIyMDYyNzg3MjU3MjcyOTQyNTkzIiwidXNlcl90eXBlIjoiIiwiY2xpZW50X3R5cGUiOiJjbGllbnRfc2VydmVyIiwiaXNfc3lzdGVtX2FkbWluIjp0cnVlfQ.MBRM9A8cCLssDqMeopcD8IJy_EYBfF5TSmerjvQPdNbJCZpu-T0FEcd0cer5j1NMkLWTcSvPv0_iWmFjBvFLW_Y71eSCq74w-8ul3DZ-5TDqDdjO5JQVwW1BGP5kG2oqwUR4KlKf8ToMyOjVfbY--fYrqq8RqXERA1WGXxyzt_8Pbl0U5V56KsapjkFULeV96JTIy9v7xukcbDVhedJ9q2i56oNXarUEHRDkru6MfvMtZG3F__bgJibE3RB0KAnl6CTqyGDCp2pgZNlP1x-EIu40tSBB6cviUPS6skkPuuhqa2cWsguNeVX42Lnl29Ujm5TCvf9G-o5DrF_Ub_PqJg'
  }
}

/**
 * 调用大模型，返回纯文本响应
 * @param {Object} opts
 * @param {string}   [opts.provider='hunyuan']
 * @param {Array}    opts.messages   - [{role, content}]
 * @param {number}   [opts.timeout=25000]  - 单次请求超时 ms
 * @param {number}   [opts.maxRetries=2]   - 失败重试次数
 * @param {number}   [opts.temperature=0.8]
 * @returns {Promise<string>} 模型输出文本
 */
async function callAI(opts) {
  const o = opts || {}
  const provider = o.provider || 'hunyuan'
  const messages = o.messages || []
  const timeout = o.timeout || 25000
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries
  const temperature = o.temperature == null ? 0.8 : o.temperature

  const cfg = PROVIDERS[provider] || PROVIDERS.hunyuan
  // ★ 混元网关不保证支持 response_format，改为靠 prompt 约束 + parseJSON 容错
  const reqBody = {
    model: cfg.model,
    messages: messages,
    temperature: temperature,
    max_tokens: 4000,
    stream: false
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
