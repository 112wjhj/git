/**
 * 云函数：备份字符串直传（本地存储不足时降级方案）
 * ─────────────────────────────
 * ★ 职责：接收客户端传来的备份 JSON 字符串，写入临时文件后上传云存储
 *   适用场景：backupService.backup() 写本地临时文件失败时降级调用
 *
 * ★ 依赖：wx-server-sdk
 * ★ 权限：需在云存储 backup/ 目录有写权限
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext()
  const openid = wxCtx.OPENID
  const { content, cloudPath } = event

  if (!openid) return { ok: false, error: 'no openid' }
  if (!content || !cloudPath) {
    return { ok: false, error: 'missing content or cloudPath' }
  }

  try {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const tmpFile = path.join(os.tmpdir(), 'backup_' + openid + '_' + Date.now() + '.json')

    // 1. 字符串写入临时文件
    fs.writeFileSync(tmpFile, content, 'utf-8')
    console.log('[uploadBackupString] 临时文件已写:', tmpFile, '| 大小:', content.length, '字节')

    // 2. 上传云存储
    const upRes = await cloud.uploadFile({
      cloudPath: cloudPath,
      filePath: tmpFile
    })

    // 3. 删除临时文件
    try { fs.unlinkSync(tmpFile) } catch (e) {}

    if (upRes && upRes.fileID) {
      console.log('[uploadBackupString] ✅ 上传成功:', upRes.fileID)
      return { ok: true, fileID: upRes.fileID }
    }
    return { ok: false, error: 'uploadFile returned no fileID' }
  } catch (e) {
    console.error('[uploadBackupString] ❌ 失败:', e.message || String(e))
    return { ok: false, error: e.message || String(e) }
  }
}
