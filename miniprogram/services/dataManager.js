/**
 * 七遍记忆时间线（从初次背诵算起）
 *
 * Stage 0: 待学习
 * Stage 1: 第1遍完成（初次背诵，0h）
 * Stage 2: 第2遍完成（立刻复习，0h）
 * Stage 3: 第3遍完成（30分钟后复习，+0.5h）
 * Stage 4: 第4遍完成（12小时后复习，+12h）
 * Stage 5: 第5遍完成（36小时后复习，+36h）
 * Stage 6: 第6遍完成（84小时后复习，+84h）
 * Stage 7: 第7遍完成（168小时后复习，+168h）→ 已掌握 ✓
 *
 * ★ 所有数据按 bankId 分 key 存储，多词库进度互不覆盖
 */

// ===== 旧版全局 key（用于一次性数据迁移）=====
const OLD_KEYS = {
  STUDY_PLAN: 'qb_study_plan',
  PROGRESS: 'qb_progress',
  UNKNOWN_WORDS: 'qb_unknown_words'
}

// ===== 新版按词库分 key =====
const KEYS = {
  STUDY_PLAN: 'qb_study_plan_',
  PROGRESS: 'qb_progress_',
  UNKNOWN_WORDS: 'qb_unknown_words_',
  BANK_PREFIX: 'qb_bank_'
}

// ===== 当前活跃词库 =====
let _currentBankId = ''

function get(key) { try { const r = wx.getStorageSync(key); return r ? JSON.parse(r) : null } catch (e) { return null } }
function set(key, d) { try { wx.setStorageSync(key, JSON.stringify(d)) } catch (e) {} }
function remove(key) { try { wx.removeStorageSync(key) } catch (e) {} }

// ===== 一次性数据迁移：旧全局 key → 新按词库 key =====
function migrateOldData() {
  const migrated = wx.getStorageSync('qb_migrated_v2')
  if (migrated) return

  const oldPlan = get(OLD_KEYS.STUDY_PLAN)
  const oldProgress = get(OLD_KEYS.PROGRESS)
  const oldWords = get(OLD_KEYS.UNKNOWN_WORDS)

  if (!oldPlan || !oldPlan.bankId) {
    wx.setStorageSync('qb_migrated_v2', true)
    return
  }

  const bankId = oldPlan.bankId
  console.log('[dataManager] 迁移旧数据 → bankId:', bankId)

  set(KEYS.STUDY_PLAN + bankId, oldPlan)
  set(KEYS.PROGRESS + bankId, oldProgress || {})
  set(KEYS.UNKNOWN_WORDS + bankId, oldWords || [])

  remove(OLD_KEYS.STUDY_PLAN)
  remove(OLD_KEYS.PROGRESS)
  remove(OLD_KEYS.UNKNOWN_WORDS)

  wx.setStorageSync('qb_migrated_v2', true)
}

// 启动时执行一次
try { migrateOldData() } catch (e) {}

// ===== 当前词库管理 =====
function setCurrentBankId(bankId) { _currentBankId = bankId }
function getCurrentBankId() { return _currentBankId }

// ===== 学习计划 =====
function getStudyPlan(bankId) {
  const id = bankId || _currentBankId
  return id ? get(KEYS.STUDY_PLAN + id) : null
}
function saveStudyPlan(plan) {
  if (!plan || !plan.bankId) return
  _currentBankId = plan.bankId
  set(KEYS.STUDY_PLAN + plan.bankId, plan)
}
function removeStudyPlan(bankId) {
  const id = bankId || _currentBankId
  if (!id) return
  remove(KEYS.STUDY_PLAN + id)
  remove(KEYS.PROGRESS + id)
  remove(KEYS.UNKNOWN_WORDS + id)
  if (_currentBankId === id) _currentBankId = ''
}

/** 获取所有词库的学习计划 */
function getAllStudyPlans() {
  try {
    const res = []
    const allKeys = wx.getStorageInfoSync().keys || []
    const prefix = KEYS.STUDY_PLAN
    for (const k of allKeys) {
      if (k.startsWith(prefix)) {
        const bankId = k.substring(prefix.length)
        if (!bankId) continue
        const plan = get(k)
        if (plan) res.push({ bankId, plan })
      }
    }
    return res
  } catch (e) { return [] }
}

