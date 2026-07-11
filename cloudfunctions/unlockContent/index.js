/**
 * 云函数：解锁内容（分享解锁 / 额度消耗）
 * ─────────────────────────────
 * 输入：{ action, contentType? }
 *   action='share'   → 【裂变解锁逻辑】分享好友免费 +1 篇额度
 *   action='consume' → 消耗一次生成额度（优先免费配额，其次分享额度）
 *
 * 输出：{ ok, remaining?: { freeUsed, shareUnlocks }, error? }
 *
 * ★ 云数据库集合：membership（与 checkMembership 共用）
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

var COL = 'membership'

exports.main = async function (event, context) {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  var action = event.action

  try {
    var queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    var rec = queryRes.data[0]
    if (!rec) {
      // 记录不存在 → 尝试创建一个免费记录后重读
      try {
        await db.collection(COL).add({
          data: {
            openid: openid, level: 'free',
            freeQuotaTotal: 1, freeQuotaUsed: 0,
            shareUnlocks: 0, coupon: null,
            createdAt: db.serverDate(), updatedAt: db.serverDate()
          }
        })
        var r = await db.collection(COL).where({ openid: openid }).limit(1).get()
        rec = r.data[0]
      } catch (e) {
        // 集合不存在 → 降级返回
        return { ok: false, error: 'no_collection', degraded: true }
      }
    }
    if (!rec) return { ok: false, error: 'record_not_found' }

    if (action === 'share') {
      // 【裂变解锁逻辑】分享好友免费解锁 1 篇
      var newShare = (rec.shareUnlocks || 0) + 1
      await db.collection(COL).where({ openid: openid }).update({
        data: { shareUnlocks: newShare, updatedAt: db.serverDate() }
      })
      return {
        ok: true,
        remaining: { freeUsed: rec.freeQuotaUsed || 0, shareUnlocks: newShare }
      }
    }

    if (action === 'consume') {
      var freeUsed = rec.freeQuotaUsed || 0
      var share = rec.shareUnlocks || 0
      var freeTotal = rec.freeQuotaTotal || 1

      // 优先消耗免费配额，其次分享额度
      if (freeUsed < freeTotal) {
        freeUsed++
        await db.collection(COL).where({ openid: openid }).update({
          data: { freeQuotaUsed: freeUsed, updatedAt: db.serverDate() }
        })
      } else if (share > 0) {
        share--
        await db.collection(COL).where({ openid: openid }).update({
          data: { shareUnlocks: share, updatedAt: db.serverDate() }
        })
      } else {
        return { ok: false, error: 'no_quota', remaining: { freeUsed: freeUsed, shareUnlocks: share } }
      }
      return { ok: true, remaining: { freeUsed: freeUsed, shareUnlocks: share } }
    }

    return { ok: false, error: '未知 action: ' + action }
  } catch (e) {
    console.error('[unlockContent] 异常:', e.message)
    return { ok: false, error: e.message }
  }
}
