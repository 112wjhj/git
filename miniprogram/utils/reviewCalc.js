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
  let repairedCount = 0  // ★ 跟踪修复了多少条 nextReviewAt=0 的坏数据
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (!wp || wp.stage < 2 || wp.stage >= 7 || wp.nextReviewAt === undefined) continue
    let effectiveReviewAt = wp.nextReviewAt
    if (effectiveReviewAt === 0) {
      effectiveReviewAt = dataManager.calcNextReview(wp.stage, wp.firstStudyAt || now)
      if (effectiveReviewAt === 0) effectiveReviewAt = now
      wp.nextReviewAt = effectiveReviewAt
      if (!wp.firstStudyAt) wp.firstStudyAt = now
      repairedCount++  // ★ 记录修复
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

  // ★ 只在确实修复了坏数据时才保存进度，避免每次调用都触发不必要的 cloud sync
  if (repairedCount > 0) {
    console.log('[calcUpcomingReviews] 修复了', repairedCount, '条 nextReviewAt=0 的词条，保存 progress')
    try { dataManager.saveProgress(progress, bankId) } catch (e) {}
  }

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
 * ★ 完全动态计算：不依赖任何存储的 completed 字段
 * ★ 返回值：只有当"当前份存在单词 且 每个单词都 stage>=2"时才返回 true
 */
function checkPartLearned(bankId) {
  const words = dataManager.getUnknownWords(bankId)
  const progress = dataManager.getProgress(bankId)
  const plan = dataManager.getStudyPlan(bankId)

  // ★ 防御：plan 为空 → 无学习计划 → 不显示"已完成"
  // 之前返回 true（"无计划=无需学习=已完成"）会导致 plan 数据异常时误显示已完成
  if (!plan) {
    console.warn('[checkPartLearned] plan 为空 → 返回 false（无学习计划，视为未学习）')
    return false
  }

  const partWords = (words || []).filter(w => (w.part || 1) === plan.currentPart)

  // ★ 当前份没有单词 → 未开始学习或数据异常
  if (partWords.length === 0) {
    console.warn('[checkPartLearned] 当前份', plan.currentPart, '无单词 → 返回 false')
    return false
  }

  // ★ 逐个检查：所有单词都必须 wp.stage >= 2 才算完成
  let learnedCount = 0
  let totalCount = partWords.length
  for (const w of partWords) {
    const wp = progress[w.id]
    if (wp && wp.stage >= 2) {
      learnedCount++
    } else {
      // 有任一单词未学 → 未完成（短路，但为了日志不短路）
    }
  }
  const completed = learnedCount >= totalCount

  // ★ 诊断日志：仅在状态变为 true 时输出（避免刷屏），
  // 或通过 query 参数 ?debug=1 全量输出
  if (completed || _debugEnabled()) {
    console.log('[checkPartLearned] bankId=', bankId,
      'part=', plan.currentPart,
      'totalWords=', totalCount,
      'learnedWords=', learnedCount,
      'completed=', completed)
  }

  return completed
}

/** 是否开启调试日志（通过本地开关或页面参数） */
let _debugFlag = null
function _debugEnabled() {
  if (_debugFlag !== null) return _debugFlag
  try {
    const val = wx.getStorageSync('qb_debug_review')
    _debugFlag = val === true || val === 'true' || val === '1'
  } catch (e) { _debugFlag = false }
  return _debugFlag
}

/** 获取最后学习时间（用于 20h 冷却判定） */
function getLastStudyTime(bankId) {
  const plan = dataManager.getStudyPlan(bankId)
  // ★ 修复（审计 核心问题2）：优先用"本份学完时间"（study 完成时写入 plan.lastStudyTime），
  //   而非 plan.createdAt（计划创建时间——第 2 份起学完立即解锁，与"等 20 小时"文案不符）
  // ★ 防御：lastStudyTime 必须落在过去（<= now）且为正值；未来值/0 视为无效，走兜底，
  //   避免错误未来值导致"now - lastTime < 0"永远不解锁
  if (plan && plan.lastStudyTime && plan.lastStudyTime > 0 && plan.lastStudyTime <= Date.now()) {
    return plan.lastStudyTime
  }
  // ★ 兼容旧数据：无 lastStudyTime 时，用本份最大 firstStudyAt 兜底（比 createdAt 更接近真实学完时间）
  const words = dataManager.getUnknownWords(bankId)
  const progress = dataManager.getProgress(bankId)
  let maxFirst = 0
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (wp && wp.firstStudyAt && wp.firstStudyAt > maxFirst) maxFirst = wp.firstStudyAt
  }
  if (maxFirst > 0) return maxFirst
  if (plan && plan.createdAt) return plan.createdAt
  let min = Infinity
  for (const w of (words || [])) {
    const wp = progress[w.id]
    if (wp && wp.nextReviewAt > 0 && wp.nextReviewAt < min) min = wp.nextReviewAt
  }
  // ★ 兜底（lastStudyTime 缺失/无效时）：返回"足够早"的时间，确保不会卡死在 20h 边缘。
  //   原写法 return Date.now() - 20*3600*1000 配合判定 "now - lastTime > 20h"（严格大于），
  //   会导致 lastStudyTime 一旦缺失就永远等于 20h、永远差一点、永远不解锁。
  //   这里返回 21h 前（且 min 分支用 Math.min 防未来时间），保证缺失时立即可解锁。
  return min < Infinity
    ? Math.min(min - 12 * 3600 * 1000, Date.now())
    : Date.now() - 21 * 3600 * 1000
}

module.exports = { countDueReviews, calcUpcomingReviews, formatReviewTime, checkPartLearned, getLastStudyTime }
