/**
 * studyService — 学习计划管理
 * 
 * 职责：学习计划初始化、每日任务获取、学习会话管理、进度更新
 * 调用：云函数 studyPlan
 * 依赖：scheduleService（排期计算）
 */

const scheduleService = require('./scheduleService')
const CLOUD_FN = 'studyPlan'

/**
 * 获取当前学习状态
 */
async function getStudyStatus() {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getStatus' }
  })
  return res.result.data || null
}

/**
 * 入学考试完成后初始化学习计划
 * @param {string} bankId - 词库 ID
 * @param {string} bankName - 词库名称
 * @param {Array} allWords - 全部单词
 * @param {Array} knownIds - 已掌握的单词 ID 列表
 * @param {Array} unknownIds - 需要学的单词 ID 列表
 */
async function initStudyPlan(bankId, bankName, allWords, knownIds, unknownIds) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: {
      type: 'initPlan',
      bankId,
      bankName,
      totalWords: allWords.length,
      knownIds,
      unknownIds
    }
  })
  return res.result
}

/**
 * 获取今日学习/复习任务
 */
async function getTodayTasks() {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getTodayTasks' }
  })
  return res.result.data || []
}

/**
 * 获取某份的所有单词
 */
async function getPartWords(partIndex) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getPartWords', partIndex }
  })
  return res.result.data || []
}

/**
 * 获取某份中需要复习的单词
 */
async function getReviewWords(reviewType, partIndex) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getReviewWords', reviewType, partIndex }
  })
  return res.result.data || []
}

/**
 * 完成一个学习会话
 */
async function completeSession(sessionData) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: {
      type: 'completeSession',
      ...sessionData
    }
  })
  return res.result
}

/**
 * 记录单个单词的复习结果
 */
async function recordReview(wordId, reviewType, remembered) {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: {
      type: 'recordReview',
      wordId,
      reviewType,
      remembered
    }
  })
  return res.result
}

/**
 * 获取统计数据
 */
async function getStats() {
  const res = await wx.cloud.callFunction({
    name: CLOUD_FN,
    data: { type: 'getStats' }
  })
  return res.result.data || {
    totalDays: 0,
    masteredWords: 0,
    learningWords: 0,
    totalReviews: 0,
    bankName: '',
    totalPercent: 0,
    stages: [
      { stage: 0, name: '初始学习', count: 0, percent: 0 },
      { stage: 1, name: '微复习', count: 0, percent: 0 },
      { stage: 2, name: '30分钟总复习', count: 0, percent: 0 },
      { stage: 3, name: '12小时复习', count: 0, percent: 0 },
      { stage: 4, name: '48小时复习', count: 0, percent: 0 },
      { stage: 5, name: '96小时复习', count: 0, percent: 0 },
      { stage: 6, name: '已掌握 ✓', count: 0, percent: 0 }
    ],
    schedule: []
  }
}

/**
 * 获取下一次复习的友好标签
 */
function getNextReviewLabel(reviewType) {
  const map = {
    '12h': '12小时后',
    '48h': '2天后',
    '96h': '4天后',
    '192h': '8天后'
  }
  return map[reviewType] || ''
}

module.exports = {
  getStudyStatus,
  initStudyPlan,
  getTodayTasks,
  getPartWords,
  getReviewWords,
  completeSession,
  recordReview,
  getStats,
  getNextReviewLabel
}
