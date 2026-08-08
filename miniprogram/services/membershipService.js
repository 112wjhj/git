/**
 * 会员状态管理服务 v2（首发版）
 * ─────────────────────────────
 * ★ 唯一本地源：vip_status（与 app.globalData.vipStatus 镜像）
 * ★ 云端 membership 集合为权威源，24h 刷新一次；支付成功后强制刷新
 * ★ 价格：月卡 ¥9.9 / 词库永久解锁 ¥18
 * ★ 分享解锁：AI 短文试用额度（免费用户分享 +1 篇）
 *
 * 字段（vip_status = 云端 membership）：
 *   level: 'free'|'monthly'|'lifetime'   （词库解锁不改 level）
 *   expireAt: number                      （monthly 过期时间戳，统一用 expireAt）
 *   bankUnlocks: { [bankId]: true }
 *   shareUnlocks: number                  （AI 短文试用额度）
 *   coupon: null
 *   isVip: boolean                        （派生：monthly有效 || lifetime，不含纯bank）
 *   lastSync: number                      （上次云端同步时间，24h TTL）
 *   timestamp: number
 */

// ====== 价格表（单位：分）======
var PRICE_TABLE = {
  monthly:       { id: 'monthly',        label: '月卡',          fee: 990,  unit: '30天',
                   desc: '解锁全部 AI 功能 · 每天 0.33 元', hot: true },
  quarterly:     { id: 'quarterly',      label: '季卡',          fee: 2490, unit: '90天',
                   desc: '解锁全部 AI 功能 · 平均每天 0.28 元', hot: true },
  bank_lifetime: { id: 'bank_lifetime',  label: '词库永久解锁',  fee: 1800, unit: '终身',
                   desc: '永久解锁该词库 AI 单词详解 / 语境练习场 / AI 短文' }
}

var CACHE_KEY = 'vip_status'
var _cache = null  // 内存缓存

// ====== 微信虚拟支付错误码 → 用户可读文案 ======
var VPAY_ERROR_MAP = {
  '-15005': '登录态过期，请重新打开小程序',
  '-15007': '登录态过期，请重新打开小程序',
  '-15006': '支付签名错误，请更新小程序后重试',
  '-15010': '商品未上架，请稍后再试',
  '-15014': '商品未上架，请稍后再试',
  '-15002': '订单已存在，请重试',
  '-15011': '当前环境不支持支付'
}

/**
 * 判断是否正式版（保守策略）
 * ★ 白名单式：仅明确是 develop（开发版）/ trial（体验版）才返回 false（解锁）；
 *   release 或任何未知值 → 返回 true（锁定）。
 * ★ 保守兜底：wx.getAccountInfoSync() 异常或 envVersion 未知时按正式版处理（锁定），
 *   宁可让用户看到付费墙，也不能正式版免费漏收费。
 */
function isRelease() {
  try {
    var info = wx.getAccountInfoSync()
    var v = info && info.miniProgram && info.miniProgram.envVersion
    // 明确是开发版/体验版 → 解锁（false）；release 或未知 → 锁定（true，保守策略）
    if (v === 'develop' || v === 'trial') return false
    return true
  } catch (e) {
    // ★ 异常时保守锁定：宁可用户看到付费墙，也不能正式版免费漏收费
    return true
  }
}

// ====== 【测试解锁】开发期临时会员开关（仅 develop/trial 版生效）======
// _devUnlock 在闭包内，外部无法直接赋值
var _devUnlock = (function() {
  var _val = false
  return {
    get: function() { return _val },
    trigger: function() {
      if (isRelease()) return false
      _val = true
      console.log('[membership] ⚠️ 测试解锁已开启（仅开发/体验版，正式版自动失效）')
      return true
    }
  }
})()

function triggerDevUnlock() {
  return _devUnlock.trigger()
}

function isDevUnlocked() {
  return _devUnlock.get()
}

