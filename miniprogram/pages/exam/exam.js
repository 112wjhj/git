const wordService = require('../../services/wordService')
const studyService = require('../../services/studyService')
const ttsService = require('../../services/ttsService')

Page({
  data: {
    mode: 'testing',
    bankId: '',
    wordBank: null,
    words: [],
    currentIndex: 0,
    totalWords: 0,
    progressPercent: 0,
    currentWord: null,
    knownIds: [],
    unknownIds: [],
    knownCount: 0,
    unknownCount: 0,
    wordsPerPart: 0
  },

  onLoad(options) {
    const bankId = options.bankId
    this.setData({ bankId })
    this.loadWords(bankId)
  },

  async loadWords(bankId) {
    wx.showLoading({ title: '加载词库...' })
    try {
      const bank = await wordService.getWordBank(bankId)
      const words = await wordService.getWordsByBank(bankId)
      this.setData({
        wordBank: bank,
        words: words,
        totalWords: words.length,
        currentWord: words[0] || null
      })
    } catch (err) {
      console.error('加载词库失败', err)
      getApp().showError('加载失败')
    }
    wx.hideLoading()
  },

  onPlaySound(e) {
    ttsService.playWord(e.currentTarget.dataset.word)
  },

  onKnown() {
    const { currentIndex, words, knownIds } = this.data
    knownIds.push(words[currentIndex]._id)
    this.setData({ knownIds })
    this.nextWord()
  },

  onForgot() {
    const { currentIndex, words, unknownIds } = this.data
    unknownIds.push(words[currentIndex]._id)
    this.setData({ unknownIds })
    this.nextWord()
  },

  nextWord() {
    const nextIndex = this.data.currentIndex + 1
    if (nextIndex >= this.data.totalWords) {
      this.finishExam()
      return
    }
    this.setData({
      currentIndex: nextIndex,
      currentWord: this.data.words[nextIndex],
      progressPercent: Math.round((nextIndex / this.data.totalWords) * 100)
    })
  },

  async finishExam() {
    wx.showLoading({ title: '生成学习计划...' })
    try {
      const { bankId, wordBank, words, knownIds, unknownIds } = this.data
      await studyService.initStudyPlan(bankId, wordBank.name, words, knownIds, unknownIds)
      const unknownCount = unknownIds.length
      this.setData({
        mode: 'result',
        knownCount: knownIds.length,
        unknownCount,
        wordsPerPart: unknownCount > 0 ? Math.ceil(unknownCount / 10) : 0
      })
    } catch (err) {
      console.error('初始化学习计划失败', err)
      getApp().showError('初始化失败')
    }
    wx.hideLoading()
  },

  onStartStudy() {
    wx.switchTab({ url: '/pages/home/home' })
  }
})
