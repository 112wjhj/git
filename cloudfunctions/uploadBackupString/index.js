/**
 * 云函数：备份字符串直传（本地存储不足时降级方案）
 * ────────────────────────────────────────────────
 * ★ 职责：接收客户端传来的备份 JSON 字符串，直接上传云存储
 *   适用场景：backupService.backup() 无法写本地临时文件 / devtools 路径异常时降级调用
 *
 * ★ 依赖：wx-server-sdk
 * ★ 权限：需在云存储 backup/ 目录有写权限
 *
 * ★ filename 参数（v2.2）：多文件备份支持
 *   核心 backup.json 之外，文章历史走 articles.json、语境练习场学习流走 sessions.json，
 *   各自独立上传（避免大内容撑爆核心备份的 1MB 直传上限）。
 *   仅接受白名单文件名，路径由服务端按 openid 生成，不信任客户端传入路径。
 *
 * ★ 注意：wx-server-sdk 的 cloud.uploadFile 只支持 fileContent（Buffer / ReadStream），
 *         不支持 filePath；传 filePath 会被忽略，fileContent 变成 undefined，
 *         报 "Type of fileContent must be fs.ReadStream instead of undefined"。
 *         所以这里直接传 Buffer，不写临时文件。
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// ★ 允许的文件名白名单（防止任意路径写入）
const SAFE_FILENAMES = { 'backup.json': 1, 'articles.json': 1, 'sessions.json': 1 }

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext()
  const openid = wxCtx.OPENID
  const { content } = event
  const filename = SAFE_FILENAMES[event.filename] ? event.filename : 'backup.json'

  if (!openid) return { ok: false, error: 'no openid' }
  if (!content) {
    return { ok: false, error: 'missing content' }
  }
  // ★ 路径由服务端按 openid 生成，不信任客户端传入路径
  const cloudPath = 'backup/' + openid + '/' + filename

  try {
    const buffer = Buffer.from(content, 'utf8')
    const upRes = await cloud.uploadFile({
      cloudPath: cloudPath,
      fileContent: buffer
    })
    if (upRes && upRes.fileID) {
      console.log('[uploadBackupString] ✅ 上传成功:', upRes.fileID, '| 文件:', filename, '| 大小:', buffer.length, '字节')
      return { ok: true, fileID: upRes.fileID }
    }
    return { ok: false, error: 'uploadFile returned no fileID' }
  } catch (e) {
    console.error('[uploadBackupString] ❌ 失败:', e.message || String(e))
    return { ok: false, error: e.message || String(e) }
  }
}