function getCache() {
  if (_cache) return Object.assign({}, _cache)
  try {
    _cache = wx.getStorageSync(CACHE_KEY) || null
  } catch (e) {
    _cache = null
  }
  return _cache ? Object.assign({}, _cache) : null
}

/** 派生 isVip（写缓存时一并维护，保证显示与权限一致） */
function _deriveIsVip(m) {
  if (!isRelease()) return true          // dev/体验版全解锁
  if (_devUnlock.get()) return true
  if (!m) return false
  if (m.level === 'lifetime') return true
  if (m.level === 'monthly' && m.expireAt > Date.now()) return true
  return false
}

function setCache(m) {
  if (!m) return
  m.isVip = _deriveIsVip(m)
  _cache = m
  try { wx.setStorageSync(CACHE_KEY, m) } catch (e) {}
}

function ensureLocalDefault() {
  var m = getCache()
  if (!m) {
    m = {
      level: 'free',
      expireAt: 0,
      bankUnlocks: {},
      shareUnlocks: 0,
      coupon: null,
      lastSync: 0,
      timestamp: Date.now()
    }
    setCache(m)
  }
  // 全面修复旧版本升级时可能缺失的字段
  if (!m.bankUnlocks) m.bankUnlocks = {}
  if (typeof m.shareUnlocks === 'undefined') m.shareUnlocks = 0
  if (typeof m.coupon === 'undefined') m.coupon = null
  if (typeof m.lastSync === 'undefined') m.lastSync = 0
  if (typeof m.timestamp === 'undefined') m.timestamp = 0
  if (typeof m.expireAt === 'undefined') m.expireAt = 0
  return m
}

/**
 * 从云端刷新会员态并缓存
 * @param {boolean} force - true 绕过 24h 缓存（支付成功后强制刷新用）
 */
async function refreshFromCloud(force) {
  if (!force) {
    var cached = getCache()
    if (cached && cached.lastSync && (Date.now() - cached.lastSync < 24 * 3600 * 1000)) {
      return cached   // 24h 内用本地
    }
  }
  try {
    var res = await wx.cloud.callFunction({ name: 'checkMembership' })
    if (res && res.result && res.result.ok && res.result.membership) {
      var m = res.result.membership
      m.lastSync = Date.now()
      m.timestamp = Date.now()
      setCache(m)
      return m
    }
  } catch (e) {
    console.warn('[membership] refreshFromCloud 云端失败，本地兜底:', e.message)
  }
  return getCache() || ensureLocalDefault()
}

/** app.onLaunch 调用：预热会员态 */
async function init() {
  return refreshFromCloud(false)
}

/** ★ 启动时检查月卡过期 → 降级 free（写回持久化） */
function checkExpiry() {
  var m = getCache()
  if (!m) return
  // 异常数据处理：非法 level 重置为 free
  if (m.level && !['free', 'monthly', 'lifetime'].includes(m.level)) {
    m.level = 'free'
    m.expireAt = 0
    setCache(m)
    return
  }
  // lifetime 缺少 expireAt 时自动补齐为超大值
  if (m.level === 'lifetime' && !m.expireAt) {
    m.expireAt = Date.now() + 9999 * 24 * 3600 * 1000
    setCache(m)
    return
  }
  if (m.level === 'monthly' && m.expireAt <= Date.now()) {
    m.level = 'free'
    m.expireAt = 0
    setCache(m)
  }
}

function isMonthlyActive() {
  var m = getCache()
  return !!m && m.level === 'monthly' && m.expireAt > Date.now()
}

/** 全局会员（月卡/永久），不含纯词库解锁 */
function isPro() {
  if (!isRelease()) return true
  if (_devUnlock.get()) return true
  var m = getCache()
  if (!m) return false
  if (m.level === 'lifetime') return true
  return isMonthlyActive()
}

/** 词库永久解锁 */
function hasBankUnlock(bankId) {
  if (!isRelease()) return true
  if (_devUnlock.get()) return true
  if (!bankId) return false
  var m = getCache()
  return !!(m && m.bankUnlocks && m.bankUnlocks[bankId])
}

