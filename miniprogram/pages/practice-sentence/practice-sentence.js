/**
 * 造句挑战 — 学习流第四步
 * ─────────────────────────────
 * ★ 逐个单词造句：每次一个单词，用户造句后 AI 批改，再进入下一个
 * ★ 单词卡片：单词大字 + 音标 + 词性 + 释义
 * ★ 造句指南：6123456 造句法（可折叠）
 */
const learningSession = require('../../utils/learningSession')

Page({
  data: {
    sessionId: '',
    bankId: '',
    bankName: '',
    currentIdx: 0,
    totalWords: 0,
    currentWord: null,       // {word, phonetic, pos, meaning, frequency}
    allWords: [],
    referenceSentences: [],
    showRef: false,
    userSentence: '',
    feedback: null,
    grading: false,
    totalScore: 0,
    allResults: [],
    showGuide: false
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
      var sessions = learningSession.getSessions(this.data.bankId)
      var session = sessions.find(function (s) { return s.sessionId === this.data.sessionId }, this)
      if (session && session.article) articleData = session.article
    }

    if (!articleData || !articleData.coreWords || articleData.coreWords.length === 0) {
      wx.showToast({ title: '没有可用的核心单词', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    this._prepareWords(articleData)
    this._loadCurrentReference(articleData)
  },

  /** ★ 准备所有单词（逐个，不分組） */
  _prepareWords(articleData) {
    var coreWords = articleData.coreWords.slice()
    var app = getApp()
    var wrongWords = (app.globalData.clozeWrongWords || []).map(function (w) { return w.toLowerCase() })

    // 排序：完形填空中填错的优先
    coreWords.sort(function (a, b) {
      var aWrong = wrongWords.indexOf((a.word || '').toLowerCase()) >= 0 ? 0 : 1
      var bWrong = wrongWords.indexOf((b.word || '').toLowerCase()) >= 0 ? 0 : 1
      return aWrong - bWrong
    })

    // 为每个词补全音标、释义、词性
    var wordInfoMap = this._buildWordInfoMap()
    var allWords = coreWords.map(function (cw) {
      var word = cw.word || ''
      var info = wordInfoMap[word.toLowerCase()] || {}
      // ★ 优先用词库释义（info.meaning），AI 的 reason 只是选词理由不是释义
      var meaning = info.meaning || cw.meaning || ''
      // 兜底：从全局 fullWordMap 查找
      if (!meaning) {
        try { meaning = app.getWordMeaning(word) || '' } catch (e) {}
      }
      // 最后兜底：用 AI 的 reason（至少有点提示）
      if (!meaning) meaning = cw.reason || ''
      // 从 meaning 中解析词性（如 "n. 乡村" → pos="n.", meaning="乡村"）
      var pos = cw.pos || ''
      if (!pos && meaning) {
        var m = meaning.match(/^([a-z]+\.)\s*/i)
        if (m) { pos = m[1]; meaning = meaning.substring(m[0].length) }
      }
      console.log('[sentence] 单词:', word, '| pos:', pos, '| meaning:', meaning ? meaning.substring(0, 30) : '(空)')
      return {
        word: word,
        phonetic: cw.phonetic || info.phonetic || '',
        pos: pos,
        meaning: meaning,
        frequency: cw.frequency || ''
      }
    })

    this.setData({
      allWords: allWords,
      totalWords: allWords.length,
      currentIdx: 0,
      currentWord: allWords[0] || null
    })
    console.log('[sentence] 造句挑战 | 单词数:', allWords.length)
  },

  /** 从词库数据构建音标+释义映射 */
  _buildWordInfoMap() {
    var map = {}
    try {
      var dataManager = require('../../services/dataManager')
      var bankId = this.data.bankId
      console.log('[sentence] _buildWordInfoMap | bankId:', bankId)
      if (bankId) {
        var unknownWords = dataManager.getUnknownWords(bankId) || []
        console.log('[sentence] unknownWords数量:', unknownWords.length)
        for (var i = 0; i < unknownWords.length; i++) {
          var w = unknownWords[i]
          if (w.word) {
            map[w.word.toLowerCase()] = {
              phonetic: w.phonetic || '',
              meaning: w.meaning || ''
            }
          }
        }
        // 也从词库缓存补充
        var bankRaw = wx.getStorageSync('qb_bank_' + bankId)
        if (bankRaw) {
          var bank = typeof bankRaw === 'string' ? JSON.parse(bankRaw) : bankRaw
          if (bank && bank.words) {
            console.log('[sentence] 词库缓存词数:', bank.words.length)
            for (var j = 0; j < bank.words.length; j++) {
              var bw = bank.words[j]
              if (bw.word && !map[bw.word.toLowerCase()]) {
                map[bw.word.toLowerCase()] = {
                  phonetic: bw.phonetic || '',
                  meaning: bw.meaning || ''
                }
              }
            }
          }
        } else {
          console.log('[sentence] 词库缓存为空: qb_bank_' + bankId)
        }
      }
    } catch (e) {
      console.error('[sentence] _buildWordInfoMap 异常:', e)
    }
    console.log('[sentence] wordInfoMap 构建: ' + Object.keys(map).length + ' 个词')
    return map
  },

  /** 加载当前单词的参考句子 */
  _loadCurrentReference(articleData) {
    var sentences = (articleData && articleData.sentences) || []
    var currentWord = this.data.currentWord
    if (!currentWord) { this.setData({ referenceSentences: [] }); return }
    var wordLower = currentWord.word.toLowerCase()
    var refs = []
    for (var i = 0; i < sentences.length; i++) {
      var en = (sentences[i].en || '').toLowerCase()
      if (en.indexOf(wordLower) >= 0 && refs.length < 3) {
        refs.push({ en: sentences[i].en, zh: sentences[i].zh })
      }
    }
    this.setData({ referenceSentences: refs })
  },

  onToggleRef() { this.setData({ showRef: !this.data.showRef }) },
  onToggleGuide() { this.setData({ showGuide: !this.data.showGuide }) },
  onInput(e) { this.setData({ userSentence: e.detail.value }) },

  /** ★ 提交造句 → AI 批改 */
  async onSubmit() {
    var sentence = (this.data.userSentence || '').trim()
    if (!sentence) { wx.showToast({ title: '请输入句子', icon: 'none' }); return }

    this.setData({ grading: true })
    var targetWord = this.data.currentWord.word
    var refSentences = this.data.referenceSentences.map(function (s) { return s.en }).join(' | ')

    try {
      var res = await wx.cloud.callFunction({
        name: 'aiSentenceChallenge',
        data: {
          sentence: sentence,
          targetWords: [targetWord],
          articleTitle: (getApp().globalData.clozeArticleData || {}).title || '',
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
      console.log('[sentence] AI批改完成 | 单词:', targetWord, '| 分数:', feedback.score, '/10')
    } catch (e) {
      console.error('[sentence] 批改异常:', e)
      var errMsg = (e && e.errMsg) ? e.errMsg : (e && e.message) ? e.message : String(e)
      this.setData({
        grading: false,
        feedback: {
          correct: true, feedback: '批改失败：' + errMsg + '\n（请确认云函数 aiSentenceChallenge 已部署）',
          grammarErrors: [], wordUsage: '', suggestion: '', score: 6
        },
        totalScore: this.data.totalScore + 6
      })
    }
  },

  onRetry() { this.setData({ userSentence: '', feedback: null }) },

  /** ★ 跳过当前单词 */
  onSkip() {
    var next = this.data.currentIdx + 1
    if (next >= this.data.totalWords) {
      this.onFinish()
      return
    }
    this.setData({
      currentIdx: next,
      currentWord: this.data.allWords[next] || null,
      userSentence: '',
      feedback: null
    })
    this._loadCurrentReference(getApp().globalData.clozeArticleData || {})
    wx.showToast({ title: '已跳过', icon: 'none' })
  },

  /** ★ 下一个单词 */
  onNextWord() {
    var results = this.data.allResults.slice()
    results.push({
      word: this.data.currentWord.word,
      sentence: this.data.userSentence,
      score: this.data.feedback ? this.data.feedback.score : 0
    })

    var next = this.data.currentIdx + 1
    this.setData({
      currentIdx: next,
      currentWord: this.data.allWords[next] || null,
      userSentence: '',
      feedback: null,
      allResults: results
    })
    this._loadCurrentReference(getApp().globalData.clozeArticleData || {})
    wx.showToast({ title: '第 ' + (next + 1) + ' 个单词', icon: 'none' })
  },

  /** ★ 完成挑战 */
  onFinish() {
    var results = this.data.allResults.slice()
    results.push({
      word: this.data.currentWord.word,
      sentence: this.data.userSentence,
      score: this.data.feedback ? this.data.feedback.score : 0
    })

    var totalScore = this.data.totalScore
    var maxScore = results.length * 10
    var avgScore = Math.round(totalScore / results.length * 10) / 10

    var self = this
    wx.showModal({
      title: '🎉 造句挑战完成！',
      content: '共完成 ' + results.length + ' 个单词造句\n总分：' + totalScore + '/' + maxScore + '（平均 ' + avgScore + '/10）\n\n还想继续练习更多单词吗？',
      confirmText: '继续造句',
      cancelText: '进入对话',
      success: function (res) {
        if (res.confirm) {
          self._loadMoreWords(results)
        } else {
          self._finishAndContinue(results)
        }
      }
    })
  },

  /** ★ 加载更多单词继续造句 */
  _loadMoreWords(existingResults) {
    var usedWords = {}
    existingResults.forEach(function (r) { usedWords[r.word.toLowerCase()] = true })

    var dataManager = require('../../services/dataManager')
    var bankId = this.data.bankId
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var wordInfoMap = this._buildWordInfoMap()
    var app = getApp()

    var newWords = []
    for (var i = 0; i < unknownWords.length; i++) {
      var w = unknownWords[i]
      var word = (w.word || '').toLowerCase()
      if (usedWords[word] || !w.word || w.word.length < 4) continue
      var info = wordInfoMap[word] || {}
      var meaning = info.meaning || w.meaning || ''
      if (!meaning) { try { meaning = app.getWordMeaning(w.word) || '' } catch (e) {} }
      var pos = ''
      if (meaning) {
        var m = meaning.match(/^([a-z]+\.)\s*/i)
        if (m) { pos = m[1]; meaning = meaning.substring(m[0].length) }
      }
      newWords.push({
        word: w.word,
        phonetic: w.phonetic || info.phonetic || '',
        pos: pos,
        meaning: meaning,
        frequency: ''
      })
    }

    if (newWords.length === 0) {
      wx.showToast({ title: '词库单词已全部练习完', icon: 'none' })
      this._finishAndContinue(existingResults)
      return
    }

    var batch = newWords.slice(0, 12)
    this.setData({
      allWords: batch,
      totalWords: batch.length,
      currentIdx: 0,
      currentWord: batch[0],
      userSentence: '',
      feedback: null,
      allResults: existingResults
    })
    this._loadCurrentReference(getApp().globalData.clozeArticleData || {})
    wx.showToast({ title: '新增 ' + batch.length + ' 个单词', icon: 'none' })
  },

  /** ★ 保存到学习流并跳转对话 */
  _finishAndContinue(results) {
    if (this.data.sessionId) {
      learningSession.saveSentence(this.data.bankId, this.data.sessionId, results)
      console.log('[sentence] 学习流第4步完成，造句→情景对话')
      wx.navigateTo({
        url: '/pages/practice-dialogue/practice-dialogue?sessionId=' + this.data.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
      })
    } else {
      wx.navigateBack()
    }
  }
})
