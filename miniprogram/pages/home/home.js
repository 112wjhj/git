const wordService = require('../../services/wordService')
const studyService = require('../../services/studyService')

Page({
  data: {
    hasStudy: false,
    wordBanks: [],
    bankName: '',
    currentPart: 0,
    partCount: 10,
    masteredCount: 0,
    learningCount: 0,
    pendingCount: 0,
    progressPercent: 0,
    todayTasks: []
  },

  onLoad() {
    this.loadData()
  },

  onShow() {
    this.loadData()
  },

  async loadData() {
    wx.showLoading({ title: '加载中...' })
    try {
      const study = await studyService.getStudyStatus()
      if (study) {
        const tasks = await studyService.getTodayTasks()
        const stats = await studyService.getStats()
        this.setData({
          hasStudy: true,
          bankName: study.bankName,
          currentPart: study.currentPart,
          partCount: study.partCount,
          masteredCount: stats.mastered,
          learningCount: stats.learning,
          pendingCount: stats.pending,
          progressPercent: stats.percent,
          todayTasks: tasks
        })
      } else {
        const banks = await wordService.getWordBanks()
        this.setData({ wordBanks: banks, hasStudy: false })
      }
    } catch (err) {
      console.error('加载失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    wx.hideLoading()
  },

  onSelectBank(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: `/pages/exam/exam?bankId=${id}` })
  },

  onStartTask(e) {
    const { type, part } = e.currentTarget.dataset
    if (type === 'learn') {
      wx.navigateTo({ url: `/pages/study/study?part=${part}` })
    } else if (type === 'review') {
      wx.navigateTo({ url: `/pages/review/review?type=${type}&part=${part}` })
    }
  }
})
