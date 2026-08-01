/**
 * 通用大模型调用封装（DeepSeek 版）
 * ─────────────────────────────
 * ★ 使用 DeepSeek API（OpenAI 兼容格式）
 * ★ 并发默认 10-30，稳定性高
 * ★ 超时：单次 60s，重试 2 次，指数退避 2s → 4s
 * ★ API Key：环境变量 DEEPSEEK_API_KEY
 */
const https = require('https')

const DEEPSEEK_URL = 'api.deepseek.com'
const DEEPSEEK_PATH = '/v1/chat/completions'
const DEEPSEEK_MODEL = 'deepseek-chat'

/**
 * 调用 DeepSeek API，返回纯文本响应
 * @param {Object} opts
 * @param {Array}    opts.messages   - [{role, content}]
 * @param {number}   [opts.timeout=60000]
 * @param {number}   [opts.maxRetries=2]
 * @param {number}   [opts.temperature=0.8]
 * @returns {Promise<string>} 模型输出文本
 */
async function callAI(opts) {
  const o = opts || {}
  const messages = o.messages || []
  const timeout = o.timeout || 60000
  const maxRetries = o.maxRetries == null ? 2 : o.maxRetries
  const temperature = o.temperature == null ? 0.8 : o.temperature
  const apiKey = process.env.DEEPSEEK_API_KEY || 'sk-1fbdef133afd4008bd355308b1653b3a'

  const reqBody = JSON.stringify({
    model: DEEPSEEK_MODEL,
    messages: messages,
    temperature: temperature,
    stream: false
  })

  console.log('[aiProvider] 请求准备 | model:', DEEPSEEK_MODEL,
    '| messages:', messages.length,
    '| timeout:', timeout + 'ms',
    '| maxRetries:', maxRetries)

  var attempt = 0
  var lastErr
  while (attempt <= maxRetries) {
    try {
      var startTime = Date.now()
      console.log('[aiProvider] DeepSeek请求开始 | model:', DEEPSEEK_MODEL)

      const text = await new Promise(function (resolve, reject) {
        var settled = false
        var timer = setTimeout(function () {
          if (!settled) { settled = true; reject(new Error('request timeout')) }
        }, timeout)

        const req = https.request({
          hostname: DEEPSEEK_URL,
          path: DEEPSEEK_PATH,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + apiKey
          }
        }, function (res) {
          var data = ''
          res.on('data', function (chunk) { data += chunk })
          res.on('end', function () {
            if (settled) return
            settled = true
            clearTimeout(timer)
            try {
              var parsed = JSON.parse(data)
              if (parsed.error) {
                reject(new Error(parsed.error.message || JSON.stringify(parsed.error)))
                return
              }
              if (!parsed.choices || !parsed.choices[0] || !parsed.choices[0].message) {
                reject(new Error('AI 返回格式异常: ' + data.slice(0, 200)))
                return
              }
              var content = parsed.choices[0].message.content
              // ★ 打印 Token 用量（费用监控）
              if (parsed.usage) {
                console.log('[aiProvider] Token用量：', parsed.usage.total_tokens,
                  '| prompt:', parsed.usage.prompt_tokens,
                  '| completion:', parsed.usage.completion_tokens)
              }
              resolve(content)
            } catch (e) {
              reject(new Error('JSON解析失败: ' + e.message + ' | raw: ' + data.slice(0, 200)))
            }
          })
        })

        req.on('error', function (e) {
          if (!settled) { settled = true; clearTimeout(timer); reject(e) }
        })

        req.write(reqBody)
        req.end()
      })

      var elapsed = Date.now() - startTime
      console.log('[aiProvider] 响应 | 耗时:', elapsed + 'ms | 文本长度:', text.length)

      if (!text) {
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
      var statusCode = e.response && e.response.statusCode
      if (statusCode && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
        console.error('[aiProvider] 不可重试 HTTP', statusCode, ':', e.message)
        break
      }
      var is429 = e.message && e.message.indexOf('429') >= 0
      var backoff = is429 ? 5000 : 2000 * Math.pow(2, attempt - 1)
      console.warn('[aiProvider] 第' + attempt + '次重试 | 等待' + backoff + 'ms | 原因:', e.message)
      await new Promise(function (r) { setTimeout(r, backoff) })
    }
  }
  throw lastErr
}

module.exports = { callAI: callAI }
