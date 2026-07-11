/**
 * 云函数：创建订单（★ 模拟支付 · 个人主体）
 * ─────────────────────────────
 * ★ 当前为模拟支付：直接更新 membership 集合，返回 simulated:true
 * ★ 待个体户执照下来后，替换为真实微信支付：
 *   1. const res = await cloud.cloudPay.unifiedOrder({ ... })
 *   2. 返回 res.paymentInfo 给客户端
 *   3. 客户端调 wx.requestPayment(res.paymentInfo)
 *   4. 支付成功后由微信回调 payCallback 云函数更新 membership
 *
 * 输入：{ productId: 'single'|'weekly'|'monthly'|'lifetime' }
 * 输出：{ ok, simulated:true, productId, level?, expireAt? }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

var COL = 'membership'

// 价格表（与 membershipService.PRICE_TABLE 保持一致）
var PRICE_TABLE = {
  single: { id: 'single', fee: 199, days: 0 },        // 单次 ¥1.99
  weekly: { id: 'weekly', fee: 699, days: 7 },         // 周卡 ¥6.99
  monthly: { id: 'monthly', fee: 1899, days: 30 },     // 月卡 ¥18.99
  lifetime: { id: 'lifetime', fee: 8800, days: 9999 }  // 永久 ¥88
}

exports.main = async function (event, context) {
  var openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }

  var productId = event.productId
  var product = PRICE_TABLE[productId]
  if (!product) return { ok: false, error: '未知产品: ' + productId }

  console.log('[createOrder] 模拟支付 | openid:', openid, '| product:', productId, '| fee:', product.fee)

  try {
    var queryRes = await db.collection(COL).where({ openid: openid }).limit(1).get()
    var rec = queryRes.data[0]
    var now = Date.now()

    var updateData = { updatedAt: db.serverDate() }

    if (productId === 'single') {
      // ★ 单次解锁：+1 分享额度（消费时优先扣免费额度，再扣分享额度）
      var newShare = (rec ? (rec.shareUnlocks || 0) : 0) + 1
      updateData.shareUnlocks = newShare
    } else if (productId === 'lifetime') {
      updateData.level = 'lifetime'
      updateData.expireAt = now + product.days * 24 * 3600 * 1000
    } else {
      // weekly / monthly：有效期内续费叠加天数
      updateData.level = productId
      var baseTime = (rec && rec.expireAt > now) ? rec.expireAt : now
      updateData.expireAt = baseTime + product.days * 24 * 3600 * 1000
    }

    if (rec) {
      await db.collection(COL).where({ openid: openid }).update({ data: updateData })
    } else {
      await db.collection(COL).add({
        data: Object.assign({
          openid: openid,
          freeQuotaTotal: 1,
          freeQuotaUsed: 0,
          shareUnlocks: 0,
          coupon: null,
          createdAt: db.serverDate()
        }, updateData)
      })
    }

    console.log('[createOrder] ✅ 模拟支付成功 | product:', productId,
      '| level:', updateData.level || 'single+1')

    return {
      ok: true,
      simulated: true,
      productId: productId,
      level: updateData.level || 'free',
      expireAt: updateData.expireAt || 0
    }
  } catch (e) {
    // 集合不存在等异常 → 降级返回（客户端会本地模拟更新）
    console.error('[createOrder] 异常（集合可能未创建）:', e.message)
    return {
      ok: true,
      simulated: true,
      degraded: true,
      productId: productId
    }
  }
}