/**
 * ★★ 统一权限判断（供 app.vipCheck 调用）
 * @param {string} feature - wordDetailBasic|wordDetailAi|context|article|smartRepeat
 * @param {string} [bankId]
 * @returns {{ ok: boolean, reason: 'free'|'monthly'|'bank'|'lifetime'|'share'|'dev'|'paywall' }}
 */
function canAccess(feature, bankId) {
  if (!isRelease()) return { ok: true, reason: 'dev' }
  if (_devUnlock.get()) return { ok: true, reason: 'dev' }
  if (feature === 'smartRepeat' || feature === 'wordDetailBasic') {
    return { ok: true, reason: 'free' }
  }

  var m = getCache()
  // 全局会员
  if (m && m.level === 'lifetime') return { ok: true, reason: 'lifetime' }
  if (isMonthlyActive()) return { ok: true, reason: 'monthly' }
  // 词库解锁（article 与 wordDetailAi 同逻辑：解锁哪个词库，只能在该词库用 AI 功能）
  if (bankId && hasBankUnlock(bankId)) return { ok: true, reason: 'bank' }
  // 学习报告：跨词库总结场景，任一词库已解锁即可用
  if (feature === 'report') {
    if (m && m.bankUnlocks) {
      for (var k in m.bankUnlocks) { if (m.bankUnlocks[k]) return { ok: true, reason: 'bank' } }
    }
  }
  return { ok: false, reason: 'paywall' }
}

/**
 * AI 短文：当 vipCheck 返回 reason==='share' 时调用，扣减一次分享额度
 * ★ 本地乐观扣减 + 云端同步（失败不阻塞，下次刷新对齐）
 */
async function consumeShare() {
  var m = getCache()
  if (!m || (m.shareUnlocks || 0) <= 0) return
  m.shareUnlocks = (m.shareUnlocks || 0) - 1
  setCache(m)
  try {
    await wx.cloud.callFunction({ name: 'unlockContent', data: { action: 'consume' } })
  } catch (e) {
    console.warn('[membership] consumeShare 云端同步失败，回滚本地扣减:', e.message)
    m.shareUnlocks = (m.shareUnlocks || 0) + 1
    setCache(m)
  }
}

/**
 * 【裂变解锁】分享好友，AI 短文试用 +1
 * @returns {Promise<{ ok: boolean, remaining?: { shareUnlocks }, error? }>}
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
    m2.shareUnlocks = Math.min((m2.shareUnlocks || 0) + 1, 3)
    setCache(m2)
    return { ok: true, remaining: { shareUnlocks: m2.shareUnlocks } }
  } catch (e) {
    var m3 = getCache() || ensureLocalDefault()
    m3.shareUnlocks = Math.min((m3.shareUnlocks || 0) + 1, 3)
    setCache(m3)
    return { ok: true, remaining: { shareUnlocks: m3.shareUnlocks } }
  }
}

/**
 * ====== 发起支付（微信虚拟支付） ======
 * ★ 正式版：wx.login → createOrder（返回支付签名参数）→ wx.requestVirtualPayment
 * ★ requestVirtualPayment success 回调【不发货】！发货由 payCallback 云函数回调完成
 * ★ 支付成功后轮询 refreshFromCloud(true) 确认权益到账（最多10次 × 间隔3秒 ≈ 30秒）
 *
 * @param {string} productId - vip_monthly|unlock_bank
 * @param {string} [bankId] - 词库解锁必传
 * @returns {Promise<{ ok: boolean, productId?, degraded?, pending?, cancel?, outTradeNo?, tip?, error? }>}
 */
