/**
 * 会员状态管理服务
 * ─────────────────────────────
 * ★ 全局会员态：云端为权威源，本地缓存加速。
 *   app.js onLaunch 调用 init() 预热。
 *
 * ★ 降级策略：云端不可用时（如集合未创建），启用本地兜底，
 *   保证首次免费文章始终可用。
 *
 * 会员等级：
 *   free     免费（1 次体验额度）
 *   single   单次解锁
 *   weekly   周卡（7 天）
 *   monthly  月卡（30 天）
 *   lifetime 永久卡
 *
 * 价格表（单位：分）：
 *   单次 ¥1.99 / 周卡 ¥6.99 / 月卡 ¥18.99（每天 0.6 元）/ 永久 ¥88.00
 */

// ====== 价格表（单位：分，1 元 = 100 分）======
var PRICE_TABLE = {
  single: { id: 'single', label: '单次体验', fee: 199, unit: '篇', desc: '解锁 1 篇 AI 短文' },
  weekly: { id: 'weekly', label: '周卡', fee: 699, unit: '7天', desc: '7 天内无限生成' },
  monthly: { id: 'monthly', label: '月卡', fee: 1899, unit: '30天', desc: '30 天内无限生成 · 每天 0.6 元', hot: true },
  lifetime: { id: 'lifetime', label: '永久卡', fee: 8800, unit: '终身', desc: '一次购买，终身使用' }
}

var CACHE_KEY = 'qb_membership_cache'

var _cache = null  // 内存缓存

function getCache() {
  if (_cache) return _cache
  try {
    _cache = wx.getStorageSync(CACHE_KEY) || null
  } catch (e) {
    _cache = null
  }
  return _cache
}

function setCache(m) {
  _cache = m
  try { wx.setStorageSync(CACHE_KEY, m) } catch (e) {}
}

/** 确保本地有默认免费态缓存（云端不可用时的兜底） */
function ensureLocalDefault() {
  var m = getCache()
  if (!m) {
    m = {
      level: 'free',
      expireAt: 0,
      freeQuotaTotal: 1,
      freeQuotaUsed: 0,
      shareUnlocks: 0,
      coupon: null,
      openid: ''
    }
    setCache(m)
  }
  return m
}

/** 判断是否正式版（【测试解锁】仅非正式版生效） */
function isRelease() {
  try {
    return __wxConfig.envVersion === 'release'
  } catch (e) {
    return false
  }
}

// ====== 【测试解锁】开发期临时会员开关 ======
// 仅在 develop/trial 版本生效，正式上线后自动失效。
// 触发方式：长按付费弹窗标题 5 次（见 paywall 组件）。
var _devUnlock = false

function triggerDevUnlock() {
  if (isRelease()) return false
  _devUnlock = true
  console.log('[membership] ⚠️ 测试解锁已开启（仅开发/体验版，正式版自动失效）')
  return true
}

function isDevUnlocked() {
  return _devUnlock
}

/**
 * 从云端拉取最新会员态并缓存
 * 失败时启用本地兜底，保证功能可用
 */
async function init() {
  try {
    var res = await wx.cloud.callFunction({ name: 'checkMembership' })
    if (res && res.result && res.result.ok && res.result.membership) {
      setCache(res.result.membership)
      return res.result.membership
    }
  } catch (e) {
    console.warn('[membership] init 云端失败，启用本地默认:', e.message)
  }
  return ensureLocalDefault()
}

/** 是否为有效付费会员（无限生成权益） */
function isPro() {
  if (_devUnlock) return true  // 【测试解锁】
  var m = getCache()
  if (!m) return false
  if (m.level === 'lifetime') return true
  if (m.level === 'single') return false  // 单次不算无限会员
  if (m.level === 'weekly' || m.level === 'monthly') {
    return m.expireAt > Date.now()
  }
  return false
}

/**
 * 今天是否还能生成文章
 * @returns {{ ok: boolean, reason: 'free'|'pro'|'share'|'dev'|'paywall'|'unknown' }}
 *   - free:    【免费体验逻辑】首篇免费额度可用
 *   - pro:     付费会员无限
 *   - share:   分享解锁额度可用
 *   - dev:     测试解锁
 *   - paywall: 需付费
 */