// ===== 单词进度 =====
function getProgress(bankId) {
  const id = bankId || _currentBankId
  return id ? (get(KEYS.PROGRESS + id) || {}) : {}
}
function saveProgress(p, bankId) {
  const id = bankId || _currentBankId
  if (!id) return
  set(KEYS.PROGRESS + id, p)
}
function getWordProgress(wordId, bankId) {
  const p = getProgress(bankId)
  return p[wordId] || null
}
function updateWordProgress(wordId, d, bankId) {
  const id = bankId || _currentBankId
  const p = getProgress(id)
  p[wordId] = { ...p[wordId], ...d }
  saveProgress(p, id)
}

// ===== 未知单词 =====
function getUnknownWords(bankId) {
  const id = bankId || _currentBankId
  return id ? (get(KEYS.UNKNOWN_WORDS + id) || []) : []
}
function saveUnknownWords(w, bankId) {
  const id = bankId || _currentBankId
  if (!id) return
  set(KEYS.UNKNOWN_WORDS + id, w)
}

// ===== 词库 =====
async function getBank(id) { return get(KEYS.BANK_PREFIX + id) }
async function saveBank(id, d) { set(KEYS.BANK_PREFIX + id, d) }

// ===== 七遍阶段定义 =====
const STAGE_NAMES = ['待学习', '第1遍·初次背诵', '第2遍·立刻复习',
  '第3遍·30分钟复习', '第4遍·12小时复习', '第5遍·36小时复习',
  '第6遍·84小时复习', '第7遍·168小时复习 ✓']

const PASS_INTERVALS = {
  3: 12 * 3600 * 1000,
  4: 36 * 3600 * 1000,
  5: 84 * 3600 * 1000,
  6: 168 * 3600 * 1000
}

const REVIEW_TYPE_MAP = { 2: '30min', 3: '12h', 4: '36h', 5: '84h', 6: '168h' }
const REVIEW_LABELS = { '30min': '30分钟', '12h': '12小时', '36h': '36小时', '84h': '84小时', '168h': '168小时' }

function calcNextReview(stage, firstStudyAt) {
  const interval = PASS_INTERVALS[stage]
  if (!interval || !firstStudyAt) return 0
  return firstStudyAt + interval
}

// ===== 统计（支持指定 bankId）=====
function getStats(bankId) {
  const id = bankId || _currentBankId
  const plan = getStudyPlan(id)
  const progress = getProgress(id)
  const words = getUnknownWords(id)
  if (!plan || !words.length) {
    return { bankId: id, bankName: '', totalWords: 0, masteredWords: 0, learningWords: 0,
      totalPercent: 0, stages: [], currentPart: 0, partCount: 10 }
  }
  const sc = {}
  for (let i = 0; i <= 7; i++) sc[i] = 0
  let mastered = 0, learning = 0
  for (const w of words) {
    const wp = progress[w.id]
    const s = wp ? Math.max(0, Math.min(7, wp.stage)) : 0
    sc[s] = (sc[s] || 0) + 1
    if (s >= 7) mastered++
    else if (s > 0) learning++
  }
  const total = words.length || 1
  const stages = STAGE_NAMES.map((name, i) => ({
    stage: i, name, count: sc[i] || 0,
    percent: Math.round(((sc[i] || 0) / total) * 100)
  }))
  return {
    bankId: id, bankName: plan.bankName, totalWords: total,
    masteredWords: mastered, learningWords: learning,
    pendingWords: sc[0], totalPercent: Math.round((mastered / total) * 100),
    stages, currentPart: plan.currentPart, partCount: plan.partCount
  }
}

function splitIntoParts(words, n = 10) {
  // 随机打乱后再分布，避免字母顺序集中
  const shuffled = [...words]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const parts = Array.from({ length: n }, () => [])
  shuffled.forEach((w, i) => parts[i % n].push(w))
  return parts
}

