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
var STEP_ICONS = ['', '📝', '📖', '✏️', '🎯', '💬']

Page({
  data: {
    bankId: '',
    bankName: '',
    progress: { used: 0, total: 0, percent: 0, round: 1 },
    currentSession: null,     // 当前进行中的学习流
    historySessions: [],      // 所有学习流（含已完成）
    sessionCount: 0,
    showPaywall: false        // 付费弹窗
  },

  _words: [],

  onLoad(options) {
    this.setData({
      bankId: options.bankId || '',
      bankName: decodeURIComponent(options.bankName || '词库')
    })
    // ★ 入口拦截：未解锁词库（或非月卡/永久会员）直接挡住，不加载数据
    //   非 release（开发版/体验版）canAccess 已返回 ok:true reason:'dev'，不拦截
    var bankId = options.bankId || ''
    if (bankId && !getApp().vipCheck('context', bankId).ok) {
      wx.showModal({
        title: '语境练习场 · 会员专属',
        content: '开通月卡或解锁该词库，即可使用 5 步学习流。',
        confirmText: '去开通',
        showCancel: false,
        success: function (res) { if (res.confirm) wx.navigateBack() }
      })
      return  // 不加载数据
    }
    this._loadWords()
  },

  onShow() {
    this._loadSessions()
    if (this.data.bankId) this._loadProgress()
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

    this.setData({
      currentSession: current,
      historySessions: history,
      sessionCount: sessions.length
    })
    console.log('[practice] 学习流: 总', sessions.length, '| 当前:', current ? '第' + current.currentStep + '步' : '无')
  },

  /** ★ 查看历史文章（语境练习场生成的） */
  onViewArticleHistory() {
    var sessions = learningSession.getSessions(this.data.bankId) || []
    var articles = []
    sessions.forEach(function (s) {
      if (s.article && s.article.title) {
        console.log('[practice] 文章数据:', s.article.title, '| content:', (s.article.content||'').length, '字符 | sentences:', (s.article.sentences||[]).length, '句')
        articles.push({
          title: s.article.title,
          content: s.article.content,
          sentences: s.article.sentences || [],
          coreWords: s.article.coreWords || [],
          usedWords: s.article.usedWords || [],
          grammarHighlights: s.article.grammarHighlights || [],
          tenseHighlights: s.article.tenseHighlights || [],
          createdStr: s.createdStr || ''
        })
      }
    })
    if (articles.length === 0) {
      wx.showToast({ title: '暂无文章，先开始新学习流', icon: 'none' })
      return
    }
    var self = this
    wx.showActionSheet({
      itemList: articles.map(function (a) { return a.title + ' · ' + a.createdStr }),
      success: function (res) {
        var article = articles[res.tapIndex]
        var app = getApp()
        app.globalData.clozeArticleData = {
          title: article.title,
          content: article.content,
          sentences: article.sentences,
          coreWords: article.coreWords,
          usedWords: article.usedWords,
          grammarHighlights: article.grammarHighlights || [],
          tenseHighlights: article.tenseHighlights || [],
          bankId: self.data.bankId,
          bankName: self.data.bankName
        }
        wx.navigateTo({ url: '/subpkg_ai/pages/reader/reader' })
      }
    })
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
      // 第4步：造句挑战（即将上线）
      wx.showModal({
        title: '造句挑战',
        content: '造句挑战功能即将上线，是否标记为完成并进入下一步？',
        confirmText: '标记完成',
        success: (res) => {
          if (res.confirm) {
            learningSession.saveSentence(this.data.bankId, session.sessionId, [])
            this._loadSessions()
            wx.showToast({ title: '已进入第5步', icon: 'none' })
          }
        }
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

  /** 查看历史学习流（回顾模式） */
  onViewSession(e) {
    var sessionId = e.currentTarget.dataset.sessionid
    var session = this.data.historySessions.find(function (s) { return s.sessionId === sessionId })
    if (!session) return

    if (session.status === 'completed' && session.article) {
      // 回顾模式：展示文章
      var app = getApp()
      app.globalData.clozeArticleData = session.article
      app.globalData.reviewMode = true
      wx.navigateTo({
        url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName) + '&review=1'
      })
    } else if (session.status === 'in_progress') {
      // 继续未完成的
      this._continueSession(session)
    }
  }
})

function _formatDate(ts) {
  if (!ts) return ''
  var d = new Date(ts)
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
