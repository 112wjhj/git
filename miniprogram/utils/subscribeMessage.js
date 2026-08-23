/**
 * 订阅消息管理 — 复习提醒通知
 * ─────────────────────────────
 * ★ 用户完成学习后弹出订阅授权
 * ★ 拒绝后间隔3天再弹
 * ★ 个性化提醒时间：用户设置 或 自动分析学习习惯
 * ★ 学习时间统计：记录最近7天学习完成时间
 */

var TEMPLATE_ID = 'gA6YeX3bPLPI1l1cDShtGXYHrTlnInglkuqDz5VIvDw'
var TEMPLATE_ID_TEAM = 'Xu9X7CjpqG1dNNivxsZZDa6Zqc-ipi6Dav8RzUzovUI'  // ★ 搭子打卡提醒模板

var KEY_SUBSCRIBED = 'review_subscribe_status'
var KEY_LAST_SUBSCRIBE = 'last_subscribe_time'
var KEY_LAST_SUBSCRIBE_DATE = 'last_subscribe_date'   // ★ 最近授权日期（YYYY-MM-DD），用于每日额度检查
var KEY_LAST_REJECT = 'last_subscribe_reject_time'
var KEY_TEAM_LAST_REJECT = 'team_subscribe_reject_time'            // ★ 搭子提醒独立拒绝冷却键（不与复习提醒互相污染）
var KEY_TEAM_LAST_SUBSCRIBE_DATE = 'team_last_subscribe_date'      // ★ 搭子提醒最近授权日期（独立于复习提醒）
var KEY_REMINDER_TIME = 'reminder_time'        // 用户设定的提醒时间 "20:00"
var KEY_STUDY_TIMES = 'study_times'            // 最近7天学习时间 ["08:30","20:15",...]
var KEY_LAST_SENT = 'last_reminder_sent'       // 上次发送提醒的时间戳
var REJECT_COOLDOWN = 3 * 24 * 3600 * 1000

var DEFAULT_TIME = '20:00'
var TIME_OPTIONS = ['08:00', '12:00', '14:00', '18:00', '20:00', '21:00']

