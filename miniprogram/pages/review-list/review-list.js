/**
 * 复习任务列表页（卡片式）
 * ─────────────────────────────
 * 首页点"去复习" → 跳到本页 → 看到所有待复习任务的卡片
 * 点卡片 → 跳到 pages/review/review 执行具体复习
 */
const dataManager = require('../../services/dataManager')
const { calcUpcomingReviews } = require('../../utils/reviewCalc')
const { getTabBarPad } = require('../../utils/tabBarPad')

Page({
  data: {
    cards: [],            // 卡片数组
    totalDueCount: 0,     // 待复习份数（去重）
    totalWords: 0,        // 待复习总词数
    isEmpty: false,       // 完全无复习任务
    bankName: '',         // 当前词库名
    markedCount: 0,       // ★ 当前词库标记词数量
    tabBarPad: 80
  },

  onLoad() {
    this.loadData()
  },

  onShow() {
    // ★ 从 review 页返回时重新加载（复习完一份会变"已复习"状态）
    this.loadData()
    this.setData({ tabBarPad: getTabBarPad() })
  },

  /** 加载所有复习任务并组装成卡片数据 */
  loadData() {
    const bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      this.setData({ isEmpty: true, cards: [], totalDueCount: 0, totalWords: 0 })
      return
    }

    const plan = dataManager.getStudyPlan(bankId)
    const bankName = (plan && plan.bankName) || ''

    const tasks = calcUpcomingReviews(bankId)
    if (tasks.length === 0) {
      this.setData({ isEmpty: true, cards: [], totalDueCount: 0, totalWords: 0, bankName })
      return
    }

    // 组装卡片数据
    // ★ isReviewed 判断：passed=false（未到期）= 已复习过；passed=true（已到期）= 未复习
    const cards = tasks.map(t => ({
      key: t.key,
      part: t.part,
      stage: t.stage,
      label: t.label,                    // 如"第3遍"
      count: t.count,                    // 该任务词数
      timeStr: t.timeStr,                // 如"现在"或"30分钟后"
      passed: t.passed,                  // 是否到期
      bankId: t.bankId,
      reviewType: t.reviewType,          // 如 '12h'
      nextReviewAt: t.nextReviewAt,
      estMinutes: Math.max(1, Math.round(t.count * 8 / 60)),  // 每词约 8 秒
      isReviewed: !t.passed,             // 是否已复习（用于显示绿/红标签）
      progress: t.passed ? 0 : 100       // 进度条：到期0%，未到期100%
    }))

    // 顶部总览：只统计到期任务
    const dueCards = cards.filter(c => c.passed)
    const totalDueCount = new Set(dueCards.map(c => c.part)).size
    const totalWords = dueCards.reduce((s, c) => s + c.count, 0)

    this.setData({
      cards,
      totalDueCount,
      totalWords,
      isEmpty: false,
      bankName
    })

    // ★ 统计当前词库的标记词数量
    this._loadMarkedCount(bankId)
  },

  /** ★ 统计当前词库的标记词数量 */
  _loadMarkedCount(bankId) {
    var progress = dataManager.getProgress(bankId)
    var count = 0
    for (var wordId in progress) {
      if (progress[wordId] && progress[wordId].marked) count++
    }
    this.setData({ markedCount: count })
  },

  /** ★ 复习标记词 → 跳转 review 页标记词模式 */
  onMarkedReview() {
    wx.navigateTo({ url: '/pages/review/review?markedReview=1' })
  },

  /** 点击卡片 → 跳转执行页 */
  onCardTap(e) {
    const key = e.currentTarget.dataset.key
    const card = this.data.cards.find(c => c.key === key)
    if (!card) return
    const dueParam = card.nextReviewAt ? '&nextReviewAt=' + card.nextReviewAt : ''
    wx.navigateTo({
      url: '/pages/review/review?type=' + card.reviewType +
           '&part=' + card.part + dueParam
    })
  },

  /** 返回首页 */
  onGoBack() {
    wx.navigateBack()
  },

  /** 下拉刷新 */
  onPullDownRefresh() {
    this.loadData()
    wx.stopPullDownRefresh()
  }
})
