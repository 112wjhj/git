/**
 * 更新日志 — 七遍词
 * 每次发布新版本时，在顶部追加条目。
 * version 递增，lastSeenVersion 存于 wx storage key: qb_changelog_seen
 */

const CURRENT_VERSION = '1.0.7'

const CHANGELOG = [
  {
    version: '1.0.7',
    date: '2026-07-08',
    title: '打卡系统升级 + 专八词库修复',
    items: [
      '🔥 打卡大升级：学习完成后弹出「今日打卡成功」，连续天数一目了然',
      '📅 打卡日历：查看每月的学习记录，漏打卡可点击日期直接补签',
      '📺 看广告补签：断签后看激励视频就能恢复连续打卡（每月3次）',
      '📮 打卡海报：一键生成分享图，晒出你的坚持',
      '📦 修复专八词库加载失败问题：已确认原因为大词库超过云函数返回限制，后续将优化加载方案',
      '💪 成长足迹页面改版：打卡天数更突出，页面更清爽'
    ],
    note: '由于突发的一些限制导致有较多词汇的词库无法下载，感谢向我反馈的朋友让我及时看到了这个问题，今天上午就开始了紧急修复。谢谢。'
  }
]

/** 检查是否需要显示更新日志 */
function checkChangelog() {
  try {
    const lastSeen = wx.getStorageSync('qb_changelog_seen')
    if (lastSeen === CURRENT_VERSION) return false
    return true
  } catch (e) {
    return false
  }
}

/** 标记更新日志已读 */
function markChangelogSeen() {
  try {
    wx.setStorageSync('qb_changelog_seen', CURRENT_VERSION)
  } catch (e) {}
}

/** 获取最新一条更新日志 */
function getLatestChangelog() {
  return CHANGELOG[0] || null
}

module.exports = {
  CURRENT_VERSION,
  CHANGELOG,
  checkChangelog,
  markChangelogSeen,
  getLatestChangelog
}