/** 支付日志静默上报（fail/cancel），仅供开发者在云端查看，不影响用户流程 */
function _reportPayLog(type, productId, bankId, envVersion, errCode, errMsg) {
  try {
    wx.cloud.database().collection('pay_fail_logs').add({
      data: {
        type: type,
        productId: productId || '',
        bankId: bankId || '',
        envVersion: envVersion || '',
        errCode: errCode != null ? String(errCode) : '',
        errMsg: errMsg || '',
        time: Date.now()
      }
    }).catch(function () {})
  } catch (e) {}
}

async function payOrder(productId, bankId) {
  // 体验版：本地模拟（不涉及真实付费）
  // ★ 例外：开发者白名单微信号在开发/体验版也走真实支付链路（沙箱环境，不扣真钱），
  //   用于发布前验证 下单→支付面板→payCallback 发货 完整流程
  if (!isRelease()) {
    var devRealPay = await _isDevPayUser()
    if (!devRealPay) {
      _localPayUpdate(productId, bankId)
      return { ok: true, productId: productId, degraded: true }
    }
    console.log('[membership] 🛠 开发者账号：体验版走真实（沙箱）支付链路')
  }

  try {
    // 0. 基础库兼容检查：wx.requestVirtualPayment 需基础库 ≥ 2.19.2，低版本直接提示升级
    var supportVPay = false
    try {
      supportVPay = !!wx.canIUse('requestVirtualPayment')
    } catch (e) {
      supportVPay = false
    }
    if (!supportVPay) {
      return { ok: false, error: '当前微信版本过低，请升级微信后再试' }
    }
    // 1. wx.login 获取 code
    var code = await new Promise(function (resolve, reject) {
      wx.login({
        success: function (res) {
          if (res && res.code) resolve(res.code)
          else reject(new Error('wx.login 未返回 code'))
        },
        fail: function (err) { reject(err) }
      })
    })

    // 2. 创建订单，云函数返回虚拟支付签名参数（signData/paySig/signature/outTradeNo）
    //    附带 envVersion（develop/trial/release），云函数据此选择现网/沙箱 key
    var envInfo = { envVersion: 'develop' }
    try {
      var ai = wx.getAccountInfoSync()
      envInfo.envVersion = (ai && ai.miniProgram && ai.miniProgram.envVersion) || 'develop'
    } catch (e) { envInfo.envVersion = 'develop' }
    var res = await wx.cloud.callFunction({
      name: 'createOrder',
      data: { code: code, productId: productId, bankId: bankId || '', envVersion: envInfo.envVersion }
    })
    if (!res || !res.result || !res.result.ok) {
      return { ok: false, error: (res && res.result && res.result.error) || '下单失败' }
    }

    // 3. 拉起微信虚拟支付
    var payResult = await new Promise(function (resolve) {
      wx.requestVirtualPayment({
        signData: res.result.signData,
        paySig: res.result.paySig,
        signature: res.result.signature,
        mode: 'short_series_goods',
        success: function () {
          // ★ 不发货！发货由 payCallback 云函数回调完成，这里仅标记支付成功
          resolve({ ok: true, pending: true, outTradeNo: res.result.outTradeNo })
        },
        fail: function (err) {
          var errCode = err && err.errCode
          var errMsg = (err && err.errMsg) || ''
          if (errCode === -2) {
            // 用户主动取消支付：仅统计，不进失败日志
            _reportPayLog('cancel', productId, bankId, envInfo.envVersion, errCode, errMsg)
            resolve({ ok: false, cancel: true })
          } else {
            _reportPayLog('fail', productId, bankId, envInfo.envVersion, errCode, errMsg)
            var isIOS = false
            try { isIOS = wx.getSystemInfoSync().platform === 'ios' } catch (e) {}
            resolve({ ok: false, error: (isIOS ? '当前系统支付暂不可用，请联系客服' : (VPAY_ERROR_MAP[String(errCode)] || '支付失败，请重试')) })
          }
        }
      })
    })
    if (!payResult.ok) return payResult

    // ★ fail fast：词库解锁但缺少 bankId → 直接失败，避免 30 秒轮询空转
    //   （此时 bankUnlocks[bankId] 访问 undefined，永远无法确认到账）
    if (productId === 'unlock_bank' && !bankId) {
      return { ok: false, error: '词库参数缺失' }
    }

    // 4. 支付成功 → 轮询确认到账（最多10次 × 间隔3秒 ≈ 30秒）
    //    发货由 payCallback 云函数完成；本地只确认权益已入账，超时则下次打开自动同步
    for (var i = 0; i < 10; i++) {
      await new Promise(function (resolve) { setTimeout(resolve, 3000) })
      var m = await refreshFromCloud(true)
      var confirmed = false
      if (productId === 'vip_monthly' || productId === 'monthly' || productId === 'vip_quarterly' || productId === 'quarterly') {
        confirmed = !!(m && m.level === 'monthly' && m.expireAt > Date.now())
      } else if (productId === 'unlock_bank' || productId === 'bank_lifetime') {
        confirmed = !!(m && m.bankUnlocks && m.bankUnlocks[bankId])
      }
      if (confirmed) return { ok: true, productId: productId }
    }
    return { ok: true, pending: true, tip: '支付成功，权益稍后到账' }
  } catch (e) {
    console.warn('[membership] payOrder 异常:', e.message)
    return { ok: false, error: '网络异常，请稍后重试' }
  }
}