/**
 * 从指定份号开始，重新随机分配之后所有份的单词。
 * 例：reshuffleFromPart(bankId, 6) 会把第 6~10 份的单词打乱后重新均分到 6~10 份。
 * @param {string} bankId 词库 ID
 * @param {number} fromPart 从第几份开始（含）
 * @param {number} partCount 总份数，默认 10
 */
function reshuffleFromPart(bankId, fromPart = 2, partCount = 10) {
  const words = getUnknownWords(bankId)
  if (!words || words.length === 0) return 0

  const progress = getProgress(bankId)

  const before = []        // fromPart 之前的单词，不动
  const keepSame = []      // fromPart 及之后，但已学过（stage >= 1），保持原份
  const toShuffle = []     // fromPart 及之后，完全未学（stage < 1），打乱重分

  for (const w of words) {
    if (w.part < fromPart) {
      before.push(w)
    } else {
      const wp = progress[w.id]
      // stage >= 1 表示已经有过学习记录（初次背诵完成或进入复习周期），保留原份不动
      if (wp && wp.stage >= 1) {
        keepSame.push(w)
      } else {
        toShuffle.push(w)
      }
    }
  }

  if (toShuffle.length === 0) {
    // 没有可打乱的单词，但可继续更新（以防之前运行中断）
    return 0
  }

  // Fisher-Yates 洗牌
  for (let i = toShuffle.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [toShuffle[i], toShuffle[j]] = [toShuffle[j], toShuffle[i]]
  }

  // 重新分配到 fromPart ~ partCount
  const remainingParts = partCount - fromPart + 1
  const reassigned = toShuffle.map((w, i) => {
    w.part = fromPart + (i % remainingParts)
    return w
  })

  const newWords = [...before, ...keepSame, ...reassigned]
  saveUnknownWords(newWords, bankId)

  // 同步更新 progress 里的 part 字段（只更新被重分的单词）
  for (const w of reassigned) {
    if (progress[w.id]) {
      progress[w.id].part = w.part
    }
  }
  saveProgress(progress, bankId)

  return reassigned.length
}

/**
 * 修复数据：把被错误分散的已学单词归位，未学单词重新打乱。
 * 用于修复旧版 reshuffleFromPart bug 导致的数据散乱。
 * @param {string} bankId 词库 ID
 * @returns {{ fixed: number, reshuffled: number }}
 */
