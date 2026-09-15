/**
 * 极速自测 — 从当日复习单词中随机抽题，看英文选中文
 * 完全免费，不限次数，轻量快速
 */
const dataManager = require('../../services/dataManager')
const tts = require('../../services/ttsService')

/** Fisher-Yates 洗牌 */
function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 抽 N 个干扰项（从词库其它词中抽取 {zh, en} 对） */
function pickDistractors(correctWord, allQuizWords, poolWords, count = 3) {
  const seen = new Set()
  if (correctWord.meaning) seen.add(correctWord.meaning.trim())
  const pool = []
  for (const w of poolWords) {
    if (w.id === correctWord.id) continue
    const m = (w.meaning || '').trim()
    if (!m || seen.has(m)) continue
    seen.add(m)
    pool.push({ zh: m, en: w.word || '' })
  }
  const shuffled = shuffle(pool)
  return shuffled.slice(0, count)
}

/** 三档评价 */
const RATING = [
  { min: 10, icon: '🏆', title: '完美通关！', desc: '今日单词已全部拿下，你就是记忆王者！', cls: 'rating-god' },
  { min: 7,  icon: '🎉', title: '记忆达人！', desc: '继续加油，满分就在眼前！', cls: 'rating-good' },
  { min: 0,  icon: '🌱', title: '正在成长！', desc: '复习时多留意一下，下次会更好！', cls: 'rating-up' },
]

function getRating(correct, total) {
  const rate = total > 0 ? correct / total : 0
  if (rate >= 1) return RATING[0]
  if (rate >= 0.7) return RATING[1]
  return RATING[2]
}

