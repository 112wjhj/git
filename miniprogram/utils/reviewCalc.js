/**
 * 复习计算工具函数
 * 首页 index、成长足迹 profile 共用
 */
const dataManager = require('../services/dataManager')

/**
 * 统计某个词库的到期复习任务数
 */
function countDueReviews(bankId) {
  const progress = dataManager.getProgress(bankId)
  const words = dataManager.getUnknownWords(bankId)
  const now = Date.now()
  let count = 0
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (wp && wp.stage >= 2 && wp.stage < 7 && wp.nextReviewAt !== undefined && wp.nextReviewAt <= now) {
      count++
    }
  }
  return count
}

/**
 * 按 Day + 第几遍 汇总待复习任务（仅指定词库）
 */
function calcUpcomingReviews(bankId) {
  if (!bankId) return []
  const progress = dataManager.getProgress(bankId)
  const words = dataManager.getUnknownWords(bankId)
  const now = Date.now()

  const map = {}
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (!wp || wp.stage < 2 || wp.stage >= 7 || wp.nextReviewAt === undefined) continue
    let effectiveReviewAt = wp.nextReviewAt
    if (effectiveReviewAt === 0) {
      effectiveReviewAt = dataManager.calcNextReview(wp.stage, wp.firstStudyAt || now)
      if (effectiveReviewAt === 0) effectiveReviewAt = now
      wp.nextReviewAt = effectiveReviewAt
      if (!wp.firstStudyAt) wp.firstStudyAt = now
    }
    const key = wp.part + '_' + wp.stage
    if (!map[key]) {
      map[key] = {
        bankId, part: wp.part, stage: wp.stage, count: 0, nextReviewAt: effectiveReviewAt,
        label: dataManager.STAGE_NAMES[wp.stage + 1] || '第' + (wp.stage + 2) + '遍'
      }
    }
    map[key].count++
    if (effectiveReviewAt < map[key].nextReviewAt) map[key].nextReviewAt = effectiveReviewAt
  }

  try { dataManager.saveProgress(progress, bankId) } catch (e) {}

  return Object.values(map)
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
    .map(r => {
      const reviewType = dataManager.REVIEW_TYPE_MAP[r.stage] || ''
      const passed = r.nextReviewAt <= now
      return {
        ...r,
        key: r.bankId + '_' + r.part + '_' + r.stage,
        passed, reviewType,
        timeStr: passed ? '现在' : formatReviewTime(r.nextReviewAt)
      }
    })
}

/** 将时间戳转为可读倒计时 */
function formatReviewTime(ts) {
  const now = Date.now()
  const diff = ts - now
  if (diff <= 0) return '现在'
  const totalMin = Math.ceil(diff / 60000)
  const days = Math.floor(totalMin / 1440)
  const hours = Math.floor((totalMin % 1440) / 60)
  const mins = totalMin % 60
  let parts = []
  if (days > 0) parts.push(days + '天')
  if (hours > 0) parts.push(hours + '小时')
  if (mins > 0 || parts.length === 0) parts.push(mins + '分钟')
  return parts.join('') + '后'
}

/**
 * 检查当前份内所有单词是否都已至少复习过第 2 遍（stage >= 2）
 */
function checkPartLearned(bankId) {
  const words = dataManager.getUnknownWords(bankId)
  const progress = dataManager.getProgress(bankId)
  const plan = dataManager.getStudyPlan(bankId)
  if (!plan) return true
  const partWords = (words || []).filter(w => {
    const wp = progress[w.id]
    return wp && wp.part === plan.currentPart
  })
  if (partWords.length === 0) return true
  return partWords.every(w => {
    const wp = progress[w.id]
    return wp && wp.stage >= 2
  })
}

/** 获取最后学习时间（用于 20h 冷却判定） */
function getLastStudyTime(bankId) {
  const plan = dataManager.getStudyPlan(bankId)
  if (plan && plan.createdAt) return plan.createdAt
  const words = dataManager.getUnknownWords(bankId)
  const progress = dataManager.getProgress(bankId)
  let min = Infinity
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (wp && wp.nextReviewAt > 0 && wp.nextReviewAt < min) min = wp.nextReviewAt
  }
  return min < Infinity ? min - 12 * 3600 * 1000 : Date.now() - 20 * 3600 * 1000
}

module.exports = { countDueReviews, calcUpcomingReviews, formatReviewTime, checkPartLearned, getLastStudyTime }
