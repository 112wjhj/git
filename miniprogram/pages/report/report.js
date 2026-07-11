/**
 * 月度学习报告页
 * ─────────────────────────────
 * ★ 免费部分：本月新学单词、学习天数、AI 短文篇数
 * ★ 付费部分：最佳评分、词覆盖率、风格分布
 * ★ 免费用户点击付费部分 → 弹 paywall
 */
var dataManager = require('../../services/dataManager')
var membershipService = require('../../services/membershipService')
var aiArticleService = require('../../services/aiArticleService')

Page({
  data: {
    monthLabel: '',
    newWords: 0,
    studyDays: 0,
    articlesGenerated: 0,
    bestScore: 0,
    genreList: [],
    coverageRate: 0,
    isPro: false,
    showPaywall: false
  },

  onLoad() {
    this._computeStats()
    this.setData({ isPro: membershipService.isPro() })
  },

  _computeStats() {
    var now = new Date()
    var month = now.getMonth() + 1
    this.setData({ monthLabel: now.getFullYear() + '年' + month + '月' })

    // ===== 本月新学单词 =====
    var allPlans = dataManager.getAllStudyPlans()
    var newWords = 0
    var monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime()

    for (var i = 0; i < allPlans.length; i++) {
      var progress = dataManager.getProgress(allPlans[i].bankId)
      if (!progress) continue
      for (var id in progress) {
        var wp = progress[id]
        if (wp && wp.firstStudyAt && wp.firstStudyAt >= monthStart) {
          newWords++
        }
      }
    }

    // ===== 本月学习天数 =====
    var studyDates = dataManager.getMonthStudyDates()
    var studyDays = 0
    if (studyDates) {
      studyDates.forEach(function (date) {
        var d = new Date(date)
        if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
          studyDays++
        }
      })
    }

    // ===== 本月 AI 文章统计 =====
    var hist = aiArticleService.getHistory()
    var monthArticles = []
    for (var j = 0; j < hist.length; j++) {
      var d = new Date(hist[j].date)
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
        monthArticles.push(hist[j])
      }
    }

    var bestScore = 0
    var genreMap = {}
    var totalInputWords = 0
    var totalUsedWords = 0

    for (var k = 0; k < monthArticles.length; k++) {
      var art = monthArticles[k]
      if (art.review && art.review.total > bestScore) {
        bestScore = art.review.total
      }
      var gk = art.genreKey
      if (gk) genreMap[gk] = (genreMap[gk] || 0) + 1

      var inputCount = art.inputWords ? art.inputWords.length : 0
      var usedCount = art.article ? (art.article.usedWords || []).length : 0
      totalInputWords += inputCount
      totalUsedWords += usedCount
    }

    var genreList = []
    for (var key in genreMap) {
      var genreInfo = aiArticleService.getAllGenres().filter(function (g) { return g.key === key })
      genreList.push({
        key: key,
        label: genreInfo.length > 0 ? genreInfo[0].label : key,
        emoji: genreInfo.length > 0 ? genreInfo[0].emoji : '',
        count: genreMap[key]
      })
    }
    genreList.sort(function (a, b) { return b.count - a.count })

    var coverageRate = totalInputWords > 0 ? Math.round(totalUsedWords / totalInputWords * 100) : 0

    this.setData({
      newWords: newWords,
      studyDays: studyDays,
      articlesGenerated: monthArticles.length,
      bestScore: bestScore,
      genreList: genreList,
      coverageRate: coverageRate
    })
  },

  onUnlockReport() {
    if (this.data.isPro) return
    this.setData({ showPaywall: true })
  },

  onPaywallPaid() {
    this.setData({ showPaywall: false, isPro: true })
  },

  onPaywallClose() {
    this.setData({ showPaywall: false })
  },

  onPaywallShare() {},

  onShareAppMessage() {
    return {
      title: '七遍词 · 我的' + this.data.monthLabel + '学习报告',
      path: '/pages/index/index'
    }
  }
})
