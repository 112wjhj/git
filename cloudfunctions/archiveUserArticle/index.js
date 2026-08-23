/**
 * 云函数：AI 文章归档（云端化本地 qb_ai_article_history 的旧文章）
 * ─────────────────────────────
 * ★ 职责：
 *   1. archive：把单篇 AI 文章归档到云端 user_articles 集合
 *   2. list：分页拉取已归档文章列表（按 createdAt 倒序）
 *   3. get：拉取单篇完整内容（历史回看时）
 *
 * ★ 集合：user_articles
 * ★ 权限：仅创建者可读写（_openid 自动注入）
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const col = db.collection('user_articles')

exports.main = async (event, context) => {
  const wxCtx = cloud.getWXContext()
  const openid = wxCtx.OPENID
  if (!openid) return { ok: false, error: 'no openid' }

  const { action, article, archivedId, limit, skip, bankId } = event

  // ① 归档单篇
  if (action === 'archive' && article) {
    try {
      const doc = Object.assign({}, article, {
        _openid: openid,
        archivedAt: Date.now()
      })
      const res = await col.add({ data: doc })
      return { ok: true, archivedId: res._id }
    } catch (e) {
      console.error('[archiveUserArticle] archive 失败:', e.message || String(e))
      return { ok: false, error: e.message || String(e) }
    }
  }

  // ② 拉取归档列表（分页，轻量字段）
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
          title: true,
          genre: true,
          genreKey: true,
          date: true,
          createdAt: true,
          hasNotes: true,
          bankId: true
        })
        .get()
      return { ok: true, total: cnt.total, list: list.data }
    } catch (e) {
      console.error('[archiveUserArticle] list 失败:', e.message)
      return { ok: false, error: e.message }
    }
  }

  // ③ 拉取单篇完整内容
  if (action === 'get' && archivedId) {
    try {
      // ★ P1-10 修复：归属校验（IDOR）——只能读取自己归档的文章
      const openid = cloud.getWXContext().OPENID
      const res = await col.where({ _id: archivedId, _openid: openid }).limit(1).get()
      const item = res.data && res.data[0]
      if (!item) return { ok: false, error: '文章不存在或无权限' }
      return { ok: true, article: item }
    } catch (e) {
      console.error('[archiveUserArticle] get 失败:', e.message)
      return { ok: false, error: e.message }
    }
  }

  // ④ 删除单篇（用户主动删除归档文章时）
  if (action === 'delete' && archivedId) {
    try {
      // ★ P1-10 修复：归属校验（IDOR）——只能删除自己归档的文章
      const openid = cloud.getWXContext().OPENID
      const delRes = await col.where({ _id: archivedId, _openid: openid }).remove()
      if (!delRes || !delRes.stats || delRes.stats.removed === 0) {
        return { ok: false, error: '文章不存在或无权限' }
      }
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e.message }
    }
  }

  return { ok: false, error: 'invalid action' }
}
