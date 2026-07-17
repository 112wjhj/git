const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

var TEMPLATE_ID = 'gA6YeX3bPLPI1l1cDShtGXYHrTlnInglkuqDz5VIvDw'

/**
 * 定时触发器：每30分钟执行
 * 检查当前时间附近（±30分钟）需要提醒的用户
 * 按用户设定的提醒时间发送订阅消息
 */
exports.main = async (event, context) => {
  var now = new Date()
  var currentHM = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  var today = _formatDate(now.getTime())

  console.log('[sendReviewReminder] 执行 | 当前:', currentHM, '| 日期:', today)

  try {
    // 1. 查询今天到期的复习提醒
    var reminderRes = await db.collection('review_reminders')
      .where({ reminderDate: today, completed: false })
      .limit(100)
      .get()

    if (!reminderRes.data || reminderRes.data.length === 0) {
      return { sent: 0, message: 'no_reminders' }
    }

    // 2. 逐个检查是否在当前时间窗口内
    var sentCount = 0
    var skipCount = 0

    for (var i = 0; i < reminderRes.data.length; i++) {
      var reminder = reminderRes.data[i]
      if (!reminder._openid) { skipCount++; continue }

      // 获取用户设定的提醒时间（从 reminder 字段或默认）
      var userTime = reminder.reminderTime || '20:00'

      // 检查当前时间是否在用户提醒时间的 ±30分钟内
      if (!_isInTimeWindow(currentHM, userTime, 30)) {
        continue
      }

      // 检查今天是否已发送过
      if (reminder.lastSentDate === today) {
        continue
      }

      var wordCount = (reminder.words || []).length

      try {
        var result = await cloud.openapi.subscribeMessage.send({
          touser: reminder._openid,
          templateId: TEMPLATE_ID,
          page: 'pages/index/index',
          data: {
            thing1: { value: '你有 ' + wordCount + ' 个单词需要复习，快来巩固吧！' },
            time2: { value: '今天 ' + userTime },
            thing3: { value: '打开七遍词，开始复习' }
          }
        })

        if (result.errCode === 0) {
          sentCount++
          // 标记今天已发送
          try {
            await db.collection('review_reminders').doc(reminder._id).update({
              data: { lastSentDate: today }
            })
          } catch (e) {}
        }
      } catch (sendErr) {
        if (sendErr.errCode !== 43101) {
          console.warn('[sendReviewReminder] 发送异常:', sendErr.errCode)
        }
      }

      if (i < reminderRes.data.length - 1) {
        await new Promise(function (r) { setTimeout(r, 200) })
      }
    }

    console.log('[sendReviewReminder] 完成 | 发送:', sentCount, '| 跳过:', skipCount)
    return { sent: sentCount, skipped: skipCount, total: reminderRes.data.length }

  } catch (err) {
    console.error('[sendReviewReminder] ❌ 失败:', err.message)
    return { sent: 0, error: err.message }
  }
}

/** 检查当前时间是否在目标时间的 ±N 分钟内 */
function _isInTimeWindow(current, target, windowMinutes) {
  var curMin = _toMinutes(current)
  var tgtMin = _toMinutes(target)
  var diff = Math.abs(curMin - tgtMin)
  // 处理跨午夜（如 23:50 和 00:10）
  if (diff > 720) diff = 1440 - diff
  return diff <= windowMinutes
}

function _toMinutes(hm) {
  var parts = hm.split(':')
  return parseInt(parts[0]) * 60 + parseInt(parts[1])
}

function _formatDate(ts) {
  var d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
