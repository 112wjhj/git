/**
 * scheduleService — 艾宾浩斯遗忘曲线排期算法
 * 
 * 这是整个应用中唯一知道"何时该复习"的地方。
 * 所有页面/其他服务都通过此模块计算复习时间，保证排期逻辑单点维护。
 * 
 * 复习时间线（每份单词独立推进）：
 *   Stage 0 → 初始学习（Day 1 上午）
 *   Stage 1 → 微复习完成（同一 session 内）
 *   Stage 2 → 30分钟总复习完成（同一 session 内）
 *   Stage 3 → 12小时后（Day 1 晚上）
 *   Stage 4 → 48小时后（Day 2 晚上）
 *   Stage 5 → 96小时后（Day 4 晚上）
 *   Stage 6 → 192小时后（Day 8 上午）→ MASTERED
 */

const STAGE_LABELS = {
  0: '初始学习',
  1: '微复习',
  2: '30分钟总复习',
  3: '12小时复习',
  4: '48小时复习',
  5: '96小时复习',
  6: '已掌握 ✓'
}

// 从当前 stage 到下一步复习的间隔（毫秒）
// key = 当前 stage（从此 stage 过渡到下一 stage 的等待时间）
const STAGE_INTERVALS_MS = {
  0: 0,              // Stage 0→1：微复习，无间隔（同一 session）
  1: 25 * 60 * 1000, // Stage 1→2：约25分钟后总复习（同一 session）
  2: 12 * 3600 * 1000, // Stage 2→3：12小时
  3: 48 * 3600 * 1000, // Stage 3→4：48小时（距首次 48h）
  4: 96 * 3600 * 1000, // Stage 4→5：96小时（距首次 96h）
  5: 192 * 3600 * 1000, // Stage 5→6：192小时（距首次 192h）
}

const MAX_STAGE = 6

/**
 * 获取复习描述标签
 */
function getStageLabel(stage) {
  return STAGE_LABELS[stage] || '未知'
}

/**
 * 计算单词下一步复习时间
 * @param {Date} learnedAt - 首次学习时间
 * @param {number} currentStage - 当前 stage (0-5)
 * @returns {Date|null} - 下次复习时间，stage=6 返回 null（已掌握）
 */
function getNextReviewDate(learnedAt, currentStage) {
  if (currentStage >= MAX_STAGE) return null
  const interval = STAGE_INTERVALS_MS[currentStage]
  if (interval === undefined) return null
  return new Date(learnedAt.getTime() + interval)
}

/**
 * 推进到下一个 stage
 * @param {number} currentStage
 * @returns {number} - 新 stage
 */
function advanceStage(currentStage) {
  if (currentStage >= MAX_STAGE) return MAX_STAGE
  return currentStage + 1
}

/**
 * 获取复习类型标签（用于云函数参数/UI显示）
 * @param {number} targetStage - 目标 stage
 */
function getReviewType(targetStage) {
  const map = {
    3: '12h',
    4: '48h',
    5: '96h',
    6: '192h'
  }
  return map[targetStage] || null
}

/**
 * 获取今日应学的任务描述
 * @param {number} dayOffset - 从开始学习第几天（0 = Day1）
 * @param {number} partsCount - 总份数（默认10）
 * @returns {object} - { learnPart: number|null, reviews: Array<{type:string, part:number}> }
 */
function getDailyTasks(dayOffset, partsCount = 10) {
  const tasks = {
    learnPart: null,      // 今天要学的份数索引 (1-based)
    reviews: []           // 今天要复习的任务
  }

  // 新学：每天学一份，直到学完
  if (dayOffset < partsCount) {
    tasks.learnPart = dayOffset + 1
  }

  // 复习：遍历已学的每一份，检查是否到期
  const learnedParts = Math.min(dayOffset, partsCount)
  for (let part = 1; part <= learnedParts; part++) {
    const partDayOffset = dayOffset - (part - 1)  // 这份是第几天学的

    // Stage 2→3: 12h (当天晚上)
    if (partDayOffset >= 0.5) {
      tasks.reviews.push({ type: '12h', part, stage: 3 })
    }
    // Stage 3→4: 48h (Day + 2 晚上)
    if (partDayOffset >= 2) {
      tasks.reviews.push({ type: '48h', part, stage: 4 })
    }
    // Stage 4→5: 96h (Day + 4 晚上)
    if (partDayOffset >= 4) {
      tasks.reviews.push({ type: '96h', part, stage: 5 })
    }
    // Stage 5→6: 192h (Day + 8 上午)
    if (partDayOffset >= 8) {
      tasks.reviews.push({ type: '192h', part, stage: 6 })
    }
  }

  return tasks
}

module.exports = {
  STAGE_LABELS,
  STAGE_INTERVALS_MS,
  MAX_STAGE,
  getStageLabel,
  getNextReviewDate,
  advanceStage,
  getReviewType,
  getDailyTasks
}
