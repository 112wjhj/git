const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

var TEMPLATE_ID = 'gA6YeX3bPLPI1l1cDShtGXYHrTlnInglkuqDz5VIvDw'
var PAGE_SIZE = 100

/**
 * 定时触发器：每30分钟执行
 * 检查当前时间附近（±30分钟）需要提醒的用户
 * 按用户设定的提醒时间发送订阅消息
 * 分页查询：每页100条，直到取完所有订阅用户（修复 limit(100) 只取前100人的问题）
 */
exports.main = async (event, context) => {
  var now = new Date()
  var currentHM = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  var today = _formatDate(now.getTime())

  console.log('[sendReviewReminder] 执行 | 当前:', currentHM, '| 日期:', today)

  var sentCount = 0
  var skipCount = 0
  var total = 0
  var page = 0

  try {
    // 1. 分页查询所有已订阅用户（每用户一条记录），每页100条，直到取完
    while (true) {
      var subRes = await db.collection('review_subscribers')
        .where({ subscribed: true })
        .skip(page * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .get()

      var list = subRes.data || []
      if (list.length === 0) break
      total += list.length

      // 2. 逐个检查是否在当前时间窗口内
      for (var i = 0; i < list.length; i++) {
        var sub = list[i]
        if (!sub._openid) { skipCount++; continue }

        // 获取用户设定的提醒时间（HH:mm）
        var userTime = sub.reminderTime || '20:00'

        // 检查当前时间是否在用户提醒时间的 ±30分钟内
        if (!_isInTimeWindow(currentHM, userTime, 30)) {
          continue
        }

        // 检查今天是否已发送过
        if (sub.lastSentDate === today) {
          continue
        }

        try {
          var result = await cloud.openapi.subscribeMessage.send({
            touser: sub._openid,
            templateId: TEMPLATE_ID,
            page: 'pages/index/index',
            data: {
              // 模板实际字段：time5(提醒时间 HH:mm)、phrase6(学习进度 ≤5字)
              time5: { value: userTime },
              phrase6: { value: '待复习' }
            }
          })

          if (result.errCode === 0) {
            sentCount++
            // 标记今天已发送
            try {
              await db.collection('review_subscribers').doc(sub._id).update({
                data: { lastSentDate: today }
              })
            } catch (e) {}
          }
        } catch (sendErr) {
          if (sendErr.errCode !== 43101) {
            console.warn('[sendReviewReminder] 发送异常:', sendErr.errCode)
          }
        }

        if (i < list.length - 1) {
          await new Promise(function (r) { setTimeout(r, 200) })
        }
      }

      // 本页不足一页 = 已取完
      if (list.length < PAGE_SIZE) break
      page++
    }

    console.log('[sendReviewReminder] 完成 | 发送:', sentCount, '| 跳过:', skipCount, '| 总数:', total)
    return { sent: sentCount, skipped: skipCount, total: total }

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