// ====== ★ 开发者支付测试白名单 ======
// 名单内的微信号在开发/体验版也走真实支付链路（沙箱环境，不扣真钱）
var DEV_PAY_OPENIDS = [
  'od9RJ3Qfp4E-5OgTcAfKP8w3E90Q',  // 主号（iPhone）
  'od9RJ3R-87J1WJFZMap4HzvB6EFo'   // 测试号（安卓）
]
var DEV_OPENID_CACHE_KEY = 'qb_dev_openid'

/** 判断当前用户是否为开发者白名单（openid 云函数获取，本地缓存） */
async function _isDevPayUser() {
  try {
    var openid = ''
    try { openid = wx.getStorageSync(DEV_OPENID_CACHE_KEY) || '' } catch (e) {}
    if (!openid) {
      var res = await wx.cloud.callFunction({ name: 'getOpenid' })
      openid = (res && res.result && res.result.openid) || ''
      if (openid) { try { wx.setStorageSync(DEV_OPENID_CACHE_KEY, openid) } catch (e) {} }
    }
    return !!openid && DEV_PAY_OPENIDS.indexOf(openid) >= 0
  } catch (e) {
    return false  // 获取失败保守按普通用户处理（本地模拟）
  }
}

/** 本地模拟支付更新（仅体验版 / 云端降级时；首发版支付失败不再走此路径） */
function _localPayUpdate(productId, bankId) {
  var m = getCache() || ensureLocalDefault()
  var now = Date.now()
  if (productId === 'monthly') {
    m.level = 'monthly'
    var base = (m.expireAt > now && m.level === 'monthly') ? m.expireAt : now
    m.expireAt = base + 30 * 24 * 3600 * 1000
  } else if (productId === 'quarterly') {
    m.level = 'monthly'
    var baseQ = (m.expireAt > now && m.level === 'monthly') ? m.expireAt : now
    m.expireAt = baseQ + 90 * 24 * 3600 * 1000
  } else if (productId === 'bank_lifetime') {
    if (!m.bankUnlocks) m.bankUnlocks = {}
    if (bankId) m.bankUnlocks[bankId] = true
    // 不改 level：词库解锁不等于全局会员
  } else if (productId === 'lifetime') {
    // 兼容旧永久卡（若有）
    m.level = 'lifetime'
    m.expireAt = now + 9999 * 24 * 3600 * 1000
  }
  m.timestamp = now
  setCache(m)
}

/** 供 app 读取当前状态（只读镜像） */
function getVipStatus() {
  return getCache() || ensureLocalDefault()
}

