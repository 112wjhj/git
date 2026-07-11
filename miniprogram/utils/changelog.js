/**
 * 更新日志 — 七遍词
 * 每次发布新版本时，在顶部追加条目。
 * version 递增，lastSeenVersion 存于 wx storage key: qb_changelog_seen
 */

const CURRENT_VERSION = '1.09'

const CHANGELOG = [
  {
    version: '1.09',
    date: '2026-07-11',
    title: '新增公共英语三级词库 + 问题修复',
    items: [
      '📚 新增「公共英语三级」词库',
      '🐛 修复了一些已知问题'
    ],
    note: '感谢大家的支持！如果有跨设备同步的需求，现在有一个替代方案：词库广场下方有导出按钮，里边可以选择全部学习进度，导出后在另一台设备上导入就可以了。如果在使用中遇到任何问题或有建议，请点击右上角「···」按钮，选择「反馈」，在那里留言我可以直接回复大家。成长足迹里的反馈我无法回复，有些问题其实我能解答却联系不上你，所以推荐大家用右上角的反馈入口，有问题我都能及时回复。'
  },
  {
    version: '1.08',
    date: '2026-07-10',
    title: '语音预加载 + 选词保存 + 词库名称修正',
    items: [
      '⚡ 学习/复习/词表语音预加载：进入时批量预取发音，切词秒播',
      '💾 选词进度保存：选词页面中途退出不再丢进度，自动每 5 秒保存一次',
      '📛 词库名称修正',
      '🏠 词库广场「学习中」卡片点击跳转首页'
    ],
    note: '今天空闲时间一直在做跨设备同步的问题，但是很遗憾没有做出来。这几天有些忙，过几天再集中精力做这个功能。大家的反馈我都有认真看，可以解决的我都会尽快解决，但是有些实在复杂，就只能再等等了。'
  },
  {
    version: '1.0.7',
    date: '2026-07-08',
    title: '打卡系统升级 + 专八词库修复',
    items: [
      '🔥 打卡大升级：学习完成后弹出「今日打卡成功」，连续天数一目了然',
      '📅 打卡日历：查看每月的学习记录，漏打卡可点击日期直接补签',
      '📺 看广告补签：断签后看激励视频就能恢复连续打卡（每月3次）',
      '📮 打卡海报：一键生成分享图，晒出你的坚持',
      '📦 修复专八词库加载失败问题',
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

module.exports = { checkChangelog, markChangelogSeen, getLatestChangelog }
