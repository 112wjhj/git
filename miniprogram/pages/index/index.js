const wordBanks = require('../../services/wordBanks')
const dataManager = require('../../services/dataManager')

Page({
  data: {
    hasPlan: false, banks: [],
    // 当前选中词库
    bankName: '', mastered: 0, total: 0, percent: 0,
    currentPart: 1, partCount: 10,
    partLearned: false, nextPartAvailable: false,
    reviewTasks: [],
    partArray: [],
    // 多词库
    allPlans: [],
    addBankList: [],
    _currentBankId: ''
  },

  BANK_STYLE: {
    gaokao:  { color: '#FB923C', bg: '#FFF7ED', border: '#FDBA74', icon: '📚', desc: '高考必备' },
    cet4:    { color: '#34D399', bg: '#ECFDF5', border: '#6EE7B7', icon: '📖', desc: '大学基础' },
    cet6:    { color: '#60A5FA', bg: '#EFF6FF', border: '#93C5FD', icon: '📗', desc: '进阶提升' },
    ky:      { color: '#A78BFA', bg: '#F5F3FF', border: '#C4B5FD', icon: '🎯', desc: '考研冲刺' },
    zhuanba: { color: '#FB7185', bg: '#FFF1F2', border: '#FDA4AF', icon: '🏆', desc: '专业八级' },
    zhuansi: { color: '#FBBF24', bg: '#FFFBEB', border: '#FCD34D', icon: '📘', desc: '专业四级' },
    ielts:   { color: '#22D3EE', bg: '#ECFEFF', border: '#67E8F9', icon: '🌍', desc: '雅思留学' },
    toefl:   { color: '#2DD4BF', bg: '#F0FDFA', border: '#5EEAD4', icon: '🌐', desc: '托福出国' },
  },

  onLoad() { this.loadData() },
  onShow() { this.loadData(); this.startReminder() },
  onHide() { this.stopReminder() },
  onUnload() { this.stopReminder() },

  async loadData() {
    // 1) 获取所有词库学习计划
    const allPlans = dataManager.getAllStudyPlans()

    if (allPlans.length > 0) {
      // 恢复或默认选中第一个
      let currentBankId = dataManager.getCurrentBankId()
      if (!currentBankId || !allPlans.find(p => p.bankId === currentBankId)) {
        currentBankId = allPlans[0].bankId
        dataManager.setCurrentBankId(currentBankId)
      }

      // 为每个词库生成统计卡片（含待复习数）
      const planCards = allPlans.map(({ bankId, plan }) => {
        const stats = dataManager.getStats(bankId)
        const s = this.BANK_STYLE[bankId] || {}
        const dueCount = this.countDueReviews(bankId)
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

      // 当前选中词库详情
      const plan = allPlans.find(p => p.bankId === currentBankId)
      const stats = dataManager.getStats(currentBankId)
      const partLearned = this.checkPartLearned(currentBankId)
      const lastTime = this.getLastStudyTime(currentBankId)
      const nextPartAvailable = plan && partLearned && plan.plan.currentPart < plan.plan.partCount
        && Date.now() - lastTime > 20 * 3600 * 1000

      const reviewTasks = this.calcUpcomingReviews(currentBankId)

      // 未学习词库列表
      const studiedIds = new Set(allPlans.map(p => p.bankId))
      const rawBanks = wordBanks.getBankList()
      const style = this.BANK_STYLE
      const addBankList = rawBanks
        .filter(b => !studiedIds.has(b.id))
        .map(b => {
          const s = style[b.id] || {}
          const count = b.count
          return { ...b, ...s, displayCount: count >= 1000 ? (count / 1000).toFixed(1) + 'k' : String(count) }
        })

      this.setData({
        hasPlan: true,
        _currentBankId: currentBankId,
        allPlans: planCards,
        addBankList,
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
      // 无学习计划：显示词库选择
      const rawBanks = wordBanks.getBankList()
      const style = this.BANK_STYLE
      const banks = rawBanks.map(b => {
        const s = style[b.id] || {}
        const count = b.count
        return {
          ...b, ...s,
          displayCount: count >= 1000 ? (count / 1000).toFixed(1) + 'k' : String(count)
        }
      })
      this.setData({ hasPlan: false, banks, reviewTasks: [], allPlans: [] })
    }
  },

  /** 切换到指定词库 */
  onSwitchBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId || bankId === this.data._currentBankId) return
    dataManager.setCurrentBankId(bankId)
    this.loadData()
  },

  /** 显示添加新词库面板 */
  onShowAddBanks() {
    wx.pageScrollTo({ scrollTop: 99999, duration: 300 })
  },

  /** 统计某个词库的到期复习任务数 */
  countDueReviews(bankId) {
    const progress = dataManager.getProgress(bankId)
    const words = dataManager.getUnknownWords(bankId)
    const now = Date.now()
    let count = 0
    for (const w of (words || [])) {
      const wp = progress[w.id]
      if (wp && wp.stage >= 2 && wp.stage < 7 && wp.nextReviewAt !== undefined && wp.nextReviewAt <= now) {
        count++
      }
    }
    return count
  },

  /** 按 Day + 第几遍 汇总待复习（仅当前词库） */
  calcUpcomingReviews(bankId) {
    if (!bankId) return []
    const progress = dataManager.getProgress(bankId)
    const words = dataManager.getUnknownWords(bankId)
    const now = Date.now()

    const map = {}
    for (const w of (words || [])) {
      const wp = progress[w.id]
      if (!wp || wp.stage < 2 || wp.stage >= 7 || wp.nextReviewAt === undefined) continue
      // nextReviewAt=0 说明数据缺漏：用 calcNextReview 从 firstStudyAt（或当前时间）重算
      let effectiveReviewAt = wp.nextReviewAt
      if (effectiveReviewAt === 0) {
        effectiveReviewAt = dataManager.calcNextReview(wp.stage, wp.firstStudyAt || now)
        if (effectiveReviewAt === 0) effectiveReviewAt = now  // 极兜底
        // 同步修回数据，下次不会再走这条路
        wp.nextReviewAt = effectiveReviewAt
        if (!wp.firstStudyAt) wp.firstStudyAt = now
      }
      const key = wp.part + '_' + wp.stage
      if (!map[key]) {
        map[key] = { bankId, part: wp.part, stage: wp.stage, count: 0, nextReviewAt: effectiveReviewAt,
          label: dataManager.STAGE_NAMES[wp.stage + 1] || '第' + (wp.stage + 2) + '遍' }
      }
      map[key].count++
      if (effectiveReviewAt < map[key].nextReviewAt) map[key].nextReviewAt = effectiveReviewAt
    }

    // 修复了数据就写回
    try { dataManager.saveProgress(progress, bankId) } catch (e) {}

    return Object.values(map)
      .sort((a, b) => a.nextReviewAt - b.nextReviewAt)
      .map(r => {
        const reviewType = dataManager.REVIEW_TYPE_MAP[r.stage] || ''
        const passed = r.nextReviewAt <= now
        return {
          ...r,
          key: r.bankId + '_' + r.part + '_' + r.stage,
          passed, reviewType,
          timeStr: passed ? '现在' : this.formatReviewTime(r.nextReviewAt)
        }
      })
  },

  formatReviewTime(ts) {
    const now = Date.now()
    const diff = ts - now
    if (diff <= 0) return '现在'
    const totalMin = Math.ceil(diff / 60000)
    const days = Math.floor(totalMin / 1440)
    const hours = Math.floor((totalMin % 1440) / 60)
    const mins = totalMin % 60
    let parts = []
    if (days > 0) parts.push(days + '天')
    if (hours > 0) parts.push(hours + '小时')
    if (mins > 0 || parts.length === 0) parts.push(mins + '分钟')
    return parts.join('') + '后'
  },

  checkPartLearned(bankId) {
    const words = dataManager.getUnknownWords(bankId)
    const progress = dataManager.getProgress(bankId)
    const plan = dataManager.getStudyPlan(bankId)
    if (!plan) return true
    const partWords = (words || []).filter(w => {
      const wp = progress[w.id]
      return wp && wp.part === plan.currentPart
    })
    if (partWords.length === 0) return true
    return partWords.every(w => {
      const wp = progress[w.id]
      return wp && wp.stage >= 2
    })
  },

  getLastStudyTime(bankId) {
    // 用计划创建时间作为基准（创建后 20h 才能开下一份）
    const plan = dataManager.getStudyPlan(bankId)
    if (plan && plan.createdAt) return plan.createdAt
    // 兜底：用最早的单词复习时间
    const words = dataManager.getUnknownWords(bankId)
    const progress = dataManager.getProgress(bankId)
    let min = Infinity
    for (const w of (words || [])) {
      const wp = progress[w.id]
      if (wp && wp.nextReviewAt > 0 && wp.nextReviewAt < min) min = wp.nextReviewAt
    }
    return min < Infinity ? min - 12 * 3600 * 1000 : Date.now() - 20 * 3600 * 1000
  },

  onSelectBank(e) {
    wx.navigateTo({ url: '/' + wordBanks.getBankPkg(e.currentTarget.dataset.id) + '/pages/exam/exam?bankId=' + e.currentTarget.dataset.id })
  },

  onStartTask(e) {
    const { type, part, nextReviewAt, bankid } = e.currentTarget.dataset
    const bankId = bankid || this.data._currentBankId
    if (type === 'study') {
      dataManager.setCurrentBankId(bankId)
      const pkg = wordBanks.getBankPkg(bankId) || 'subpkg_bank1'
      wx.navigateTo({ url: '/' + pkg + '/pages/study/study?part=' + part })
    } else if (type && type.startsWith('review')) {
      dataManager.setCurrentBankId(bankId)
      const reviewType = type.replace('review', '').replace(/_\d+$/, '')
      const dueParam = nextReviewAt ? '&nextReviewAt=' + nextReviewAt : ''
      wx.navigateTo({ url: '/pages/review/review?type=' + reviewType + '&part=' + part + dueParam })
    }
  },

  // ===== 复习提醒 =====
  _reminderTimer: null,
  _remindedKeys: [],

  startReminder() {
    this._remindedKeys = wx.getStorageSync('qb_reminded_reviews') || []
    this.checkDueTasks()
    this.stopReminder()
    this._reminderTimer = setInterval(() => this.checkDueTasks(), 60 * 1000)
  },

  stopReminder() {
    if (this._reminderTimer) {
      clearInterval(this._reminderTimer)
      this._reminderTimer = null
    }
  },

  /** 定时刷新复习任务状态（不闪屏地更新 passed） */
  refreshReviewStatus() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    const reviewTasks = this.calcUpcomingReviews(bankId)
    this.setData({ reviewTasks })
  },

  checkDueTasks() {
    // 先刷新复习任务状态，让 passed 跟上实际时间
    this.refreshReviewStatus()

    const { reviewTasks } = this.data
    if (!reviewTasks || reviewTasks.length === 0) return
    let hasNew = false
    const newReminded = []
    for (const t of reviewTasks) {
      if (t.passed && !this._remindedKeys.includes(t.key)) {
        hasNew = true
        newReminded.push(t.key)
      }
    }
    if (hasNew) {
      wx.showToast({ title: '有复习任务到期，快来复习！', icon: 'none', duration: 3500 })
      setTimeout(() => wx.vibrateShort({ type: 'medium' }), 200)
      this._remindedKeys = this._remindedKeys.concat(newReminded)
      wx.setStorageSync('qb_reminded_reviews', this._remindedKeys)
    }
  },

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

  /** 打开词表页面 */
  onOpenWordList() {
    const bankId = this.data._currentBankId
    wx.navigateTo({ url: '/pages/wordlist/wordlist?bankId=' + (bankId || '') })
  },

  /** 打开已掌握词表 */
  onOpenMastered() {
    const bankId = this.data._currentBankId
    wx.navigateTo({ url: '/pages/wordlist/wordlist?bankId=' + (bankId || '') + '&mode=mastered' })
  },

  /** 预下载当前词库所有单词的发音缓存 */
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

  /** 直接重置当前份：清空所有进度（含验证） */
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
          if (r.stale > 0) {
            msg += `；⚠ 残留 ${r.stale} 条活跃进度`
            if (r.staleParts) msg += `（${r.staleParts}份）`
          } else {
            msg += `；✓ 零残留`
          }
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

  /** 重置今日新学单词（退回 stage=0 重新学） */
  onResetToday() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    const progress = dataManager.getProgress(bankId)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const todayStart = today.getTime()
    let count = 0
    for (const id of Object.keys(progress)) {
      const wp = progress[id]
      if (!wp || wp.stage === 0) continue
      if (!wp.firstStudyAt || wp.firstStudyAt < todayStart) continue
      wp.stage = 0
      wp.nextReviewAt = 0
      wp.firstStudyAt = 0
      count++
    }
    if (count === 0) {
      wx.showToast({ title: '今日暂无新学单词', icon: 'none' })
      return
    }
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

  /** 修复因跨天学习 bug 导致的陈旧复习时间线 */
  onFixTimeline() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    wx.showModal({
      title: '修复复习时间线',
      content: '将检测 firstStudyAt 超过 24 小时且复习已过期的单词，重置其复习时钟从当前时间开始。适用于跨天续学导致复习时间错乱的修复。确认？',
      confirmText: '开始修复',
      success: res => {
        if (res.confirm) {
          const result = dataManager.fixStaleTimestamps(bankId)
          wx.showToast({ title: result.details, icon: 'none', duration: 2500 })
          this.loadData()
        }
      }
    })
  }
})
