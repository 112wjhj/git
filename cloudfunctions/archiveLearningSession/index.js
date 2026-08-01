/**
 * 云函数：学习流管理（全云端化）
 * ─────────────────────────────
 * ★ 职责：
 *   1. upsert：创建/更新 session（每一步同步调用）
 *   2. archive：归档完成的 session（兼容旧版，等同于 upsert）
 *   3. list：分页拉取历史 session 列表（轻量字段）
 *   4. get：拉取单个 session 完整内容（按需下载）
 *
 * ★ 集合：user_sessions
 * ★ 权限：仅创建者可读写（_openid 自动注入）
 * ★ upsert 语义：按 sessionId 查找，存在则更新，不存在则创建
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const col = db.collection('user_sessions')

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext()
  const openid = wxCtx.OPENID
  if (!openid) return { ok: false, error: 'no openid' }

  const { action, session, sessionId, bankId, limit, skip } = event

  // ① ★ upsert：创建/更新 session（每一步同步调用）
  if ((action === 'upsert' || action === 'archive') && session) {
    try {
      // 按 sessionId 查找已有记录
      const existing = await col.where({
        _openid: openid,
        sessionId: session.sessionId
      }).limit(1).get()

      const doc = Object.assign({}, session, {
        _openid: openid,
        updatedAt: Date.now()
      })

      if (existing.data && existing.data.length > 0) {
        // 更新已有记录
        const docId = existing.data[0]._id
        await col.doc(docId).update({ data: doc })
        return { ok: true, sessionId: session.sessionId, mode: 'update' }
      } else {
        // 创建新记录
        doc.archivedAt = Date.now()
        const res = await col.add({ data: doc })
        return { ok: true, sessionId: session.sessionId, mode: 'create', _id: res._id }
      }
    } catch (e) {
      console.error('[archiveLearningSession] upsert 失败:', e.message || String(e))
      return { ok: false, error: e.message || String(e) }
    }
  }

  // ② 拉取历史 session 列表（轻量字段）
  if (action === 'list') {
    try {
      const w = { _openid: openid }
      if (bankId) w.bankId = bankId
      const cnt = await col.where(w).count()
      const list = await col.where(w)
        .orderBy('createdAt', 'desc')
        .skip(skip || 0)
        .limit(limit || 20)
        .field({
          sessionId: true,
          bankId: true,
          status: true,
          createdAt: true,
          completedAt: true,
          currentStep: true,
          'article.title': true,
          'article.genre': true
        })
        .get()
      return { ok: true, total: cnt.total, list: list.data }
    } catch (e) {
      console.error('[archiveLearningSession] list 失败:', e.message)
      return { ok: false, error: e.message }
    }
  }

  // ③ 拉取单个 session 完整内容（按需下载）
  if (action === 'get' && sessionId) {
    try {
      const res = await col.where({ _openid: openid, sessionId: sessionId }).limit(1).get()
      return { ok: true, session: res.data[0] || null }
    } catch (e) {
      console.error('[archiveLearningSession] get 失败:', e.message)
      return { ok: false, error: e.message }
    }
  }

  return { ok: false, error: 'invalid action' }
}
