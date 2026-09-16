/**
 * 复习任务列表页（卡片式）
 * ─────────────────────────────
 * 首页点"去复习" → 跳到本页 → 看到所有待复习任务的卡片
 * 点卡片 → 跳到 pages/review/review 执行具体复习
 */
const dataManager = require('../../services/dataManager')
const wordBanks = require('../../services/wordBanks')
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
    // ★ 标记词组成词本 · 重新 7 遍
    showMarkedBankPicker: false,
    markedBankPartCount: 1,
    // ★ 标记词复习配置面板（选份 + 排序）
    showMarkedConfig: false,
    markedParts: [],       // [{ part, count, checked }]
    markedAllChecked: true,// 是否全部份已勾选（用于全选/全不选文案）
    markedSort: 'desc',    // desc=标记时间倒序 | part=按份分组
    markedTotal: 0,        // 选中份的标记词总数
    // ★ 自主复习：已学满七遍的份（不再统一定时调度，用户任选一份随时复习）
    freeParts: [],         // [{ part, count }]
    freeTotal: 0,          // 可自主复习的词总数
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
      this.setData({ isEmpty: true, cards: [], totalDueCount: 0, totalWords: 0, freeParts: [], freeTotal: 0 })
      return
    }

    const plan = dataManager.getStudyPlan(bankId)
    const bankName = (plan && plan.bankName) || ''

    // ★ 自主复习份列表（学满七遍的份，不受"待复习任务"影响）
    this._loadFreeParts(bankId)
    // ★ 统计当前词库的标记词数量
    this._loadMarkedCount(bankId)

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
  },

  /** ★ 统计可自主复习的份（该份已学满七遍的单词数） */
  _loadFreeParts(bankId) {
    const progress = dataManager.getProgress(bankId)
    const map = {}
    for (const wordId in progress) {
      const wp = progress[wordId]
      if (wp && dataManager.isExtraRound(wp.stage)) {
        const p = wp.part || 1
        map[p] = (map[p] || 0) + 1
      }
    }
    const freeParts = Object.keys(map)
      .map(p => ({ part: parseInt(p, 10), count: map[p] }))
      .sort((a, b) => a.part - b.part)
    const freeTotal = freeParts.reduce((s, x) => s + x.count, 0)
    this.setData({ freeParts, freeTotal })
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

  /** ★ 复习标记词 → 弹出配置面板（选份 + 排序方式） */
  onMarkedReview() {
    const bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '暂无词库', icon: 'none' })
      return
    }
    if (!this.data.markedCount) {
      wx.showToast({ title: '当前词库暂无难词本单词', icon: 'none' })
      return
    }

    // ★ 统计标记词按份分布：progress[wordId].marked && .part
    const progress = dataManager.getProgress(bankId)
    const partMap = {}
    for (const wordId in progress) {
      const wp = progress[wordId]
      if (wp && wp.marked) {
        const p = wp.part || 1
        partMap[p] = (partMap[p] || 0) + 1
      }
    }
    const markedParts = Object.keys(partMap)
      .map(p => ({ part: parseInt(p, 10), count: partMap[p], checked: true }))
      .sort((a, b) => a.part - b.part)
    const markedTotal = markedParts.reduce((s, x) => s + x.count, 0)

    this.setData({ showMarkedConfig: true, markedParts, markedAllChecked: true, markedTotal })
  },

  /** ★ 面板：份数勾选切换 */
  onMarkedPartToggle(e) {
    const part = Number(e.currentTarget.dataset.part)
    const markedParts = this.data.markedParts.map(x => {
      if (x.part === part) x.checked = !x.checked
      return x
    })
    const markedAllChecked = markedParts.every(x => x.checked)
    const markedTotal = markedParts.filter(x => x.checked).reduce((s, x) => s + x.count, 0)
    this.setData({ markedParts, markedAllChecked, markedTotal })
  },

  /** ★ 面板：全选 / 全不选 */
  onMarkedPartToggleAll() {
    const allChecked = this.data.markedParts.every(x => x.checked)
    const markedParts = this.data.markedParts.map(x => ({ ...x, checked: !allChecked }))
    const markedAllChecked = !allChecked
    const markedTotal = markedParts.filter(x => x.checked).reduce((s, x) => s + x.count, 0)
    this.setData({ markedParts, markedAllChecked, markedTotal })
  },

  /** ★ 面板：排序方式切换 */
  onMarkedSortChange(e) {
    this.setData({ markedSort: e.currentTarget.dataset.sort })
  },

  /** ★ 面板关闭 */
  onMarkedConfigClose() {
    this.setData({ showMarkedConfig: false })
  },

  /** ★ 面板确认 → 带参跳转标记词复习 */
  onMarkedConfigConfirm() {
    const checked = this.data.markedParts.filter(x => x.checked)
    if (checked.length === 0) {
      wx.showToast({ title: '请至少选择一份', icon: 'none' })
      return
    }
    const parts = checked.map(x => x.part).join(',')
    const sort = this.data.markedSort
    this.setData({ showMarkedConfig: false })
    wx.navigateTo({
      url: '/pages/review/review?markedReview=1&parts=' + parts + '&sort=' + sort
    })
  },

  /** ★ 标记词组成词本 → 弹出份数选择 */
  onMarkedBankStart() {
    const bankId = dataManager.getCurrentBankId()
    if (!this.data.markedCount) {
      wx.showToast({ title: '当前词库暂无难词本单词', icon: 'none' })
      return
    }
    // ★ 若该标记词词本已存在且有学习进度 → 提示覆盖（重新生成 = 从第 1 遍重新开始）
    const markedBankId = 'marked_' + bankId
    const existPlan = dataManager.getStudyPlan(markedBankId)
    if (existPlan) {
      const progress = dataManager.getProgress(markedBankId)
      let learned = 0
      if (progress) {
        for (const k in progress) {
          if (progress[k] && progress[k].stage > 0) { learned++; break }
        }
      }
      if (learned > 0) {
        wx.showModal({
          title: '已有难词词本',
          content: `「${existPlan.bankName}」已有学习进度，重新生成将从头开始完整 7 遍复习。是否继续？`,
          confirmText: '重新生成',
          confirmColor: '#3B82F6',
          success: (res) => {
            if (res.confirm) this.setData({ showMarkedBankPicker: true })
          }
        })
        return
      }
    }
    this.setData({ showMarkedBankPicker: true })
  },

  /** 份数选择器关闭 */
  onMarkedBankPickerClose() {
    this.setData({ showMarkedBankPicker: false })
  },

  /** ★ 确认组成词本 → 创建新词本 → 跳转学习页（重新走 7 遍） */
  async onMarkedBankConfirm(e) {
    const detail = (e && e.detail) || {}
    const partCount = detail.count ? parseInt(detail.count) : 1
    this.setData({ showMarkedBankPicker: false })
    const bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '暂无词库', icon: 'none' })
      return
    }
    const res = dataManager.createMarkedWordsBank(bankId, partCount, {
      freqMode: detail.freqMode || 'concentrate',
      noShuffle: !!detail.noShuffle
    })
    if (!res.success) {
      wx.showToast({ title: res.error || '创建失败', icon: 'none' })
      return
    }
    wx.showToast({ title: `已生成词本：${res.bankName}`, icon: 'none', duration: 1500 })
    // 切换当前词库到标记词本后，重新加载本页数据
    this.loadData()
    // 稍作延迟跳转学习页第 1 份
    const pkg = wordBanks.getBankPkg(res.bankId) || 'subpkg_bank1'
    setTimeout(() => {
      wx.redirectTo({ url: `/${pkg}/pages/study/study?part=1` })
    }, 900)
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

  /** ★ 自主复习：学满七遍的份，不设时间，用户任选一份随时复习 */
  onFreePartTap(e) {
    const part = parseInt(e.currentTarget.dataset.part || '0')
    if (!part) return
    wx.navigateTo({ url: '/pages/review/review?free=1&part=' + part })
  },

  /** 阻止冒泡用的空方法（难词本配置面板的 catch:tap="noop" 一直在引用，此前未定义） */
  noop() {},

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
