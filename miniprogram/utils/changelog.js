/**
 * 版本更新日志
 * ─────────────────────────────
 * ★ 发布新版本时：把新条目加到 CHANGELOG 数组【最前面】，并更新 CURRENT_VERSION
 * ★ 首页 onShow 检测版本变化 → 更新后首次打开自动弹窗展示更新内容（只弹一次）
 * ★ 设置页「更新日志」入口可查看全部历史版本
 */

var CURRENT_VERSION = '2.0.1'
var SEEN_KEY = 'qb_seen_version'

var CHANGELOG = [
  {
    version: '2.0.1',
    date: '2026-08-07',
    groups: [
      {
        title: '🎉 新增功能',
        items: [
          '新增「雅思全部词汇」词库',
          '新增夜间模式（设置 → 外观），晚上学习更护眼'
        ]
      },
      {
        title: '📱 界面优化',
        items: [
          '平板设备全面放大学习页、复习页字号，长时间学习不费眼'
        ]
      },
      {
        title: '⚡ 性能优化',
        items: [
          '修复批量勾选单词卡顿、延迟的问题，万级词库也能流畅勾选',
          '修复例句库每次启动重复下载的问题，打开更快、更省流量'
        ]
      },
      {
        title: '🔧 问题修复',
        items: [
          '修复学习趋势图每日单词数量统计不准的问题（复习会正确计入当天）',
          '修复专八、托福等大词库无法保存到本地、每次需重新下载的问题',
          '修复其他若干已知问题'
        ]
      }
    ]
  }
]

/**
 * 检测是否为更新后首次打开
 * @returns {object|null} 是新版本 → 返回最新日志条目（并标记已读，不再弹）；否则 null
 */
function checkNewVersion() {
  try {
    var seen = wx.getStorageSync(SEEN_KEY)
    if (seen === CURRENT_VERSION) return null
    wx.setStorageSync(SEEN_KEY, CURRENT_VERSION)
    return CHANGELOG[0]
  } catch (e) { return null }
}

/** 把日志条目拼成弹窗纯文本（wx.showModal 用） */
function toPlainText(entry) {
  var lines = []
  ;(entry.groups || []).forEach(function (g) {
    lines.push(g.title)
    ;(g.items || []).forEach(function (it) { lines.push('· ' + it) })
    lines.push('')
  })
  return lines.join('\n').replace(/\n+$/, '')
}

module.exports = {
  CURRENT_VERSION: CURRENT_VERSION,
  CHANGELOG: CHANGELOG,
  checkNewVersion: checkNewVersion,
  toPlainText: toPlainText
}
