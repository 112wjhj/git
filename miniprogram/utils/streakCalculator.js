/**
 * 连续打卡天数计算工具
 * ─────────────────────────────
 * 从 dataManager 遍历所有词库的 firstStudyAt 收集学习日期，
 * 叠加补签日期（qb_makeup_days），计算连续打卡天数。
 *
 * 提取自 profile.js 的 computeStats()，供 app.js 触发 checkStreakGift 使用。
 */

var dataManager = require('../services/dataManager')

function pad(n) { return n < 10 ? '0' + n : String(n) }

function dateToStr(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

/**
 * 计算当前连续打卡天数
 * @returns {number}
 */
function computeStreakDays() {
  var allPlans = dataManager.getAllStudyPlans()
  var allStudyDates = new Set()

  for (var i = 0; i < allPlans.length; i++) {
    var bankId = allPlans[i].bankId
    var progress = dataManager.getProgress(bankId)
    if (!progress) continue
    for (var id in progress) {
      var wp = progress[id]
      if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
        allStudyDates.add(dateToStr(new Date(wp.firstStudyAt)))
      }
    }
  }

  // 注入补签日期
  try {
    var makeupDays = wx.getStorageSync('qb_makeup_days') || []
    if (Array.isArray(makeupDays)) {
      for (var j = 0; j < makeupDays.length; j++) {
        allStudyDates.add(makeupDays[j])
      }
    }
  } catch (e) {}

  // ★ 修复（审计 打卡域一般3）：注入真实打卡记录（纯复习达标日无 firstStudyAt，
  //   不注入会低估连续天数、可能少发 7 天打卡奖励）
  try {
    var checkinRecords = wx.getStorageSync('qb_checkin_records') || {}
    for (var cd in checkinRecords) {
      allStudyDates.add(cd)
    }
  } catch (e) {}

  var dates = Array.from(allStudyDates).sort().reverse()
  if (dates.length === 0) return 0

  var streakBase = new Date()
  streakBase.setHours(0, 0, 0, 0)
  var yesterday = new Date(streakBase.getTime() - 24 * 3600 * 1000)
  var yesterdayStr = dateToStr(yesterday)
  var todayStr = dateToStr(streakBase)

  if (dates[0] !== todayStr && dates[0] !== yesterdayStr) return 0

  var streakDays = 1
  for (var k = 1; k < dates.length; k++) {
    var prev = new Date(dates[k - 1])
    var curr = new Date(dates[k])
    var diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
    if (Math.abs(diff - 1) < 0.1) {
      streakDays++
    } else {
      break
    }
  }

  return streakDays
}

/**
 * 计算历史最高连续打卡天数（老用户补发用）
 * 遍历所有学习日期，找最长的连续段
 * @returns {number}
 */
function computeMaxStreakDays() {
  var allPlans = dataManager.getAllStudyPlans()
  var allStudyDates = new Set()

  for (var i = 0; i < allPlans.length; i++) {
    var bankId = allPlans[i].bankId
    var progress = dataManager.getProgress(bankId)
    if (!progress) continue
    for (var id in progress) {
      var wp = progress[id]
      if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
        allStudyDates.add(dateToStr(new Date(wp.firstStudyAt)))
      }
    }
  }

  // 注入补签日期
  try {
    var makeupDays = wx.getStorageSync('qb_makeup_days') || []
    if (Array.isArray(makeupDays)) {
      for (var j = 0; j < makeupDays.length; j++) {
        allStudyDates.add(makeupDays[j])
      }
    }
  } catch (e) {}

  // ★ 修复（审计 打卡域一般3）：注入真实打卡记录（computeMaxStreakDays 同口径）
  try {
    var checkinRecords = wx.getStorageSync('qb_checkin_records') || {}
    for (var cd in checkinRecords) {
      allStudyDates.add(cd)
    }
  } catch (e) {}

  var dates = Array.from(allStudyDates).sort()
  if (dates.length === 0) return 0

  var maxStreak = 1
  var curStreak = 1
  for (var k = 1; k < dates.length; k++) {
    var prev = new Date(dates[k - 1])
    var curr = new Date(dates[k])
    var diff = (curr.getTime() - prev.getTime()) / (24 * 3600 * 1000)
    if (Math.abs(diff - 1) < 0.1) {
      curStreak++
      if (curStreak > maxStreak) maxStreak = curStreak
    } else {
      curStreak = 1
    }
  }
  return maxStreak
}

module.exports = {
  computeStreakDays: computeStreakDays,
  computeMaxStreakDays: computeMaxStreakDays
}
