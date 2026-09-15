// 云函数：代理下载词库 JSON（绕过客户端权限问题）
// ★ 大词库自动分块返回，每块 ≤ 2500 词，单块响应 < 500KB
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const CHUNK_SIZE = 2500

// ★ fileID 前缀缓存：cloud://ENV.BUCKET/cloudBanks/
//   首次调用用一次探测上传拿到真实前缀后缓存到模块级变量，
//   后续调用直接拼接，避免每次下载都产生云存储写操作
let _fileIDPrefix = null

async function _getFileIDPrefix() {
  if (_fileIDPrefix) return _fileIDPrefix
  const probe = await cloud.uploadFile({
    cloudPath: 'cloudBanks/_probe_bank.json',
    fileContent: Buffer.from('{"t":' + Date.now() + '}')
  })
  const m = probe.fileID.match(/^(cloud:\/\/[^/]+\/cloudBanks\/)[^/]+\.json$/)
  if (!m) throw new Error('无法解析探测 fileID: ' + probe.fileID)
  _fileIDPrefix = m[1]
  return _fileIDPrefix
}

// ★ 云成本审计：模块级缓存「已解析的词库数据」。
//   原来每个分块请求都会把整份词库文件完整下载 + JSON.parse 一遍
//   （zhuanba 5 块 = 5 × 2.07MB 下载与解析），热实例内完全没必要重复。
//   TTL 10 分钟：词库数据修订由前端版本号机制（BANK_DATA_VERSION / BANK_CACHE_VERSIONS）
//   触发重新下载，因此缓存短暂过期不会导致用户拿到旧数据。
const _bankCache = {}
const BANK_CACHE_TTL = 10 * 60 * 1000
const BANK_CACHE_MAX = 3   // ★ 只保留最近 3 个词库，避免热实例内存无限增长

async function _loadBankData(fileID, bankId) {
  const hit = _bankCache[bankId]
  if (hit && hit.fileID === fileID && (Date.now() - hit.ts) < BANK_CACHE_TTL) {
    hit.ts = Date.now()
    console.log('[getBank] 命中内存缓存:', bankId)
    return hit.data
  }
  const res = await cloud.downloadFile({ fileID })
  if (res.statusCode !== 200) throw new Error('状态码 ' + res.statusCode)
  const data = JSON.parse(res.fileContent.toString('utf8'))
  const keys = Object.keys(_bankCache)
  if (keys.length >= BANK_CACHE_MAX) {
    // 淘汰最久未使用的那个
    let oldest = keys[0]
    for (const k of keys) if ((_bankCache[k].ts || 0) < (_bankCache[oldest].ts || 0)) oldest = k
    delete _bankCache[oldest]
  }
  _bankCache[bankId] = { ts: Date.now(), fileID: fileID, data: data }
  return data
}

exports.main = async (event) => {
  const { bankId, chunkIndex, fileID: eventFileID } = event
  if (!bankId) return { ok: false, error: '缺少 bankId' }

  const idx = typeof chunkIndex === 'number' ? chunkIndex : 0

  try {
    // ★ 优先使用前端传入的 fileID（零云存储写操作）；
    //   未传或格式不符时首次探测一次并缓存前缀，之后直接拼接
    let fileID = null
    if (typeof eventFileID === 'string' && eventFileID.startsWith('cloud://') && eventFileID.endsWith('/cloudBanks/' + bankId + '.json')) {
      fileID = eventFileID
    } else {
      fileID = await _getFileIDPrefix() + bankId + '.json'
    }
    console.log('[getBank] 下载 →', fileID)

    const data = await _loadBankData(fileID, bankId)
    const allWords = data.words || []
    const totalCount = allWords.length
    const totalChunks = Math.ceil(totalCount / CHUNK_SIZE)

    if (idx >= totalChunks) {
      return { ok: false, error: `chunkIndex ${idx} 超出范围 (共 ${totalChunks} 块)` }
    }

    const start = idx * CHUNK_SIZE
    const end = Math.min(start + CHUNK_SIZE, totalCount)
    const chunkWords = allWords.slice(start, end)

    console.log('[getBank]', bankId, `块 ${idx + 1}/${totalChunks}`, start, '–', end, `(${chunkWords.length} 词)`)

    return {
      ok: true,
      bankId,
      name: data.name,
      totalCount,
      totalChunks,
      chunkIndex: idx,
      words: chunkWords
    }
  } catch (e) {
    console.error('[getBank] ❌', bankId, e.message || String(e))
    return { ok: false, error: e.message || String(e) }
  }
}
