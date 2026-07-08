/**
 * 获取用户反馈云函数
 * 通过 HTTP 触发，返回未读/最近的反馈列表
 * 
 * HTTP 调用方式：
 *   GET  https://<触发域名>/getFeedbacks?days=7
 * 
 * @param {Object} event
 * @param {number} event.days - 查询最近几天的反馈（默认7）
 * @param {boolean} event.unreadOnly - 只查未读（暂未实现，所有反馈返回）
 * @returns {Object} { feedbacks: [...], total: number, stats: {...} }
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event) => {
  const days = event.days || 7
  const startTime = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  try {
    // 查询最近 N 天的反馈
    const res = await db.collection('feedbacks')
      .where({
        createTime: _.gte(startTime)
      })
      .orderBy('createTime', 'desc')
      .limit(50)
      .get()

    const feedbacks = res.data.map(f => ({
      id: f._id,
      content: f.content,
      time: f.createTime,
      platform: f.platform || 'miniprogram'
    }))

    // 统计
    const stats = {
      total: feedbacks.length,
      today: feedbacks.filter(f => {
        const t = new Date(f.time)
        const now = new Date()
        return t.toDateString() === now.toDateString()
      }).length,
      latestTime: feedbacks.length > 0 ? feedbacks[0].time : null
    }

    return {
      code: 0,
      message: 'ok',
      data: { feedbacks, stats }
    }
  } catch (e) {
    return {
      code: -1,
      message: e.message || String(e),
      data: null
    }
  }
}
