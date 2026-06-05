const studyService = require('../../services/studyService')

Page({
  data: {
    stats: {
      totalDays: 0,
      masteredWords: 0,
      learningWords: 0,
      totalReviews: 0,
      bankName: '',
      totalPercent: 0,
      stages: [
        { stage: 0, name: '初始学习', count: 0, percent: 0 },
        { stage: 1, name: '微复习', count: 0, percent: 0 },
        { stage: 2, name: '30分钟总复习', count: 0, percent: 0 },
        { stage: 3, name: '12小时复习', count: 0, percent: 0 },
        { stage: 4, name: '48小时复习', count: 0, percent: 0 },
        { stage: 5, name: '96小时复习', count: 0, percent: 0 },
        { stage: 6, name: '已掌握 ✓', count: 0, percent: 0 }
      ],
      schedule: []
    }
  },

  onLoad() {
    this.loadStats()
  },

  onShow() {
    this.loadStats()
  },

  async loadStats() {
    wx.showLoading({ title: '加载统计...' })
    try {
      const stats = await studyService.getStats()
      this.setData({ stats })
    } catch (err) {
      console.error('加载统计失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    wx.hideLoading()
  }
})
