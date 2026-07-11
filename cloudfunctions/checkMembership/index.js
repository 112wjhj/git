/**
 * 云函数：查询会员状态
 * ─────────────────────────────
 * 输入：{}
 * 输出：{ ok, membership: { level, expireAt, freeQuotaTotal, freeQuotaUsed, shareUnlocks, coupon, openid }, degraded? }
 *
 * ★ 会员等级 level：
 *   free     免费用户（赠送 1 次免费体验额度）
 *   single   单次解锁（1 篇）
 *   weekly   周卡（7 天内无限）
 *   monthly  月卡（30 天内无限）
 *   lifetime 永久卡
 *
 * ★ 云数据库集合：membership（需在云开发控制台手动创建）
 *   字段：openid, level, expireAt, freeQuotaTotal, freeQuotaUsed,
 *         shareUnlocks, coupon, createdAt, updatedAt
 *
 * ★ 降级策略：集合不存在或查询异常时，返回免费态（degraded:true），
 *   客户端会启用本地兜底，保证首次免费文章仍可用。
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

var COL = 'membership'

exports.main = async function (event, context) {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  try {
    var queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    var rec = queryRes.data[0]
    var now = Date.now()

    if (!rec) {
      // 【免费体验逻辑】首次访问：创建免费用户记录，赠送 1 次免费额度
      rec = {
        openid: openid,
        level: 'free',
        freeQuotaTotal: 1,
        freeQuotaUsed: 0,
        shareUnlocks: 0,
        coupon: null,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
      try {
        await db.collection(COL).add({ data: rec })
      } catch (e) {
        // 并发创建冲突 → 重读
        var r = await db.collection(COL).where({ openid: openid }).limit(1).get()
        rec = r.data[0]
      }
    }

    // 检查会员是否过期（周卡/月卡到期降为 free）
    var effectiveLevel = rec.level
    if (rec.level !== 'free' && rec.level !== 'lifetime' &&
        rec.level !== 'single' && rec.expireAt && rec.expireAt <= now) {
      effectiveLevel = 'free'
    }

    // 优惠券过期检查
    var coupon = rec.coupon
    if (coupon && coupon.expireAt && coupon.expireAt <= now) {
      coupon = null
    }

    return {
      ok: true,
      membership: {
        level: effectiveLevel,
        expireAt: rec.expireAt || 0,
        freeQuotaTotal: rec.freeQuotaTotal || 1,
        freeQuotaUsed: rec.freeQuotaUsed || 0,
        shareUnlocks: rec.shareUnlocks || 0,
        coupon: coupon,
        openid: openid
      }
    }
  } catch (e) {
    // 集合不存在等异常 → 降级返回免费态
    console.warn('[checkMembership] 异常（集合可能未创建）:', e.message)
    return {
      ok: true,
      degraded: true,
      membership: {
        level: 'free',
        expireAt: 0,
        freeQuotaTotal: 1,
        freeQuotaUsed: 0,
        shareUnlocks: 0,
        coupon: null,
        openid: openid
      }
    }
  }
}