function canGenerateToday() {
  if (_devUnlock) return { ok: true, reason: 'dev' }  // 【测试解锁】
  if (isPro()) return { ok: true, reason: 'pro' }
  var m = getCache() || ensureLocalDefault()
  var freeLeft = (m.freeQuotaTotal || 1) - (m.freeQuotaUsed || 0)
  if (freeLeft > 0) return { ok: true, reason: 'free' }  // 【免费体验逻辑】
  if ((m.shareUnlocks || 0) > 0) return { ok: true, reason: 'share' }
  return { ok: false, reason: 'paywall' }
}

/**
 * 消耗一次生成额度
 * ★ 优先调云端，云端不可用时本地乐观扣减（保证可用性）
 * @returns {Promise<{ok: boolean, remaining?: {freeUsed, shareUnlocks}, error?}>}
 */
async function consumeQuota() {
  if (_devUnlock) return { ok: true, remaining: { freeUsed: 0, shareUnlocks: 999 } }

  var m = getCache() || ensureLocalDefault()

  // 本地预检：是否有额度
  var freeLeft = (m.freeQuotaTotal || 1) - (m.freeQuotaUsed || 0)
  var share = m.shareUnlocks || 0
  if (freeLeft <= 0 && share <= 0 && !isPro()) {
    return { ok: false, error: 'no_quota' }
  }

  // 尝试云端扣减
  try {
    var res = await wx.cloud.callFunction({
      name: 'unlockContent',
      data: { action: 'consume', contentType: 'article' }
    })
    if (res && res.result && res.result.ok) {
      m.freeQuotaUsed = res.result.remaining.freeUsed
      m.shareUnlocks = res.result.remaining.shareUnlocks
      setCache(m)
      return { ok: true, remaining: res.result.remaining }
    }
    if (res && res.result && res.result.error === 'no_quota') {
      // 云端记录显示无额度（可能是本地缓存过期）
      return { ok: false, error: 'no_quota' }
    }
  } catch (e) {
    console.warn('[membership] consume 云端失败，本地乐观扣减:', e.message)
  }

  // 本地乐观扣减（云端不可用时的降级）
  if (freeLeft > 0) {
    m.freeQuotaUsed = (m.freeQuotaUsed || 0) + 1
  } else if (share > 0) {
    m.shareUnlocks = share - 1
  }
  setCache(m)
  return { ok: true, remaining: { freeUsed: m.freeQuotaUsed, shareUnlocks: m.shareUnlocks } }
}

/**
 * 【裂变解锁逻辑】分享好友，免费 +1 篇
 * @returns {Promise<{ok: boolean, remaining?: {freeUsed, shareUnlocks}, error?}>}
 */
async function shareUnlock() {
  try {
    var res = await wx.cloud.callFunction({
      name: 'unlockContent',
      data: { action: 'share' }
    })
    if (res && res.result && res.result.ok) {
      var m = getCache() || ensureLocalDefault()
      m.shareUnlocks = res.result.remaining.shareUnlocks
      setCache(m)
      return { ok: true, remaining: res.result.remaining }
    }
    // 云端失败 → 本地 +1
    var m2 = getCache() || ensureLocalDefault()
    m2.shareUnlocks = (m2.shareUnlocks || 0) + 1
    setCache(m2)
    return { ok: true, remaining: { freeUsed: m2.freeQuotaUsed || 0, shareUnlocks: m2.shareUnlocks } }
  } catch (e) {
    var m3 = getCache() || ensureLocalDefault()
    m3.shareUnlocks = (m3.shareUnlocks || 0) + 1
    setCache(m3)
    return { ok: true, remaining: { freeUsed: m3.freeQuotaUsed || 0, shareUnlocks: m3.shareUnlocks } }
  }
}

/**
 * 【沉没成本促单】连续打卡 7/14 天发放月卡 5 折券
 * @param {number} streakDays - 连续打卡天数
 * @returns {{ gift: boolean, coupon?: Object, already?: boolean }}
 */
function checkStreakGift(streakDays) {
  if (streakDays !== 7 && streakDays !== 14) return { gift: false }

  // 防重复：同一 streak 里程碑只触发一次
  var todayKey = 'qb_streak_gift_' + streakDays + '_' + new Date().toDateString()
  try {
    if (wx.getStorageSync(todayKey)) return { gift: false, already: true }
  } catch (e) {}

  try { wx.setStorageSync(todayKey, Date.now()) } catch (e) {}

  // 月卡 5 折券，1 小时有效
  var coupon = {
    type: 'discount',
    target: 'monthly',
    discount: 0.5,
    originalFee: PRICE_TABLE.monthly.fee,
    fee: Math.round(PRICE_TABLE.monthly.fee * 0.5),
    expireAt: Date.now() + 3600 * 1000,
    title: '月卡 5 折券',
    desc: '连续打卡 ' + streakDays + ' 天专属奖励'
  }
  return { gift: true, coupon: coupon }
}

