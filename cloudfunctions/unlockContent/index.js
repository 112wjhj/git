/**
 * 云函数：解锁内容（分享解锁 / 额度消耗）
 * ─────────────────────────────
 * 输入：{ action: 'share'|'consume' }
 *   share   → 【裂变解锁】分享好友，AI 短文试用 +1
 *   consume → 消耗 1 次试用额度（仅 shareUnlocks）
 *
 * 输出：{ ok, remaining?: { shareUnlocks }, error? }
 *
 * ★ 云数据库集合 membership（与 checkMembership 共用）
 * ★ 首发版已移除 freeQuota，consume 只扣 shareUnlocks
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const COL = 'membership'

exports.main = async function (event, context) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  const action = event.action

  try {
    const queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    let rec = queryRes.data[0]

    if (!rec) {
      // 记录不存在 → 尝试创建一个免费记录后重读
      try {
        await db.collection(COL).add({
          data: {
            openid: openid,
            level: 'free',
            expireAt: 0,
            bankUnlocks: {},
            shareUnlocks: 0,
            coupon: null,
            createdAt: db.serverDate(),
            updatedAt: db.serverDate()
          }
        })
        const r = await db.collection(COL).where({ openid: openid }).limit(1).get()
        rec = r.data[0]
      } catch (e) {
        // 集合不存在 → 降级返回
        if (e.errCode === -502005 || (e.message && e.message.includes('collection not found'))) {
          return { ok: false, error: 'no_collection', degraded: true }
        }
        throw e
      }
    }
    if (!rec) return { ok: false, error: 'record_not_found' }

    if (action === 'share') {
      // 【裂变解锁】分享好友，AI 短文试用 +1（原子操作）
      await db.collection(COL).where({ openid: openid }).update({
        data: { shareUnlocks: db.command.inc(1), updatedAt: db.serverDate() }
      })
      // 回读确认剩余额度
      const updatedRec = await db.collection(COL).where({ openid: openid }).limit(1).get()
      const remaining = (updatedRec.data[0] && updatedRec.data[0].shareUnlocks) || 0
      return {
        ok: true,
        remaining: { shareUnlocks: remaining }
      }
    }

    if (action === 'consume') {
      // 【消耗额度】原子扣减 -1
      if ((rec.shareUnlocks || 0) <= 0) {
        return { ok: false, error: 'no_quota', remaining: { shareUnlocks: 0 } }
      }
      await db.collection(COL).where({ openid: openid }).update({
        data: { shareUnlocks: db.command.inc(-1), updatedAt: db.serverDate() }
      })
      return { ok: true, remaining: { shareUnlocks: (rec.shareUnlocks || 0) - 1 } }
    }

    return { ok: false, error: '未知 action: ' + action }
  } catch (e) {
    console.error('[unlockContent] 异常:', e.message)
    return { ok: false, error: e.message }
  }
}
