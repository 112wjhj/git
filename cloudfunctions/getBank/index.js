// 云函数：代理下载词库 JSON（绕过客户端权限问题）
// ★ 大词库自动分块返回，每块 ≤ 2500 词，单块响应 < 500KB
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const CHUNK_SIZE = 2500

exports.main = async (event) => {
  const { bankId, chunkIndex } = event
  if (!bankId) return { ok: false, error: '缺少 bankId' }

  const idx = typeof chunkIndex === 'number' ? chunkIndex : 0

  try {
    // 上传探测文件获取真实 fileID 格式
    const probe = await cloud.uploadFile({
      cloudPath: 'cloudBanks/_probe_bank.json',
      fileContent: Buffer.from('{"t":' + Date.now() + '}')
    })
    const fileID = probe.fileID.replace('_probe_bank.json', bankId + '.json')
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
