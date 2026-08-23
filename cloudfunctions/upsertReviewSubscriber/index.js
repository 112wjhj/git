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
  // ★ 修复（审计 复习域 S1/S2）：支持取消订阅——前端 setSubscribed(false) 时传 subscribed:false，
  //   将云端记录置为未订阅，定时触发器 sendReviewReminder 不再向该用户推送
  var subscribed = event.subscribed !== false

  try {
    // 查询是否已有记录（每用户一条）
    var existing = await db.collection('review_subscribers')
      .where({ _openid: openid })
      .limit(1)
      .get()

    if (existing.data && existing.data.length > 0) {
      // 更新：订阅/取消订阅
      var patch = {
        subscribed: subscribed,
        updatedAt: db.serverDate()
      }
      if (subscribed) {
        patch.reminderTime = reminderTime
        patch.lastSentDate = ''  // 重新订阅，清空 lastSentDate 以便当天可发
      }
      await db.collection('review_subscribers').doc(existing.data[0]._id).update({ data: patch })
    } else {
      // 新建（仅订阅时创建；取消订阅但无记录则无需创建）
      if (!subscribed) {
        console.log('[upsertReviewSubscriber] 取消订阅但无云端记录，跳过:', openid)
        return { ok: true }
      }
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
    console.log('[upsertReviewSubscriber] ok | openid:', openid, '| time:', reminderTime, '| subscribed:', subscribed)
    return { ok: true }
  } catch (e) {
    console.error('[upsertReviewSubscriber] error:', e)
    return { ok: false, error: e.message }
  }
}
