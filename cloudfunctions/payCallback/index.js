/**
 * 云函数：微信虚拟支付回调（发货 / 退款 / 投诉）
 * ─────────────────────────────
 * 由微信虚拟支付在订单支付成功、退款、投诉时回调本函数（event 即回调体）。
 *
 * 事件分发（event.Event）：
 *   xpay_goods_deliver_notify  道具发货：解析 Attach → 发放 membership 权益 → 订单置 delivered
 *   xpay_refund_notify         退款：按原商品回收权益 → 订单置 refunded
 *   xpay_complaint_notify      投诉：记录日志
 *   其他                       记录日志
 *
 * 返回：{ ErrCode: 0, ErrMsg: 'success' } 表示成功；
 *       { ErrCode: -1, ErrMsg: 错误信息 } 表示失败，微信将重试。
 *
 * 集合：
 *   orders     订单（createOrder 创建，status: pending → delivered / refunded）
 *   membership 会员（openid, level, expireAt, bankUnlocks, shareUnlocks, coupon, createdAt, updatedAt）
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const ORDER_COL = 'orders'
const MEMBER_COL = 'membership'
const DAY_MS = 30 * 24 * 3600 * 1000 // 月卡 30 天（毫秒）

exports.main = async function (event, context) {
  const evt = event.Event || ''
  console.log('[payCallback] 收到回调 | Event:', evt,
    '| OpenId:', event.OpenId || '',
    '| OutTradeNo:', event.OutTradeNo || '')

  try {
    if (evt === 'xpay_goods_deliver_notify') {
      return await handleDeliver(event)
    }
    if (evt === 'xpay_refund_notify') {
      return await handleRefund(event)
    }
    if (evt === 'xpay_complaint_notify') {
      console.warn('[payCallback] 投诉通知:', JSON.stringify(event))
      return { ErrCode: 0, ErrMsg: 'success' }
    }
    console.log('[payCallback] 未知事件，忽略:', evt)
    return { ErrCode: 0, ErrMsg: 'success' }
  } catch (e) {
    console.error('[payCallback] 处理失败:', e.message)
    return { ErrCode: -1, ErrMsg: e.message || '处理失败' }
  }
}

// ─── 发货 ───
async function handleDeliver(event) {
  const openid = event.OpenId
  const outTradeNo = event.OutTradeNo
  const goodsInfo = event.GoodsInfo || {}
  const wxPay = event.WechatPayInfo || {}
  if (!openid) return { ErrCode: -1, ErrMsg: '缺少 OpenId' }
  if (!outTradeNo) return { ErrCode: -1, ErrMsg: '缺少 OutTradeNo' }

  // ★ 安全加固（P0）：防客户端伪造发货回调
  //   1) 订单必须真实存在（删除"订单缺失补建并发货"分支——那是伪造入口）
  //   2) 回调 OpenId 必须与订单 openid 一致
  //   3) 订单必须处于 pending 待发货态（delivered 幂等返回）
  //   4) 商品与金额必须与下单时一致（防改包/串单）
  //   5) 部署注意：本函数应在云开发控制台绑定为「微信支付回调」专用函数，
  //      并配合 config.json 最小化调用面；客户端无法伪造 pending 订单（createOrder
  //      服务端定价 + openid 取自上下文），加上以上校验后伪造成本/收益不可行。
  for (let attempt = 0; attempt < 3; attempt++) {
    let tx = null
    try {
      tx = await db.startTransaction()
      const orderQuery = await tx.collection(ORDER_COL).where({ outTradeNo: outTradeNo }).limit(1).get()
      const order = orderQuery.data[0]
      if (!order) {
        await tx.rollback()
        console.warn('[payCallback] 订单不存在，拒绝发货（防伪造）:', outTradeNo)
        return { ErrCode: -1, ErrMsg: 'order not found' }
      }
      if (order.status === 'delivered') {
        await tx.commit()
        console.log('[payCallback] 订单已发货（幂等返回）:', outTradeNo)
        return { ErrCode: 0, ErrMsg: 'success' }
      }
      if (order.status !== 'pending') {
        await tx.rollback()
        console.warn('[payCallback] 订单状态异常，拒绝发货:', outTradeNo, order.status)
        return { ErrCode: -1, ErrMsg: 'order status invalid' }
      }
      if (order.openid !== openid) {
        await tx.rollback()
        console.warn('[payCallback] 回调 OpenId 与订单不一致，拒绝发货（防越权）:', outTradeNo)
        return { ErrCode: -1, ErrMsg: 'openid mismatch' }
      }

      // 解析 Attach（下单时写入的 JSON 字符串：{ productId, bankId }）
      const attach = parseAttach(goodsInfo.Attach)
      const productId = attach.productId || goodsInfo.ProductId || ''
      const bankId = attach.bankId || ''

      // ★ 商品一致性校验：回调声明商品必须与订单一致（unlock_bank 还需 bankId 一致）
      if (!productId || productId !== order.productId) {
        await tx.rollback()
        console.warn('[payCallback] 回调商品与订单不一致，拒绝发货:', outTradeNo, productId, 'vs', order.productId)
        return { ErrCode: -1, ErrMsg: 'product mismatch' }
      }
      if (productId === 'unlock_bank' && bankId !== order.bankId) {
        await tx.rollback()
        console.warn('[payCallback] 回调词库与订单不一致，拒绝发货:', outTradeNo, bankId, 'vs', order.bankId)
        return { ErrCode: -1, ErrMsg: 'bank mismatch' }
      }

      // ★ 金额一致性校验：实付金额应等于下单金额（微信回调 ActualPrice 单位：分）
      const actual = Number(goodsInfo.ActualPrice) || 0
      if (actual !== Number(order.fee)) {
        // 金额不符 = 伪造成分极高，拒绝发货（记录日志便于排查）
        await tx.rollback()
        console.warn('[payCallback] 回调金额与订单不一致，拒绝发货:', outTradeNo, actual, 'vs', order.fee)
        return { ErrCode: -1, ErrMsg: 'amount mismatch' }
      }

      // 事务内发放权益
      await grantMembership(tx, openid, productId, bankId)

      // 更新订单状态（同一事务）
      const orderPatch = {
        status: 'delivered',
        wxTransactionId: wxPay.TransactionId || '',
        paidTime: wxPay.PayTime || Date.now(),
        actualPrice: actual,
        updatedAt: db.serverDate()
      }
      await tx.collection(ORDER_COL).doc(order._id).update({ data: orderPatch })

      await tx.commit()
      console.log('[payCallback] ✅ 发货完成 | outTradeNo:', outTradeNo, '| product:', productId)
      return { ErrCode: 0, ErrMsg: 'success' }
    } catch (e) {
      console.error('[payCallback] 事务失败（第' + (attempt + 1) + '次）:', e && e.message)
      if (tx) { try { await tx.rollback() } catch (e2) {} }
      // 并发冲突等可重试错误 → 重试；其余直接失败
      if (attempt >= 2) return { ErrCode: -1, ErrMsg: (e && e.message) || '处理失败' }
    }
  }
}

// ─── 退款 ───
async function handleRefund(event) {
  const outTradeNo = event.OutTradeNo || ''
  if (!outTradeNo) return { ErrCode: -1, ErrMsg: '缺少 OutTradeNo' }

  const orderQuery = await db.collection(ORDER_COL).where({ outTradeNo: outTradeNo }).limit(1).get()
  const order = orderQuery.data[0]
  if (!order) {
    // 订单不存在则无权益可回收，直接成功，避免无限重试
    console.warn('[payCallback] 退款订单不存在，直接成功:', outTradeNo)
    return { ErrCode: 0, ErrMsg: 'success' }
  }
  if (order.status === 'refunded') {
    console.log('[payCallback] 订单已退款（幂等返回）:', outTradeNo)
    return { ErrCode: 0, ErrMsg: 'success' }
  }
  // ★ 安全加固（P0）：退款 OpenId 必须与订单一致（防伪造退款回收他人权益）
  const refundOpenid = event.OpenId || ''
  if (refundOpenid && refundOpenid !== order.openid) {
    console.warn('[payCallback] 退款 OpenId 与订单不一致，拒绝:', outTradeNo, refundOpenid, 'vs', order.openid)
    return { ErrCode: -1, ErrMsg: 'openid mismatch' }
  }

  // 按原商品回收权益（openid 以订单中的记录为准，不信任前端传入）
  await revokeMembership(order.openid, order.productId, order.bankId)

  await db.collection(ORDER_COL).doc(order._id).update({
    data: { status: 'refunded', updatedAt: db.serverDate() }
  })

  console.log('[payCallback] 🔄 退款完成 | outTradeNo:', outTradeNo)
  return { ErrCode: 0, ErrMsg: 'success' }
}

// ─── 会员权益发放 ───
// ★ 修复：io 可传入事务对象，使「读取会员→发放→更新订单」在同一事务内完成
async function grantMembership(io, openid, productId, bankId) {
  if (!io) io = db
  let rec = await findMembership(io, openid)
  if (!rec) {
    rec = await createFreeMembership(io, openid)
  }
  if (!rec) throw new Error('membership 集合不可用')

  const now = Date.now()
  const updateData = { updatedAt: db.serverDate() }

  if (productId === 'vip_monthly' || productId === 'vip_quarterly') {
    // 月卡/季卡：原到期时间有效则叠加对应天数，否则从当前时间起算
    const days = (productId === 'vip_quarterly') ? 90 : 30
    const baseTime = (rec.level === 'monthly' && rec.expireAt && rec.expireAt > now) ? rec.expireAt : now
    updateData.level = 'monthly'
    updateData.expireAt = baseTime + days * 24 * 3600 * 1000
  } else if (productId === 'unlock_bank') {
    // 词库永久解锁：写 bankUnlocks，不改 level
    if (!bankId) throw new Error('词库解锁缺少 bankId')
    const bu = Object.assign({}, rec.bankUnlocks || {})
    bu[bankId] = true
    updateData.bankUnlocks = bu
  } else {
    throw new Error('未知商品: ' + productId)
  }

  await io.collection(MEMBER_COL).doc(rec._id).update({ data: updateData })
}

// ─── 会员权益回收 ───
// 注意：lifetime（永久会员，管理员直接发放的内置等级）不因任何退款降级——
// 月卡退款只回收 monthly 状态；lifetime 用户退款月卡时跳过 level/expireAt 修改。
// unlock_bank 退款仍正常删除对应词库解锁（不影响 level）。
async function revokeMembership(openid, productId, bankId) {
  if (!openid) return
  const rec = await findMembership(db, openid)
  if (!rec) return // 无记录则无需回收

  const updateData = { updatedAt: db.serverDate() }
  if (productId === 'vip_monthly' || productId === 'vip_quarterly') {
    if (rec.level === 'lifetime') {
      // lifetime 永久会员不因月卡退款降级
      console.log('[payCallback] lifetime 用户月卡退款，保持 lifetime | openid:', openid)
    } else {
      // 月卡退款：置免费（monthly/free 均回到免费态）
      updateData.level = 'free'
      updateData.expireAt = 0
    }
  } else if (productId === 'unlock_bank') {
    // 词库退款：删除对应解锁
    if (bankId) {
      const bu = Object.assign({}, rec.bankUnlocks || {})
      delete bu[bankId]
      updateData.bankUnlocks = bu
    }
  }

  await db.collection(MEMBER_COL).doc(rec._id).update({ data: updateData })
}

// ─── 工具函数 ───
function parseAttach(raw) {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw)
  } catch (e) {
    console.warn('[payCallback] Attach 解析失败:', raw)
    return {}
  }
}

async function findMembership(io, openid) {
  if (!io) io = db
  const res = await io.collection(MEMBER_COL).where({ openid: openid }).limit(1).get()
  return res.data[0] || null
}

async function createFreeMembership(io, openid) {
  if (!io) io = db
  const data = {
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
    await io.collection(MEMBER_COL).add({ data: data })
  } catch (e) {
    // 并发创建冲突（重复 openid）→ 忽略，随后重读
    if (e.errCode !== -502001 && !(e.message && e.message.indexOf('duplicate') >= 0)) {
      throw e
    }
  }
  return findMembership(io, openid)
}
