/**
 * 语境练习场 — 学习流管理系统
 * ─────────────────────────────
 * ★ 5步学习流：AI短文→精读→完形填空→造句→对话
 * ★ 显示当前学习流 + 历史列表
 * ★ "开始新学习流" / "继续学习"
 */
const dataManager = require('../../services/dataManager')
const wordRotation = require('../../utils/wordRotation')
const learningSession = require('../../utils/learningSession')

var STEP_NAMES = ['', 'AI 短文', '精读', '完形填空', '造句挑战', '情景对话']
// ★ 线性图标（与练习场 5 步卡片一致）
var STEP_ICONS = ['', '/images/icons/pen.png', '/images/icons/book.png', '/images/icons/mark.png', '/images/icons/target.png', '/images/icons/chat.png']

// ★ 非会员介绍页：5 步学习流展示数据（线性图标与正式页一致）
var INTRO_STEPS = [
  { step: 1, icon: '/images/icons/pen.png', name: 'AI 短文', desc: '用你今天学的单词，AI 生成一篇专属短文，单词活起来' },
  { step: 2, icon: '/images/icons/book.png', name: '精读', desc: '逐句精读，理解生词在真实语境中的用法和搭配' },
  { step: 3, icon: '/images/icons/mark.png', name: '完形填空', desc: '挖空练习，检验你是否真的掌握了单词的意思' },
  { step: 4, icon: '/images/icons/target.png', name: '造句挑战', desc: '用学到的单词自己造句，从"认识"到"会用"' },
  { step: 5, icon: '/images/icons/chat.png', name: '情景对话', desc: '和 AI 角色对话，把单词说出口，告别哑巴英语' }
]

// ★ 真题风词库映射（与 practice-article 的 GENRE_BANK_MAP 一致，用于"真题风格短文"入口）
var EXAM_GENRE_MAP = {
  cet4:    { key: 'cet4exam',   label: '四级真题' },
  cet6:    { key: 'cet6exam',   label: '六级真题' },
  gaokao:  { key: 'gaokaoexam', label: '高考真题' },
  quanya:  { key: 'ielts',      label: '雅思真题' },
  ky:      { key: 'kaoyan',     label: '考研真题' }
}

