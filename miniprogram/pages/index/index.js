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
const coachProfile = require('../../services/coachProfile')
const BANK_STYLE = require('../../utils/bankStyles')
const { calcUpcomingReviews, countDueReviews, checkPartLearned, getLastStudyTime, formatReviewTime } = require('../../utils/reviewCalc')
const { getTabBarPad } = require('../../utils/tabBarPad')
const shareImageManager = require('../../utils/shareImageManager')

Page({
  data: {
    hasPlan: false,
    // 当前词库
    bankName: '', mastered: 0, total: 0, percent: 0,
    currentPart: 1, partCount: 10,
    partLearned: false, nextPartAvailable: false,
    // ★ 冷却倒计时文案（真实剩余时间，替代原先写死的"约 20 小时"）
    unlockCountdownText: '',
    // ★ 学习轨道（顺序 / 乱序）状态：乱序轨顺序每天刷新，用来破解"只记住位置"
    trackMode: 'seq',           // 当前生效的轨道
    trackHasShuffle: false,     // 是否已创建乱序轨
    trackSeqPercent: 0,         // 顺序轨掌握度
    trackRndPercent: 0,         // 乱序轨掌握度
    trackDay: '',               // 今日日期（乱序轨顺序刷新日）
    // ★ 词库完成后的提示文案（七遍学完仍可继续）
    bankCompleteHint: '',
    reviewTasks: [],
    totalMarkedCount: 0,
    currentMarkedCount: 0,    // ★ 当前词库标记词数（标记词入口用）
    partArray: [],
    // 多词库横滑
    allPlans: [],
    showBankSwitch: false,
    switchBankList: [],
    _currentBankId: '',
    // 弹窗
    showGuide: false,
    showManual: false,
    showTutorial: false,
    expandedStep: 0,
    // ★ 使用教程内容数据（写死在 data 中，便于后期修改文案）
    tutorialSteps: [
      {
        icon: '📚',
        title: '① 选择词库',
        desc: '打开「词库广场」标签页，选择一个适合你水平的词库。选择后会先进入筛选环节，把认识的单词标记出来，只保留不认识的单词用于后续学习。',
        tips: [
          '必须筛选完全部单词后，才能正式添加词库开始学习',
          '筛选时可以点击「词表」批量标记认识的单词，加快筛选速度',
          '筛选完成后可选择自定义学习份数（5/10/15/20/25/30份或自定义），份数越多每份单词越少，每天学习压力越小',
          '份数一旦确认就会锁定，如需更改要先「清空当前词库进度」后重新开始',
          '推荐新手从「四级核心词」或「高考核心词」开始'
        ]
      },
      {
        icon: '✏️',
        title: '② 开始学习',
        desc: '筛选完成后回到首页，点击「开始学习」进入背诵页面。页面会逐个展示新单词的英文、发音和中文释义，跟着节奏背诵即可。',
        tips: [
          '点击单词可播放发音',
          '每背完一个新词，系统自动安排七遍复习时间',
          '学完一份后需等待 20 小时解锁下一份'
        ]
      },
      {
        icon: '🔄',
        title: '③ 复习巩固',
        desc: '基于艾宾浩斯遗忘曲线，系统会在最佳记忆点提醒你复习。复习时看英文想中文，然后标记「认识」或「不认识」。首页「待复习」区域显示到期任务，也可以提前复习不用等倒计时结束。',
        tips: [
          '第2遍：背完后立刻复习',
          '第3遍：30分钟后 · 第4遍：12小时后',
          '第5遍：36小时后 · 第6遍：约3.5天后',
          '第7遍：7天后，完成后标记为已掌握 ✓'
        ]
      },
      {
        icon: '📈',
        title: '④ 成长足迹',
        desc: '在「成长足迹」标签页可以查看你的学习数据：累计学习单词数、连续打卡天数、每月学习日历等。',
        tips: [
          '连续打卡可以激励自己坚持学习',
          '可以生成打卡海报分享给好友'
        ]
      },
      {
        icon: '💡',
        title: '⑤ 实用小技巧',
        desc: '一些让学习更高效的功能：',
        tips: [
          '预载发音：首页底部点击「预载发音」，提前下载音频，飞行模式也能用',
          '词表：首页点击「词表」查看所有单词，支持搜索和筛选',
          '标记功能：复习时可标记没印象的词，方便重点突破'
        ]
      },
      {
        icon: '📤',
        title: '⑥ 数据导入导出',
        desc: '换手机、换设备时不用怕丢进度。在「词库广场」底部有导出和导入按钮，可以备份和恢复你的全部学习记录。',
        tips: [
          '导出全部进度：点击「导出」→「全部学习进度」，会生成一个文件，发送到微信文件传输助手或保存到聊天',
          '导入进度：在新设备上打开「词库广场」→「导入」→「导入学习进度」，选择之前导出的文件即可恢复',
          '导出TXT打印版：可以导出不认识单词的TXT版本，方便打印出来复习，这个功能还在测试中，有意见可以提',
          '导入自定义词库：「导入」→「导入自定义词库」，支持 JSON 格式文件，需包含 words 数组，每个单词至少有 word 字段（英文），phonetic（音标）和 meaning（释义）可选。也支持纯数组格式如 [{\"word\":\"apple\",\"meaning\":\"n.苹果\"}]',
          '自定义词库文件编码必须是 UTF-8，否则中文会乱码。word 为空的条目会自动跳过'
        ]
      },
      {
        icon: '🔧',
        title: '⑦ 学习管理工具',
        desc: '「设置 → 高级/维护」里有一组学习管理工具，用好了能解决很多问题：',
        tips: [
          '预载发音：提前下载当前词库所有单词的发音，下载后飞行模式也能正常发音',
          '重置当前及之后份：把当前份和后面未学的份的进度清零并重新打乱，已学完的份不受影响',
          '重分剩余份：把未学单词重新随机打乱分配到剩余份数中，已学的不变，适合觉得当前分配不均匀时用',
          '重置今日新词：把今天新学的单词退回待学习状态，其他天的不受影响，适合今天状态不好想重来',
          '清空当前词库进度：彻底删除当前词库的所有学习记录，慎用！清空后需要重新筛选和选择份数'
        ]
      },
      {
        icon: '🧠',
        title: '⑧ 三个背词原则',
        desc: '科学背词，事半功倍。理解这三个原则，学习效率翻倍。',
        tips: [
          '原则一·集中深学：与其每天挤 5 分钟，不如一次坐下来 30 分钟。深度投入比浅层重复有效得多',
          '原则二·主动回忆：遮住释义试着回忆意思，"想不起来"本身就是记忆过程，比反复看强 3 倍',
          '原则三·语境记忆：把词放进句子里理解，试着用学到的词造几个句子，记得最牢'
        ]
      },
      {
        icon: '❓',
        title: '⑨ 常见问题',
        desc: '',
        tips: [
          'Q：如何重置进度？首页底部有「重置当前及之后份」和「清空当前词库进度」',
          'Q：如何反馈问题？点击右上角「···」→「反馈」，作者可以直接回复',
          'Q：换设备怎么办？在词库广场导出进度，新设备导入即可',
          'Q：为什么等 20 小时？这是记忆规律，间隔重复比集中背诵效果更好'
        ]
      }
    ],
    // ★ 份数动态调整弹窗（复用 part-picker 组件）
    showAdjustParts: false,
    adjustUnlearnedCount: 0,
    // ★ 底部 TabBar 动态留白（px）
    // 默认 80px，onShow 时 getTabBarPad() 覆盖为实际值
    tabBarPad: 80,
    // ★ 词库完成庆祝弹窗
    showComplete: false,
    completeData: null,
    // ★ 词库是否已完成（控制首页入口切换）
    bankCompleted: false,
    debugPanelOpen: false,
    // ★ 复习提醒
    reviewReminder: null,
    // ★ 开发者调试面板
    showDebug: false,
    // ★ 精简首页新增字段
    totalDueCount: 0,
    currentBankIcon: '📖',
    partWordCount: 0,
    // ★ 双按钮并排新增字段
    hasDueReview: false,
    duePartsCount: 0,
    nextReviewTask: null,
    // ★ concept v4 ② 今日路线
    streakDays: 0,          // 连续打卡天数（脚注）
    sparkBars: [],          // 近七天火花
    showTrend: false,       // 趋势图是否展开（点火花）
    reviewExpanded: false,  // 复习站摘要是否展开
    unlockHint: '到点自动解锁，不用等在这',
    routeDesc: '5 分钟学新词 + 2 分钟微复习，这站走完今天就通了。'
  },

  onLoad() {
    this.loadData()
        // ★ 首次进入小程序自动弹出使用教程
    if (!wx.getStorageSync('tutorialShown')) {
      this.setData({ showTutorial: true })
    }
  },
  onShow() {
    this.syncTabBar()
    // ★ 非关键操作延迟执行，让 Tab 切换先完成；防重复：清除上一次未执行的定时器
    if (this._onShowTimer) { clearTimeout(this._onShowTimer); this._onShowTimer = null }
    var self = this
    this._onShowTimer = setTimeout(function () {
      self._onShowTimer = null
      self.loadData()
      self.startReminder()
      self.setData({ tabBarPad: getTabBarPad() })
      self._checkReviewReminder()
      self._refreshRoute()   // ★ concept v4 ②：路线脚注（连续打卡 + 近七天火花）
    }, 0)
  },

  /** ★ 检测今天的复习提醒 */
  _checkReviewReminder() {
    try {
      var reviewReminder = require('../../utils/reviewReminder')
      var reminders = reviewReminder.getTodayReminders()
      if (reminders.length > 0) {
        this.setData({ reviewReminder: reminders[0] })
      } else {
        this.setData({ reviewReminder: null })
      }
    } catch (e) {}
  },

  /** ★ 开始复习 */
  onGoReview() {
    var r = this.data.reviewReminder
    if (!r) return
    getApp().globalData.reviewData = r
    wx.navigateTo({ url: '/pages/review-reminder/review-reminder?sessionId=' + r.sessionId })
  },

  /** 同步自定义 TabBar 选中态 */
  syncTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
  },

  /* =============================================
     ★ 学习轨道（顺序 / 乱序）
     ============================================= */

  /**
   * 切换学习轨道
   * - 顺序轨：词库原顺序，现有行为
   * - 乱序轨：份划分与顺序轨一致，但每份内部顺序按「当天日期」重新打乱，
   *           跨天自动换新顺序 → 破解"只记住单词出现在哪个位置"
   * 两条轨道进度完全独立，可互相对照（顺序轨 40% / 乱序轨 8% 说明之前偏记忆位置）
   */
  onSwitchTrack(e) {
    const mode = e.currentTarget.dataset.mode === 'rnd' ? 'rnd' : 'seq'
    const bankId = this.data._currentBankId
    if (!bankId) return
    if (mode === this.data.trackMode && !(mode === 'rnd' && !this.data.trackHasShuffle)) return

    const self = this
    const doSwitch = function () {
      const r = dataManager.switchTrack(bankId, mode)
      if (!r.success) {
        wx.showModal({ title: mode === 'rnd' ? '开启失败' : '切换失败', content: (r && r.error) || '未知错误', showCancel: false })
        return
      }
      wx.showToast({ title: mode === 'rnd' ? '已切换到乱序轨' : '已切换到顺序轨', icon: 'none' })
      self.loadData()
    }

    // 首次开启乱序轨：说明清楚再建，避免用户误以为要重新下载/重建词库
    if (mode === 'rnd' && !this.data.trackHasShuffle) {
      wx.showModal({
        title: '开启乱序学习',
        content: '为「' + (this.data.bankName || '本词库') + '」增加一条乱序轨道：\n\n' +
          '· 份划分、份数和顺序轨完全一致\n' +
          '· 每份内部顺序每天重新打乱（今天这样、明天那样）\n' +
          '· 进度独立记录，和顺序轨互不影响，可互相对照\n' +
          '· 20 小时复习节奏等规则保持一致',
        confirmText: '开启',
        cancelText: '再想想',
        success: function (res) { if (res.confirm) doSwitch() }
      })
      return
    }
    doSwitch()
  },

  /** ★ 长按「乱序」：删除乱序轨的所有数据（顺序轨不受影响） */
  onLongPressTrack() {
    const bankId = this.data._currentBankId
    if (!bankId || !this.data.trackHasShuffle) return
    const self = this
    wx.showModal({
      title: '删除乱序轨',
      content: '将清空「' + (this.data.bankName || '本词库') + '」乱序轨的学习进度，顺序轨进度不受影响。',
      confirmText: '删除',
      confirmColor: '#E64340',
      success: function (res) {
        if (!res.confirm) return
        dataManager.removeShuffleTrack(bankId)
        wx.showToast({ title: '已删除乱序轨', icon: 'none' })
        self.loadData()
      }
    })
  },

  /* =============================================
     份数动态调整
     ============================================= */

  /** 弹出份数调整弹窗（复用 part-picker 组件） */
  onShowAdjustParts() {
    var bankId = this.data._currentBankId
    if (!bankId) return
    var count = dataManager.countUnlearnedWords(bankId)
    if (count === 0) {
      wx.showToast({ title: '没有未学的单词', icon: 'none' })
      return
    }
    this.setData({
      showAdjustParts: true,
      adjustUnlearnedCount: count
    })
  },

  /** part-picker 关闭事件 */
  onAdjustClose() {
    this.setData({ showAdjustParts: false })
  },

  /** part-picker 确认事件 — e.detail = { count, freqMode } */
  onPartConfirm(e) {
    var newParts = e.detail.count
    var freqMode = e.detail.freqMode
    var noShuffle = !!(e.detail && e.detail.noShuffle)   // ★ 不打乱单词顺序
    var plan = dataManager.getStudyPlan(this.data._currentBankId)
    var currentPart = plan ? plan.currentPart : 1

    if (newParts < currentPart) {
      wx.showToast({ title: '新份数不能少于 ' + currentPart, icon: 'none' })
      return
    }

    var remainingParts = newParts - currentPart + 1
    var self = this
    wx.showModal({
      title: '确认调整份数',
      content: '调整后，未学的 ' + this.data.adjustUnlearnedCount + ' 个单词将重新分为 ' + remainingParts + ' 份。已完成的进度不受影响。',
      confirmText: '确认调整',
      cancelText: '再想想',
      success: function (res) {
        if (res.confirm) {
          var result = dataManager.adjustPartCount(self.data._currentBankId, newParts, freqMode, noShuffle)
          if (result.success) {
            self.setData({ showAdjustParts: false })
            wx.showToast({ title: '已调整为 ' + newParts + ' 份', icon: 'success' })
            self.loadData()
          } else {
            wx.showModal({ title: '调整失败', content: result.error, showCancel: false })
          }
        }
      }
    })
  },

  noop() {},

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
        && Date.now() - lastTime >= 20 * 3600 * 1000

      // ★ 修复：区分「未学完最后一份」与「最后一份已学完」。
      //   旧逻辑 bankCompleted 只看 currentPart > partCount，导致最后一份学完后 currentPart 仍等于 partCount，
      //   既进不了「已完成可继续」（要求 currentPart < partCount），也进不了「词库完成」→ 永久卡在「冷却中」。
      const isLastPart = !!(plan && plan.plan.currentPart >= (stats.partCount || 10))
      const bankCompleted = !!(plan && (plan.plan.currentPart > (stats.partCount || 10) || (partLearned && isLastPart)))

      // ★ 词库完成后的提示：全部七遍学完 → 可随时自主复习；否则提示还剩多少词未满七遍
      const totalWords = stats.totalWords || 0
      const masteredWords = stats.masteredWords || 0
      const allRoundsDone = totalWords > 0 && masteredWords >= totalWords
      const bankCompleteHint = bankCompleted
        ? (allRoundsDone
            ? '七遍已学完 · 可随时自主复习'
            : '继续复习，还有 ' + Math.max(0, totalWords - masteredWords) + ' 词未满七遍')
        : ''

      // ★ 冷却倒计时：基于可信完成锚点算出真实剩余时间，替换掉写死的"约 20 小时"
      const cooldownRemainMs = (partLearned && !nextPartAvailable && !bankCompleted)
        ? 20 * 3600 * 1000 - (Date.now() - lastTime)
        : 0
      const unlockCountdownText = cooldownRemainMs > 0
        ? formatReviewTime(Date.now() + cooldownRemainMs) + '解锁下一份'
        : ''

      // ★ 诊断日志：输出当前份的完成状态计算详情
      console.log('[index.loadData] bankId=', currentBankId,
        'part=', plan ? plan.plan.currentPart : 'N/A',
        '/', plan ? plan.plan.partCount : 'N/A',
        'partLearned=', partLearned,
        'nextPartAvailable=', nextPartAvailable,
        'bankCompleted=', bankCompleted,
        'cooldownRemainMs=', cooldownRemainMs,
        'mastered=', stats.masteredWords, '/', stats.totalWords,
        '(pending:', stats.pendingWords, 'learning:', stats.learningWords, ')')

      const reviewTasks = calcUpcomingReviews(currentBankId)

      // ★ 精简首页：计算总待复习数、当前词库图标、当前份单词数
      const totalDueCount = planCards.reduce((s, p) => s + (p.dueCount || 0), 0)
      const currentCard = planCards.find(p => p.bankId === currentBankId) || {}
      const currentBankIcon = currentCard.icon || '📖'
      const cp = plan ? plan.plan.currentPart : 1
      const partWords = dataManager.getUnknownWords(currentBankId) || []
      const partWordCount = partWords.filter(w => w.part === cp).length

      // ★ 双按钮并排：计算待复习摘要
      const hasDueReview = reviewTasks.some(t => t.passed)
      const duePartsCount = new Set(reviewTasks.map(t => t.part)).size
      let nextReviewTask = null
      if (reviewTasks.length > 0) {
        const t = reviewTasks[0]
        nextReviewTask = {
          part: t.part,
          stage: t.stage,
          partLabel: '第' + t.part + '份',
          stageLabel: t.label,
          count: t.count,
          timeStr: t.timeStr,
          reviewType: t.reviewType,
          nextReviewAt: t.nextReviewAt,
          bankId: t.bankId
        }
      }

      // ★ 计算所有词库的标记词总数
      var totalMarkedCount = 0
      allPlans.forEach(function (p) {
        var prog = dataManager.getProgress(p.bankId)
        for (var wordId in prog) {
          if (prog[wordId] && prog[wordId].marked) totalMarkedCount++
        }
      })
      // ★ 当前词库的标记词数（标记词组成词本 / 复习标记词入口用）
      var currentMarkedCount = 0
      var curProg = dataManager.getProgress(currentBankId)
      if (curProg) {
        for (var mw in curProg) {
          if (curProg[mw] && curProg[mw].marked) currentMarkedCount++
        }
      }

      // ★ 学习轨道状态（首页「顺序 / 乱序」切换器）
      //   百分比用「已学进度(含已学未掌握)」而不是「七遍掌握度」——
      //   两条轨道对比时，"学到哪了"的差异才看得出来（掌握度早期都是 0%）
      const track = dataManager.getTrackOverview(currentBankId)
      const trackMode = track ? track.mode : 'seq'
      const trackHasShuffle = !!(track && track.hasShuffle)
      const progressPct = (s) => (s && s.totalWords)
        ? Math.round(((s.totalWords - (s.pendingWords || 0)) / s.totalWords) * 100)
        : 0
      const trackSeqPercent = progressPct(track && track.seq)
      const trackRndPercent = progressPct(track && track.rnd)
      const trackDay = track ? track.day : ''
      console.log('[index.loadData] 轨道:', trackMode, '| 已创建乱序轨:', trackHasShuffle,
        '| 顺序掌握度:', trackSeqPercent + '%', '| 乱序掌握度:', trackRndPercent + '%')

      this.setData({
        hasPlan: true,
        _currentBankId: currentBankId,
        allPlans: planCards,
        trackMode,
        trackHasShuffle,
        trackSeqPercent,
        trackRndPercent,
        trackDay,
        bankName: stats.bankName || (plan ? plan.plan.bankName : ''),
        mastered: stats.masteredWords || 0,
        total: stats.totalWords || 0,
        percent: stats.totalPercent || 0,
        currentPart: plan ? plan.plan.currentPart : 1,
        partCount: stats.partCount || 10,
        partLearned, nextPartAvailable,
        reviewTasks,
        partArray: Array.from({ length: stats.partCount || 10 }, (_, i) => i),
        bankCompleted,
        unlockCountdownText,
        bankCompleteHint,
        totalDueCount,
        totalMarkedCount,
        currentMarkedCount,
        currentBankIcon,
        partWordCount,
        hasDueReview,
        duePartsCount,
        nextReviewTask
      })
      // ★ 调试日志：词库完成状态
      console.log('[index] 词库状态:', this.data.bankCompleted ? '✅ 已完成' : '未完成',
        '| currentPart:', this.data.currentPart, '/', this.data.partCount,
        '| partLearned:', this.data.partLearned)
    } else {
      this.setData({ hasPlan: false, reviewTasks: [], allPlans: [] })
    }
    // ★ 检测词库学完 → 庆祝弹窗
    if (this.data._currentBankId) this._checkBankComplete(this.data._currentBankId)
  },

  /* ===== ★ 词库完成庆祝弹窗 ===== */
  _checkBankComplete(bankId) {
    var plan = dataManager.getStudyPlan(bankId)
    if (!plan || plan.currentPart <= plan.partCount) return
    // ★ 学习轨道：庆祝弹窗按「实际轨道」记，两条轨道各自庆祝一次
    var key = 'qb_celebrated_' + (dataManager.getCurrentTrackId() || bankId)
    try { if (wx.getStorageSync(key)) return } catch (e) {}
    try { wx.setStorageSync(key, Date.now()) } catch (e) {}
    var stats = dataManager.getStats(bankId)
    this.setData({
      showComplete: true,
      completeData: {
        bankName: (stats && stats.bankName) || plan.bankName || '词库',
        totalWords: (stats && stats.totalWords) || 0,
        mastered: (stats && stats.masteredWords) || 0,
        percent: (stats && stats.totalPercent) || 0
      }
    })
  },

  onUnlockPractice() {
    if (!getApp().vipCheck('context', this.data._currentBankId).ok) {
      wx.showModal({
        title: '语境练习场 · 会员专属',
        content: '开通月卡或解锁该词库，即可使用 5 步学习流。',
        confirmText: '去开通',
        cancelText: '暂不需要',
        success: (res) => {
          if (res.confirm) wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
        }
      })
      return
    }
    var d = this.data.completeData || {}
    this.setData({ showComplete: false })
    wx.navigateTo({
      url: '/pages/practice/practice?bankId=' + this.data._currentBankId + '&bankName=' + encodeURIComponent(d.bankName || '词库')
    })
  },

  onCloseComplete() { this.setData({ showComplete: false }) },

  /** ★ 首页"语境练习"入口（词库完成后显示） */
  onGoPractice() {
    if (!getApp().vipCheck('context', this.data._currentBankId).ok) {
      wx.showModal({
        title: '语境练习场 · 会员专属',
        content: '开通月卡或解锁该词库，即可使用 5 步学习流。',
        confirmText: '去开通',
        cancelText: '暂不需要',
        success: function (res) { if (res.confirm) wx.switchTab({ url: '/pages/ai-reader/ai-reader' }) }
      })
      return
    }
    wx.navigateTo({
      url: '/pages/practice/practice?bankId=' + this.data._currentBankId + '&bankName=' + encodeURIComponent(this.data.bankName || '词库')
    })
  },

  noop() {},

  /** 一键完成词库 */
  onDebugCompleteBank() {
    var allPlans = dataManager.getAllStudyPlans()
    if (allPlans.length === 0) { wx.showToast({ title: '没有词库', icon: 'none' }); return }
    var self = this
    wx.showActionSheet({
      itemList: allPlans.map(function (p) { return p.plan.bankName || p.bankId }),
      success: function (res) {
        var plan = allPlans[res.tapIndex]
        var count = self._debugCompleteBank(plan.bankId)
        wx.showToast({ title: (plan.plan.bankName || plan.bankId) + ' 已标记完成(' + count + '词)', icon: 'none', duration: 2500 })
        self.setData({ debugPanelOpen: false })
        self.loadData()
      }
    })
  },

  _debugCompleteBank(bankId) {
    var words = dataManager.getUnknownWords(bankId) || []
    var progress = dataManager.getProgress(bankId) || {}
    var now = Date.now()
    var thirtyDaysAgo = now - 30 * 24 * 3600 * 1000
    var yesterday = now - 24 * 3600 * 1000
    var tomorrow = now + 24 * 3600 * 1000
    var count = 0
    for (var i = 0; i < words.length; i++) {
      var w = words[i]
      progress[w.id] = {
        stage: 7,
        part: 1,
        marked: false,
        firstStudyAt: thirtyDaysAgo,
        lastReviewedAt: yesterday,
        nextReviewAt: tomorrow,
        reviewCount: 3 + Math.floor(Math.random() * 5),
        _debug: true
      }
      count++
    }
    dataManager.saveProgress(progress, bankId)
    var plan = dataManager.getStudyPlan(bankId)
    if (plan) { plan.currentPart = plan.partCount + 1; dataManager.saveStudyPlan(plan) }
    console.log('[debug] 一键完成词库:', bankId, '| 标记', count, '词')
    return count
  },

  /** 清空词库进度（只删 _debug 标记的） */
  onDebugClearBank() {
    var allPlans = dataManager.getAllStudyPlans()
    if (allPlans.length === 0) { wx.showToast({ title: '没有词库', icon: 'none' }); return }
    var self = this
    wx.showActionSheet({
      itemList: allPlans.map(function (p) { return p.plan.bankName || p.bankId }),
      success: function (res) {
        var plan = allPlans[res.tapIndex]
        var count = self._debugClearBank(plan.bankId)
        wx.showToast({ title: (plan.plan.bankName || plan.bankId) + ' 进度已清空(' + count + '条)', icon: 'none', duration: 2500 })
        self.setData({ debugPanelOpen: false })
        self.loadData()
      }
    })
  },

  _debugClearBank(bankId) {
    var progress = dataManager.getProgress(bankId) || {}
    var count = 0
    for (var wid in progress) {
      if (progress[wid] && progress[wid]._debug) { delete progress[wid]; count++ }
    }
    dataManager.saveProgress(progress, bankId)
    var plan = dataManager.getStudyPlan(bankId)
    if (plan) { plan.currentPart = 1; dataManager.saveStudyPlan(plan) }
    console.log('[debug] 清空词库进度:', bankId, '| 删除', count, '条_debug记录')
    return count
  },

  /** 查看词库状态（控制台输出） */
  onDebugPrintStatus() {
    var allPlans = dataManager.getAllStudyPlans()
    console.log('========== 词库状态 ==========')
    allPlans.forEach(function (p) {
      var stats = dataManager.getStats(p.bankId)
      var completed = p.plan.currentPart > p.plan.partCount
      console.log(p.bankId + ':', (stats.bankName || p.plan.bankName),
        '| 总词:', stats.totalWords,
        '| 已学:', stats.masteredWords,
        '| 完成:', completed ? '✅' : '❌')
    })
    console.log('==============================')
    wx.showToast({ title: '已打印到控制台', icon: 'none' })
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
    wx.navigateTo({ url: '/pages/banks/banks' })
  },

  /** ★ 右上角设置入口 */
  onGoSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' })
  },

  /** ★ 顶部词库切换器：弹自定义弹窗选词库 */
  onSwitchBankMenu() {
    const plans = dataManager.getAllStudyPlans()
    if (plans.length === 0) { this.onGoBanks(); return }
    this.setData({ showBankSwitch: true, switchBankList: plans })
  },

  onCloseBankSwitch() {
    this.setData({ showBankSwitch: false })
  },

  onSelectBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    const bankName = e.currentTarget.dataset.bankname
    this.setData({ showBankSwitch: false })
    if (bankId === this.data._currentBankId) return
    dataManager.setCurrentBankId(bankId, bankName)
    this.loadData()
  },

  /** ★ 待复习按钮：跳转到卡片式复习列表页（无复习任务也放行——词库已学完的用户仍可用标记词功能） */
  onReviewMenu() {
    wx.navigateTo({ url: '/pages/review-list/review-list' })
  },

  /** ★ 学习伙伴入口：未采集画像先去 onboarding，否则进聊天页 */
  onOpenCoach() {
    if (!coachProfile.isOnboarded()) {
      wx.navigateTo({ url: '/pages/coach-onboarding/coach-onboarding' })
    } else {
      wx.navigateTo({ url: '/pages/coach/coach' })
    }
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

  /** ★ 统计某份中已学单词数（progress 中 stage>=2 才算真正学过） */
  _countLearnedInPart(bankId, part) {
    var dm = require('../../services/dataManager')
    var words = dm.getUnknownWords(bankId) || []
    var progress = dm.getProgress(bankId)
    var n = 0
    for (var i = 0; i < words.length; i++) {
      // ★ 修复：只算 stage>=2（真正学过的词）。之前 progress[w.id] 存在即算，
      //   会把"标记没印象"(stage:0) 的词误计入已学 → 用户反馈"背20个变35个"
      if (words[i].part === parseInt(part) && progress[words[i].id] && progress[words[i].id].stage >= 2) n++
    }
    return n
  },

  /** ★ 判断某份是否有标记词 */
  _hasMarkedInPart(bankId, part) {
    var dm = require('../../services/dataManager')
    var words = dm.getUnknownWords(bankId) || []
    var progress = dm.getProgress(bankId)
    for (var i = 0; i < words.length; i++) {
      if (words[i].part === parseInt(part) && progress[words[i].id] && progress[words[i].id].marked) return true
    }
    return false
  },

  /** ★ 速刷当前份：已学空检查 → 选模式 → 选数量 → 直接跳速刷页 */
  onQuickBrush(e) {
    const part = e.currentTarget.dataset.part
    const bankId = e.currentTarget.dataset.bankid || this.data._currentBankId
    // ★ 当前份已学单词为空时直接提示，不跳转任何页面
    if (this._countLearnedInPart(bankId, part) === 0) {
      wx.showToast({ title: '暂无已学单词，请先学习', icon: 'none' })
      return
    }
    var self = this
    wx.showActionSheet({
      itemList: ['速刷整份词', '速刷难词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked' && !self._hasMarkedInPart(bankId, part)) {
          wx.showToast({ title: '当前份数暂无难词本单词', icon: 'none' })
          return
        }
        self._showCountPicker(function (limit) {
          var url = '/pages/quickbrush/quickbrush?bankId=' + bankId + '&part=' + part
          if (mode === 'marked') url += '&markedMode=1'
          if (limit > 0) url += '&limit=' + limit
          wx.navigateTo({ url: url })
        })
      }
    })
  },

  /** ★ 自测当前份：已学空检查 → 选模式 → 选数量 → 直接跳自测页 */
  onSelfTest(e) {
    const part = e.currentTarget.dataset.part
    const bankId = e.currentTarget.dataset.bankid || this.data._currentBankId
    // ★ 当前份已学单词为空时直接提示，不跳转任何页面
    if (this._countLearnedInPart(bankId, part) === 0) {
      wx.showToast({ title: '暂无已学单词，请先学习', icon: 'none' })
      return
    }
    var self = this
    wx.showActionSheet({
      itemList: ['自测整份词', '自测难词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked' && !self._hasMarkedInPart(bankId, part)) {
          wx.showToast({ title: '当前份数暂无难词本单词', icon: 'none' })
          return
        }
        self._showCountPicker(function (limit) {
          var url = '/pages/quicktest/quicktest?part=' + part + '&bankId=' + bankId
          if (mode === 'marked') url += '&markedMode=1'
          if (limit > 0) url += '&limit=' + limit
          wx.navigateTo({ url: url })
        })
      }
    })
  },

  /** ★ 数量选择弹窗 */
  _showCountPicker(cb) {
    wx.showActionSheet({
      itemList: ['15 个', '30 个', '50 个', '全部'],
      success: function (res) {
        var limit = [15, 30, 50, 0][res.tapIndex]
        cb(limit)
      },
      fail: function () {}
    })
  },

  /** 进入下一份 */
  onNextPart() {
    const bankId = this.data._currentBankId
    const plan = dataManager.getStudyPlan(bankId)
    if (!plan) return
    const next = plan.currentPart + 1
    if (next > plan.partCount) {
      // ★ 通关检测：检查是否有新版本词库
      this._checkNewVersion(bankId, plan)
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

  /** ★ 通关后检测新版本，提示用户学习新词 */
  _checkNewVersion(bankId, plan) {
    var currentVer = wordBanks.getBankVersion(bankId)
    var userVer = plan.bankVersion || 1
    var newWords = wordBanks.getNewWordsCount(bankId)

    if (userVer < currentVer && newWords > 0) {
      // 有新版本 → 弹出学习新词提示
      wx.showModal({
        title: '🎉 恭喜学完！',
        content: '这个词库新增了 ' + newWords + ' 个单词，要一起学吗？',
        confirmText: '学习新词',
        cancelText: '暂时跳过',
        success: function (res) {
          if (res.confirm) {
            // 跳转到 exam 页重新筛选（会自动加载最新版本词库）
            var pkg = wordBanks.getBankPkg(bankId) || 'subpkg_bank1'
            wx.navigateTo({ url: '/' + pkg + '/pages/exam/exam?bankId=' + bankId + '&upgrade=1' })
          }
        }
      })
    } else {
      // 无新版本
      wx.showToast({ title: '已完成所有份！', icon: 'none' })
    }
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
     弹窗
     ============================================= */
  onCloseGuide() {
    wx.setStorageSync('guideShown', true)
    this.setData({ showGuide: false })
  },
  onShowManual() { this.setData({ showManual: true }) },
  onHideManual() { this.setData({ showManual: false }) },



  /** ★ 显示使用教程弹窗 */
  onShowTutorial() { this.setData({ showTutorial: true, expandedStep: 0 }) },
  /** ★ 关闭使用教程弹窗，并标记已读（首次自动弹出后不再自动弹） */
  onHideTutorial() {
    wx.setStorageSync('tutorialShown', true)
    this.setData({ showTutorial: false })
  },

  /** ★ 展开/收起教程步骤 */
  onToggleStep(e) {
    var idx = e.currentTarget.dataset.index
    this.setData({ expandedStep: this.data.expandedStep === idx ? -1 : idx })
  },

  /* =============================================
     复习提醒
     ============================================= */
  _reminderTimer: null,
  _remindedKeys: [],

  startReminder() {
    this._remindedKeys = wx.getStorageSync('qb_reminded_reviews') || []
    this.checkDueTasks()
    this.stopReminder()
    this._reminderTimer = setInterval(() => { this.checkDueTasks(); this._tickCooldown() }, 60 * 1000)
  },

  /** ★ 冷却倒计时：每分钟刷新真实剩余时间；归零则整体刷新，自动解锁下一份 */
  _tickCooldown() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    // 非冷却态无需刷新
    if (!this.data.partLearned || this.data.nextPartAvailable || this.data.bankCompleted) return
    const lastTime = getLastStudyTime(bankId)
    const remain = 20 * 3600 * 1000 - (Date.now() - lastTime)
    if (remain <= 0) {
      // 倒计时结束 → 重新加载，切换到「已完成可继续」
      this.loadData()
    } else {
      this.setData({ unlockCountdownText: formatReviewTime(Date.now() + remain) + '解锁下一份' })
    }
  },

  stopReminder() {
    if (this._reminderTimer) { clearInterval(this._reminderTimer); this._reminderTimer = null }
  },

  refreshReviewStatus() {
    const bankId = this.data._currentBankId
    if (!bankId) return
    const reviewTasks = calcUpcomingReviews(bankId)
    // ★ 同步刷新派生字段：否则首页停在页面上时"暂无到期 → 待复习"不会自动切换
    const hasDueReview = reviewTasks.some(t => t.passed)
    const duePartsCount = new Set(reviewTasks.map(t => t.part)).size
    let nextReviewTask = null
    if (reviewTasks.length > 0) {
      const t = reviewTasks[0]
      nextReviewTask = {
        part: t.part,
        stage: t.stage,
        partLabel: '第' + t.part + '份',
        stageLabel: t.label,
        count: t.count,
        timeStr: t.timeStr,
        reviewType: t.reviewType,
        nextReviewAt: t.nextReviewAt,
        bankId: t.bankId
      }
    }
    this.setData({ reviewTasks, hasDueReview, duePartsCount, nextReviewTask })
    this._refreshRoute()   // ★ concept v4 ②：同步脚注（连续打卡 + 近七天火花）
  },

  /* ==================== ★ concept v4 ② 今日路线 ==================== */

  /** 刷新路线脚注：连续打卡天数 + 近七天火花（零成本，纯读取） */
  _refreshRoute() {
    var streakDays = 0
    try {
      var info = dataManager.getStreakInfo()
      streakDays = (info && info.streakDays) || 0
    } catch (e) {}
    var bars = []
    try {
      var stats = dataManager.getDailyStats(7) || []
      var max = 1
      stats.forEach(function (s) { if (s && s.count > max) max = s.count })
      bars = stats.map(function (s, i) {
        var c = (s && s.count) || 0
        return { i: i, h: c > 0 ? Math.max(12, Math.round((c / max) * 100)) : 6, hot: c > 0 && c >= max }
      })
    } catch (e) {}
    this.setData({ streakDays: streakDays, sparkBars: bars })
  },

  /** 点火花：展开/收起趋势图（原趋势卡改为按需展开，符合 concept"右下火花点开"） */
  onToggleTrend() {
    this.setData({ showTrend: !this.data.showTrend })
  },

  /** 点复习站摘要：展开/收起到期明细 */
  onToggleReviewExpand() {
    this.setData({ reviewExpanded: !this.data.reviewExpanded })
  },

  /** 底栏"今日打卡"→ 成长足迹（打卡与日历在那边） */
  onGoProfile() {
    wx.switchTab({ url: '/pages/profile/profile' })
  },

  /** 从"切换词库"弹层里选择新词库（先关弹层，避免返回时还开着） */
  onGoBanksFromSheet() {
    this.setData({ showBankSwitch: false })
    this.onGoBanks()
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
      // ★ 修复（审计 核心域问题11）：写回前截断最近 200 条，防止 qb_reminded_reviews 无限增长
      if (this._remindedKeys.length > 200) this._remindedKeys = this._remindedKeys.slice(-200)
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
  },

  /* =============================================
     ★ 开发者调试面板
     ============================================= */
  /** 连续点击标题5次（500ms内）打开调试面板 */
  onTitleTap() {
    var app = getApp()
    if (!app || !app.globalData || !app.globalData.DEBUG_MODE) return  // ★ DEBUG_MODE 检查
    var now = Date.now()
    if (now - (this._titleTapLast || 0) > 500) {
      this._titleTapCount = 1
    } else {
      this._titleTapCount = (this._titleTapCount || 0) + 1
    }
    this._titleTapLast = now
    if (this._titleTapCount >= 5) {
      this._titleTapCount = 0
      this.setData({ showDebug: !this.data.showDebug })
      wx.vibrateShort({ type: 'light' })
    }
  },

  onDebugClose() { this.setData({ showDebug: false }) },

  /** ① 模拟完成打卡 */
  onDebugSimulateCheckin() {
    var subscribeMessage = require('../../utils/subscribeMessage')
    var status = subscribeMessage.getReminderStatus()
    var streak = 7          // 模拟连续打卡 7 天
    var monthDays = 18      // 模拟本月打卡 18 天
    var content = '连续打卡 ' + streak + ' 天 · 本月 ' + monthDays + ' 天\n'
    if (status.enabled) {
      content += '✅ 已开启提醒（每晚 ' + status.time + '）'
      wx.showModal({ title: '🎉 今日打卡完成', content: content, showCancel: false, confirmText: '知道了' })
    } else {
      content += '🔔 明天同一时间提醒我复习'
      wx.showModal({
        title: '🎉 今日打卡完成',
        content: content,
        confirmText: '开启提醒',
        cancelText: '稍后',
        success: function (res) {
          if (res.confirm) {
            subscribeMessage.requestReviewReminder({
              skipCooldown: true,
              onSuccess: function () {
                var s = subscribeMessage.getReminderStatus()
                wx.showToast({ title: '已开启（每天 ' + s.time + '）', icon: 'none' })
              },
              onReject: function () { wx.showToast({ title: '已取消', icon: 'none' }) },
              onFail: function () { wx.showToast({ title: '开启失败', icon: 'none' }) }
            })
          }
        }
      })
    }
  },

  /** ② 模拟完成学习流 */
  onDebugSimulateFinish() {
    var subscribeMessage = require('../../utils/subscribeMessage')
    var status = subscribeMessage.getReminderStatus()
    var learned = 35       // 模拟学完 35 个单词
    var part = 3           // 模拟第 3 份
    var partCount = 10
    var nextReview = '20:30'   // 模拟下次复习时间
    var content = '学完 ' + learned + ' 个单词（第 ' + part + '/' + partCount + ' 份）\n下次复习：' + nextReview + '（30分钟后）\n'
    if (status.enabled) {
      content += '✅ 已开启提醒（每晚 ' + status.time + '）'
      wx.showModal({ title: '🎉 学习完成', content: content, showCancel: false, confirmText: '知道了' })
    } else {
      content += '🔔 下次复习时提醒我'
      wx.showModal({
        title: '🎉 学习完成',
        content: content,
        confirmText: '开启提醒',
        cancelText: '稍后',
        success: function (res) {
          if (res.confirm) {
            subscribeMessage.requestReviewReminder({
              skipCooldown: true,
              onSuccess: function () {
                var s = subscribeMessage.getReminderStatus()
                wx.showToast({ title: '已开启（每天 ' + s.time + '）', icon: 'none' })
              },
              onReject: function () { wx.showToast({ title: '已取消', icon: 'none' }) },
              onFail: function () { wx.showToast({ title: '开启失败', icon: 'none' }) }
            })
          }
        }
      })
    }
  },

  /** ③ 模拟长时间未登录（4天）— 召回横幅已下线，保留按钮入口避免调试面板报错 */
  onDebugSimulateInactive() {
    wx.showToast({ title: '召回横幅已下线', icon: 'none' })
  },

  /** ④ 重置订阅状态 */
  onDebugResetSubscribe() {
    wx.removeStorageSync('review_subscribe_status')
    wx.removeStorageSync('last_subscribe_time')
    wx.removeStorageSync('last_subscribe_reject_time')
    wx.showToast({ title: '订阅状态已重置，可到设置页重新测试订阅授权弹窗。', icon: 'none' })
  },

  /** ⑤ 查看提醒状态（控制台打印） */
  onDebugViewStatus() {
    var subscribeMessage = require('../../utils/subscribeMessage')
    var status = subscribeMessage.getReminderStatus()
    var lastSub = wx.getStorageSync('last_subscribe_time') || 0
    var lastReject = wx.getStorageSync('last_subscribe_reject_time') || 0
    var lastStudy = wx.getStorageSync('lastStudyTime') || 0
    var dueCount = 0
    try {
      var bankId = this.data._currentBankId
      if (bankId) dueCount = countDueReviews(bankId)
    } catch (e) {}
    function fmt(ts) {
      if (!ts) return '无'
      var d = new Date(ts)
      return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0')
    }
    console.log('========== 复习提醒状态 ==========')
    console.log('订阅状态：' + (status.enabled ? '已开启' : '未开启'))
    console.log('提醒时间：' + status.time)
    console.log('上次订阅时间：' + fmt(lastSub))
    console.log('上次拒绝时间：' + fmt(lastReject))
    console.log('上次学习时间：' + fmt(lastStudy))
    console.log('待复习单词数：' + dueCount)
    console.log('==================================')
    wx.showToast({ title: '状态已打印到控制台', icon: 'none' })
  },

  /** ⑥ 测试音频播放（诊断外放无声问题） */
  onDebugTestAudio() {
    wx.showActionSheet({
      itemList: ['测试单词发音(hello)', '测试标准MP3文件'],
      success: function (res) {
        if (res.tapIndex === 0) {
          var tts = require('../../services/ttsService')
          console.log('[debug] 测试单词发音: hello')
          wx.showToast({ title: '正在播放 hello...', icon: 'none', duration: 2000 })
          tts.playWord('hello', {
            showError: true,
            onLoading: function (l) { console.log('[debug] 音频加载中:', l) }
          })
        } else if (res.tapIndex === 1) {
          console.log('[debug] 测试标准MP3文件')
          var ctx = wx.createInnerAudioContext()
          ctx.obeyMuteSwitch = false
          ctx.volume = 1
          ctx.onError(function (err) {
            console.error('[debug] 标准MP3播放失败:', err)
            wx.showToast({ title: '播放失败: ' + (err.errMsg || JSON.stringify(err)), icon: 'none', duration: 3000 })
          })
          ctx.src = 'https://www.w3schools.com/html/horse.mp3'
          ctx.play()
          wx.showToast({ title: '正在播放标准MP3...', icon: 'none', duration: 2000 })
        }
      }
    })
  }
})
