/**
 * 云函数：查询会员状态
 * ─────────────────────────────
 * 输入：{}
 * 输出：{ ok, membership: { level, expireAt, bankUnlocks, shareUnlocks, coupon, openid }, degraded? }
 *
 * ★ 会员等级 level：
 *   free     免费用户（无 AI 短文额度，仅靠分享解锁试用）
 *   monthly  月卡（30 天内全功能）
 *   lifetime 永久卡（兼容旧数据）
 *   注：词库永久解锁记于 bankUnlocks，不改 level
 *
 * ★ 云数据库集合 membership（需在云开发控制台手动创建）：
 *   字段：openid, level, expireAt, bankUnlocks{}, shareUnlocks, coupon, createdAt, updatedAt
 *
 * ★ 降级策略：集合不存在或查询异常时，返回免费态（degraded:true），
 *   客户端启用本地兜底。
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const COL = 'membership'

exports.main = async function (event, context) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  try {
    const queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    let rec = queryRes.data[0]
    const now = Date.now()

    if (!rec) {
      // 首次访问：创建免费用户记录
      rec = {
        openid: openid,
        level: 'free',
        expireAt: 0,
        bankUnlocks: {},
        shareUnlocks: 0,
        coupon: null,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
      try {
        await db.collection(COL).add({ data: rec })
      } catch (e) {
        // 并发创建冲突 → 重读
        const r = await db.collection(COL).where({ openid: openid }).limit(1).get()
        rec = r.data[0]
      }
    }

    // 月卡到期降级
    let effectiveLevel = rec.level
    if (rec.level === 'monthly' && rec.expireAt && rec.expireAt <= now) {
      effectiveLevel = 'free'
    }

    // 优惠券过期检查并持久化
    let coupon = rec.coupon
    if (coupon && coupon.expireAt && coupon.expireAt <= now) {
      coupon = null
      // 持久化到 DB，避免每次请求重复处理
      try {
        await db.collection(COL).doc(rec._id).update({
          data: { coupon: null, updatedAt: db.serverDate() }
        })
      } catch (e) {
        console.warn('[checkMembership] 更新过期优惠券失败:', e.message)
      }
    }

    // ★ bonusDays（连续打卡赠送的额外天数）：折算进有效会员到期时间
    //   有主会员 → expireAt 基础上 + bonusDays 天；无主会员 → bonusDays 天免费体验（level=bonus）
    const bonusDays = rec.bonusDays || 0
    let effectiveExpireAt = (effectiveLevel === 'monthly') ? (rec.expireAt || 0) : 0
    if (bonusDays > 0) {
      const base = Math.max(effectiveExpireAt, now)
      const withBonus = base + bonusDays * 24 * 3600 * 1000
      if (withBonus > now) {
        effectiveExpireAt = withBonus
        if (effectiveLevel === 'free' || (effectiveLevel === 'monthly' && (rec.expireAt || 0) <= now)) {
          effectiveLevel = 'bonus'   // ★ 额外天数带来的会员（即使主会员已过期/免费用户）
        }
      }
    }

    return {
      ok: true,
      membership: {
        level: effectiveLevel,
        expireAt: effectiveExpireAt,
        bankUnlocks: rec.bankUnlocks || {},
        shareUnlocks: rec.shareUnlocks || 0,
        coupon: coupon,
        bonusDays: bonusDays,
        openid: openid
      }
    }
  } catch (e) {
    // 集合不存在等异常 → 降级返回免费态
    console.warn('[checkMembership] 异常（集合可能未创建）:', e.message)
    return {
      ok: false,
      degraded: true,
      error: '查询会员状态异常',
      membership: {
        level: 'free',
        expireAt: 0,
        bankUnlocks: {},
        shareUnlocks: 0,
        coupon: null,
        bonusDays: 0,
        openid: openid
      }
    }
  }
}