Page({
  data: {
    bankId: '',
    bankName: '',
    progress: { used: 0, total: 0, percent: 0, round: 1 },
    currentSession: null,     // 当前进行中的学习流
    activeSession: null,      // ★ 正在展示5步的会话（当前进行中 或 点击的历史学习流）
    activeSteps: [],          // ★ 展示中的 5 步状态列表（可独立点击）
    viewSession: null,        // ★ 正在查看的历史学习流（非空时显示历史模式）
    historySessions: [],      // 所有学习流（含已完成）
    sessionCount: 0,
    // ★ 云端归档学习流（本地保留 20 个以外的历史，按需下载）
    archivedSessions: [],
    archivedTotal: 0,
    archivedLoaded: false,
    archivedLoading: false,
    showPaywall: false,       // 付费弹窗
    showIntro: false,         // ★ 非会员：展示 5 步学习流介绍页
    isMember: false,          // ★ 是否会员（决定展示介绍页还是正常页面）
    introSteps: INTRO_STEPS,  // ★ 介绍页 5 步数据
    sessionExpanded: false,   // ★ 学习流卡片默认收起（点击展开）
    sessionSummary: '',       // ★ 收起时显示的摘要（如"精读进行中"）
    // ★ 真题风格短文入口（考试词库专属）
    hasExamGenre: false,
    examGenreName: ''
  },

  _words: [],

  onLoad(options) {
    var bankId = options.bankId || ''
    // ★ 真题风格入口：按词库匹配真题风（四级/六级/高考/雅思/考研）
    var exam = EXAM_GENRE_MAP[bankId] || null
    this.setData({
      bankId: bankId,
      bankName: decodeURIComponent(options.bankName || '词库'),
      hasExamGenre: !!exam,
      examGenreName: exam ? exam.label : ''
    })
    // ★ 入口拦截：未解锁词库（或非月卡/永久会员）→ 展示"5 步学习流"介绍页（不再直接退出）
    //   非 release（开发版/体验版）canAccess 已返回 ok:true reason:'dev'，不拦截
    if (bankId && !getApp().vipCheck('context', bankId).ok) {
      this.setData({ showIntro: true, isMember: false })
      return  // 不加载数据，展示介绍页
    }
    this.setData({ showIntro: false, isMember: true })
    this._loadWords()
  },

  onShow() {
    this._loadSessions()
    if (this.data.bankId) this._loadProgress()
  },

  /** ★ 非会员介绍页：点击"开通会员" → 打开付费墙 */
  onIntroUnlock() {
    this.setData({ showPaywall: true })
  },

  /** ★ 非会员介绍页：返回上一页 */
  onIntroBack() {
    wx.navigateBack()
  },

  _loadWords() {
    var bankId = this.data.bankId
    if (!bankId) return
    var words = dataManager.getUnknownWords(bankId) || []
    var progress = dataManager.getProgress(bankId) || {}
    this._words = words.filter(function (w) {
      var wp = progress[w.id]
      return wp && wp.stage >= 1
    })
  },

  _loadProgress() {
    var allWords = this._words.map(function (w) { return w.word })
    var p = wordRotation.getProgress(this.data.bankId, allWords)
    this.setData({ progress: p })
  },

  _loadSessions() {
    var sessions = learningSession.getSessions(this.data.bankId)
    var current = null
    var history = []

    sessions.forEach(function (s) {
      if (s.status === 'in_progress') {
        if (!current) current = s
      }
      history.push(s)
    })

    // 格式化历史数据
    history.forEach(function (s) {
      s.stepName = STEP_NAMES[s.currentStep] || ''
      s.stepIcon = STEP_ICONS[s.currentStep] || ''
      s.createdStr = _formatDate(s.createdAt)
      s.completedStr = s.completedAt ? _formatDate(s.completedAt) : ''
      s.progressPercent = Math.round((s.currentStep / 5) * 100)
    })

    // ★ 收起状态摘要（如"精读进行中"）
    var summary = ''
    if (current) {
      var curStep = current.currentStep || 1
      if (curStep > 5) summary = '已全部完成 ✓'
      else summary = STEP_NAMES[curStep] + '进行中'
    }
    this.setData({
      currentSession: current,
      historySessions: history,
      sessionCount: sessions.length,
      // ★ activeSession = 正在展示5步的会话（默认当前进行中的；点历史则切换）
      activeSession: current,
      activeSteps: current ? this._buildSessionSteps(current) : [],
      sessionSummary: summary,
      // ★ 默认收起；仅当无学习流时保持收起状态
      sessionExpanded: this.data.sessionExpanded
    })
    console.log('[practice] 学习流: 总', sessions.length, '| 当前:', current ? '第' + current.currentStep + '步' : '无')
  },

  /** ★ 生成 5 步状态列表（每步可独立点击/重复进入） */
  _buildSessionSteps(session) {
    var hasArticle = !!(session.article && session.article.title)
    var cur = session.currentStep || 1
    var steps = [
      { step: 1, key: 'article',  icon: '/images/icons/pen.png',   name: 'AI 短文',     desc: '生成专属短文', status: cur > 1 ? 'done' : 'active' },
      { step: 2, key: 'read',     icon: '/images/icons/book.png',  name: '精读',        desc: hasArticle ? '逐句精读文章' : '等待生成文章', status: cur > 2 ? 'done' : (cur === 2 ? 'active' : (hasArticle ? 'ready' : 'locked')) },
      { step: 3, key: 'cloze',    icon: '/images/icons/mark.png',  name: '完形填空',    desc: hasArticle ? '挖空练习' : '等待生成文章', status: cur > 3 ? 'done' : (cur === 3 ? 'active' : (hasArticle ? 'ready' : 'locked')) },
      { step: 4, key: 'sentence', icon: '/images/icons/target.png', name: '造句挑战',   desc: hasArticle ? '用单词造句' : '等待生成文章', status: cur > 4 ? 'done' : (cur === 4 ? 'active' : (hasArticle ? 'ready' : 'locked')) },
      { step: 5, key: 'dialogue', icon: '/images/icons/chat.png',  name: '情景对话',    desc: hasArticle ? '和 AI 角色对话' : '等待生成文章', status: cur > 5 ? 'done' : (cur === 5 ? 'active' : (hasArticle ? 'ready' : 'locked')) }
    ]
    return steps
  },

  /** ★ 点击步骤卡片 → 自由跳转（可重复进入任意步骤） */
  onStepTap(e) {
    var step = Number(e.currentTarget.dataset.step)
    var session = this.data.activeSession || this.data.currentSession
    if (!session) return
    // 付费判断
    if (!getApp().vipCheck('context', this.data.bankId).ok) {
      this.setData({ showPaywall: true })
      return
    }
    var hasArticle = !!(session.article && session.article.title)
    var app = getApp()
    app.globalData.currentSessionId = session.sessionId
    app.globalData.currentBankId = this.data.bankId
    app.globalData.currentBankName = this.data.bankName
    app.globalData.clozeArticleData = session.article

    if (step === 1) {
      // AI 短文（重新生成/查看）
      wx.navigateTo({ url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&sessionId=' + session.sessionId })
    } else if (step === 2) {
      if (!hasArticle) { wx.showToast({ title: '请先生成 AI 短文', icon: 'none' }); return }
      wx.navigateTo({ url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&sessionId=' + session.sessionId + '&step=2' })
    } else if (step === 3) {
      if (!hasArticle) { wx.showToast({ title: '请先生成 AI 短文', icon: 'none' }); return }
      wx.navigateTo({ url: '/pages/practice-cloze/practice-cloze?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId })
    } else if (step === 4) {
      if (!hasArticle) { wx.showToast({ title: '请先生成 AI 短文', icon: 'none' }); return }
      wx.navigateTo({ url: '/pages/practice-sentence/practice-sentence?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) })
    } else if (step === 5) {
      if (!hasArticle) { wx.showToast({ title: '请先生成 AI 短文', icon: 'none' }); return }
      wx.navigateTo({ url: '/pages/practice-dialogue/practice-dialogue?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) })
    }
  },

  /** ★ 开始新学习流 */
  onStartNewSession() {
    // ★ 付费判断（统一 vipCheck，支持月卡/词库解锁）
    if (!getApp().vipCheck('context', this.data.bankId).ok) {
      this.setData({ showPaywall: true })
      return
    }

    // 检查是否有未完成的学习流
    if (this.data.currentSession) {
      var s = this.data.currentSession
      wx.showModal({
        title: '已有未完成的学习流',
        content: '你有一个进行中的学习流（' + _formatDate(s.createdAt) + '，当前进度：第' + s.currentStep + '步 ' + STEP_NAMES[s.currentStep] + '）。是否继续上次的，还是开始新的？',
        confirmText: '开始新的',
        cancelText: '继续上次',
        success: (res) => {
          if (res.confirm) {
            this._createNewSession()
          } else {
            this._continueSession(s)
          }
        }
      })
    } else {
      this._createNewSession()
    }
  },

  _createNewSession() {
    var session = learningSession.createSession(this.data.bankId)
    // 存到 globalData 供子页面使用
    var app = getApp()
    app.globalData.currentSessionId = session.sessionId
    app.globalData.currentBankId = this.data.bankId
    app.globalData.currentBankName = this.data.bankName
    wx.navigateTo({
      url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&sessionId=' + session.sessionId
    })
  },

  /** ★ 继续未完成的学习流 */
  onContinueSession() {
    if (!this.data.currentSession) return
    // ★ 付费判断（统一 vipCheck）
    if (!getApp().vipCheck('context', this.data.bankId).ok) {
      this.setData({ showPaywall: true })
      return
    }
    this._continueSession(this.data.currentSession)
  },

  /** ★ Paywall 事件 */
  onPaywallPaid() {
    this.setData({ showPaywall: false })
  },
  onPaywallClose() {
    this.setData({ showPaywall: false })
  },

  _continueSession(session) {
    var app = getApp()
    app.globalData.currentSessionId = session.sessionId
    app.globalData.currentBankId = this.data.bankId
    app.globalData.currentBankName = this.data.bankName

    var step = session.currentStep
    if (step === 1) {
      // 第1步：AI短文
      wx.navigateTo({
        url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&sessionId=' + session.sessionId
      })
    } else if (step === 2) {
      // 第2步：精读（同一个页面，文章已存在）
      app.globalData.clozeArticleData = session.article
      wx.navigateTo({
        url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&sessionId=' + session.sessionId + '&step=2'
      })
    } else if (step === 3) {
      // 第3步：完形填空
      app.globalData.clozeArticleData = session.article
      wx.navigateTo({
        url: '/pages/practice-cloze/practice-cloze?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId
      })
    } else if (step === 4) {
      // 第4步：造句挑战（★ 与 onStepTap 一致直接跳页面；此前弹"即将上线"是功能未上线时的遗留）
      app.globalData.clozeArticleData = session.article
      wx.navigateTo({
        url: '/pages/practice-sentence/practice-sentence?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
      })
    } else if (step === 5) {
      // 第5步：情景对话
      var app5 = getApp()
      app5.globalData.currentSessionId = session.sessionId
      app5.globalData.clozeArticleData = session.article
      wx.navigateTo({
        url: '/pages/practice-dialogue/practice-dialogue?sessionId=' + session.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
      })
    }
  },

  /** ★ 学习流卡片展开/收起切换 */
  onToggleSession() {
    this.setData({ sessionExpanded: !this.data.sessionExpanded })
  },

  /** ★ 专项训练入口（针对特殊句型/语法的沉浸式训练） */
  onOpenSpecialTrain() {
    // 付费判断
    if (!getApp().vipCheck('context', this.data.bankId).ok) {
      this.setData({ showPaywall: true })
      return
    }
    wx.navigateTo({ url: '/pages/practice-special/practice-special?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) })
  },

  /** ★ 真题风格短文入口（考试词库专属：直接进入短文生成并默认真题风） */
  onOpenExamStyle() {
    var exam = EXAM_GENRE_MAP[this.data.bankId]
    if (!exam) { wx.showToast({ title: '当前词库暂无真题风格', icon: 'none' }); return }
    // 付费判断
    if (!getApp().vipCheck('context', this.data.bankId).ok) {
      this.setData({ showPaywall: true })
      return
    }
    wx.navigateTo({
      url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId +
        '&bankName=' + encodeURIComponent(this.data.bankName) +
        '&genre=' + exam.key + '&genreLabel=' + encodeURIComponent(exam.label)
    })
  },

  /** 查看历史学习流（展示 5 步流程，可自由跳转/重复进入） */
  onViewSession(e) {
    var sessionId = e.currentTarget.dataset.sessionid
    var session = this.data.historySessions.find(function (s) { return s.sessionId === sessionId })
    if (!session) return

    // ★ 展示该学习流的 5 步流程（不直接跳文章）
    this.setData({
      activeSession: session,
      activeSteps: this._buildSessionSteps(session),
      viewSession: session
    })
    // 滚动到顶部让用户看到 5 步
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  /** ★ 加载云端归档学习流（本地 20 个以外的历史，分页加载） */
  async onLoadArchived() {
    if (this.data.archivedLoading) return
    this.setData({ archivedLoading: true })
    try {
      var res = await learningSession.getArchivedSessions(this.data.bankId, this.data.archivedSessions.length, 20)
      var list = (res.list || []).map(function (s) {
        return {
          sessionId: s.sessionId,
          status: s.status || 'completed',
          currentStep: s.currentStep || 5,
          articleTitle: (s.article && s.article.title) || s.articleTitle || '云端学习流',
          createdStr: _formatDate(s.createdAt),
          fromArchive: true
        }
      })
      this.setData({
        archivedSessions: this.data.archivedSessions.concat(list),
        archivedTotal: res.total || 0,
        archivedLoaded: true,
        archivedLoading: false
      })
    } catch (e) {
      this.setData({ archivedLoading: false })
      wx.showToast({ title: '加载失败，请稍后重试', icon: 'none' })
    }
  },

  /** ★ 点击云端归档学习流 → 下载完整数据后按历史流程查看 */
  async onTapArchived(e) {
    var sessionId = e.currentTarget.dataset.sessionid
    if (!sessionId) return
    wx.showLoading({ title: '加载中...', mask: true })
    try {
      var session = await learningSession.getArchivedSessionDetail(sessionId)
      wx.hideLoading()
      if (!session) { wx.showToast({ title: '加载失败', icon: 'none' }); return }
      this.setData({
        activeSession: session,
        activeSteps: this._buildSessionSteps(session),
        viewSession: session
      })
      wx.pageScrollTo({ scrollTop: 0, duration: 200 })
    } catch (err) {
      wx.hideLoading()
      wx.showToast({ title: '加载失败，请稍后重试', icon: 'none' })
    }
  },

  /** ★ 关闭历史学习流查看，回到当前学习流 */
  onCloseViewSession() {
    this.setData({
      activeSession: this.data.currentSession,
      activeSteps: this.data.currentSession ? this._buildSessionSteps(this.data.currentSession) : [],
      viewSession: null
    })
  },
})

function _formatDate(ts) {
  if (!ts) return ''
  var d = new Date(ts)
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
