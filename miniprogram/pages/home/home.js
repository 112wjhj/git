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
    todayTasks: [],
    initStatus: '' // '' | 'initializing' | 'ready' | 'error'
  },

  onLoad() {
    this.initApp()
  },

  onShow() {
    if (this.data.initStatus === 'ready') {
      this.loadData()
    }
  },

  // 首次启动自动初始化：创建集合、检查环境
  async initApp() {
    this.setData({ initStatus: 'initializing' })
    try {
      const res = await wx.cloud.callFunction({
        name: 'initApp',
        data: {}
      })
      if (res.result && res.result.code === 0) {
        const created = res.result.collections
          ? res.result.collections.filter(c => c.created).length
          : 0
        if (created > 0) {
          console.log(`自动创建了 ${created} 个数据库集合`)
        }
        this.setData({ initStatus: 'ready' })
        return this.loadData()
      }
    } catch (err) {
      console.warn('initApp 不可用（首次部署时需要手动上传云函数后即可）', err)
    }
    this.setData({ initStatus: 'ready' })
    this.loadData()
  },

  async loadData() {
    getApp().showLoading()
    try {
      const study = await studyService.getStudyStatus()
      if (study) {
        const tasks = await studyService.getTodayTasks()
        const stats = await studyService.getStats()
        // 从 stages 中获取 stage 0（待学习）数量
        const stage0Count = stats.stages ? (stats.stages[0] && stats.stages[0].count) : 0

        this.setData({
          hasStudy: true,
          bankName: study.bankName,
          currentPart: study.currentPart,
          partCount: study.partCount,
          masteredCount: stats.masteredWords || 0,
          learningCount: stats.learningWords || 0,
          pendingCount: stage0Count,
          progressPercent: stats.totalPercent || 0,
          todayTasks: tasks
        })
      } else {
        const banks = await wordService.getWordBanks()
        this.setData({ wordBanks: banks, hasStudy: false })
      }
    } catch (err) {
      console.error('加载失败', err)
      getApp().showError('加载失败，请检查云函数是否已部署')
    }
    getApp().hideLoading()
  },

  goStats() {
    wx.switchTab({ url: '/pages/stats/stats' })
  },

  onSelectBank(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: `/pages/exam/exam?bankId=${id}` })
  },

  onStartTask(e) {
    const { type, reviewtype, part } = e.currentTarget.dataset
    if (type === 'learn') {
      if (this.data.todayTasks.find(t => t.type === 'learn')?.completed) return
      wx.navigateTo({ url: `/pages/study/study?part=${part}` })
    } else if (type === 'review') {
      wx.navigateTo({ url: `/pages/review/review?type=${reviewtype}&part=${part}` })
    } else if (type === 'upcoming') {
      wx.showToast({ title: '还没到复习时间，稍等哦', icon: 'none', duration: 1500 })
    }
  }
})
