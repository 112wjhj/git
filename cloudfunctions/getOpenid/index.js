const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

/**
 * 获取调用者 openid（用于数据备份的云存储路径隔离）
 */
exports.main = async () => {
  return { openid: cloud.getWXContext().OPENID || '' }
}
