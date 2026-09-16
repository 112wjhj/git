// 初始化云函数：上传所有词库到云存储，返回 fileID 映射
// 此云函数只需运行一次
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// 需要上传的词库文件列表（这些文件都在 banks/ 目录中）
const FILES = [
  '_index',
  'cet4',       'cet4_examples',
  'cet6',       'cet6_examples',
  'gaokao',     'gaokao_examples',
  'ky',         'ky_examples',
  'zhuanba',    'zhuanba_examples',
  'zhuansi',    'zhuansi_examples',
  'ielts',      'ielts_examples',
  'toefl',      'toefl_examples',
  'b1',         'b1_examples',
  'b2',         'b2_examples',
  'c1',         'c1_examples',
  'c2',         'c2_examples',
  'gaozhikao',  'gaozhikao_examples',
  'zhongkao',   'zhongkao_examples',
  'xiaoxue',    'xiaoxue_examples',
  'xiaoxue_core', 'xiaoxue_core_examples',
  'pets3',
  'zhuanshengben','zhuanshengben_examples',
  'xuewei',     'xuewei_examples',

  'bswx'
]

/** 分批并行上传，4 个一批，避免超时 */
async function uploadInBatches(items, batchSize) {
  const results = []
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize)
    console.log(`[initBanks] 批次 ${Math.floor(i / batchSize) + 1}: ${batch.map(b => b.id).join(', ')}`)
    const batchResults = await Promise.allSettled(
      batch.map(async (item) => {
        const { id, jsonStr } = item
        console.log(`[initBanks] 上传: ${id} (${(jsonStr.length / 1024).toFixed(0)}KB)`)
        const res = await cloud.uploadFile({
          cloudPath: `cloudBanks/${id}.json`,
          fileContent: Buffer.from(jsonStr, 'utf8')
        })
        console.log(`[initBanks] ✅ ${id}: ${res.fileID}`)
        return { id, fileID: res.fileID }
      })
    )
    for (const r of batchResults) {
      results.push(r.status === 'fulfilled' ? r.value : { id: '?', error: r.reason?.message || String(r.reason) })
    }
  }
  return results
}

exports.main = async (event) => {
  // ★ 静态数据分发（基础词表/音节表/词根词缀，主包瘦身移出，均 <250KB 无需分片）
  if (event && event.action === 'getStaticData') {
    const STATIC_FILES = {
      basicWords: 'basic_word_map',
      syllables: 'syllables_map',
      etymology: 'etymology_map'
    }
    const fileId = STATIC_FILES[event.name]
    if (!fileId) return { ok: false, error: 'unknown name: ' + event.name }
    try {
      const data = require('./banks/' + fileId + '.json')
      console.log('[initBanks] 静态数据分发:', event.name, Object.keys(data).length, '条')
      return { ok: true, name: event.name, count: Object.keys(data).length, data }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  // 公共例句库：分片返回（避免云函数 1MB 响应限制，仅首屏调用一次）
  if (event && event.action === 'getCommonExamples') {
    try {
      const chunk = event.chunk || 0
      const CHUNK_SIZE = 6400
      const data = require('./banks/_common_examples.json')
      const keys = Object.keys(data)
      const start = chunk * CHUNK_SIZE
      const end = Math.min(start + CHUNK_SIZE, keys.length)
      if (start >= keys.length) return { ok: false, error: 'chunk out of range' }
      const result = {}
      for (let i = start; i < end; i++) result[keys[i]] = data[keys[i]]
      console.log('[initBanks] 公共例句 chunk', chunk, ':', start, '-', end, '(', Object.keys(result).length, '条 )')
      return {
        ok: true,
        chunk,
        totalEntries: keys.length,
        start, end,
        count: Object.keys(result).length,
        data: result
      }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  console.log('[initBanks] 开始初始化，共', FILES.length, '个文件')

  // ★ 安全修复（审计 数据管理域 G-4）：全量上传是管理操作，仅限管理员（环境变量 ADMIN_OPENIDS）。
  //   只读 action（getStaticData/getCommonExamples）保持对客户端开放。
  const callerOpenid = cloud.getWXContext().OPENID || ''
  const ADMIN_OPENIDS = (process.env.ADMIN_OPENIDS || '').split(',').map(function (s) { return s.trim() }).filter(Boolean)
  if (ADMIN_OPENIDS.indexOf(callerOpenid) < 0) {
    // ★ 日志与返回值都带上诊断信息（审计 G-4 的权限校验保持不变，只是把"为什么被拒"说清楚）
    console.warn('[initBanks] 拒绝全量上传 | 调用方 openid=「' + (callerOpenid || '(空)') + '」 | 白名单条数=' + ADMIN_OPENIDS.length)
    if (!callerOpenid) {
      console.warn('[initBanks] 原因：调用方没有 openid —— 常见于在云控制台用「云端测试」触发，该入口不携带 openid。请改为在小程序侧调用：wx.cloud.callFunction({ name: "initBanks" })')
    } else if (!ADMIN_OPENIDS.length) {
      console.warn('[initBanks] 原因：本函数没读到 ADMIN_OPENIDS 环境变量（注意：开发者工具"上传并部署"不会设置环境变量，需在云开发控制台→云函数→initBanks→配置里手动添加）')
    } else {
      console.warn('[initBanks] 原因：调用方 openid 不在白名单里 —— 复制上面这个 openid 填进 ADMIN_OPENIDS 即可（多个用英文逗号）')
    }
    return {
      ok: false,
      error: '无权限',
      reason: !callerOpenid ? 'no-openid' : (ADMIN_OPENIDS.length ? 'not-in-whitelist' : 'no-env-var'),
      callerOpenid: callerOpenid,
      adminCount: ADMIN_OPENIDS.length
    }
  }

  // 预加载所有 JSON
  const items = []
  for (const id of FILES) {
    try {
      const data = require('./banks/' + id + '.json')
      const jsonStr = JSON.stringify(data)
      items.push({ id, jsonStr })
    } catch (e) {
      console.error(`[initBanks] ❌ 加载失败 ${id}:`, e.message || e)
    }
  }

  console.log(`[initBanks] 已加载 ${items.length} 个文件，开始上传...`)
  const results = await uploadInBatches(items, 4)

  const fileMap = {}
  const errors = []
  for (const r of results) {
    if (r.fileID) {
      fileMap[r.id] = r.fileID
    } else {
      errors.push(r)
    }
  }

  console.log(`[initBanks] 完成: ${Object.keys(fileMap).length}/${FILES.length}`)
  return {
    ok: true,
    fileMap,
    stats: { uploaded: Object.keys(fileMap).length, failed: errors.length },
    errors: errors.length > 0 ? errors : undefined
  }
}
