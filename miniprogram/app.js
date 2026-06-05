// app.js
App({
  globalData: {
    env: '你的环境ID-这里替换',  // ← 填入第2步复制的环境 ID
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
