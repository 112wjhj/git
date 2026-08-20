/**
 * 情景对话 — 学习流第五步
 * ─────────────────────────────
 * ★ AI 扮演文章相关角色，与用户进行英语对话
 * ★ 自动纠正语法，引导使用核心单词
 * ★ 对话结束生成总结，完成学习流
 */
const learningSession = require('../../utils/learningSession')
const reviewReminder = require('../../utils/reviewReminder')

var MAX_TURNS = 15        // 对话轮数上限
var NEAR_LIMIT = 13      // 接近上限时提醒

var GENRE_SCENES = {
  story: { text: '故事角色对话', detail: 'AI 扮演故事中的角色，与你讨论故事情节。试着用学到的单词表达你的想法。' },
  news: { text: '记者访谈', detail: 'AI 扮演记者，与你讨论新闻事件。试着用学到的单词表达你的观点。' },
  science: { text: '学术问答', detail: 'AI 扮演科学家，回答你的问题。试着用学到的单词提问。' },
  essay: { text: '读者交流', detail: 'AI 扮演作者，与你交流感受。试着用学到的单词分享你的想法。' },
  argument: { text: '友好辩论', detail: 'AI 扮演反方，与你进行观点交流。试着用学到的单词论证你的观点。' },
  daily: { text: '日常闲聊', detail: 'AI 扮演朋友，和你闲聊日常。试着用学到的单词自然地聊天。' },
  // ★ 真题风对话场景（对应练习场的四级/六级/高考/考研/雅思真题风）
  cet4exam: { text: '四级话题讨论', detail: 'AI 扮演口语考官，与你用四级常见话题交流。试着用学到的单词表达观点。' },
  cet6exam: { text: '六级话题讨论', detail: 'AI 扮演口语考官，与你用六级常见话题深入讨论。试着用学到的单词表达观点。' },
  gaokaoexam: { text: '高考话题交流', detail: 'AI 扮演英语老师，与你用高考话题交流。试着用学到的单词回答问题。' },
  kaoyan: { text: '考研话题研讨', detail: 'AI 扮演学术导师，与你用考研话题交流。试着用学到的单词论述观点。' },
  ielts: { text: '雅思口语模拟', detail: 'AI 扮演雅思口语考官，进行雅思口语模拟（Part 1-3）。试着用学到的单词流畅作答。' }
}

