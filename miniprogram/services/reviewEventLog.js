/**
 * 复习事件流水（智能调度 step 0：先攒数据，后接 FSRS）
 * ─────────────────────────────
 * ★ 只追加、不修改的本地流水，滚动保留最近 MAX_EVENTS 条。
 *   记录复习页每次"记得了 / 没印象"自评，为将来接入 FSRS 记忆模型提供训练数据。
 *
 * ★ 字段（面向 FSRS 设计，短键省空间）：
 *   w  单词 ID（bank 内稳定）
 *   b  词库 ID
 *   t  事件时间戳（ms）
 *   r  自评结果：1 = 记得了（FSRS good）；0 = 没印象（FSRS again）
 *   s  复习时的七遍 stage（0-7；标记词复习模式下为 -1 表示不适用）
 *   d  本遍计划到期时间 nextReviewAt（事件发生前取值，用于计算拖延量）
 *   ms 本次看卡时长（进入词条到点击按钮的毫秒数）
 *   v  词文本（人读友好，导出排查用）
 *   src 来源：'review' = 常规复习；'marked' = 标记词复习模式
 *
 * ★ 首学事件不在此记录：progress.firstStudyAt 已存首次学习时间，接 FSRS 时
 *   以它作每张卡序列的起点即可。
 *
 * ★ 用法：reviewEventLog.log({ wordId, bankId, rating, stage, due, durationMs, word, source })
 */

var storageCleaner = require('../utils/storageCleaner')

var KEY = 'qb_review_events'
var MAX_EVENTS = 5000

function log(ev) {
  try {
    if (!ev || !ev.wordId) return
    var list = getAll()
    list.push({
      w: ev.wordId,
      b: ev.bankId || '',
      t: Date.now(),
      r: ev.rating ? 1 : 0,
      s: (typeof ev.stage === 'number') ? ev.stage : -1,
      d: ev.due || 0,
      ms: Math.max(0, ev.durationMs || 0),
      v: ev.word || '',
      src: ev.source || 'review'
    })
    if (list.length > MAX_EVENTS) list = list.slice(list.length - MAX_EVENTS)
    storageCleaner.safeSet(KEY, JSON.stringify(list), { silent: true })
  } catch (e) {
    // 流水记录绝不影响复习主流程
  }
}

/** 全部事件（按时间升序）。接 FSRS 时按 w 分组、t 排序即得每卡复习序列 */
function getAll() {
  try {
    var raw = wx.getStorageSync(KEY)
    if (!raw) return []
    var parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

/** 按词库过滤 */
function getByBank(bankId) {
  return getAll().filter(function (e) { return !bankId || e.b === bankId })
}

/** 清空（调试用） */
function clear() {
  try { wx.removeStorageSync(KEY) } catch (e) {}
}

module.exports = { log: log, getAll: getAll, getByBank: getByBank, clear: clear }
