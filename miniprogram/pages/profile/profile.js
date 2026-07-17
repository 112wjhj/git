/**
 * 成长足迹 · 学习数据统计 + 意见反馈 + 结业推荐
 */
const dataManager = require('../../services/dataManager')
const BANK_STYLE = require('../../utils/bankStyles')
const { submitFeedback } = require('../../utils/feedback')
const { getRecommendation } = require('../../utils/recommend')
const { getTabBarPad } = require('../../utils/tabBarPad')

// 激励视频广告实例（闭包变量，供 onMakeup 访问）
let videoAd = null

// ★ 调试面板工具（debugTapTimer 存最后一次点击的时间戳）
let debugTapCount = 0
let debugTapTimer = 0
const debugPanel = require('../../utils/debugPanel')

Page({
  data: {
    // ★ 调试面板（仅 DEBUG_MODE=true 时可用）
    debugPanelOpen: false,
    // ★ 单词详解弹窗
    wordDetailOpen: false,
    wordDetailData: [],
    canRegenerate: false,
    showWdPaywall: false,
    // ★ 存储管理
    storagePercent: 0,
    storageCurrentKB: 0,
    storageLimitKB: 0,
    cleanableKB: 0,
    totalWords: 0,
    streakDays: 0,
    checkedInToday: false,
    totalStudyDays: 0,
    completedBanks: 0,
    currentBank: null,
    dueReviewCount: 0,
    bankList: [],
    // 意见反馈
    feedbackText: '',
    feedbackSubmitting: false,
    // 结业推荐
    recommendation: null,
    showRecommendation: false,
    // ★ 底部 TabBar 动态留白（px）
    tabBarPad: 80,
    // ★ 补签相关
    makeupInfo: { canMakeup: false, makeupCountThisMonth: 0, missedDays: [] },
    makeupDone: false,
    // ★ 日历相关
    calendarData: null,
    calendarYear: 0,
    calendarMonth: 0,
    // ★ 日历折叠
    calendarOpen: false
  },

  onLoad() {
    // 创建激励视频广告实例（onClose 在 onMakeup 中按需绑定，避免重复）
    if (wx.createRewardedVideoAd) {
      videoAd = wx.createRewardedVideoAd({ adUnitId: 'adunit-a0220a0845e630aa' })
      videoAd.onLoad(() => {})
      videoAd.onError((err) => { console.error('激励视频广告加载失败', err) })
    }
  },

  onShow() {
    this.updateTabBar()
    this.computeStats()
    this.checkRecommendation()
    this.setData({ tabBarPad: getTabBarPad() })
    // ★ 加载存储状态
    this._loadStorageStatus()
  },

  /** ★ 存储管理 */
  _loadStorageStatus() {
    try {
      var storageCleaner = require('../../utils/storageCleaner')
      var status = storageCleaner.getStorageStatus()
      var cleanable = storageCleaner.getCleanableSize()
      this.setData({
        storagePercent: status.percent,
        storageCurrentKB: status.currentKB,
        storageLimitKB: status.limitKB,
        cleanableKB: cleanable.totalKB
      })
    } catch (e) {}
  },

  onCleanCache() {
    var self = this
    var cleanable = this.data.cleanableKB
    wx.showModal({
      title: '清理缓存',
      content: cleanable > 0
        ? '预计可释放约 ' + cleanable + 'KB 空间，包括过期的AI缓存和音频缓存。学习进度不受影响。'
        : '将清理所有AI缓存和音频缓存。学习进度不受影响。',
      confirmText: '立即清理',
      cancelText: '取消',
      success: function (res) {
        if (!res.confirm) return
        wx.showLoading({ title: '清理中...', mask: true })
        try {
          var storageCleaner = require('../../utils/storageCleaner')
          var freedKB = storageCleaner.manualClean()
          wx.hideLoading()
          wx.showToast({ title: '已释放 ' + freedKB + 'KB', icon: 'none', duration: 2000 })
          self._loadStorageStatus()
        } catch (e) {
          wx.hideLoading()
          wx.showToast({ title: '清理失败', icon: 'none' })
        }
      }
    })
  },

  /** 同步自定义 TabBar 选中态 */
  updateTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 })
    }
  },

  computeStats() {
    const allPlans = dataManager.getAllStudyPlans()
    const nowMs = Date.now()

    let totalWords = 0
    let completedBanks = 0
    let dueReviewCount = 0
    const allStudyDates = new Set()
    const bankList = []
    const currentBankId = dataManager.getCurrentBankId()
    let currentBank = null

    for (const { bankId, plan } of allPlans) {
      const stats = dataManager.getStats(bankId)
      const style = BANK_STYLE[bankId] || {}
      totalWords += (stats.masteredWords || 0)

      if (plan.currentPart > plan.partCount) {
        completedBanks++
      }

      const progress = dataManager.getProgress(bankId)
      if (progress) {
        for (const id of Object.keys(progress)) {
          const wp = progress[id]
          if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
            const d = new Date(wp.firstStudyAt)
            allStudyDates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
          }
          if (wp && wp.stage >= 2 && wp.stage < 7 && wp.nextReviewAt > 0 && wp.nextReviewAt <= nowMs) {
            dueReviewCount++
          }
        }
      }

      const bankItem = {
        bankId,
        bankName: stats.bankName || plan.bankName,
        icon: style.icon || '📖',
        color: style.color || '#6366F1',
        mastered: stats.masteredWords || 0,
        total: stats.totalWords || 0,
        percent: stats.totalPercent || 0,
        currentPart: plan.currentPart,
        partCount: plan.partCount,
        completed: plan.currentPart > plan.partCount
      }

      if (bankId === currentBankId) currentBank = bankItem
      bankList.push(bankItem)
    }

    // 注入补签日期
    try {
      const makeupDays = wx.getStorageSync('qb_makeup_days') || []
      if (Array.isArray(makeupDays)) {
        for (const day of makeupDays) allStudyDates.add(day)
      }
    } catch (e) { /* 静默降级 */ }

    const dates = Array.from(allStudyDates).sort().reverse()
    let streakDays = 0
    if (dates.length > 0) {
      const streakBase = new Date(); streakBase.setHours(0, 0, 0, 0)
      const yesterday = new Date(streakBase.getTime() - 24 * 3600 * 1000)
      const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
      const streakTodayStr = `${streakBase.getFullYear()}-${String(streakBase.getMonth() + 1).padStart(2, '0')}-${String(streakBase.getDate()).padStart(2, '0')}`
      if (dates[0] === streakTodayStr || dates[0] === yesterdayStr) {
        streakDays = 1
        for (let i = 1; i < dates.length; i++) {
          const prev = new Date(dates[i - 1]), curr = new Date(dates[i])
          const diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
          if (Math.abs(diff - 1) < 0.1) streakDays++
          else break
        }
      }
    }

    // 检查今日是否已打卡
    const todayDate = new Date()
    const todayDateStr = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`
    const checkedInToday = allStudyDates.has(todayDateStr)

    this.setData({
      totalWords, streakDays, checkedInToday, totalStudyDays: dates.length,
      completedBanks, currentBank, dueReviewCount, bankList
    })

    // 获取补签状态
    const makeupInfo = dataManager.getMakeupInfo()
    this.setData({ makeupInfo })

    // 生成当月日历数据
    const calBase = new Date()
    const calYear = this.data.calendarYear || calBase.getFullYear()
    const calMonth = this.data.calendarMonth || (calBase.getMonth() + 1)
    const calendarData = this.buildCalendarData(calYear, calMonth)
    this.setData({ calendarData, calendarYear: calYear, calendarMonth: calMonth })
  },

  /* ======== 打卡日历 ======== */

  /**
   * 生成某月的日历数据
   * @param {number} year
   * @param {number} month - 1~12
   * @returns {{ year: number, month: number, days: Array }}
   */
  buildCalendarData(year, month) {
    const studyDates = dataManager.getMonthStudyDates()
    const now = new Date()
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

    const daysInMonth = new Date(year, month, 0).getDate()
    const firstDayOfWeek = new Date(year, month - 1, 1).getDay() // 0=周日

    const days = []

    // 填充空白
    for (let i = 0; i < firstDayOfWeek; i++) {
      days.push({ date: '', day: 0, isPlaceholder: true })
    }

    // 填充日期
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      const isToday = dateStr === todayStr
      const isFuture = dateStr > todayStr
      const hasStudy = studyDates.has(dateStr)
      const isMakeup = hasStudy && this._isMakeupDate(dateStr)

      days.push({
        date: dateStr,
        day: d,
        isToday,
        hasStudy: hasStudy && !isFuture,
        isMakeup,
        isFuture
      })
    }

    return { year, month, days }
  },

  /** 检查某日期是否为补签日期 */
  _isMakeupDate(dateStr) {
    try {
      const makeupDays = wx.getStorageSync('qb_makeup_days') || []
      return Array.isArray(makeupDays) && makeupDays.indexOf(dateStr) !== -1
    } catch (e) {
      return false
    }
  },

  /** 上个月 */
  onPrevMonth() {
    let { calendarYear, calendarMonth } = this.data
    calendarMonth--
    if (calendarMonth < 1) {
      calendarMonth = 12
      calendarYear--
    }
    const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
    this.setData({ calendarData, calendarYear, calendarMonth })
  },

  /** 下个月（不能超过当前月） */
  onNextMonth() {
    const now = new Date()
    let { calendarYear, calendarMonth } = this.data
    const nextMonth = calendarMonth + 1
    const nextYear = nextMonth > 12 ? calendarYear + 1 : calendarYear
    const nextM = nextMonth > 12 ? 1 : nextMonth

    // 不能超过当前月
    if (nextYear > now.getFullYear() || (nextYear === now.getFullYear() && nextM > now.getMonth() + 1)) {
      wx.showToast({ title: '不能查看未来月份', icon: 'none' })
      return
    }

    calendarMonth = nextM
    calendarYear = nextYear
    const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
    this.setData({ calendarData, calendarYear, calendarMonth })
  },

  /* ======== 结业推荐 ======== */
  checkRecommendation() {
    // 避免重复弹出
    if (this.data.showRecommendation) return

    const rec = getRecommendation()
    if (!rec) return

    // 检查是否已经对该完成词库推荐过
    const dismissedKey = `qb_rec_dismissed_${rec.completedBankId}`
    if (wx.getStorageSync(dismissedKey)) return

    this.setData({ recommendation: rec, showRecommendation: true })
  },

  onStartNewBank() {
    const { suggestedBankId } = this.data.recommendation
    const wordBanks = require('../../services/wordBanks')
    this.setData({ showRecommendation: false })
    wx.navigateTo({
      url: '/' + wordBanks.getBankPkg(suggestedBankId) + '/pages/exam/exam?bankId=' + suggestedBankId
    })
  },

  onRestLater() {
    const rec = this.data.recommendation
    wx.setStorageSync(`qb_rec_dismissed_${rec.completedBankId}`, Date.now())
    this.setData({ showRecommendation: false })
    wx.showToast({ title: '好好休息，随时回来 🌿', icon: 'none', duration: 2500 })
  },

  onSkipForNow() {
    const rec = this.data.recommendation
    wx.setStorageSync(`qb_rec_dismissed_${rec.completedBankId}`, Date.now())
    this.setData({ showRecommendation: false })
  },

  /** 生成成长足迹海报 */
  onDailyPoster(e) {
    const params = {
      mode: 'profile',
      totalWords: this.data.totalWords,
      streakDays: this.data.streakDays,
      totalStudyDays: this.data.totalStudyDays
    }
    const q = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    wx.navigateTo({ url: '/pages/poster/poster?' + q })
  },

  /** 生成结业海报 */
  onGraduatePoster(e) {
    const { bankid, bankname, wordscount } = e.currentTarget.dataset
    const params = {
      mode: 'graduate',
      bankId: bankid,
      bankName: bankname,
      wordsCount: wordscount,
      totalWords: this.data.totalWords,
      streakDays: this.data.streakDays,
      totalStudyDays: this.data.totalStudyDays,
      percent: 100
    }
    const q = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    wx.navigateTo({ url: '/pages/poster/poster?' + q })
  },

  onSwitchBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId) return
    // ★ 查找词库名称用于持久化
    const plans = dataManager.getAllStudyPlans()
    const planItem = plans.find(p => p.bankId === bankId)
    const bankName = planItem ? planItem.plan.bankName : ''
    dataManager.setCurrentBankId(bankId, bankName)
    this.computeStats()
  },

  /* ======== 意见反馈 ======== */
  onFeedbackInput(e) {
    this.setData({ feedbackText: e.detail.value })
  },

  async onSubmitFeedback() {
    const content = this.data.feedbackText
    if (!content || !content.trim()) { wx.showToast({ title: '请输入反馈内容', icon: 'none' }); return }
    if (content.trim().length < 4) { wx.showToast({ title: '反馈内容至少 4 个字', icon: 'none' }); return }
    this.setData({ feedbackSubmitting: true })
    const result = await submitFeedback({ content })
    this.setData({ feedbackSubmitting: false })
    if (result.success) {
      wx.showToast({ title: '感谢反馈！', icon: 'success' })
      this.setData({ feedbackText: '' })
    } else {
      wx.showToast({ title: result.message || '提交失败', icon: 'none' })
    }
  },

  /* ======== 补签：看广告补打卡 ======== */
  onMakeup() {
    const { canMakeup } = this.data.makeupInfo
    if (!canMakeup) {
      wx.showToast({ title: '当前无需补签或已达本月上限', icon: 'none' })
      return
    }

    if (!videoAd) {
      wx.showToast({ title: '广告加载中，请稍后重试', icon: 'none' })
      return
    }

    // 显示广告
    videoAd.show().catch(() => {
      // 如果 show 失败则尝试 load 后再 show
      videoAd.load().then(() => videoAd.show())
    })

    // 先解绑旧的 onClose 监听，避免重复绑定
    videoAd.offClose()

    // 监听广告关闭
    videoAd.onClose((res) => {
      if (res && res.isEnded) {
        // 完整看完广告 → 执行补签
        const today = new Date()
        const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
        const result = dataManager.doMakeup(dateStr)
        if (result.success) {
          this.setData({ makeupDone: true })
          wx.showToast({ title: '✅ 补签成功！', icon: 'none' })
          this.computeStats()
          // 刷新日历数据
          const { calendarYear, calendarMonth } = this.data
          const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
          this.setData({ calendarData })
        } else {
          wx.showToast({ title: result.message || '补签失败', icon: 'none' })
        }
      } else {
        wx.showToast({ title: '看完广告才能补签哦', icon: 'none' })
      }
    })
  },

  /* ======== 补签入口（打卡卡片底部常驻） ======== */
  onMakeupEntry() {
    const { canMakeup, makeupCountThisMonth, missedDays } = this.data.makeupInfo
    if (canMakeup) {
      wx.showModal({
        title: '补签',
        content: '看广告补签今天，恢复连续打卡？',
        confirmText: '看广告补签',
        success: (res) => {
          if (res.confirm) {
            this.onMakeup()
          }
        }
      })
    } else {
      if (makeupCountThisMonth >= 3) {
        wx.showToast({ title: '本月补签次数已用完', icon: 'none' })
      } else if (!missedDays || missedDays.length === 0) {
        wx.showToast({ title: '连续打卡未中断，暂时无需补签', icon: 'none' })
      }
    }
  },

  /* ======== 日历折叠切换 ======== */
  onToggleCalendar() {
    this.setData({ calendarOpen: !this.data.calendarOpen })
  },

  /* ======== 点击日历日期 ======== */
  onTapDay(e) {
    const dateStr = e.currentTarget.dataset.date
    if (!dateStr) return

    const { calendarData } = this.data
    if (!calendarData || !calendarData.days) return

    const dayObj = calendarData.days.find(d => d.date === dateStr)
    if (!dayObj) return

    // 未来日期 → 不处理
    if (dayObj.isFuture) return

    // 已打卡 → 提示
    if (dayObj.hasStudy) {
      wx.showToast({ title: '已打卡 ✅', icon: 'none' })
      return
    }

    // 未打卡 → 询问补签
    wx.showModal({
      title: '漏打卡了？',
      content: `看广告补签 ${dateStr}，恢复连续打卡`,
      confirmText: '看广告补签',
      success: (res) => {
        if (res.confirm) {
          this._doMakeupAndRefresh(dateStr)
        }
      }
    })
  },

  /** 补签指定日期：播放广告 → 补签 → 刷新 */
  _doMakeupAndRefresh(dateStr) {
    const { canMakeup } = this.data.makeupInfo
    if (!canMakeup) {
      wx.showToast({ title: '本月补签次数已用完', icon: 'none' })
      return
    }

    if (!videoAd) {
      wx.showToast({ title: '广告加载中，请稍后重试', icon: 'none' })
      return
    }

    videoAd.show().catch(() => {
      videoAd.load().then(() => videoAd.show())
    })

    videoAd.offClose()
    videoAd.onClose((res) => {
      if (res && res.isEnded) {
        const result = dataManager.doMakeup(dateStr)
        if (result.success) {
          wx.showToast({ title: '✅ 补签成功！', icon: 'none' })
          // 刷新所有统计 + 日历数据
          this.computeStats()
          const { calendarYear, calendarMonth } = this.data
          const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
          this.setData({ calendarData })
        } else {
          wx.showToast({ title: result.message || '补签失败', icon: 'none' })
        }
      } else {
        wx.showToast({ title: '看完广告才能补签哦', icon: 'none' })
      }
    })
  },

  // ===== 🛠 开发者调试面板 =====

  /** 连续点击触发（1500ms 内 5 次，第 3 次有震动反馈） */
  onDebugTap() {
    var app = getApp()
    if (!app || !app.globalData.DEBUG_MODE) return

    var now = Date.now()
    // 初始化或超时（>1500ms）→ 重置
    if (!debugTapTimer || now - debugTapTimer > 1500) {
      debugTapCount = 0
      debugTapTimer = now
    }

    debugTapCount++
    // 第 3 次点击给震动反馈，让用户知道"你点对了"
    if (debugTapCount === 3) {
      wx.vibrateShort({ type: 'light' })
    }
    // 第 5 次点击打开面板
    if (debugTapCount >= 5) {
      debugTapCount = 0
      debugTapTimer = null
      this.setData({ debugPanelOpen: true })
      wx.vibrateShort({ type: 'medium' })
    }
  },

  onDebugClose() { this.setData({ debugPanelOpen: false }) },

  onDebugSimulateFew() { debugPanel.simulateFewMarks() },
  onDebugSimulateMany() { debugPanel.simulateManyMarks() },
  onDebugSimulateNone() { debugPanel.simulateNone() },
  onDebugClear() { debugPanel.clearDebugData() },
  onDebugShowMarked() { debugPanel.showMarkedWords() },
  onDebugForceGenerate() { debugPanel.forceGenerate() },
  noop() {},  // catchtap 防冒泡空方法
  onDebugDemoDetail() { debugPanel.openWordDetailDemo(this) },
  onDebugE2ETest() { debugPanel.e2eTestWordDetail(this) },
  /** 测试五维详解（用户给的测试代码） */
  onDebugTestDetail() {
    var word = 'abandon'
    var meaning = 'v. 放弃；抛弃'
    // ★ 模拟一组难词，用于联动例句生成
    var wordGroup = ['abandon', 'concept', 'significant', 'approach', 'analysis', 'theory', 'evidence', 'interpret']
    wx.showLoading({ title: '加载基础详解...', mask: true })
    // ① 基础三维度（aiWordDetail，免费）
    wx.cloud.callFunction({
      name: 'aiWordDetail',
      data: { words: [{ word: word, meaning: meaning }] }
    }).then(res1 => {
      var r1 = res1.result || {}
      var base = (r1.ok && r1.data && r1.data[0]) ? r1.data[0] : { word: word, meaning: meaning, root: '', synonymDiff: '', collocations: '' }
      var baseData = [{
        word: word, meaning: meaning,
        root: base.root || '', synonymDiff: base.synonymDiff || '', collocations: base.collocations || '',
        memoryTip: '', example: '', exampleZh: '',
        dynamicLoaded: false, dynamicLocked: false
      }]
      this.setData({ wordDetailOpen: true, wordDetailData: baseData })
      wx.hideLoading()
      // ② 动态两维度（aiGenerateWordDetail，融入难词组联动）
      wx.showLoading({ title: '生成联动例句...', mask: true })
      return wx.cloud.callFunction({
        name: 'aiGenerateWordDetail',
        data: { words: [{ word: word, meaning: meaning }], wordGroup: wordGroup }
      })
    }).then(res2 => {
      wx.hideLoading()
      var r2 = res2.result || {}
      if (r2.success && r2.data && r2.data[0]) {
        var d = r2.data[0]
        console.log('========== 动态详解 ==========')
        console.log('🧠 联想记忆:', d.memoryTip)
        console.log('📝 联动例句:', d.example)
        console.log('   中文翻译:', d.exampleZh)
        console.log('==============================')
        var merged = this.data.wordDetailData.slice()
        merged[0].memoryTip = d.memoryTip || ''
        merged[0].example = d.example || ''
        merged[0].exampleZh = d.exampleZh || ''
        merged[0].dynamicLoaded = true
        this.setData({ wordDetailData: merged })
      } else {
        var failed = this.data.wordDetailData.slice()
        failed[0].dynamicLocked = true
        this.setData({ wordDetailData: failed })
        wx.showToast({ title: '动态生成失败', icon: 'none' })
      }
    }).catch(err => {
      wx.hideLoading()
      console.error('调用失败:', err)
      wx.showToast({ title: '调用失败，请重试', icon: 'none' })
    })
  },
  onCloseWordDetail() {
    this._wdCancelled = true  // ★ 标记取消：异步动态生成完成后不再更新已关闭的弹窗
    this.setData({ wordDetailOpen: false })
  },

  /* ====== ★ 单词详解弹窗底部按钮 ====== */

  /** 是否付费用户 */
  _isPaidUser() {
    var membershipService = require('../../services/membershipService')
    return membershipService.isPro() || membershipService.isDevUnlocked()
  },

  /** 按钮一：用这些词生成短文 → 跳转 AI 短文页，携带难词列表自动勾选 */
  onWdGenArticle() {
    if (!this._isPaidUser()) { this.setData({ showWdPaywall: true }); return }
    var words = (this.data.wordDetailData || []).map(function (d) { return d.word })
    if (words.length === 0) return
    getApp().globalData.pendingAiWordList = words
    this.setData({ wordDetailOpen: false })
    wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
  },

  /** 按钮二：再生成一批详解 → 重新抽取难词生成 */
  onWdRegenerate() {
    if (!this._isPaidUser()) { this.setData({ showWdPaywall: true }); return }
    if (!this.data.canRegenerate) {
      wx.showToast({ title: '已无更多难词', icon: 'none' })
      return
    }
    var excludeWords = (this.data.wordDetailData || []).map(function (d) { return d.word })
    debugPanel.regenerateWordDetail(this, excludeWords)
  },

  /* ====== 付费引导弹窗 ====== */
  onCloseWdPaywall() { this.setData({ showWdPaywall: false }) },

  async onWdPaywallOpen() {
    this.setData({ showWdPaywall: false })
    var membershipService = require('../../services/membershipService')
    var res = await membershipService.payOrder('monthly')
    if (res.ok) wx.showToast({ title: '开通成功！', icon: 'success' })
    else wx.showToast({ title: res.error || '开通失败', icon: 'none' })
  },

  onWdPaywallTry() {
    // ★ 免费体验仅限一次，标记存本地（换设备会丢失，个人主体可接受；如需持久化改云数据库）
    var used = wx.getStorageSync('free_trial_used')
    if (used) {
      wx.showToast({ title: '免费体验已用过，请开通会员', icon: 'none' })
      return
    }
    this.setData({ showWdPaywall: false })
    var membershipService = require('../../services/membershipService')
    membershipService.triggerDevUnlock()
    wx.setStorageSync('free_trial_used', true)
    wx.showToast({ title: '已开启体验', icon: 'success' })
  },

  /** ★ 语境练习入口（已完成词库） */
  onGoPractice(e) {
    var membershipService = require('../../services/membershipService')
    if (!membershipService.isPro() && !membershipService.isDevUnlocked()) {
      wx.showModal({
        title: '💎 会员专属功能',
        content: '语境练习场是会员专属功能。开通月卡（18元/月），解锁全部语境练习模式。',
        confirmText: '去开通',
        cancelText: '暂不需要',
        success: function (res) { if (res.confirm) wx.switchTab({ url: '/pages/ai-reader/ai-reader' }) }
      })
      return
    }
    var bankId = e.currentTarget.dataset.bankid
    var bankName = e.currentTarget.dataset.bankname || '词库'
    wx.navigateTo({ url: '/pages/practice/practice?bankId=' + bankId + '&bankName=' + encodeURIComponent(bankName) })
  },

  onShareAppMessage() {
    return {
      title: `七遍词 · 我已累计学习 ${this.data.totalWords} 个单词`,
      path: '/pages/index/index'
    }
  }
})
