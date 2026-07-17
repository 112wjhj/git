/**
 * 造句挑战 — 学习流第四步
 * ─────────────────────────────
 * ★ 从 coreWords 抽 3-5 个/组，用户造句，AI 批改
 * ★ 3-5 组挑战，完成后保存到学习流（step 4→5）
 */
const learningSession = require('../../utils/learningSession')

Page({
  data: {
    sessionId: '',
    bankId: '',
    bankName: '',
    currentGroup: 0,
    totalGroups: 0,
    currentWords: [],       // 当前组的单词
    allGroups: [],           // 所有组
    referenceSentences: [],  // 参考句子
    showRef: false,
    userSentence: '',
    feedback: null,
    grading: false,
    totalScore: 0,
    allResults: []           // 所有组的结果
  },

  onLoad(options) {
    this.setData({
      sessionId: options.sessionId || '',
      bankId: options.bankId || '',
      bankName: decodeURIComponent(options.bankName || '词库')
    })

    var app = getApp()
    var articleData = app.globalData.clozeArticleData
    if (!articleData || !articleData.coreWords) {
      // 从学习流加载
      var sessions = learningSession.getSessions(this.data.bankId)
      var session = sessions.find((s) => s.sessionId === this.data.sessionId)
      if (session && session.article) {
        articleData = session.article
      }
    }

    if (!articleData || !articleData.coreWords || articleData.coreWords.length === 0) {
      wx.showToast({ title: '没有可用的核心单词', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    this._generateGroups(articleData)
    this._loadReference(articleData)
  },

  /** 生成分组 */
  _generateGroups(articleData) {
    var coreWords = articleData.coreWords.slice()
    // 优先用户在完形填空中填错的单词
    var app = getApp()
    var wrongWords = (app.globalData.clozeWrongWords || []).map(function (w) { return w.toLowerCase() })

    // 排序：填错的优先
    coreWords.sort(function (a, b) {
      var aWrong = wrongWords.indexOf((a.word || '').toLowerCase()) >= 0 ? 0 : 1
      var bWrong = wrongWords.indexOf((b.word || '').toLowerCase()) >= 0 ? 0 : 1
      return aWrong - bWrong
    })

    // 分组：每组 3-5 个
    var groupSize = coreWords.length >= 15 ? 5 : (coreWords.length >= 9 ? 4 : 3)
    var totalGroups = Math.min(5, Math.ceil(coreWords.length / groupSize))
    var groups = []
    var used = {}

    for (var g = 0; g < totalGroups; g++) {
      var group = []
      for (var i = 0; i < coreWords.length && group.length < groupSize; i++) {
        var cw = coreWords[(g * groupSize + i) % coreWords.length]
        var word = (cw.word || '').toLowerCase()
        if (!used[word]) {
          used[word] = true
          group.push({
            word: cw.word,
            meaning: cw.reason || '',
            frequency: cw.frequency || ''
          })
        }
      }
      if (group.length > 0) groups.push(group)
    }

    this.setData({
      allGroups: groups,
      totalGroups: groups.length,
      currentGroup: 0,
      currentWords: groups[0] || []
    })
    console.log('[sentence] 造句挑战 | 组数:', groups.length, '| 每组:', groupSize)
  },

  /** 加载参考句子（包含当前组单词的原文句子） */
  _loadReference(articleData) {
    var sentences = articleData.sentences || []
    var currentWords = this.data.currentWords.map(function (w) { return w.word.toLowerCase() })
    var refs = []

    sentences.forEach(function (s) {
      var en = (s.en || '').toLowerCase()
      var hasWord = currentWords.some(function (w) { return en.indexOf(w) >= 0 })
      if (hasWord && refs.length < 3) {
        refs.push({ en: s.en, zh: s.zh })
      }
    })

    this.setData({ referenceSentences: refs })
  },

  onToggleRef() { this.setData({ showRef: !this.data.showRef }) },
  onInput(e) { this.setData({ userSentence: e.detail.value }) },

  /** ★ 提交造句 → AI 批改 */
  async onSubmit() {
    var sentence = (this.data.userSentence || '').trim()
    if (!sentence) {
      wx.showToast({ title: '请输入句子', icon: 'none' })
      return
    }

    this.setData({ grading: true })

    var targetWords = this.data.currentWords.map(function (w) { return w.word })
    var refSentences = this.data.referenceSentences.map(function (s) { return s.en }).join(' | ')

    try {
      var res = await wx.cloud.callFunction({
        name: 'aiSentenceChallenge',
        data: {
          sentence: sentence,
          targetWords: targetWords,
          articleTitle: getApp().globalData.clozeArticleData ? getApp().globalData.clozeArticleData.title : '',
          referenceSentences: refSentences
        }
      })

      var r = res.result || {}
      var feedback = {
        correct: r.correct !== false,
        feedback: r.feedback || '评价生成失败',
        grammarErrors: r.grammarErrors || [],
        wordUsage: r.wordUsage || '',
        suggestion: r.suggestion || '',
        score: r.score || 5
      }

      this.setData({ feedback: feedback, grading: false, totalScore: this.data.totalScore + feedback.score })
      console.log('[sentence] AI批改完成 | 分数:', feedback.score, '/10')
    } catch (e) {
      console.error('[sentence] 批改异常:', e)
      this.setData({
        grading: false,
        feedback: {
          correct: true,
          feedback: '批改服务暂时不可用，句子已记录。',
          grammarErrors: [],
          wordUsage: '',
          suggestion: '',
          score: 6
        },
        totalScore: this.data.totalScore + 6
      })
    }
  },

  /** 重新造句 */
  onRetry() {
    this.setData({ userSentence: '', feedback: null })
  },

  /** 下一组 */
  onNext() {
    // 保存当前组结果
    var results = this.data.allResults.slice()
    results.push({
      words: this.data.currentWords.map(function (w) { return w.word }),
      sentence: this.data.userSentence,
      score: this.data.feedback ? this.data.feedback.score : 0
    })

    var next = this.data.currentGroup + 1
    this.setData({
      currentGroup: next,
      currentWords: this.data.allGroups[next] || [],
      userSentence: '',
      feedback: null,
      allResults: results
    })
    this._loadReference(getApp().globalData.clozeArticleData || {})
    wx.showToast({ title: '第 ' + (next + 1) + ' 组', icon: 'none' })
  },

  /** 完成挑战 */
  onFinish() {
    var results = this.data.allResults.slice()
    results.push({
      words: this.data.currentWords.map(function (w) { return w.word }),
      sentence: this.data.userSentence,
      score: this.data.feedback ? this.data.feedback.score : 0
    })

    // ★ 保存到学习流（第4步完成 → 第5步）
    if (this.data.sessionId) {
      learningSession.saveSentence(this.data.bankId, this.data.sessionId, results)
      console.log('[sentence] 学习流第4步完成，造句→情景对话')
    }

    var totalScore = this.data.totalScore
    var maxScore = results.length * 10
    var avgScore = Math.round(totalScore / results.length * 10) / 10

    wx.showModal({
      title: '🎉 造句挑战完成！',
      content: '共完成 ' + results.length + ' 组造句\n总分：' + totalScore + '/' + maxScore + '（平均 ' + avgScore + '/10）',
      showCancel: false,
      confirmText: '继续',
      success: () => {
        // ★ 进入第5步：情景对话
        if (this.data.sessionId) {
          wx.navigateTo({
            url: '/pages/practice-dialogue/practice-dialogue?sessionId=' + this.data.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
          })
        } else {
          wx.navigateBack()
        }
      }
    })
  }
})
