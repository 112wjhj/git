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

    const res = await cloud.downloadFile({ fileID })
    if (res.statusCode !== 200) {
      return { ok: false, error: '状态码 ' + res.statusCode }
    }
    const content = res.fileContent.toString('utf8')
    const data = JSON.parse(content)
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
