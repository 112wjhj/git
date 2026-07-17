const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()

/**
 * 用户订阅成功后上报/更新订阅记录到云数据库
 * 供定时触发器 sendReviewReminder 查询并发送提醒
 */
exports.main = async (event, context) => {
  var wxContext = cloud.getWXContext()
  var openid = wxContext.OPENID
  if (!openid) return { ok: false, error: 'no_openid' }

  var reminderTime = event.reminderTime || '20:00'

  try {
    // 查询是否已有记录（每用户一条）
    var existing = await db.collection('review_subscribers')
      .where({ _openid: openid })
      .limit(1)
      .get()

    if (existing.data && existing.data.length > 0) {
      // 更新：重新订阅，清空 lastSentDate 以便当天可发
      await db.collection('review_subscribers').doc(existing.data[0]._id).update({
        data: {
          reminderTime: reminderTime,
          subscribed: true,
          updatedAt: db.serverDate(),
          lastSentDate: ''
        }
      })
    } else {
      // 新建
      await db.collection('review_subscribers').add({
        data: {
          _openid: openid,
          reminderTime: reminderTime,
          subscribed: true,
          lastSentDate: '',
          createdAt: db.serverDate()
        }
      })
    }
    console.log('[upsertReviewSubscriber] ok | openid:', openid, '| time:', reminderTime)
    return { ok: true }
  } catch (e) {
    console.error('[upsertReviewSubscriber] error:', e)
    return { ok: false, error: e.message }
  }
}
