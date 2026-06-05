const studyService = require('../../services/studyService')
const ttsService = require('../../services/ttsService')

Page({
  data: {
    part: 1,
    stageTitle: '第 1 组 · 5分钟学习',
    countdown: 300,
    currentCycle: 1,
    totalCycles: 5,
    studiedCount: 0,
    currentWord: null,
    flipped: false,
    showFinish: false,
    finishEmoji: '',
    finishTitle: '',
    finishDesc: '',
    // 内部状态
    sessionWords: [],
    wordIndex: 0,
    forgottenWords: [],
    sessionType: 'micro', // micro | review | overall
  },

  onLoad(options) {
    const part = parseInt(options.part || '1')
    this.setData({ part })
    this.loadSession(part)
  },

  async loadSession(part) {
    wx.showLoading({ title: '准备学习内容...' })
    try {
      const words = await studyService.getPartWords(part)
      this.setData({
        sessionWords: words,
        currentWord: words[0] || null,
        wordIndex: 0
      })
      this.startTimer()
    } catch (err) {
      console.error('加载学习内容失败', err)
      wx.showToast({ title: '加载失败', icon: 'none' })
    }
    wx.hideLoading()
  },

  startTimer() {
    // 倒计时由 countdown-timer 组件管理
  },

  onPlaySound(e) {
    const word = e.currentTarget.dataset.word
    ttsService.playWord(word)
  },

  onFlipCard() {
    this.setData({ flipped: !this.data.flipped })
  },

  onRemember() {
    // 记得了 → 下一个
    this.nextWord()
  },

  onForgot() {
    const { currentWord, forgottenWords } = this.data
    forgottenWords.push(currentWord)
    this.setData({ forgottenWords })
    this.nextWord()
  },

  nextWord() {
    const { wordIndex, sessionWords } = this.data
    const nextIdx = wordIndex + 1
    if (nextIdx >= sessionWords.length) {
      this.onCycleComplete()
      return
    }
    this.setData({
      wordIndex: nextIdx,
      currentWord: sessionWords[nextIdx],
      flipped: false,
      studiedCount: nextIdx
    })
  },

  onTick(e) {
    // 倒计时更新
  },

  onTimerFinish() {
    // 当前组时间到
    this.onCycleComplete()
  },

  async onCycleComplete() {
    const { currentCycle, totalCycles, sessionType } = this.data

    if (currentCycle < totalCycles) {
      // 进入微复习或下一组
      if (sessionType === 'micro') {
        this.setData({
          stageTitle: `微复习 · 回顾刚才的单词`,
          countdown: 120,
          sessionType: 'micro-review'
        })
        // 微复习：只看不记得的词
        if (this.data.forgottenWords.length > 0) {
          this.setData({
            sessionWords: this.data.forgottenWords,
            wordIndex: 0,
            currentWord: this.data.forgottenWords[0],
            flipped: false
          })
        } else {
          // 没有不记得的 → 直接下一组
          this.nextCycle()
        }
      } else if (sessionType === 'micro-review') {
        this.nextCycle()
      }
    } else {
      // 5组完成 → 总体复习
      if (sessionType === 'overall') {
        // 学习完成
        await this.saveSession()
        this.setData({
          showFinish: true,
          finishEmoji: '🎉',
          finishTitle: '本轮学习完成！',
          finishDesc: '30分钟后可以复习巩固\n12小时后系统会自动提醒您再次复习'
        })
      } else {
        this.setData({
          stageTitle: '总体复习 · 30分钟总复习',
          countdown: 180,
          sessionType: 'overall',
          currentCycle: 1
        })
        this.setData({
          sessionWords: this.data.sessionWords,
          wordIndex: 0,
          currentWord: this.data.sessionWords[0],
          flipped: false
        })
      }
    }
  },

  nextCycle() {
    const nextCycle = this.data.currentCycle + 1
    this.setData({
      currentCycle: nextCycle,
      stageTitle: `第 ${nextCycle} 组 · 5分钟学习`,
      countdown: 300,
      sessionType: 'micro',
      forgottenWords: [],
      wordIndex: 0,
      currentWord: this.data.sessionWords[0],
      flipped: false
    })
  },

  async saveSession() {
    try {
      await studyService.completeSession({
        part: this.data.part,
        type: 'initial',
        words: this.data.sessionWords,
        completed: true
      })
    } catch (err) {
      console.error('保存学习记录失败', err)
    }
  },

  onFinishConfirm() {
    wx.redirectTo({ url: '/pages/home/home' })
  }
})