/** ★ 今天日期 YYYY-MM-DD（本地时区，与云端订阅记录格式一致） */
function _todayStr() {
  var d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** 请求订阅消息授权 */
function requestSubscribe() {
  var lastReject = wx.getStorageSync(KEY_LAST_REJECT) || 0
  if (lastReject && (Date.now() - lastReject < REJECT_COOLDOWN)) {
    return Promise.resolve({ subscribed: false, reason: 'cooldown' })
  }
  return new Promise(function (resolve) {
    wx.requestSubscribeMessage({
      tmplIds: [TEMPLATE_ID],
      success: function (res) {
        if (res[TEMPLATE_ID] === 'accept') {
          wx.setStorageSync(KEY_SUBSCRIBED, true)
          wx.setStorageSync(KEY_LAST_SUBSCRIBE, Date.now())
          // ★ 记录今日已授权（一次性订阅额度用完，明天可再弹补额度）
          wx.setStorageSync(KEY_LAST_SUBSCRIBE_DATE, _todayStr())
          resolve({ subscribed: true })
        } else {
          wx.setStorageSync(KEY_SUBSCRIBED, false)
          wx.setStorageSync(KEY_LAST_REJECT, Date.now())
          resolve({ subscribed: false, reason: 'rejected' })
        }
      },
      fail: function (err) {
        resolve({ subscribed: false, reason: 'error', error: err })
      }
    })
  })
}

/**
 * ★ 请求搭子打卡提醒授权（一次性订阅，逻辑同 requestSubscribe：每天可弹一次补额度）
 * 注意：不修改 KEY_SUBSCRIBED（那是复习提醒的授权状态，避免互相污染 UI）
 */
function requestTeamSubscribe() {
  // ★ 独立冷却键：搭子拒绝不影响复习提醒（反之亦然）
  var lastReject = wx.getStorageSync(KEY_TEAM_LAST_REJECT) || 0
  if (lastReject && (Date.now() - lastReject < REJECT_COOLDOWN)) {
    return Promise.resolve({ subscribed: false, reason: 'cooldown' })
  }
  // ★ 独立日期键：今天已授权过搭子模板则不再弹（明天可再授权补额度）
  var lastDate = wx.getStorageSync(KEY_TEAM_LAST_SUBSCRIBE_DATE) || ''
  if (lastDate === _todayStr()) {
    return Promise.resolve({ subscribed: false, reason: 'daily_done' })
  }
  return new Promise(function (resolve) {
    wx.requestSubscribeMessage({
      tmplIds: [TEMPLATE_ID_TEAM],
      success: function (res) {
        if (res[TEMPLATE_ID_TEAM] === 'accept') {
          // ★ 独立记录搭子授权日期（不再写复习提醒的 KEY_LAST_SUBSCRIBE_DATE，避免互相污染）
          wx.setStorageSync(KEY_TEAM_LAST_SUBSCRIBE_DATE, _todayStr())
          resolve({ subscribed: true })
        } else {
          wx.setStorageSync(KEY_TEAM_LAST_REJECT, Date.now())
          resolve({ subscribed: false, reason: 'rejected' })
        }
      },
      fail: function (err) {
        resolve({ subscribed: false, reason: 'error', error: err })
      }
    })
  })
}

/**
 * ★ 每日额度检查：一次性订阅每授权一次只有 1 条发送额度
 * 今天已授权过 → 不重复弹；明天可再弹补额度（拒绝冷却 3 天保留）
 */
function shouldRequest() {
  var lastReject = wx.getStorageSync(KEY_LAST_REJECT) || 0
  if (lastReject && (Date.now() - lastReject < REJECT_COOLDOWN)) return false
  var lastDate = wx.getStorageSync(KEY_LAST_SUBSCRIBE_DATE) || ''
  if (lastDate === _todayStr()) return false
  return true
}

function isSubscribed() { return !!wx.getStorageSync(KEY_SUBSCRIBED) }

function setSubscribed(enabled) {
  wx.setStorageSync(KEY_SUBSCRIBED, enabled)
  if (!enabled) wx.setStorageSync(KEY_LAST_REJECT, Date.now())
  else wx.removeStorageSync(KEY_LAST_REJECT)
  // ★ 修复（审计 复习域 S1/S2）：同步云端订阅状态——
  //   关闭时必须把云端 review_subscribers.subscribed 置 false（否则定时触发器仍每天推送），
  //   开启时必须 upsert（否则设置页开启后云端无记录收不到推送）
  try {
    wx.cloud.callFunction({
      name: 'upsertReviewSubscriber',
      data: { subscribed: !!enabled }
    }).catch(function (e) { console.warn('[subscribeMessage] 同步订阅状态到云端失败:', e) })
  } catch (e) {}
}

/** ★ 获取提醒时间（用户设置 > 自动分析 > 默认） */
function getReminderTime() {
  var userSet = wx.getStorageSync(KEY_REMINDER_TIME)
  if (userSet) return userSet
  var auto = _analyzeStudyTime()
  if (auto) return auto
  return DEFAULT_TIME
}

/** ★ 设置提醒时间 */
function setReminderTime(time) {
  wx.setStorageSync(KEY_REMINDER_TIME, time)
  // ★ 同步到云数据库 review_subscribers，供定时触发器 sendReviewReminder 读取用户个性化时间
  try {
    wx.cloud.callFunction({
      name: 'upsertReviewSubscriber',
      data: { reminderTime: time }
    }).catch(function (e) { console.warn('[subscribeMessage] 同步提醒时间到云端失败:', e) })
  } catch (e) {}
}

/** ★ 记录学习完成时间（每次学习/打卡后调用） */
function recordStudyTime() {
  var now = new Date()
  var timeStr = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  var times = wx.getStorageSync(KEY_STUDY_TIMES) || []
  times.push(timeStr)
  // 保留最近50条
  if (times.length > 50) times = times.slice(-50)
  wx.setStorageSync(KEY_STUDY_TIMES, times)
}

/** ★ 自动分析学习时间，推荐提醒时间 */
function _analyzeStudyTime() {
  var times = wx.getStorageSync(KEY_STUDY_TIMES) || []
  if (times.length < 3) return null  // 数据不足

  // 按时间段统计
  var slots = { morning: 0, noon: 0, afternoon: 0, evening: 0, night: 0 }
  times.forEach(function (t) {
    var h = parseInt(t.split(':')[0])
    if (h >= 6 && h < 11) slots.morning++
    else if (h >= 11 && h < 14) slots.noon++
    else if (h >= 14 && h < 18) slots.afternoon++
    else if (h >= 18 && h < 22) slots.evening++
    else slots.night++
  })

  // 找最频繁的时间段
  var best = 'evening', max = 0
  Object.keys(slots).forEach(function (k) {
    if (slots[k] > max) { max = slots[k]; best = k }
  })

  var map = { morning: '08:00', noon: '12:00', afternoon: '14:00', evening: '20:00', night: '21:00' }
  return map[best] || DEFAULT_TIME
}

/** ★ 获取上次发送时间 */
function getLastSent() { return wx.getStorageSync(KEY_LAST_SENT) || 0 }
function setLastSent(ts) { wx.setStorageSync(KEY_LAST_SENT, ts) }

/** 获取所有设置（供设置页面展示） */
function getSettings() {
  return {
    subscribed: isSubscribed(),
    reminderTime: getReminderTime(),
    timeOptions: TIME_OPTIONS,
    isAutoTime: !wx.getStorageSync(KEY_REMINDER_TIME)  // 没有手动设置=自动
  }
}

/**
 * ★ 通用订阅授权函数（必须在点击事件中同步调用）
 * @param {Object} opts - { onSuccess, onReject, onFail, skipCooldown }
 */
function requestReviewReminder(opts) {
  opts = opts || {}
  // 冷却检查（手动开关可跳过）
  if (!opts.skipCooldown) {
    var lastReject = wx.getStorageSync(KEY_LAST_REJECT) || 0
    if (lastReject && (Date.now() - lastReject < REJECT_COOLDOWN)) {
      console.log('[subscribe] 冷却期中，跳过')
      if (opts.onFail) opts.onFail({ reason: 'cooldown' })
      return
    }
  }

  // ★ 直接同步调用，不用 Promise 包裹
  wx.requestSubscribeMessage({
    tmplIds: [TEMPLATE_ID],
    success: function (res) {
      console.log('[subscribe] 结果:', JSON.stringify(res))
      if (res[TEMPLATE_ID] === 'accept') {
        wx.setStorageSync(KEY_SUBSCRIBED, true)
        wx.setStorageSync(KEY_LAST_SUBSCRIBE, Date.now())
        wx.removeStorageSync(KEY_LAST_REJECT)
        // ★ 上报订阅记录到云数据库，供定时触发器发送提醒
        try {
          wx.cloud.callFunction({
            name: 'upsertReviewSubscriber',
            data: { reminderTime: getReminderTime() }
          })
        } catch (e) {}
        if (opts.onSuccess) opts.onSuccess()
      } else if (res[TEMPLATE_ID] === 'reject') {
        wx.setStorageSync(KEY_SUBSCRIBED, false)
        wx.setStorageSync(KEY_LAST_REJECT, Date.now())
        if (opts.onReject) opts.onReject()
      } else if (res[TEMPLATE_ID] === 'ban') {
        if (opts.onFail) opts.onFail({ reason: 'ban' })
      } else {
        if (opts.onFail) opts.onFail({ reason: 'unknown', res: res })
      }
    },
    fail: function (err) {
      console.error('[subscribe] 调用失败:', JSON.stringify(err))
      if (opts.onFail) opts.onFail(err)
    }
  })
}

/**
 * ★ 获取提醒状态（供 UI 展示）
 * @returns {{enabled:boolean, time:string}}
 */
function getReminderStatus() {
  return {
    enabled: isSubscribed(),
    time: getReminderTime()
  }
}

module.exports = {
  TEMPLATE_ID: TEMPLATE_ID,
  TEMPLATE_ID_TEAM: TEMPLATE_ID_TEAM,
  requestSubscribe: requestSubscribe,
  requestTeamSubscribe: requestTeamSubscribe,
  requestReviewReminder: requestReviewReminder,
  getReminderStatus: getReminderStatus,
  shouldRequest: shouldRequest,
  isSubscribed: isSubscribed,
  setSubscribed: setSubscribed,
  getReminderTime: getReminderTime,
  setReminderTime: setReminderTime,
  recordStudyTime: recordStudyTime,
  getLastSent: getLastSent,
  setLastSent: setLastSent,
  getSettings: getSettings,
  TIME_OPTIONS: TIME_OPTIONS,
  DEFAULT_TIME: DEFAULT_TIME
}
