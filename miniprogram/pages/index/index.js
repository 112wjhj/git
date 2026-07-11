/**
 * 首页 · 学习（只保留单词学习核心流程）
 * ─────────────────────────────────
 * 页面职责：学习进度、今日任务、复习提醒、学习工具
 * 词库选择 → 词库广场 tab
 * 数据统计 → 成长足迹 tab
 * 导入导出 → 词库广场页
 */
const wordBanks = require('../../services/wordBanks')
const dataManager = require('../../services/dataManager')
const BANK_STYLE = require('../../utils/bankStyles')
const { calcUpcomingReviews, countDueReviews, checkPartLearned, getLastStudyTime } = require('../../utils/reviewCalc')
const { getTabBarPad } = require('../../utils/tabBarPad')

Page({
  data: {
    hasPlan: false,
    // 当前词库
    bankName: '', mastered: 0, total: 0, percent: 0,
    currentPart: 1, partCount: 10,
    partLearned: false, nextPartAvailable: false,
    reviewTasks: [],
    partArray: [],
    // 多词库横滑
    allPlans: [],
    _currentBankId: '',
    // 弹窗
    showGuide: false,
    showManual: false,
    // ★ 底部 TabBar 动态留白（px）
    // 默认 80px，onShow 时 getTabBarPad() 覆盖为实际值
    tabBarPad: 80
  },

  onLoad() { this.loadData() },
  onShow() { this.syncTabBar(); this.loadData(); this.startReminder(); this.setData({ tabBarPad: getTabBarPad() }) },

  /** 同步自定义 TabBar 选中态 */
  syncTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
  },
  onHide() { this.stopReminder() },
  onUnload() { this.stopReminder() },

  /* =============================================
     数据加载
     ============================================= */
  async loadData() {
    const guideShown = wx.getStorageSync('guideShown')
    if (!guideShown) this.setData({ showGuide: true })

    const allPlans = dataManager.getAllStudyPlans()
    console.log('[index.loadData] allPlans:', allPlans.length, '个词库')

    if (allPlans.length > 0) {
      let currentBankId = dataManager.getCurrentBankId()
      if (!currentBankId || !allPlans.find(p => p.bankId === currentBankId)) {
        currentBankId = allPlans[0].bankId
        const fallbackPlan = allPlans[0].plan
        dataManager.setCurrentBankId(currentBankId, fallbackPlan ? fallbackPlan.bankName : '')
      }

      // 多词库卡片
      const planCards = allPlans.map(({ bankId, plan }) => {
        const stats = dataManager.getStats(bankId)
        const s = BANK_STYLE[bankId] || {}
        const dueCount = countDueReviews(bankId)
        return {
          bankId,
          bankName: stats.bankName || plan.bankName,
          mastered: stats.masteredWords || 0,
          total: stats.totalWords || 0,
          percent: stats.totalPercent || 0,
          currentPart: plan.currentPart,
          partCount: plan.partCount,
          active: bankId === currentBankId,
          icon: s.icon || '📖',
          color: s.color || '#6366F1',
          bg: s.bg || '#EEF2FF',
          dueCount
        }
      })

      const plan = allPlans.find(p => p.bankId === currentBankId)
      const stats = dataManager.getStats(currentBankId)
      const partLearned = checkPartLearned(currentBankId)
      const lastTime = getLastStudyTime(currentBankId)
      const nextPartAvailable = plan && partLearned && plan.plan.currentPart < plan.plan.partCount
        && Date.now() - lastTime > 20 * 3600 * 1000

      // ★ 诊断日志：输出当前份的完成状态计算详情
      console.log('[index.loadData] bankId=', currentBankId,
        'part=', plan ? plan.plan.currentPart : 'N/A',
        '/', plan ? plan.plan.partCount : 'N/A',
        'partLearned=', partLearned,
        'nextPartAvailable=', nextPartAvailable,
        'mastered=', stats.masteredWords, '/', stats.totalWords,
        '(pending:', stats.pendingWords, 'learning:', stats.learningWords, ')')

      const reviewTasks = calcUpcomingReviews(currentBankId)

      this.setData({
        hasPlan: true,
        _currentBankId: currentBankId,
        allPlans: planCards,
        bankName: stats.bankName || (plan ? plan.plan.bankName : ''),
        mastered: stats.masteredWords || 0,
        total: stats.totalWords || 0,
        percent: stats.totalPercent || 0,
        currentPart: plan ? plan.plan.currentPart : 1,
        partCount: stats.partCount || 10,
        partLearned, nextPartAvailable,
        reviewTasks,
        partArray: Array.from({ length: stats.partCount || 10 }, (_, i) => i)
      })
    } else {
      this.setData({ hasPlan: false, reviewTasks: [], allPlans: [] })
    }
  },

  /** 同步自定义 TabBar 选中态 */
  updateTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
  },

  /* =============================================
     导航
     ============================================= */
  /** 前往词库广场 tab */
  onGoBanks() {
    wx.switchTab({ url: '/pages/banks/banks' })
  },

  /** 切换到指定词库（多词库横滑） */
  onSwitchBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId || bankId === this.data._currentBankId) return
    // ★ 查找词库名称用于持久化
    const planItem = (this.data.allPlans || []).find(p => p.bankId === bankId)
    const bankName = planItem ? planItem.bankName : ''
    dataManager.setCurrentBankId(bankId, bankName)
    this.loadData()
  },

  /** 开始学习 / 复习任务 */
  onStartTask(e) {
    const { type, part, nextReviewAt, bankid } = e.currentTarget.dataset
    const bankId = bankid || this.data._currentBankId
    if (type === 'study') {
      const planItem = (this.data.allPlans || []).find(p => p.bankId === bankId)
      const bankName = planItem ? planItem.bankName : ''
      dataManager.setCurrentBankId(bankId, bankName)
      const pkg = wordBanks.getBankPkg(bankId) || 'subpkg_bank1'
      wx.navigateTo({ url: '/' + pkg + '/pages/study/study?part=' + part })
    } else if (type && type.startsWith('review')) {
      const planItem = (this.data.allPlans || []).find(p => p.bankId === bankId)
      const bankName = planItem ? planItem.bankName : ''
      dataManager.setCurrentBankId(bankId, bankName)
      const reviewType = type.replace('review', '').replace(/_\d+$/, '')
      const dueParam = nextReviewAt ? '&nextReviewAt=' + nextReviewAt : ''
      wx.navigateTo({ url: '/pages/review/review?type=' + reviewType + '&part=' + part + dueParam })
    }
  },

  /** 进入下一份 */
  onNextPart() {
    const bankId = this.data._currentBankId
    const plan = dataManager.getStudyPlan(bankId)
    if (!plan) return
    const next = plan.currentPart + 1
    if (next > plan.partCount) {
      wx.showToast({ title: '已完成所有份！', icon: 'none' })
      return
    }
    wx.showModal({
      title: '开始第 ' + next + ' 份', content: '确认开始新一份？',
      success: res => {
        if (res.confirm) {
          dataManager.saveStudyPlan({ ...plan, currentPart: next })
          this.loadData()
          const pkg = wordBanks.getBankPkg(plan.bankId) || 'subpkg_bank1'
          wx.navigateTo({ url: '/' + pkg + '/pages/study/study?part=' + next })
        }
      }
    })
  },

  /* =============================================
     词表
     ============================================= */
  onOpenWordList() {
    wx.navigateTo({ url: '/pages/wordlist/wordlist?bankId=' + (this.data._currentBankId || '') })
  },
  onOpenMastered() {
    wx.navigateTo({ url: '/pages/wordlist/wordlist?bankId=' + (this.data._currentBankId || '') + '&mode=mastered' })
  },

  /* =============================================
     学习工具
     ============================================= */
  /** 预下载当前词库发音缓存 */
  async onPreloadAudio() {
    const bankId = this.data._currentBankId
    const words = dataManager.getUnknownWords(bankId)
    if (!words || words.length === 0) {
      wx.showToast({ title: '暂无单词数据', icon: 'none' })
      return
    }
    const allWords = words.map(w => w.word)
    const tts = require('../../services/ttsService')

    wx.showModal({
      title: '预载发音',
      content: `将为 ${allWords.length} 个单词预先下载发音缓存。下载后可在飞行模式下正常发音。需要约 2-5 分钟，确认？`,
      confirmText: '开始下载',
      success: async res => {
        if (!res.confirm) return
        wx.showLoading({ title: '0/' + allWords.length, mask: true })
        const result = await tts.preloadAudio(allWords, (loaded, total) => {
          wx.showLoading({ title: loaded + '/' + total, mask: true })
        })
        wx.hideLoading()
        wx.showToast({
          title: `缓存 ${result.cached} 个，失败 ${result.failed} 个`,
          icon: 'none', duration: 3000
        })
      }
    })
  },

  /** 重置当前及之后份 */
  onResetPart() {
    const bankId = this.data._currentBankId
    const plan = dataManager.getStudyPlan(bankId)
    if (!plan) return
    wx.showModal({
      title: '重置当前及之后份',
      content: `将第 ${plan.currentPart}～${plan.partCount} 份的进度清零、重新随机均分、清除学习保存点。确认？`,
      confirmText: '确认重置',
      success: res => {
        if (res.confirm) {
          const r = dataManager.resetCurrentPart(bankId)
          let msg = `重置 ${r.count} 词`
          if (r.stale > 0) msg += `；⚠ 残留 ${r.stale} 条活跃进度` + (r.staleParts ? `（${r.staleParts}份）` : '')
          else msg += `；✓ 零残留`
          wx.showToast({ title: msg, icon: 'none', duration: 3000 })
          this.loadData()
        }
      }
    })
  },

  /** 重分剩余份数 */
  onReshuffleParts() {
    const bankId = this.data._currentBankId
    const plan = dataManager.getStudyPlan(bankId)
    if (!plan) return
    const fromPart = plan.currentPart || 1
    if (fromPart >= plan.partCount) {
      wx.showToast({ title: '已到最后一份，无需重分', icon: 'none' })
      return
    }
    wx.showModal({
      title: `从第 ${fromPart} 份开始重分`,
      content: `将第 ${fromPart}～${plan.partCount} 份的未学单词打乱重新均分，已学的单词不受影响。确认？`,
      confirmText: '确认重分',
      success: res => {
        if (res.confirm) {
          const count = dataManager.reshuffleFromPart(bankId, fromPart, plan.partCount)
          wx.showToast({ title: `已重分 ${count} 个单词`, icon: 'success', duration: 2000 })
          this.loadData()
        }
      }
    })
  },

  /** 重置今日新学单词 */
  onResetToday() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    const progress = dataManager.getProgress(bankId)
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const todayStart = today.getTime()
    let count = 0
    for (const id of Object.keys(progress)) {
      const wp = progress[id]
      if (!wp || wp.stage === 0) continue
      if (!wp.firstStudyAt || wp.firstStudyAt < todayStart) continue
      wp.stage = 0; wp.nextReviewAt = 0; wp.firstStudyAt = 0
      count++
    }
    if (count === 0) { wx.showToast({ title: '今日暂无新学单词', icon: 'none' }); return }
    wx.showModal({
      title: '重置今日新词',
      content: '将 ' + count + ' 个今日新学单词退回待学习状态，其他进度不变。确认？',
      confirmText: '确认重置',
      success: res => {
        if (res.confirm) {
          dataManager.saveProgress(progress, bankId)
          wx.showToast({ title: '已重置 ' + count + ' 个单词', icon: 'none' })
          this.loadData()
        }
      }
    })
  },

  /** 修复跨天学习导致的陈旧复习时间线 */
  onFixTimeline() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    wx.showModal({
      title: '修复复习时间线',
      content: '将检测 firstStudyAt 超过 24 小时且复习已过期的单词，重置其复习时钟从当前时间开始。确认？',
      confirmText: '开始修复',
      success: res => {
        if (res.confirm) {
          const result = dataManager.fixStaleTimestamps(bankId)
          wx.showToast({ title: result.details, icon: 'none', duration: 2500 })
          this.loadData()
        }
      }
    })
  },

  /** 清空当前词库进度 */
  onReset() {
    wx.showModal({
      title: '重新开始', content: '确定放弃当前词库的进度？其他词库不受影响。', confirmText: '确认',
      success: res => {
        if (res.confirm) {
          dataManager.removeStudyPlan(this.data._currentBankId)
          this.loadData()
        }
      }
    })
  },

  /* =============================================
     弹窗
     ============================================= */
  onCloseGuide() {
    wx.setStorageSync('guideShown', true)
    this.setData({ showGuide: false })
  },
  onShowManual() { this.setData({ showManual: true }) },
  onHideManual() { this.setData({ showManual: false }) },

  /* =============================================
     复习提醒
     ============================================= */
  _reminderTimer: null,
  _remindedKeys: [],

  startReminder() {
    this._remindedKeys = wx.getStorageSync('qb_reminded_reviews') || []
    this.checkDueTasks()
    this.stopReminder()
    this._reminderTimer = setInterval(() => this.checkDueTasks(), 60 * 1000)
  },

  stopReminder() {
    if (this._reminderTimer) { clearInterval(this._reminderTimer); this._reminderTimer = null }
  },

  refreshReviewStatus() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    const reviewTasks = calcUpcomingReviews(bankId)
    this.setData({ reviewTasks })
  },

  checkDueTasks() {
    this.refreshReviewStatus()
    const { reviewTasks } = this.data
    if (!reviewTasks || reviewTasks.length === 0) return
    let hasNew = false
    const newReminded = []
    for (const t of reviewTasks) {
      if (t.passed && this._remindedKeys.indexOf(t.key) === -1) {
        hasNew = true; newReminded.push(t.key)
      }
    }
    if (hasNew) {
      wx.showToast({ title: '有复习任务到期，快来复习！', icon: 'none', duration: 3500 })
      setTimeout(() => wx.vibrateShort({ type: 'medium' }), 200)
      this._remindedKeys = this._remindedKeys.concat(newReminded)
      wx.setStorageSync('qb_reminded_reviews', this._remindedKeys)
    }
  },

  /* =============================================
     分享
     ============================================= */
  onShareAppMessage() {
    return { title: '七遍词 · 基于艾宾浩斯遗忘曲线的英语背词工具', path: '/pages/index/index' }
  },
  onShareTimeline() {
    return { title: '七遍词 · 七遍永久记忆', query: '' }
  }
})
