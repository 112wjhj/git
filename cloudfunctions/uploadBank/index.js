// 云函数：接收文件内容，上传到云存储（不包含任何大文件）
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event) => {
  if (!event || !event.action) {
    return { ok: false, error: 'no action' }
  }

  if (event.action === 'ping') {
    return { ok: true, msg: 'pong', time: Date.now() }
  }

  // 单个文件上传：客户端传 base64 内容过来
  if (event.action === 'uploadOne') {
    const { bankId, contentBase64 } = event
    if (!bankId || !contentBase64) {
      return { ok: false, error: '缺少参数 bankId 或 contentBase64' }
    }

    const start = Date.now()
    const fileName = bankId + '.json'
    console.log(`[${bankId}] 收到内容，大小 ${(contentBase64.length / 1024).toFixed(0)}KB`)

    try {
      const res = await cloud.uploadFile({
        cloudPath: `cloudBanks/${fileName}`,
        fileContent: Buffer.from(contentBase64, 'base64')
      })
      const s = ((Date.now() - start) / 1000).toFixed(1)
      console.log(`[${bankId}] ✅ ${s}s`)
      return { ok: true, fileID: res.fileID, elapsed: s + 's' }
    } catch (e) {
      const msg = e.message || e.errMsg || String(e)
      console.error(`[${bankId}] ❌ ${msg}`)
      return { ok: false, error: msg }
    }
  }

  return { ok: false, error: 'unknown action' }
}