Page({
  data: {
    // 状态: loading → quizzing → result
    phase: 'loading',
    // 答题
    words: [],
    questions: [],
    currentIndex: 0,
    currentQ: null,
    selectedIdx: -1,
    isCorrect: false,
    showFeedback: false,
    // 统计
    correctCount: 0,
    totalCount: 0,
    // 结果
    rating: null,
    elapsed: 0,
    // 空状态
    emptyMsg: '',
    emptyTitle: '',
  },

  _startTime: 0,
  _timer: null,

  onLoad(options) {
    this._part = options && options.part ? parseInt(options.part) : 0
    this._allScope = options && options.all === '1'  // ★ 词表"全部"模式进入：跨份取所有已学词
    this._bankId = (options && options.bankId) || ''
    this._markedMode = options && options.markedMode === '1'
    this._makeupTask = options && options.makeupTask === '1'  // ★ 补签任务模式（答完即补签）
    this._targetDate = (options && options.targetDate) || ''   // ★ 指定补签日期（日历点选），空则补最近断签日
    this._limit = options && options.limit ? parseInt(options.limit) : 0
    this.loadQuiz()
  },

  onUnload() {
    if (this._timer) clearInterval(this._timer)
    // ★ 修复（审计 UI域 G8）：清理反馈定时器（2.5s 跳题），防止页面卸载后仍对已卸载页面 setData + 播放
    if (this._feedbackTimer) clearTimeout(this._feedbackTimer)
    if (this._playTimer) clearTimeout(this._playTimer)
    // ★ 停止发音（审计 速刷域 G1）
    try { require('../../services/ttsService').stop() } catch (e) {}
  },

  loadQuiz() {
    this.setData({ phase: 'loading' })

    let quizWords = []
    let poolWords = []
    let emptyMsg = ''
    let emptyTitle = ''

    if (this._makeupTask) {
      // ★ 补签任务模式：当前词库全部已学单词抽题（不限份，保证能完成任务）
      const bankId = this._bankId || dataManager.getCurrentBankId()
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      const learnProgress = dataManager.getProgress(bankId)
      poolWords = unknownWords
      // ★ 修复（审计 S2）：只抽已学过的词（stage>0）
      quizWords = unknownWords.filter(w => learnProgress[w.id] && learnProgress[w.id].stage > 0)
      emptyTitle = '暂无已学单词'
      emptyMsg = '请先学习单词再来自测'
    } else if (this._markedMode) {
      // ★ 标记词自测模式：如果有 part 参数，只取该份的标记词；否则取所有份
      const bankId = this._bankId || dataManager.getCurrentBankId()
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      const progress = dataManager.getProgress(bankId)
      var filterPart = this._part
      quizWords = unknownWords.filter(function (w) {
        if (!progress[w.id] || !progress[w.id].marked) return false
        if (filterPart && w.part !== filterPart) return false
        return true
      })
      poolWords = unknownWords
      emptyTitle = '暂无难词本单词'
      emptyMsg = '在学习时点「加入难词本」标记单词后再来测吧'
    } else if (this._allScope) {
      // ★ 全部份自测（词表"全部"模式）：跨份取所有已学单词
      const bankId = this._bankId || dataManager.getCurrentBankId()
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      const learnProgress = dataManager.getProgress(bankId)
      poolWords = unknownWords
      quizWords = unknownWords.filter(w => learnProgress[w.id] && learnProgress[w.id].stage > 0)
      emptyTitle = '暂无已学单词'
      emptyMsg = '请先学习单词再来自测'
    } else if (this._part) {
      // ★ 自测模式：指定份的已学单词（仅临时检验，不写入学习数据）
      const bankId = this._bankId || dataManager.getCurrentBankId()
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      const learnProgress = dataManager.getProgress(bankId)
      poolWords = unknownWords
      // ★ 只取已学过的单词（stage>0，审计 S2：仅存在性会把 stage:0 未学词混入）
      quizWords = unknownWords.filter(w => w.part === this._part && learnProgress[w.id] && learnProgress[w.id].stage > 0)
      emptyTitle = '暂无已学单词'
      emptyMsg = '请先学习这一份的单词再来自测'
    } else {
      // 原模式：今日复习词
      const todayWords = dataManager.getTodayReviewedWords()
      quizWords = todayWords || []
      poolWords = quizWords
      const bankId = dataManager.getCurrentBankId()
      if (bankId) {
        try {
          const bank = require('../../utils/bankStorage').readBank(bankId)
          if (bank && bank.words && bank.words.length > poolWords.length) {
            poolWords = bank.words
          }
        } catch (e) {}
      }
      emptyTitle = '今日还没有复习记录'
      emptyMsg = '先完成今日复习再来测吧'
    }

    if (!quizWords || quizWords.length === 0) {
      this.setData({ phase: 'empty', emptyMsg, emptyTitle })
      return
    }

    // ★ 抽题：如有 limit 参数则限制数量，否则全部
    const maxCount = this._limit > 0 ? Math.min(this._limit, quizWords.length) : quizWords.length
    if (this._limit > 0 && quizWords.length < this._limit) {
      wx.showToast({ title: '已学单词不足，已选择全部 ' + quizWords.length + ' 个', icon: 'none' })
    }
    const pickedWords = shuffle(quizWords).slice(0, maxCount)

    // 为每题生成选项（每个选项带对应的英文单词）
    const questions = pickedWords.map(w => {
      const distractors = pickDistractors(w, pickedWords, poolWords, 3)
      const options = shuffle([
        { text: w.meaning, correct: true, en: w.word },
        ...distractors.map(d => ({ text: d.zh, correct: false, en: d.en }))
      ])
      return {
        word: w.word,
        phonetic: w.phonetic || '',
        meaning: w.meaning,
        options,
        wordObj: w
      }
    })

    this.setData({
      phase: 'quizzing',
      words: quizWords,
      questions,
      totalCount: questions.length,
      currentIndex: 0,
      currentQ: questions[0],
      selectedIdx: -1,
      isCorrect: false,
      showFeedback: false,
      correctCount: 0,
    })

    // 开始计时
    this._startTime = Date.now()
    this._timer = setInterval(() => {
      this.setData({ elapsed: Math.floor((Date.now() - this._startTime) / 1000) })
    }, 1000)

    // ★ 提速（用户反馈"读音读出来太慢"）：自测此前无任何预取，每题发音都要点击才走网络。
    //   开测即批量预取「播放链接」（批量查库 + 批量 getTempFileURL），切题时立即播放。
    //   ★ 成本约束：skipDownload:true 只取链接不下载 mp3；数量收敛到前 10 题；
    //     批量调用比逐词调用更省资源点（原逐词各 1 次 DB + 1 次取链接 → 这里各 1 次）。
    try {
      var preWords = questions.slice(0, 10).map(function (q) { return q.word }).filter(Boolean)
      if (preWords.length > 0) tts.preloadAndPrefetch(preWords, null, { skipDownload: true }).catch(function () {})
    } catch (e) {}

    // ★ 自动播放第一个单词发音
    this._playCurrentWord()
  },

  /** 选择选项 */
  onSelect(e) {
    const { idx } = e.currentTarget.dataset
    if (this.data.showFeedback) return // 防止重复点击

    const q = this.data.currentQ
    const selected = q.options[idx]
    const correct = selected.correct

    // ★ 学习事件流水（智能调度数据采集）：选择题的作答本身即一次回忆尝试，无需额外按钮
    try {
      require('../../services/reviewEventLog').log({
        wordId: q.id || q.wordId || q.word, word: q.word || '',
        bankId: this.data.currentBankId || '',
        rating: correct ? 1 : 0,
        stage: -1, due: 0, durationMs: 0, source: 'quiz'
      })
    } catch (e) {}

    this.setData({
      selectedIdx: idx,
      isCorrect: correct,
      showFeedback: true,
      correctCount: correct ? this.data.correctCount + 1 : this.data.correctCount
    })

    // ★ 反馈停留 2.5 秒后自动下一题
    this._feedbackTimer = setTimeout(() => this.nextQuestion(), 2500)
  },

  /** ★ 反馈期间点击屏幕提前跳过 */
  onSkipFeedback() {
    if (this.data.showFeedback && this._feedbackTimer) {
      clearTimeout(this._feedbackTimer)
      this._feedbackTimer = null
      this.nextQuestion()
    }
  },

  /** ★ 自动播放当前单词发音 */
  _playCurrentWord() {
    var q = this.data.currentQ
    if (q && q.word) {
      var word = q.word.replace(/\(.*?\)/g, '').replace(/[^\w\s'\-]/g, '').trim()
      if (word) {
        // ★ 修复（审计 速刷域 G1）：保存延时播放句柄，onUnload 清理（页面卸载后不再播放）
        if (this._playTimer) clearTimeout(this._playTimer)
        var self = this
        this._playTimer = setTimeout(function () { tts.playWord(word) }, 150)
      }
    }
    // ★ 提速：预取下一题（+后 3 题）的音频，切题时零等待
    try {
      var questions = this.data.questions || []
      var start = (this.data.currentIndex || 0) + 1
      var nextWords = []
      for (var i = start; i < Math.min(questions.length, start + 3); i++) {
        var nq = questions[i]
        if (nq && nq.word) nextWords.push(nq.word)
      }
      if (nextWords.length > 0) {
        tts.preloadAndPrefetch(nextWords, null, { skipDownload: true }).catch(function () {})
        tts.prefetchLocal(nextWords[0])   // ★ 下一题预落盘 → 本地播放、零延迟
      }
    } catch (e) {}
  },

  /** 下一题或显示结果 */
  nextQuestion() {
    const { currentIndex, totalCount } = this.data
    const nextIdx = currentIndex + 1

    if (nextIdx >= totalCount) {
      // 答题完毕
      if (this._timer) clearInterval(this._timer)
      // ★ 补签任务模式：答完 → 直接执行补签（不展示结果页，成功后弹窗返回）
      if (this._makeupTask) {
        this._finishMakeupTask()
        return
      }
      const elapsed = Math.floor((Date.now() - this._startTime) / 1000)
      const rating = getRating(this.data.correctCount, totalCount)
      this.setData({
        phase: 'result',
        rating,
        elapsed
      })
      return
    }

    this.setData({
      currentIndex: nextIdx,
      currentQ: this.data.questions[nextIdx],
      selectedIdx: -1,
      showFeedback: false
    })
    // ★ 自动播放下一个单词发音
    this._playCurrentWord()
  },

  /** ★ 补签任务完成：补指定日期（日历点选）或最近断签日期，成功弹窗后返回（中途退出不触发，不会补签） */
  _finishMakeupTask() {
    const info = dataManager.getMakeupInfo()
    // ★ 指定日期优先（日历点选补哪一天）；没有则补最近断签日（missedDays[0]）
    let dateStr = this._targetDate
    if (!dateStr) {
      dateStr = info.missedDays && info.missedDays[0]
    }
    if (!dateStr) {
      wx.showToast({ title: '暂无需补签', icon: 'none' })
      return
    }
    const r = dataManager.doMakeup(dateStr)
    if (r && r.success) {
      wx.showModal({
        title: '✅ 补签成功！',
        content: '连续打卡已恢复，本次补签已记录。',
        showCancel: false,
        confirmText: '好的',
        success: () => wx.navigateBack()
      })
    } else {
      wx.showToast({ title: (r && r.message) || '补签失败', icon: 'none' })
    }
  },

  /** 再来一次 */
  onRetry() {
    this.loadQuiz()
  },

  /** 返回首页 */
  onBackHome() {
    wx.navigateBack()
  },

  /** 播放发音 */
  onPlaySound(e) {
    var word = e.currentTarget.dataset.word
    if (word) tts.playWord(word, { throttle: true })
  },

  /** 获取当前题目的正确选项索引（用于反馈显示） */
  getCorrectIndex(q) {
    if (!q) return -1
    return q.options.findIndex(o => o.correct)
  }
})
