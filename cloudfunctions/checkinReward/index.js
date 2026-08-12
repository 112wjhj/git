/**
 * 云函数：连续打卡奖励发放
 * 规则（用户 2026-08 拍板）：
 *   - 个人连续打卡每满 7 天 → 送 1 天会员（bonusDays +1，免费用户也可获得）
 *   - 搭子全队连续打卡每满 7 天 → 送 2 天会员（由 teamService 发 coupon，本函数不重复发）
 *   - ★ 不叠加：同档期内已领过搭子奖励（2天）→ 个人奖励不再发（只送 2 天，取高不叠加）
 * 防重复：lastRewardStreak 记录上次发放的连续天数，仅当 streak - lastRewardStreak >= 7 时发放
 * 输入：{ streakDays: number }
 * 输出：{ ok, granted, bonusDays, level, expireAt, tip }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const COL = 'membership'       // ★ 与 teamService/checkMembership 同一集合
const TEAM_COL = 'teams'
const USER_TEAM_COL = 'user_teams'
const REWARD_EVERY = 7      // 每连续 7 天
const REWARD_DAYS = 1       // ★ 个人奖励送 1 天（搭子是 2 天，取高不叠加）

exports.main = async function (event) {
  const openid = cloud.getWXContext().OPENID
  if (!openid) return { ok: false, error: '无 openid' }
  const streak = Math.max(0, parseInt(event.streakDays, 10) || 0)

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
      await db.collection(COL).doc(rec._id).update({
        data: {
          bonusDays: newBonusDays,
          lastRewardStreak: newLastStreak,
          updatedAt: db.serverDate()
        }
      })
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
