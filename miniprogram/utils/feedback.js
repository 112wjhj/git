/**
 * 意见反馈提交工具
 * 将用户反馈写入云开发数据库 feedbbacks 集合，与页面逻辑完全解耦
 */
const DB_COLLECTION = 'feedbacks'

/**
 * 提交一条反馈
 * @param {Object} params
 * @param {string} params.content - 反馈正文
 * @returns {Promise<{success:boolean, id?:string, message?:string}>}
 */
function submitFeedback({ content }) {
  return new Promise((resolve) => {
    if (!content || !content.trim()) {
      resolve({ success: false, message: '内容不能为空' })
      return
    }
    try {
      const db = wx.cloud.database()
      db.collection(DB_COLLECTION).add({
        data: {
          content: content.trim().substring(0, 500),
          createTime: db.serverDate(),
          platform: 'miniprogram'
        },
        success(res) {
          resolve({ success: true, id: res._id })
        },
        fail(err) {
          console.error('[反馈] 入库失败:', err)
          resolve({ success: false, message: '提交失败，请稍后重试' })
        }
      })
    } catch (e) {
      console.error('[反馈] 异常:', e)
      resolve({ success: false, message: '系统异常，请稍后重试' })
    }
  })
}

module.exports = { submitFeedback }
