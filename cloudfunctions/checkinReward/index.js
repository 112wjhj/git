/**
 * 云函数：连续打卡奖励发放
 * 规则（用户 2026-08 拍板）：
 *   - 个人连续打卡每满 7 天 → 送 1 天会员（bonusDays +1，免费用户也可获得）
 *   - 搭子全队连续打卡每满 7 天 → 送 2 天会员（由 teamService 发 coupon，本函数不重复发）
 *   - ★ 不叠加：同档期内已领过搭子奖励（2天）→ 个人奖励不再发（只送 2 天，取高不叠加）
 * 防重复：lastRewardStreak 记录上次发放的连续天数，仅当 streak - lastRewardStreak >= 7 时发放
 * 输入：{ streakDays: number }
 * 输出：{ ok, granted, bonusDays, level, expireAt, tip }
 *
 * ★ 安全加固（P0-4）：
 *   - streakDays 服务端封顶（≤ 365），且同一 openid 每日最多调用 1 次（防伪造大数刷会员）
 *   - 发放使用「条件更新」（where lastRewardStreak == 旧值）保证原子性，并发/重试不重复发奖
 *   - 前端领取成功后需调用本函数把 bonusDays 写入云端 membership（见 onStreakGiftClaim），
 *     使云端与本地一致，避免本地 grantVipDays 被 refreshFromCloud 覆盖丢失
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const COL = 'membership'       // ★ 与 teamService/checkMembership 同一集合
const TEAM_COL = 'teams'
const USER_TEAM_COL = 'user_teams'
const REWARD_EVERY = 7      // 每连续 7 天
const REWARD_DAYS = 1       // ★ 个人奖励送 1 天（搭子是 2 天，取高不叠加）
const MAX_STREAK = 365      // ★ 服务端封顶：超过视为异常（伪造）
const CLAIM_LIMIT_COL = 'reward_claims'  // 领取频控集合（_id = openid_YYYY-MM-DD）

exports.main = async function (event) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }
  // ★ 封顶：正常用户连续打卡不可能超过 365 天；超限直接拒绝（防伪造大数）
  const streak = Math.min(MAX_STREAK, Math.max(0, parseInt(event.streakDays, 10) || 0))

  // ★ 每日限 1 次领取（防并发/重试/伪造重复调用）
  try {
    const todayStr = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
    const claimKey = openid + '_' + todayStr
    try { await db.createCollection(CLAIM_LIMIT_COL) } catch (e) { /* 已存在 */ }
    try {
      await db.collection(CLAIM_LIMIT_COL).add({ data: { _id: claimKey, openid: openid, date: todayStr, createdAt: db.serverDate() } })
    } catch (e) {
      // _id 冲突 = 今日已领取过 → 直接返回当前状态（幂等）
      console.log('[checkinReward] 今日已调用过（频控）:', openid)
      const cur = await db.collection(COL).where({ openid: openid }).limit(1).get()
      const rec = cur.data[0]
      return {
        ok: true, granted: false, streak: streak,
        bonusDays: (rec && rec.bonusDays) || 0,
        level: (rec && rec.level) || 'free',
        expireAt: (rec && rec.expireAt) || 0,
        tip: '今日已领取过奖励'
      }
    }
  } catch (e) {
    console.warn('[checkinReward] 频控异常（放行）:', e.message || e)
  }

  try {
    // 1. 读/建会员记录（membership 集合）
    let query = await db.collection(COL).where({ openid }).limit(1).get()
    let rec = query.data[0]
    const now = Date.now()
    if (!rec) {
      rec = {
        openid,
        level: 'free',
        expireAt: 0,
        bankUnlocks: {},
        shareUnlocks: 0,
        coupon: null,
        bonusDays: 0,
        lastRewardStreak: 0,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate()
      }
      try {
        await db.collection(COL).add({ data: rec })
      } catch (e) {
        query = await db.collection(COL).where({ openid }).limit(1).get()
        rec = query.data[0]
      }
    }
    if (!rec) return { ok: false, error: '会员记录创建失败' }

    const bonusDays = rec.bonusDays || 0
    const lastRewardStreak = rec.lastRewardStreak || 0

    // 2. 计算本轮可发放档位
    const earned = Math.floor((streak - lastRewardStreak) / REWARD_EVERY)
    let granted = false
    let newBonusDays = bonusDays
    let newLastStreak = lastRewardStreak

    if (earned > 0) {
      // ★ 不叠加检查：本轮档期内是否已领过搭子奖励（搭子送 2 天 > 个人 1 天，领了搭子就不再发个人）
      //   搭子奖励由 teamService 写 teams.rewardTiers（tier=7/14/21...），查用户所在队伍
      let gotTeamReward = false
      try {
        const ut = await db.collection(USER_TEAM_COL).where({ openid }).limit(1).get()
        if (ut.data && ut.data.length > 0) {
          const teamId = ut.data[0].teamId
          const tr = await db.collection(TEAM_COL).doc(teamId).get().catch(function () { return null })
          if (tr && tr.data) {
            const rewardTiers = tr.data.rewardTiers || {}
            // 本轮涉及的所有档位（lastRewardStreak+7 ~ lastRewardStreak+earned*7）
            for (let t = lastRewardStreak + REWARD_EVERY; t <= lastRewardStreak + earned * REWARD_EVERY; t += REWARD_EVERY) {
              if (rewardTiers[t]) { gotTeamReward = true; break }
            }
          }
        }
      } catch (e) { /* 队伍查询失败不阻塞 */ }

      if (!gotTeamReward) {
        newBonusDays = bonusDays + earned * REWARD_DAYS
        granted = true
      }
      newLastStreak = lastRewardStreak + earned * REWARD_EVERY   // ★ 无论是否叠加都推进，防止下次重复
      // ★ 条件更新（原子）：仅当 lastRewardStreak 仍为旧值时写入，并发/重试不会重复累加
      const updRes = await db.collection(COL).where({
        _id: rec._id,
        lastRewardStreak: lastRewardStreak
      }).update({
        data: {
          bonusDays: newBonusDays,
          lastRewardStreak: newLastStreak,
          updatedAt: db.serverDate()
        }
      })
      const updCount = updRes.stats && updRes.stats.updated
      if (!(updCount > 0)) {
        // 条件未命中 = 并发下已被其他请求更新 → 本次不重复发奖（幂等返回）
        console.warn('[checkinReward] 条件更新未命中（并发），跳过发放:', openid, '| lastRewardStreak:', lastRewardStreak)
        granted = false
        newBonusDays = bonusDays
        newLastStreak = lastRewardStreak
      }
    }

    // 3. 返回当前会员状态（bonusDays 折算）
    let level = rec.level
    let expireAt = rec.expireAt || 0
    if (level === 'monthly' && expireAt && expireAt <= now) level = 'free'
    let effectiveExpireAt = (level === 'monthly') ? expireAt : 0
    if (newBonusDays > 0) {
      const base = Math.max(effectiveExpireAt, now)
      const withBonus = base + newBonusDays * 24 * 3600 * 1000
      if (withBonus > now) {
        effectiveExpireAt = withBonus
        if (level === 'free' || (level === 'monthly' && (rec.expireAt || 0) <= now)) {
          level = 'bonus'
        }
      }
    }

    return {
      ok: true,
      granted,
      streak,
      bonusDays: newBonusDays,
      lastRewardStreak: newLastStreak,
      level,
      expireAt: effectiveExpireAt || expireAt,
      tip: granted ? ('连续打卡 ' + streak + ' 天，赠送 ' + earned * REWARD_DAYS + ' 天会员！') : (earned > 0 ? '已领取搭子奖励，个人奖励不叠加' : '')
    }
  } catch (e) {
    console.error('[checkinReward] 异常:', e)
    return { ok: false, error: '奖励发放失败' }
  }
}
