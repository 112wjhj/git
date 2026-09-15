/**
 * 服务端付费鉴权 + 云端原子额度（P0-3 修复）
 * ─────────────────────────────
 * ★ 背景：此前会员/额度判定全在客户端（vip_status 本地缓存 + localStorage 额度），
 *   改 storage 或直调云函数即可绕过付费墙。本模块把判定下沉到服务端：
 *   - requireMember(bankId)  付费功能：需 lifetime / 有效月卡(bonus) / 词库解锁
 *   - consumeQuota(feature, limit, bankId)  每日额度：云端按 openid+日期 原子计数，会员不限
 *
 * ★ 集合：membership（会员状态，与 checkMembership/payCallback 共用）
 *         ai_usage（额度计数：_id = openid_feature_YYYY-MM-DD）
 *
 * ★ 用法（云函数 main 开头）：
 *   const auth = require('./authService')
 *   const g = await auth.requireMember(bankId); if (!g.ok) return { ok:false, error:g.error, code:g.code }
 *   const q = await auth.consumeQuota('article', 1, bankId); if (!q.ok) return { ok:false, error:q.error, code:q.code }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

const MEMBER_COL = 'membership'
const USAGE_COL = 'ai_usage'

// ★ 云成本审计：集合存在性只需确认一次，模块级标记后不再每次调用都打管理面 API
let _usageColReady = false

function getOpenid() {
  try { return cloud.getWXContext().OPENID || '' } catch (e) { return '' }
}

async function getMembership(openid) {
  try {
    const res = await db.collection(MEMBER_COL).where({ openid: openid }).limit(1).get()
    return res.data[0] || null
  } catch (e) {
    return null
  }
}

/** 是否有效会员 / 词库解锁（bankId 可空：仅全局会员） */
function isVip(m, bankId) {
  if (!m) return false
  if (m.level === 'lifetime') return true
  const now = Date.now()
  if ((m.level === 'monthly' || m.level === 'bonus') && m.expireAt && m.expireAt > now) return true
  if (bankId && m.bankUnlocks && m.bankUnlocks[bankId]) return true
  return false
}

/** 东八区日期 YYYY-MM-DD（与前端本地日期键一致） */
function _todayStr() {
  const d = new Date(Date.now() + 8 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

/**
 * 付费功能鉴权：需会员或词库解锁。
 * @returns {{ok:boolean, error?:string, code?:string}}
 */
async function requireMember(bankId) {
  const openid = getOpenid()
  if (!openid) return { ok: false, error: '无登录态', code: 'AUTH' }
  const m = await getMembership(openid)
  if (isVip(m, bankId)) return { ok: true, openid: openid }
  return { ok: false, error: '需开通会员或解锁词库后使用', code: 'PAYWALL' }
}

/**
 * 每日额度消费（云端原子计数）：会员/词库解锁不限量。
 * 普通用户每 openid+feature+日期 最多 limit 次。
 * @param {string} feature article | hot | coach | ...
 * @param {number} limit 每日免费次数
 * @param {string} [bankId] 词库解锁判定（可选）
 * @returns {{ok:boolean, error?:string, code?:string, quotaLeft?:number}}
 */
async function consumeQuota(feature, limit, bankId) {
  const openid = getOpenid()
  if (!openid) return { ok: false, error: '无登录态', code: 'AUTH' }
  const m = await getMembership(openid)
  if (isVip(m, bankId)) return { ok: true, quotaLeft: -1, openid: openid }

  const date = _todayStr()
  const key = openid + '_' + feature + '_' + date
  try {
    // 确保集合存在（模块级只确认一次）
    if (!_usageColReady) {
      try { await db.createCollection(USAGE_COL) } catch (e) { /* 已存在 */ }
      _usageColReady = true
    }
    // 原子：创建（已存在则忽略）→ 条件更新（count < limit 才 +1）
    try {
      await db.collection(USAGE_COL).add({ data: { _id: key, openid: openid, feature: feature, date: date, count: 0, createdAt: db.serverDate() } })
    } catch (e) { /* _id 冲突 = 今日已有记录 */ }
    const upd = await db.collection(USAGE_COL).where({
      _id: key,
      count: db.command.lt(limit)
    }).update({ data: { count: db.command.inc(1), updatedAt: db.serverDate() } })
    const updated = upd.stats && upd.stats.updated
    if (updated > 0) {
      return { ok: true, quotaLeft: Math.max(0, limit - 1 - (updated - 1)), openid: openid }
    }
    // 未更新 = 已达上限或记录不存在（创建竞态失败）
    return { ok: false, error: '今日免费次数已用完，升级会员可无限使用', code: 'QUOTA', quotaLeft: 0 }
  } catch (e) {
    console.warn('[authService] 额度校验异常（放行）:', e.message || e)
    return { ok: true, openid: openid }
  }
}

module.exports = { requireMember: requireMember, consumeQuota: consumeQuota, isVip: isVip }
