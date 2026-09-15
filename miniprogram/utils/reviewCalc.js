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
    // ★ 学满七遍（stage>=7）后不再统一定时调度，由用户自主复习 → 不计入"待复习任务"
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
    // ★ 学满七遍（stage>=7）后不再统一定时调度 → 不生成复习任务；七遍内照常定时复习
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
        label: dataManager.getRoundLabel(wp.stage + 1) || ('第' + (wp.stage + 1) + '遍')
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
      const reviewType = dataManager.getReviewType(r.stage)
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
  const now = Date.now()
  // ★ 彻底修复：冷却只能使用「完成时写入、且不会被复习/速刷刷新」的可信锚点。
  //   1) plan.partCompletedAt：study 本份学完时写入的专用锚点（首选，最可靠）
  //   2) plan.lastStudyTime：旧字段，兼容历史数据
  //   两者都必须落在「过去」（<= now）；未来值视为无效（防止时钟异常导致 now - lastTime < 0 永不解锁）。
  if (plan) {
    const doneAt = plan.partCompletedAt || 0
    if (doneAt > 0 && doneAt <= now) return doneAt
    const last = plan.lastStudyTime || 0
    if (last > 0 && last <= now) return last
  }
  // ★ 关键修复：不再回退 max(firstStudyAt)。
  //   旧实现把「本份最大 firstStudyAt」当兜底锚点，而 study 提交路径会在单词距上次学习超过 12h 时
  //   把 firstStudyAt 刷新为 now —— 于是只要上面的锚点缺失（云恢复 / 存储写失败 / 被旧快照覆盖），
  //   每次速刷、复习都会把锚点往前推，导致「20h 永远差一点、永远不解锁」的永久卡死。
  // ★ fail-open：拿不到可信锚点就视为「很久以前就已完成」，直接放行下一份（返回 0 → now - 0 远大于 20h）。
  //   宁可偶尔少等一次，也绝不因为数据异常把用户永久锁在冷却态。
  console.warn('[getLastStudyTime] 无可信完成锚点 → fail-open 放行 | bankId=', bankId,
    '| partCompletedAt=', plan && plan.partCompletedAt,
    '| lastStudyTime=', plan && plan.lastStudyTime)
  return 0
}

module.exports = { countDueReviews, calcUpcomingReviews, formatReviewTime, checkPartLearned, getLastStudyTime }
