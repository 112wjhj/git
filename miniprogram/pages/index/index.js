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
const studyTips = require('../../utils/studyTips')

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
        title: '⑦ 首页工具按钮',
        desc: '首页底部有一排小字按钮，是学习管理工具，用好了能解决很多问题：',
        tips: [
          '预载发音：提前下载当前词库所有单词的发音，下载后飞行模式也能正常发音',
          '重置当前及之后份：把当前份和后面未学的份的进度清零并重新打乱，已学完的份不受影响',
          '重分剩余份：把未学单词重新随机打乱分配到剩余份数中，已学的不变，适合觉得当前分配不均匀时用',
          '修复复习时间线：如果复习时间计算异常（比如跨天学习导致复习时间错乱），点这个可以自动修复',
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
    // ★ 场景3：3天未学习时的暖心召回提示
    comebackTip: '',
    // ★ 份数动态调整弹窗
    showAdjustParts: false,
    adjustSelectedParts: 10,
    adjustCustomParts: '',
    adjustUnlearnedCount: 0,
    adjustPerPart: 0,
    adjustPartOptions: [5, 10, 15, 20, 25, 30],
    adjustFreqMode: 'concentrate',
    // ★ 底部 TabBar 动态留白（px）
    // 默认 80px，onShow 时 getTabBarPad() 覆盖为实际值
    tabBarPad: 80,
    // ★ 复习提醒引导
    reminderStatus: { enabled: false, time: '20:00' },
    showReminderPrompt: false,
    // ★ 复习提醒卡片文案（动态：普通引导 / 召回引导）
    reminderPromptTitle: '开启复习提醒',
    reminderPromptDesc: '每天准时提醒你复习单词',
    // ★ 开发者调试面板
    showDebug: false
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
      self._checkComeback()
      self._checkReminderStatus()
    }, 0)
  },

  /** ★ 检查订阅状态，决定是否显示提醒引导 */
  _checkReminderStatus() {
    try {
      var subscribeMessage = require('../../utils/subscribeMessage')
      var status = subscribeMessage.getReminderStatus()
      var shouldShow = !status.enabled && subscribeMessage.shouldRequest()
      // ★ 长时间未登录（>3天）且未订阅 → 切换为召回文案
      var lastStudy = wx.getStorageSync('lastStudyTime') || 0
      var daysSince = lastStudy ? Math.floor((Date.now() - lastStudy) / (24 * 3600 * 1000)) : 0
      var isInactive = daysSince >= 3
      var title = '开启复习提醒'
      var desc = '每天准时提醒你复习单词'
      if (isInactive) {
        title = '别再忘啦'
        desc = '你已 ' + daysSince + ' 天没学习了，开启复习提醒'
      }
      this.setData({
        reminderStatus: status,
        showReminderPrompt: shouldShow,
        reminderPromptTitle: title,
        reminderPromptDesc: desc
      })
    } catch (e) {}
  },

  /** ★ 一键开启复习提醒 */
  onEnableReminder() {
    var self = this
    var subscribeMessage = require('../../utils/subscribeMessage')
    subscribeMessage.requestReviewReminder({
      skipCooldown: true,
      onSuccess: function () {
        var status = subscribeMessage.getReminderStatus()
        self.setData({ reminderStatus: status, showReminderPrompt: false })
        wx.showToast({ title: '已开启（每天 ' + status.time + '）', icon: 'none' })
      },
      onReject: function () {
        wx.showToast({ title: '已取消，可稍后在设置中开启', icon: 'none' })
        self.setData({ showReminderPrompt: false })
      },
      onFail: function (err) {
        if (err && err.reason === 'ban') {
          wx.showModal({ title: '订阅被禁止', content: '请打开微信→设置→隐私→订阅消息授权，重新开启后重试。', showCancel: false })
        } else {
          wx.showToast({ title: '开启失败，请在设置中开启', icon: 'none' })
        }
        self.setData({ showReminderPrompt: false })
      }
    })
  },

  onCloseReminderPrompt() { this.setData({ showReminderPrompt: false }) },

  /** 同步自定义 TabBar 选中态 */
  syncTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
  },

  /** ★ 场景3：3天未学习，展示暖心召回提示 */
  _checkComeback() {
    try {
      var records = wx.getStorageSync('qb_checkin_records') || {}
      var dates = Object.keys(records).sort().reverse()
      if (dates.length === 0) {
        this.setData({ comebackTip: '' })
        return
      }
      var lastDate = new Date(dates[0] + 'T00:00:00')
      var today = new Date()
      today.setHours(0, 0, 0, 0)
      var daysDiff = Math.floor((today.getTime() - lastDate.getTime()) / (24 * 3600 * 1000))
      if (daysDiff >= 3) {
        this.setData({ comebackTip: studyTips.getComebackTip() })
      } else {
        this.setData({ comebackTip: '' })
      }
    } catch (e) {
      this.setData({ comebackTip: '' })
    }
  },

  onDismissComeback() {
    this.setData({ comebackTip: '' })
  },

  /* =============================================
     份数动态调整
     ============================================= */

  /** 弹出份数调整弹窗 */
  onShowAdjustParts() {
    var bankId = this.data._currentBankId
    if (!bankId) return
    var count = dataManager.countUnlearnedWords(bankId)
    if (count === 0) {
      wx.showToast({ title: '没有未学的单词', icon: 'none' })
      return
    }
    var plan = dataManager.getStudyPlan(bankId)
    var currentPart = plan ? plan.currentPart : 1
    var defaultParts = plan ? plan.partCount : 10
    var remainingParts = defaultParts - currentPart + 1
    if (remainingParts < 1) remainingParts = 1
    this.setData({
      showAdjustParts: true,
      adjustUnlearnedCount: count,
      adjustSelectedParts: defaultParts,
      adjustCustomParts: '',
      adjustFreqMode: 'concentrate',
      adjustPerPart: Math.ceil(count / remainingParts)
    })
  },

  onAdjustSelectParts(e) {
    var parts = parseInt(e.currentTarget.dataset.parts) || 10
    this._updateAdjustPreview(parts)
  },

  onAdjustCustomInput(e) {
    this.setData({ adjustCustomParts: e.detail.value })
  },

  onAdjustApplyCustom() {
    var parts = parseInt(this.data.adjustCustomParts) || 10
    if (parts < 1) parts = 1
    if (parts > 100) parts = 100
    this._updateAdjustPreview(parts)
  },

  _updateAdjustPreview(parts) {
    var plan = dataManager.getStudyPlan(this.data._currentBankId)
    var currentPart = plan ? plan.currentPart : 1
    var remainingParts = parts - currentPart + 1
    if (remainingParts < 1) remainingParts = 1
    this.setData({
      adjustSelectedParts: parts,
      adjustPerPart: Math.ceil(this.data.adjustUnlearnedCount / remainingParts)
    })
  },

  onAdjustConfirm() {
    var newParts = this.data.adjustSelectedParts
    var freqMode = this.data.adjustFreqMode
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
          var result = dataManager.adjustPartCount(self.data._currentBankId, newParts, freqMode)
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

  onAdjustClose() {
    this.setData({ showAdjustParts: false })
  },

  onAdjustSelectFreqMode(e) {
    this.setData({ adjustFreqMode: e.currentTarget.dataset.mode })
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

  /** ★ 统计某份中已学单词数（progress 中有记录） */
  _countLearnedInPart(bankId, part) {
    var dm = require('../../services/dataManager')
    var words = dm.getUnknownWords(bankId) || []
    var progress = dm.getProgress(bankId)
    var n = 0
    for (var i = 0; i < words.length; i++) {
      if (words[i].part === parseInt(part) && progress[words[i].id]) n++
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
      itemList: ['速刷整份词', '速刷标记词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked' && !self._hasMarkedInPart(bankId, part)) {
          wx.showToast({ title: '当前份数暂无标记词', icon: 'none' })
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
      itemList: ['自测整份词', '自测标记词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked' && !self._hasMarkedInPart(bankId, part)) {
          wx.showToast({ title: '当前份数暂无标记词', icon: 'none' })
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
  },

  /* =============================================
     ★ 开发者调试面板
     ============================================= */
  /** 连续点击标题5次（500ms内）打开调试面板 */
  onTitleTap() {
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

  /** ③ 模拟长时间未登录（4天） */
  onDebugSimulateInactive() {
    var fourDaysAgo = Date.now() - 4 * 24 * 3600 * 1000
    wx.setStorageSync('lastStudyTime', fourDaysAgo)
    console.log('[debug] 上次学习时间已修改为 4 天前，请返回首页查看是否有复习提醒卡片。')
    wx.showToast({ title: '已模拟4天未学习，刷新中', icon: 'none' })
    var self = this
    setTimeout(function () {
      self._checkReminderStatus()
      self._checkComeback()
    }, 800)
  },

  /** ④ 重置订阅状态 */
  onDebugResetSubscribe() {
    wx.removeStorageSync('review_subscribe_status')
    wx.removeStorageSync('last_subscribe_time')
    wx.removeStorageSync('last_subscribe_reject_time')
    wx.showToast({ title: '订阅状态已重置，可以重新测试订阅授权弹窗。', icon: 'none' })
    this._checkReminderStatus()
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