function repairPartition(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { fixed: 0, reshuffled: 0 }

  const { currentPart, partCount } = plan
  const words = getUnknownWords(bankId)
  const progress = getProgress(bankId)

  // 每份应有的平均单词数
  const avgPerPart = Math.ceil(words.length / partCount)

  // 1) 把错散到 currentPart 之后（> currentPart）的已学单词搬回 currentPart
  let fixed = 0
  for (const w of words) {
    if (w.part > currentPart) {
      const wp = progress[w.id]
      if (wp && wp.stage >= 1) {
        w.part = currentPart
        if (progress[w.id]) progress[w.id].part = currentPart
        fixed++
      }
    }
  }

  // 2) 统计 currentPart 里已学 / 未学数量
  let learnedInCurrent = 0
  const unlearnedInCurrent = []
  for (const w of words) {
    if (w.part !== currentPart) continue
    const wp = progress[w.id]
    if (wp && wp.stage >= 1) {
      learnedInCurrent++
    } else {
      unlearnedInCurrent.push(w)
    }
  }

  // 3) 如果未学词超出该份应有的上限，裁掉多出来的
  const maxUnlearned = Math.max(0, avgPerPart - learnedInCurrent)
  const excess = maxUnlearned < unlearnedInCurrent.length
    ? unlearnedInCurrent.splice(maxUnlearned)
    : []

  // 4) 收集 currentPart 之后所有未学词 + 从 currentPart 裁出的多余未学词
  const pool = excess.concat(words.filter(w => {
    if (w.part <= currentPart) return false
    const wp = progress[w.id]
    return !wp || wp.stage < 1
  }))

  if (pool.length === 0) {
    saveUnknownWords(words, bankId)
    saveProgress(progress, bankId)
    return { fixed, reshuffled: 0 }
  }

  // 5) Fisher-Yates 洗牌
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  // 6) 均分到 currentPart+1 ~ partCount
  const remainingParts = partCount - currentPart
  pool.forEach((w, i) => {
    w.part = currentPart + 1 + (i % remainingParts)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  return { fixed, reshuffled: pool.length }
}

/**
 * 清理多余的复习任务：把当前份中 stage>=2 的单词移出、
 * 重置为未学（stage=0），均分到后面的份数。
 * 用于清理 bug 导致的虚假复习任务。
 * @param {string} bankId
 * @returns {number} 移出的单词数
 */
function dismissExtraReviews(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return 0

  const { currentPart, partCount } = plan
  const words = getUnknownWords(bankId)
  const progress = getProgress(bankId)

  const stay = []       // 留在 currentPart 的词（stage < 2 的）
  const removed = []    // 移出的词（stage >= 2）

  for (const w of words) {
    if (w.part === currentPart) {
      const wp = progress[w.id]
      if (wp && wp.stage >= 2) {
        // 重置进度
        wp.stage = 0
        wp.nextReviewAt = 0
        wp.firstStudyAt = 0
        removed.push(w)
      } else {
        stay.push(w)
      }
    }
  }

  if (removed.length === 0) return 0

  // Fisher-Yates 洗牌
  for (let i = removed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [removed[i], removed[j]] = [removed[j], removed[i]]
  }

  // 均分到 currentPart+1 ~ partCount
  const remainingParts = partCount - currentPart
  removed.forEach((w, i) => {
    w.part = currentPart + 1 + (i % remainingParts)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)
  return removed.length
}

/**
 * 重建当前份及之后所有份：重置所有进度为未学，重新均分，
 * 然后把当前份中约一半单词标记为"已学过"(stage=1)，
 * 模拟"学了一半"的中间态——不生复习任务、不显示已完成。
 * @param {string} bankId
 * @returns {{ total: number, restored: number }}
 */
function restoreCurrentPart(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { total: 0, restored: 0 }

  const { currentPart, partCount } = plan
  const words = getUnknownWords(bankId)
  const progress = getProgress(bankId)

  // 1) 收集 currentPart 及之后所有词，全部重置为 stage 0
  const pool = []
  const now = Date.now()
  for (const w of words) {
    if (w.part >= currentPart) {
      const wp = progress[w.id]
      if (wp) {
        wp.stage = 0
        wp.nextReviewAt = 0
        wp.firstStudyAt = 0
      }
      pool.push(w)
    }
  }

  if (pool.length === 0) return { total: 0, restored: 0 }

  // 2) Fisher-Yates 洗牌
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  // 3) 均分到 currentPart ~ partCount
  const parts = partCount - currentPart + 1
  const perPart = Math.ceil(pool.length / parts)
  const partWords = {}  // part → word[]
  pool.forEach((w, i) => {
    w.part = currentPart + (i % parts)
    if (!partWords[w.part]) partWords[w.part] = []
    partWords[w.part].push(w)
    if (progress[w.id]) progress[w.id].part = w.part
  })

  // 4) 把当前份中前一半标记为 stage=1（学过但未进入复习周期）
  const curWords = partWords[currentPart] || []
  const half = Math.ceil(curWords.length / 2)
  let restored = 0
  for (let i = 0; i < half && i < curWords.length; i++) {
    const w = curWords[i]
    if (progress[w.id]) {
      progress[w.id].stage = 1
      progress[w.id].firstStudyAt = now
      progress[w.id].nextReviewAt = 0
      restored++
    }
  }

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  return { total: pool.length, restored }
}

/**
 * 直接重置当前份及之后：清空进度、重分均分、清除学习保存点。
 * 返回 { count: number, stale: number, staleParts: string } 用于验证。
 * @param {string} bankId
 */
function resetCurrentPart(bankId) {
  const plan = getStudyPlan(bankId)
  if (!plan) return { count: 0, stale: 0, staleParts: '' }

  const { currentPart, partCount } = plan
  const words = getUnknownWords(bankId)
  let progress = getProgress(bankId)

  // 1) 收集 currentPart 及之后的所有词
  const pool = []
  for (const w of words) {
    if (w.part >= currentPart) {
      pool.push(w)
    }
  }

  // 2) 彻底替换进度：delete 整个条目再新建，保证零残留
  for (const w of pool) {
    delete progress[w.id]
    progress[w.id] = { part: w.part, stage: 0 }
  }

  // 3) Fisher-Yates 洗牌 + 重新均分
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]]
  }

  const parts = partCount - currentPart + 1
  for (let i = 0; i < pool.length; i++) {
    const w = pool[i]
    w.part = currentPart + (i % parts)
    progress[w.id].part = w.part
  }

  saveUnknownWords(words, bankId)
  saveProgress(progress, bankId)

  // 4) 清除学习页面保存点 & 复习提醒记录
  try {
    const info = wx.getStorageInfoSync()
    const keys = info.keys || []
    for (const k of keys) {
      if (k.startsWith('qb_study_save_' + bankId) || k === 'qb_reminded_reviews') {
        wx.removeStorageSync(k)
      }
    }
  } catch (e) {}

  // 5) 回读验证
  const vp = getProgress(bankId)
  let stale = 0
  const staleSet = new Set()
  for (const w of words) {
    if (w.part >= currentPart) {
      const wp = vp[w.id]
      if (wp && (wp.stage > 0 || wp.nextReviewAt > 0)) {
        stale++
        if (wp.part) staleSet.add(wp.part)
      }
    }
  }

  return {
    count: pool.length,
    stale,
    staleParts: [...staleSet].sort().join(',')
  }
}