/** 获取当前会员等级（用于 UI 展示） */
function getLevel() {
  if (!isRelease()) return 'lifetime'
  if (_devUnlock.get()) return 'lifetime'
  var m = getCache()
  return m ? m.level : 'free'
}

/** 获取价格列表 */
function getPriceList() {
  return Object.keys(PRICE_TABLE).map(function (k) {
    var p = PRICE_TABLE[k]
    return { id: p.id, label: p.label, fee: p.fee, unit: p.unit, desc: p.desc, hot: !!p.hot }
  })
}

function getCoupon() {
  var m = getCache()
  return (m && m.coupon) || null
}

/**
 * 【沉没成本促单】连续打卡 7/14 天 → 发放月卡 5 折券
 * @param {number} streakDays
 * @returns {{ gift: boolean, coupon?: Object, already?: boolean }}
 */
function checkStreakGift(streakDays) {
  if (streakDays !== 7 && streakDays !== 14) return { gift: false }

  // 防重复：同一 streak 里程碑只触发一次
  var todayKey = 'qb_streak_gift_' + streakDays + '_' + new Date().toISOString().split('T')[0]
  try {
    if (wx.getStorageSync(todayKey)) return { gift: false, already: true }
  } catch (e) {}
  try { wx.setStorageSync(todayKey, Date.now()) } catch (e) {}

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

// ====== ★ 调试用：手动切换会员状态 ======

/** 清掉内存缓存 _cache，下次 getCache() 会重新从 localStorage 读取 */
function clearCache() {
  _cache = null
  console.log('[membership] 内存缓存已清除')
}

/**
 * ★ 调试用：强制重置为免费用户
 * 清内存缓存 + 设 localStorage free + 同步 globalData
 * 控制台用法：require('services/membershipService').resetToFree()
 */
function resetToFree() {
  var m = {
    level: 'free',
    expireAt: 0,
    bankUnlocks: {},
    shareUnlocks: 0,
    coupon: null,
    lastSync: Date.now(),  // ★ 设当前时间，避免 24h 内 refreshFromCloud 从云端拉回
    timestamp: Date.now()
  }
  setCache(m)
  // ★ 同步更新 app.globalData.vipStatus
  try {
    var app = getApp()
    if (app && app.globalData) {
      app.globalData.vipStatus = m
    }
  } catch (e) {}
  console.log('[membership] ⚠️ 已重置为免费用户（调试用）| canAccess 将返回 paywall')
  return m
}

/**
 * ★ 调试用：强制重置为月卡会员（30 天有效）
 * 控制台用法：require('services/membershipService').resetToMonthly()
 */
function resetToMonthly() {
  var now = Date.now()
  var m = {
    level: 'monthly',
    expireAt: now + 30 * 24 * 3600 * 1000,
    bankUnlocks: {},
    shareUnlocks: 0,
    coupon: null,
    lastSync: now,
    timestamp: now
  }
  setCache(m)
  try {
    var app = getApp()
    if (app && app.globalData) {
      app.globalData.vipStatus = m
    }
  } catch (e) {}
  console.log('[membership] ⚠️ 已重置为月卡会员（调试用，30天有效）')
  return m
}

module.exports = {
  init: init,
  isPro: isPro,
  isRelease: isRelease,
  isDevUnlocked: isDevUnlocked,
  triggerDevUnlock: triggerDevUnlock,
  canAccess: canAccess,
  consumeShare: consumeShare,
  shareUnlock: shareUnlock,
  payOrder: payOrder,
  checkStreakGift: checkStreakGift,
  getPriceList: getPriceList,
  getCoupon: getCoupon,
  getLevel: getLevel,
  getVipStatus: getVipStatus,
  checkExpiry: checkExpiry,
  hasBankUnlock: hasBankUnlock,
  isMonthlyActive: isMonthlyActive,
  refreshFromCloud: refreshFromCloud,
  resetToFree: resetToFree,
  resetToMonthly: resetToMonthly,
  clearCache: clearCache,
  PRICE_TABLE: PRICE_TABLE
}
