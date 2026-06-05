const studyService = require('../../services/studyService')
const ttsService = require('../../services/ttsService')

Page({
  data: {
    mode: 'reviewing', // reviewing | done | empty
    reviewTitle: '12小时复习',
    reviewType: '12h',
    part: 1,
    words: [],
    currentWord: null,
    wordIndex: 0,
    totalCount: 0,
    reviewedCount: 0,
    remainingCount: 0,
    progressPercent: 0,
    flipped: false,
    nextReviewTime: ''
  },

  onLoad(options) {
    const type = options.type || '12h'
    const part = parseInt(options.part || '1')
    this.setData({ reviewType: type, part })
    this.setReviewTitle(type)
    this.loadReviewWords(type, part)
  },

  setReviewTitle(type) {
    const titles = {
      '12h': '12小时复习',
      '48h': '48小时复习',
      '96h': '96小时复习',
      '192h': '192小时复习'
    }
    this.setData({ reviewTitle: titles[type] || '复习' })
  },

  async loadReviewWords(type, part) {
    wx.showLoading({ title: '准备复习...' })
    try {
      const words = await studyService.getReviewWords(type, part)
      if (!words || words.length === 0) {
        this.setData({ mode: 'empty' })
      } else {
        const nextTime = studyService.getNextReviewLabel(type)
        this.setData({
          mode: 'reviewing',
          words: words,
          totalCount: words.length,
          remainingCount: words.length,
          currentWord: words[0],
          nextReviewTime: nextTime
        })
      }
    } catch (err) {
      console.error('加载复习内容失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    wx.hideLoading()
  },

  onPlaySound(e) {
    const word = e.currentTarget.dataset.word
    ttsService.playWord(word)
  },

  onFlipCard() {
    this.setData({ flipped: !this.data.flipped })
  },

  onRemember() {
    this.advanceWord(true)
  },

  onForgot() {
    this.advanceWord(false)
  },

  async advanceWord(remembered) {
    const { wordIndex, words, reviewedCount, totalCount, currentWord, reviewType } = this.data
    const nextIdx = wordIndex + 1

    // 记录复习结果
    try {
      await studyService.recordReview(currentWord._id, reviewType, remembered)
    } catch (err) {
      console.error('记录复习失败', err)
    }

    if (nextIdx >= totalCount) {
      this.setData({
        mode: 'done',
        reviewedCount: reviewedCount + 1,
        remainingCount: 0,
        progressPercent: 100
      })
      return
    }

    this.setData({
      wordIndex: nextIdx,
      currentWord: words[nextIdx],
      reviewedCount: reviewedCount + 1,
      remainingCount: totalCount - nextIdx - 1,
      progressPercent: Math.round(((nextIdx) / totalCount) * 100),
      flipped: false
    })
  },

  onBackHome() {
    wx.redirectTo({ url: '/pages/home/home' })
  }
})