/** 获取价格列表（应用优惠券后的展示价） */
function getPriceList() {
  var m = getCache()
  var coupon = (m && m.coupon) || null
  var list = []
  var keys = Object.keys(PRICE_TABLE)
  for (var i = 0; i < keys.length; i++) {
    var p = PRICE_TABLE[keys[i]]
    var fee = p.fee
    var discounted = false
    if (coupon && coupon.target === p.id) {
      fee = coupon.fee
      discounted = true
    }
    list.push({
      id: p.id, label: p.label, fee: fee, unit: p.unit,
      desc: p.desc, hot: p.hot || false,
      discounted: discounted, originalFee: p.fee
    })
  }
  return list
}

function getCoupon() {
  var m = getCache()
  return (m && m.coupon) || null
}

/** 获取当前会员等级（用于 UI 展示） */
function getLevel() {
  if (_devUnlock) return 'lifetime'
  var m = getCache()
  return m ? m.level : 'free'
}

/**
 * ====== 【付费判断逻辑】发起支付 ======
 * ★ 当前为模拟支付（个人主体），云函数直接更新 membership
 * ★ 待个体户执照下来后替换为真实微信支付：
 *   1. var res = await wx.cloud.callFunction({ name: 'createOrder', data: { productId } })
 *   2. await wx.requestPayment(res.result.paymentInfo)
 *   3. 支付成功 → init() 刷新
 *
 * @param {string} productId - single|weekly|monthly|lifetime
 * @returns {Promise<{ok, productId?, degraded?, error?}>}
 */
async function payOrder(productId) {
  try {
    var res = await wx.cloud.callFunction({
      name: 'createOrder',
      data: { productId: productId }
    })
    if (res && res.result && res.result.ok) {
      // ★ 模拟支付：云函数已直接更新 membership
      // 真实支付时这里改为：await wx.requestPayment(res.result.paymentInfo)
      await init()  // 从云端刷新本地缓存
      return { ok: true, productId: productId }
    }
    // 云端降级 → 本地模拟更新
    if (res && res.result && res.result.degraded) {
      _localPayUpdate(productId)
      return { ok: true, productId: productId, degraded: true }
    }
    return { ok: false, error: (res && res.result && res.result.error) || '支付失败' }
  } catch (e) {
    // 云函数未部署或调用失败 → 本地模拟更新（降级保证可用）
    console.warn('[membership] payOrder 云端失败，本地模拟:', e.message)
    _localPayUpdate(productId)
    return { ok: true, productId: productId, degraded: true }
  }
}

/** 本地模拟支付更新（云端不可用时的降级） */
function _localPayUpdate(productId) {
  var m = getCache() || ensureLocalDefault()
  var now = Date.now()
  if (productId === 'lifetime') {
    m.level = 'lifetime'
    m.expireAt = now + 9999 * 24 * 3600 * 1000
  } else if (productId === 'monthly') {
    m.level = 'monthly'
    var base1 = m.expireAt > now ? m.expireAt : now
    m.expireAt = base1 + 30 * 24 * 3600 * 1000
  } else if (productId === 'weekly') {
    m.level = 'weekly'
    var base2 = m.expireAt > now ? m.expireAt : now
    m.expireAt = base2 + 7 * 24 * 3600 * 1000
  } else if (productId === 'single') {
    m.shareUnlocks = (m.shareUnlocks || 0) + 1
  }
  setCache(m)
}

module.exports = {
  init: init,
  isPro: isPro,
  isRelease: isRelease,
  isDevUnlocked: isDevUnlocked,
  triggerDevUnlock: triggerDevUnlock,
  canGenerateToday: canGenerateToday,
  consumeQuota: consumeQuota,
  shareUnlock: shareUnlock,
  payOrder: payOrder,
  checkStreakGift: checkStreakGift,
  getPriceList: getPriceList,
  getCoupon: getCoupon,
  getLevel: getLevel,
  PRICE_TABLE: PRICE_TABLE
}