/**
 * 修复因跨天学习 bug 导致的陈旧 firstStudyAt。
 * 仅处理 stage 2~6 且 firstStudyAt >24h 且 nextReviewAt 已过期的词，
 * 将其 firstStudyAt 更新为当前时间并重算下次复习。
 * @param {string} bankId
 * @returns {{ fixed: number, details: string }}
 */
function fixStaleTimestamps(bankId) {
  const id = bankId || _currentBankId
  if (!id) return { fixed: 0, details: '无活跃词库' }

  const progress = getProgress(id)
  const now = Date.now()
  const oneDayMs = 24 * 3600 * 1000
  let fixed = 0
  const stageNames = { 2: '30分钟', 3: '12小时', 4: '36小时', 5: '84小时', 6: '168小时' }

  for (const wordId of Object.keys(progress)) {
    const wp = progress[wordId]
    if (!wp || wp.stage < 2 || wp.stage >= 7) continue
    if (!wp.firstStudyAt || (now - wp.firstStudyAt <= oneDayMs)) continue
    if (wp.nextReviewAt > 0 && wp.nextReviewAt >= now) continue  // 未过期，跳过

    // 修复：重置 firstStudyAt 为当前时间
    wp.firstStudyAt = now

    // 重算 nextReviewAt
    if (wp.stage === 2) {
      wp.nextReviewAt = now + 30 * 60 * 1000  // 30分钟后
    } else {
      const interval = PASS_INTERVALS[wp.stage]
      if (interval) {
        wp.nextReviewAt = now + interval
      } else {
        wp.nextReviewAt = now + 12 * 3600 * 1000  // 兜底
      }
    }
    fixed++
  }

  if (fixed > 0) {
    saveProgress(progress, id)
  }

  let details = ''
  if (fixed > 0) {
    details = `已修复 ${fixed} 个单词的复习时间线`
  } else {
    details = '未发现需要修复的陈旧时间戳'
  }
  return { fixed, details }
}

module.exports = {
  setCurrentBankId, getCurrentBankId,
  getStudyPlan, saveStudyPlan, removeStudyPlan, getAllStudyPlans,
  getProgress, saveProgress, getWordProgress, updateWordProgress,
  getUnknownWords, saveUnknownWords,
  getBank, saveBank,
  STAGE_NAMES, REVIEW_TYPE_MAP, REVIEW_LABELS, PASS_INTERVALS,
  calcNextReview, getStats, splitIntoParts,
  reshuffleFromPart, resetCurrentPart,
  fixStaleTimestamps
}
