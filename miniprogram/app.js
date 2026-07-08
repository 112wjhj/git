const dataManager = require('./services/dataManager')
const changelog = require('./utils/changelog')

App({
  globalData: {
    /** ★ 自定义 TabBar 总高度（px），由 custom-tab-bar 组件计算并写入
     *   包含栏自身高度 + 底部安全区，平板/手机自动适配。
     *   tabBar 页面的 padding-bottom 应以此为基准。 */
    tabBarHeight: 50
  },

  onLaunch() {
    wx.cloud.init({
      env: 'cloud1-d8gj73kil262dd09a',
      traceUser: true
    })
    // 启用分享功能
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })
    this.seedDemoIfNeededAsync()
    this.showChangelogIfNeeded()
  },

  showChangelogIfNeeded() {
    if (!changelog.checkChangelog()) return
    const log = changelog.getLatestChangelog()
    if (!log) return

    // 延迟弹出，避免干扰云初始化
    setTimeout(() => {
      const content = '📢 ' + log.items.join('\n• ') + (log.note ? '\n\n' + log.note : '')
      wx.showModal({
        title: '更新日志 v' + log.version,
        content: content,
        confirmText: '知道了',
        showCancel: false,
        success: () => changelog.markChangelogSeen()
      })
    }, 1500)
  },

  seedDemoIfNeededAsync() {
    const plan = dataManager.getStudyPlan()
    if (plan) return
    wx.setStorageSync('__seed_demo_needed', true)
  },

  onHide() {
    const tts = require('./services/ttsService')
    tts.stop()
  }
})
