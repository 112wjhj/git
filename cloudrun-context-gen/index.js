/**
 * 语境练习场 · 长文生成 worker（微信云托管 / CloudRun）
 * ─────────────────────────────────────────────
 * 职责：收云函数提交的「完整 messages」→ 调 hy4-preview 网关长时生成（无 60s 云函数限制）
 *      → 生成完存内存态，供云函数轮询 GET 取回。
 *
 * 接口：
 *   POST /gen      { taskId, messages, maxTokens? }   提交生成（立即返回 pending，后台跑）
 *   GET  /task?taskId=xxx                             查状态：{status:'pending'|'done'|'failed', data?}
 *   GET  /health                                      健康检查
 *
 * 鉴权：POST 必须带请求头 x-gen-key，值须等于环境变量 GEN_KEY（云函数侧同值）。
 * AI Key 走环境变量 AI_API_KEY / HUNYUAN_API_KEY，禁止写死在代码里。
 */
const http = require('http')
const got = require('got')

const PORT = process.env.PORT || 80
const GEN_KEY = process.env.GEN_KEY || ''                       // 内部调用密钥（云函数同值）
// AI Key 优先用调用方在请求头 x-api-key 带来的（云函数侧每次调用带，走 TLS），其次用自身环境变量
let AI_API_KEY = process.env.HUNYUAN_API_KEY || process.env.AI_API_KEY || ''
const GATEWAY_URL = process.env.AI_GATEWAY_URL ||
  'https://cloud1-d8gj73kil262dd09a.api.tcloudbasegateway.com/v1/ai/cloudbase/chat/completions'

const MODEL = 'hy4-preview'      // ★ 语境练习场用 hy4，worker 无 60s 限制可跑完整长文
const TASK_TTL = 20 * 60 * 1000  // 完成态保留 20 分钟，过后清理

const tasks = {}  // taskId -> { status, data, updatedAt }

// ===== 调 AI 网关（一次等到底，最长 200s）=====
async function runGeneration(taskId, messages, maxTokens) {
  try {
    const response = await got.post(GATEWAY_URL, {
      json: {
        model: MODEL,
        messages: messages,
        temperature: 0.8,
        max_tokens: maxTokens || 4000,
        stream: false,
        reasoning_effort: 'none'   // 关闭深度思考：文章创作 + 标注产出不需推理，保速度与稳定
      },
      headers: { 'Authorization': 'Bearer ' + AI_API_KEY },
      timeout: { request: 320000 },   // 最长等约 5 分钟（云托管无 60s 限制，兼容完整长文）
      responseType: 'json'
    })
    const body = response.body || {}
    const text = body.choices && body.choices[0] && body.choices[0].message && body.choices[0].message.content
    if (!text) throw new Error('AI 返回为空')
    console.log('[worker] ✅ done | task:', taskId, '| 耗时:', (Date.now() - tasks[taskId].startedAt), 'ms | 长度:', text.length)
    tasks[taskId] = Object.assign({}, tasks[taskId], { status: 'done', data: { raw: text }, updatedAt: Date.now() })
    } catch (e) {
    console.error('[worker] ❌ failed | task:', taskId, '| 错误:', e.message, '| 状态码:', (e.response && e.response.statusCode) || 0)
    tasks[taskId] = Object.assign({}, tasks[taskId], { status: 'failed', error: e.message, statusCode: (e.response && e.response.statusCode) || 0, updatedAt: Date.now() })
  }
}

// ===== 简易 JSON body 读取 =====
function readBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = []
    var size = 0
    req.on('data', function (c) { chunks.push(c); size += c.length; if (size > 2 * 1024 * 1024) { reject(new Error('body too large')); req.destroy() } })
    req.on('end', function () {
      try {
        var raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw ? JSON.parse(raw) : {})
      } catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

function send(res, code, obj) {
  const body = JSON.stringify(obj || {})
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(body)
}

const server = http.createServer(async function (req, res) {
  const url = req.url || '/'
  const method = req.method || 'GET'
  const path = url.split('?')[0]
  try {
    // 健康检查
    if (method === 'GET' && path === '/health') return send(res, 200, { ok: true, ts: Date.now() })

    // 查任务状态
    if (method === 'GET' && path === '/task') {
      const q = new URL(req.url, 'http://x').searchParams
      const taskId = q.get('taskId') || ''
      const t = tasks[taskId]
      if (!t) return send(res, 200, { status: 'notfound' })
      if (t.status === 'done') return send(res, 200, { status: 'done', data: t.data, meta: t.meta || null })
      if (t.status === 'failed') return send(res, 200, { status: 'failed', error: t.error })
      return send(res, 200, { status: 'pending' })
    }

    // 提交生成
    if (method === 'POST' && path === '/gen') {
      if (!GEN_KEY || req.headers['x-gen-key'] !== GEN_KEY) return send(res, 401, { error: 'unauthorized' })
      if (req.headers['x-api-key']) AI_API_KEY = req.headers['x-api-key']   // 云函数随请求带入（TLS 传输）
      const body = await readBody(req)
      const taskId = body.taskId || ('t_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8))
      const messages = body.messages
      if (!Array.isArray(messages) || messages.length === 0) return send(res, 400, { error: 'messages required' })
      if (tasks[taskId]) return send(res, 409, { error: 'task exists' })

      tasks[taskId] = { status: 'pending', startedAt: Date.now(), updatedAt: Date.now(), meta: body.meta || null }
      console.log('[worker] 📨 收到生成任务 | task:', taskId, '| messages:', messages.length, '| maxTokens:', body.maxTokens || 3000)
      // 后台执行，立即返回，不阻塞响应（容器常驻，进程不会退出）
      runGeneration(taskId, messages, body.maxTokens)
      return send(res, 200, { ok: true, taskId: taskId, status: 'pending' })
    }

    send(res, 404, { error: 'not found' })
  } catch (e) {
    send(res, 500, { error: e.message || 'internal error' })
  }
})

// 周期清理过期任务
setInterval(function () {
  var now = Date.now()
  for (var id in tasks) {
    if (now - tasks[id].updatedAt > TASK_TTL) delete tasks[id]
  }
}, 60 * 1000).unref()

server.listen(PORT, '0.0.0.0', function () {
  console.log('[worker] context-gen-worker 已启动 | port:', PORT, '| model:', MODEL, '| gateway:', GATEWAY_URL)
})
