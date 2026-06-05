// app.js
App({
  globalData: {
    env: 'cloud1-d8gj73kil262dd09a',
    hasStudyPlan: false,
    todayTasks: null
  },

  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return
    }
    wx.cloud.init({
      env: this.globalData.env || undefined,
      traceUser: true
    })

    // 切后台时暂停 TTS 播放
    wx.onHide(() => {
      const tts = require('./services/ttsService')
      tts.stop()
    })
  },

  // 全局工具：显示加载中
  showLoading(title = '加载中...') {
    wx.showLoading({ title, mask: true })
  },

  hideLoading() {
    wx.hideLoading()
  },

  // 全局工具：提示错误
  showError(msg = '出错了') {
    wx.showToast({ title: msg, icon: 'none', duration: 2000 })
  }
})