Page({
  data: {
    sessionId: '',
    bankId: '',
    bankName: '',
    messages: [],          // [{role, content, correction, usedWords, userUsedWords, grammarTips}]
    coreWords: [],
    usedWordSet: {},       // {word: true} 用户已使用的核心单词
    usedWordCount: 0,
    turnCount: 0,
    grammarErrorCount: 0,
    inputText: '',
    loading: false,
    showScene: false,
    showWordsRef: false,
    sceneText: '',
    sceneDetail: '',
    showSummary: false,
    summaryData: { turns: 0, wordsUsed: 0, errors: 0, evaluation: '' },
    turnLimitReached: false,
    dialogWords: [],          // 对话中使用的单词清单
    showWordList: false,      // 弹窗中单词清单折叠
    reminderSaved: false      // 复习提醒已保存
  },

  _articleData: null,
  _genre: '',

  onLoad(options) {
    this.setData({
      sessionId: options.sessionId || '',
      bankId: options.bankId || '',
      bankName: decodeURIComponent(options.bankName || '词库')
    })

    // 从学习流加载文章数据
    var sessions = learningSession.getSessions(this.data.bankId)
    var session = sessions.find((s) => s.sessionId === this.data.sessionId)
    if (!session || !session.article) {
      // fallback: globalData
      var app = getApp()
      this._articleData = app.globalData.clozeArticleData
      this._genre = app.globalData.currentGenre || 'story'
    } else {
      this._articleData = session.article
      this._genre = session.article.genre || 'story'
      // 恢复已有对话历史
      if (session.dialogue && session.dialogue.history && session.dialogue.history.length > 0) {
        var existingWords = {}
        session.dialogue.history.forEach(function (m) {
          if (m.userUsedWords) m.userUsedWords.forEach(function (w) { existingWords[w.toLowerCase()] = true })
        })
        this.setData({
          messages: session.dialogue.history,
          turnCount: session.dialogue.history.filter(function (m) { return m.role === 'user' }).length,
          usedWordSet: existingWords,
          usedWordCount: Object.keys(existingWords).length
        })
      }
    }

    if (!this._articleData || !this._articleData.coreWords) {
      wx.showToast({ title: '没有文章数据', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    var coreWords = this._articleData.coreWords.map(function (cw) { return cw.word })
    var sceneInfo = GENRE_SCENES[this._genre] || GENRE_SCENES.story

    this.setData({
      coreWords: coreWords,
      sceneText: sceneInfo.text,
      sceneDetail: sceneInfo.detail
    })

    // 如果没有历史，启动第一轮对话
    if (this.data.messages.length === 0) {
      this._startDialog()
    }
  },

  /** ★ 启动对话（AI 发第一句） */
  async _startDialog() {
    this.setData({ loading: true })
    try {
      var res = await wx.cloud.callFunction({
        name: 'aiDialogue',
        data: {
          articleTitle: this._articleData.title,
          articleContent: this._articleData.content,
          coreWords: this.data.coreWords,
          genre: this._genre,
          dialogueHistory: [],
          userMessage: ''
        }
      })
      var r = res.result || {}
      var msg = {
        role: 'ai',
        content: r.aiResponse || "Let's start our conversation!",
        correction: null,
        usedWords: r.usedWords || [],
        userUsedWords: [],
        grammarTips: ''
      }
      this.setData({ loading: false, messages: [msg] })
      this._saveDialog()
    } catch (e) {
      console.error('[dialogue] 启动失败:', e)
      this.setData({
        loading: false,
        messages: [{ role: 'ai', content: "Hi! Let's talk about the article. What did you think of it?", correction: null, usedWords: [], userUsedWords: [], grammarTips: '' }]
      })
    }
  },

  onInput(e) { this.setData({ inputText: e.detail.value }) },

  /** ★ 发送消息 */
  async onSend() {
    var text = (this.data.inputText || '').trim()
    if (!text || this.data.loading) return

    // 添加用户消息
    var messages = this.data.messages.slice()
    messages.push({ role: 'user', content: text, correction: null, usedWords: [], userUsedWords: [], grammarTips: '' })
    this.setData({ inputText: '', messages: messages, loading: true })

    try {
      var res = await wx.cloud.callFunction({
        name: 'aiDialogue',
        data: {
          articleTitle: this._articleData.title,
          articleContent: this._articleData.content,
          coreWords: this.data.coreWords,
          genre: this._genre,
          dialogueHistory: messages.map(function (m) { return { role: m.role, content: m.content } }),
          userMessage: text
        }
      })
      var r = res.result || {}

      // 更新用户消息（补充纠正和用词）
      var lastMsg = messages[messages.length - 1]
      lastMsg.correction = r.correction || null
      lastMsg.userUsedWords = r.userUsedWords || []
      lastMsg.grammarTips = r.grammarTips || ''

      // 添加 AI 回复
      messages.push({
        role: 'ai',
        content: r.aiResponse || '...',
        correction: null,
        usedWords: r.usedWords || [],
        userUsedWords: [],
        grammarTips: ''
      })

      // 更新统计
      var usedWordSet = Object.assign({}, this.data.usedWordSet)
      ;(r.userUsedWords || []).forEach(function (w) { usedWordSet[w.toLowerCase()] = true })
      var turnCount = this.data.turnCount + 1
      var grammarErrorCount = this.data.grammarErrorCount + (r.correction ? 1 : 0)

      this.setData({
        messages: messages,
        loading: false,
        turnCount: turnCount,
        usedWordSet: usedWordSet,
        usedWordCount: Object.keys(usedWordSet).length,
        grammarErrorCount: grammarErrorCount
      })
      this._saveDialog()

      // ★ 轮数上限检查
      if (!this.data.turnLimitReached) {
        if (turnCount === NEAR_LIMIT) {
          // 接近上限，温和提示
          wx.showToast({ title: '还剩 ' + (MAX_TURNS - turnCount) + ' 轮即可完成对话练习', icon: 'none', duration: 2500 })
        } else if (turnCount >= MAX_TURNS) {
          // 达到上限，弹窗选择
          this._showTurnLimitModal()
        }
      }
    } catch (e) {
      console.error('[dialogue] 回复失败:', e)
      messages.push({ role: 'ai', content: 'Sorry, could you repeat that?', correction: null, usedWords: [], userUsedWords: [], grammarTips: '' })
      this.setData({ messages: messages, loading: false })
    }
  },

  /** 保存对话到学习流 */
  _saveDialog() {
    if (!this.data.sessionId) return
    learningSession.updateSession(this.data.bankId, this.data.sessionId, {
      dialogue: {
        completed: false,
        history: this.data.messages
      }
    })
  },

  onToggleScene() { this.setData({ showScene: !this.data.showScene }) },

  /** ★ 达到轮数上限弹窗 */
  _showTurnLimitModal() {
    wx.showModal({
      title: '对话已完成 ' + MAX_TURNS + ' 轮！',
      content: '对话中学到的单词已经记录下来了。是否结束对话并完成学习流？',
      confirmText: '结束对话',
      cancelText: '继续对话',
      success: (res) => {
        if (res.confirm) {
          this.onEndDialog()
        } else {
          // 选择继续，不再限制轮数
          this.setData({ turnLimitReached: true })
          wx.showToast({ title: '已解除轮数限制，继续聊吧！', icon: 'none' })
        }
      }
    })
  },
  onToggleWordsRef() { this.setData({ showWordsRef: !this.data.showWordsRef }) },

  /** ★ 结束对话 → 总结 + 单词清单 */
  onEndDialog() {
    var turns = this.data.turnCount
    var wordsUsed = this.data.usedWordCount
    var errors = this.data.grammarErrorCount
    var total = this.data.coreWords.length

    var evaluation = ''
    if (wordsUsed >= total * 0.5) evaluation = '太棒了！你用了很多核心单词，表达很自然。'
    else if (wordsUsed >= total * 0.3) evaluation = '不错！你用了一些核心单词，继续多尝试。'
    else evaluation = '试着多用文章中的核心单词进行对话，熟能生巧！'
    if (errors === 0) evaluation += '语法方面表现完美！'
    else evaluation += '有 ' + errors + ' 处语法小错误，注意改进。'

    // ★ 收集对话中使用的单词清单
    var wordMap = {}  // {word: {word, meaning, example, source}}
    var messages = this.data.messages
    messages.forEach(function (m) {
      var words = m.role === 'user' ? (m.userUsedWords || []) : (m.usedWords || [])
      words.forEach(function (w) {
        var key = w.toLowerCase()
        if (!wordMap[key]) {
          wordMap[key] = {
            word: w,
            source: m.role === 'user' ? '你使用的' : 'AI使用的',
            example: m.content,
            corrected: m.role === 'user' && m.correction ? true : false
          }
        }
      })
    })
    // 也加入被纠正的用户消息中的单词
    messages.forEach(function (m) {
      if (m.role === 'user' && m.correction) {
        var text = typeof m.correction === 'string' ? m.correction : (m.content || '')
        var tokens = text.match(/[A-Za-z']+/g) || []
        tokens.forEach(function (t) {
          var key = t.toLowerCase()
          if (!wordMap[key]) {
            wordMap[key] = {
              word: t,
              source: '你纠正后的',
              example: text,
              corrected: true
            }
          }
        })
      }
    })
    var dialogWords = Object.keys(wordMap).map(function (k) { return wordMap[k] })

    this.setData({
      showSummary: true,
      summaryData: { turns: turns, wordsUsed: wordsUsed, errors: errors, evaluation: evaluation },
      dialogWords: dialogWords,
      showWordList: false,
      reminderSaved: false
    })
  },

  onToggleWordList() { this.setData({ showWordList: !this.data.showWordList }) },

  /** ★ 保存复习提醒 */
  onSaveReminder() {
    var words = this.data.dialogWords.map(function (w) { return w.word })
    reviewReminder.createReminder({
      sessionId: this.data.sessionId,
      bankId: this.data.bankId,
      articleTitle: this._articleData.title,
      articleContent: this._articleData.content,
      sentences: this._articleData.sentences,
      words: words
    })
    this.setData({ reminderSaved: true })
    wx.showToast({ title: '明天会提醒你复习！', icon: 'success' })
  },

  /** 再来一轮 */
  onNewRound() {
    this.setData({
      showSummary: false,
      messages: [],
      turnCount: 0,
      grammarErrorCount: 0,
      inputText: ''
    })
    this._startDialog()
  },

  /** ★ 完成学习流 */
  onFinishFlow() {
    if (this.data.sessionId) {
      learningSession.completeSession(this.data.bankId, this.data.sessionId)
      console.log('[dialogue] 学习流完成！')
    }
    wx.showModal({
      title: '🎉 恭喜！',
      content: '你已完成一个完整的学习流！这些单词已经被你彻底拿下了。',
      showCancel: false,
      confirmText: '返回',
      success: function () {
        wx.navigateBack()
      }
    })
  }
})
