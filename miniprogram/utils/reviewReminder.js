/**
 * 复习提醒管理 — 存储/读取/完成
 * ─────────────────────────────
 * ★ 对话结束后生成复习提醒（明天到期）
 * ★ 首页检测到期提醒，展示复习卡片
 * ★ 用户完成复习后标记 completed
 *
 * 存储 key：qb_review_reminders
 * 数据结构：数组，每项 { sessionId, bankId, articleTitle, articleContent, sentences, words, reminderDate, createdAt, completed }
 */

var STORAGE_KEY = 'qb_review_reminders'

/** 获取所有复习提醒 */
function getAllReminders() {
  try {
    return wx.getStorageSync(STORAGE_KEY) || []
  } catch (e) {
    return []
  }
}

/** 获取今天到期的未完成提醒 */
function getTodayReminders() {
  var today = _formatDate(Date.now())
  var all = getAllReminders()
  return all.filter(function (r) {
    return r.reminderDate === today && !r.completed
  })
}

/** 创建复习提醒 */
function createReminder(data) {
  var all = getAllReminders()
  var tomorrow = new Date(Date.now() + 24 * 3600 * 1000)
  var reminder = {
    sessionId: data.sessionId || '',
    bankId: data.bankId || '',
    articleTitle: data.articleTitle || '',
    articleContent: data.articleContent || '',
    sentences: data.sentences || [],
    words: data.words || [],
    reminderDate: _formatDate(tomorrow.getTime()),
    createdAt: Date.now(),
    completed: false
  }
  // 去重：同一 sessionId 不重复创建
  var existing = all.findIndex(function (r) { return r.sessionId === reminder.sessionId && !r.completed })
  if (existing >= 0) {
    all[existing] = reminder
  } else {
    all.unshift(reminder)
  }
  // 保留最近 20 条
  if (all.length > 20) all = all.slice(0, 20)
  try { wx.setStorageSync(STORAGE_KEY, all) } catch (e) {}
  console.log('[reviewReminder] 创建提醒 | 明天:', reminder.reminderDate, '| 单词数:', reminder.words.length)
  return reminder
}

/** 标记完成 */
function markCompleted(sessionId) {
  var all = getAllReminders()
  for (var i = 0; i < all.length; i++) {
    if (all[i].sessionId === sessionId) {
      all[i].completed = true
      all[i].completedAt = Date.now()
      break
    }
  }
  try { wx.setStorageSync(STORAGE_KEY, all) } catch (e) {}
  console.log('[reviewReminder] 已完成复习 | sessionId:', sessionId)
}

/** 获取指定 sessionId 的提醒 */
function getReminder(sessionId) {
  var all = getAllReminders()
  return all.find(function (r) { return r.sessionId === sessionId }) || null
}

function _formatDate(ts) {
  var d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

module.exports = {
  getAllReminders: getAllReminders,
  getTodayReminders: getTodayReminders,
  createReminder: createReminder,
  markCompleted: markCompleted,
  getReminder: getReminder
}
