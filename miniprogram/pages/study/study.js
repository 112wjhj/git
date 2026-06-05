const studyService = require('../../services/studyService')
const ttsService = require('../../services/ttsService')

// 学习阶段定义 — 清晰的状态机
const PHASES = [
  { key: 'MICRO_1',  name: '第 1 组 · 5分钟学习', duration: 300, type: 'study' },
  { key: 'REVIEW_1', name: '第 1 组 · 微复习',    duration: 120, type: 'review' },
  { key: 'MICRO_2',  name: '第 2 组 · 5分钟学习', duration: 300, type: 'study' },
  { key: 'REVIEW_2', name: '第 2 组 · 微复习',    duration: 120, type: 'review' },
  { key: 'MICRO_3',  name: '第 3 组 · 5分钟学习', duration: 300, type: 'study' },
  { key: 'REVIEW_3', name: '第 3 组 · 微复习',    duration: 120, type: 'review' },
  { key: 'MICRO_4',  name: '第 4 组 · 5分钟学习', duration: 300, type: 'study' },
  { key: 'REVIEW_4', name: '第 4 组 · 微复习',    duration: 120, type: 'review' },
  { key: 'MICRO_5',  name: '第 5 组 · 5分钟学习', duration: 300, type: 'study' },
  { key: 'REVIEW_5', name: '第 5 组 · 微复习',    duration: 120, type: 'review' },
  { key: 'OVERALL',  name: '总体复习',            duration: 180, type: 'overall' },
  { key: 'DONE',     name: '完成',                duration: 0,   type: 'done' }
]

Page({
  data: {
    part: 1,
    phaseIndex: 0,
    stageTitle: PHASES[0].name,
    countdown: PHASES[0].duration,
    totalCycles: 5,
    studiedCount: 0,
    currentWord: null,
    flipped: false,
    showFinish: false,
    finishEmoji: '',
    finishTitle: '',
    finishDesc: '',
    timeline: [],

    // 内部
    allWords: [],        // 本份所有单词（完整列表）
    displayWords: [],    // 当前阶段显示的单词列表
    wordIndex: 0,
    forgottenWords: [],  // 本组忘记的词
    allForgotten: [],    // 所有组忘记的词（用于总体复习）
    progressPercent: 0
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
        allWords: words,
        displayWords: words,
        currentWord: words[0] || null,
        wordIndex: 0
      })
    } catch (err) {
      console.error('加载学习内容失败', err)
      getApp().showError('加载失败')
    }
    wx.hideLoading()
  },

  // ===== 单词操作 =====

  onPlaySound(e) {
    ttsService.playWord(e.currentTarget.dataset.word)
  },

  onFlipCard() {
    this.setData({ flipped: !this.data.flipped })
  },

  onRemember() {
    this.nextWord()
  },

  onForgot() {
    const { currentWord, forgottenWords, allForgotten } = this.data
    forgottenWords.push(currentWord)
    allForgotten.push(currentWord)
    this.setData({ forgottenWords, allForgotten })
    this.nextWord()
  },

  nextWord() {
    const { displayWords, wordIndex, phaseIndex } = this.data
    const next = wordIndex + 1

    if (next >= displayWords.length || displayWords.length === 0) {
      this.advancePhase()
      return
    }

    const pct = Math.round((next / displayWords.length) * 100)
    this.setData({
      wordIndex: next,
      currentWord: displayWords[next],
      flipped: false,
      studiedCount: this.data.studiedCount + 1,
      progressPercent: pct
    })
  },

  // ===== 阶段推进 =====

  onTimerFinish() {
    this.advancePhase()
  },

  advancePhase() {
    const { phaseIndex } = this.data
    const nextIdx = phaseIndex + 1

    if (nextIdx >= PHASES.length) {
      this.finishStudy()
      return
    }

    const nextPhase = PHASES[nextIdx]

    if (nextPhase.type === 'review') {
      // 微复习阶段：只看忘记的词
      const forgotten = this.data.forgottenWords
      this.setData({
        phaseIndex: nextIdx,
        stageTitle: nextPhase.name,
        countdown: nextPhase.duration,
        displayWords: forgotten.length > 0 ? forgotten : this.data.allWords.slice(0, 1),
        wordIndex: 0,
        currentWord: (forgotten.length > 0 ? forgotten : this.data.allWords.slice(0, 1))[0],
        flipped: false,
        forgottenWords: [],
        progressPercent: 0
      })
    } else if (nextPhase.type === 'overall') {
      // 总体复习：回顾所有词 + 忘记的词优先
      const allForgotten = this.data.allForgotten
      const allWords = this.data.allWords
      // 忘记的词放前面，记住的词放后面
      const forgottenIds = new Set(allForgotten.map(w => w._id))
      const forgottenWords = allWords.filter(w => forgottenIds.has(w._id))
      const rememberedWords = allWords.filter(w => !forgottenIds.has(w._id))
      const overallWords = [...forgottenWords, ...rememberedWords]

      this.setData({
        phaseIndex: nextIdx,
        stageTitle: nextPhase.name,
        countdown: nextPhase.duration,
        displayWords: overallWords,
        wordIndex: 0,
        currentWord: overallWords[0] || null,
        flipped: false,
        progressPercent: 0
      })
    } else if (nextPhase.type === 'study') {
      // 下一组学习
      this.setData({
        phaseIndex: nextIdx,
        stageTitle: nextPhase.name,
        countdown: nextPhase.duration,
        displayWords: this.data.allWords,
        wordIndex: 0,
        currentWord: this.data.allWords[0] || null,
        flipped: false,
        forgottenWords: [],
        progressPercent: 0
      })
    }
  },

  async finishStudy() {
    try {
      const res = await studyService.completeSession({
        part: this.data.part,
        type: 'initial',
        words: this.data.allWords,
        completed: true
      })

      const timeline = (res && res.timeline) || []
      const first = timeline[0]
      let desc = '12小时后系统会自动提醒您再次复习'
      if (first) {
        const hour = new Date(first.time).getHours()
        const min = new Date(first.time).getMinutes()
        desc = `今晚 ${hour}:${String(min).padStart(2, '0')} 进行 12小时复习`
      }

      this.setData({
        showFinish: true,
        finishEmoji: '🎉',
        finishTitle: '本轮学习完成！',
        finishDesc: desc,
        timeline
      })
    } catch (err) {
      console.error('保存学习记录失败', err)
      this.setData({
        showFinish: true,
        finishEmoji: '✅',
        finishTitle: '学习完成！',
        finishDesc: '12小时后回来复习哦'
      })
    }
  },

  onFinishConfirm() {
    wx.redirectTo({ url: '/pages/home/home' })
  }
})
