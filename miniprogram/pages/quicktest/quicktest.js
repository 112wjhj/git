/**
 * 极速自测 — 从当日复习单词中随机抽题，看英文选中文
 * 完全免费，不限次数，轻量快速
 */
const dataManager = require('../../services/dataManager')

/** Fisher-Yates 洗牌 */
function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 抽 N 个干扰项（从词库其它词中抽取 meaning） */
function pickDistractors(correctWord, allQuizWords, poolWords, count = 3) {
  // 候选池：词库中所有非正确单词的 meaning，去重
  const seen = new Set()
  // 先把正确答案的释义加入去重集合，防止干扰项和正确答案相同
  if (correctWord.meaning) seen.add(correctWord.meaning.trim())
  const pool = []
  for (const w of poolWords) {
    if (w.id === correctWord.id) continue
    const m = (w.meaning || '').trim()
    if (!m || seen.has(m)) continue
    seen.add(m)
    pool.push(m)
  }
  // 打乱取前 count 个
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
    this._bankId = (options && options.bankId) || ''
    this._markedMode = options && options.markedMode === '1'
    this.loadQuiz()
  },

  onUnload() {
    if (this._timer) clearInterval(this._timer)
  },

  loadQuiz() {
    this.setData({ phase: 'loading' })

    let quizWords = []
    let poolWords = []
    let emptyMsg = ''
    let emptyTitle = ''

    if (this._markedMode) {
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
      emptyTitle = '暂无标记词'
      emptyMsg = '在学习时点击"没印象"标记单词后再来测吧'
    } else if (this._part) {
      // ★ 自测模式：指定份的全部单词（仅临时检验，不写入学习数据）
      const bankId = this._bankId || dataManager.getCurrentBankId()
      // 优先从 unknown_words 读（筛选时存，study/wordlist 都用这个，保证存在）
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      quizWords = unknownWords.filter(w => w.part === this._part)
      poolWords = unknownWords
      // 兜底：从完整词库读
      if (quizWords.length === 0) {
        try {
          const raw = wx.getStorageSync('qb_bank_' + bankId)
          if (raw) {
            const bank = JSON.parse(raw)
            if (bank && bank.words) {
              poolWords = bank.words
              quizWords = bank.words.filter(w => w.part === this._part)
            }
          }
        } catch (e) {}
      }
      emptyTitle = '该份暂无单词数据'
      emptyMsg = '请先在词表加载该份'
    } else {
      // 原模式：今日复习词
      const todayWords = dataManager.getTodayReviewedWords()
      quizWords = todayWords || []
      poolWords = quizWords
      const bankId = dataManager.getCurrentBankId()
      if (bankId) {
        try {
          const raw = wx.getStorageSync('qb_bank_' + bankId)
          if (raw) {
            const bank = JSON.parse(raw)
            if (bank && bank.words && bank.words.length > poolWords.length) {
              poolWords = bank.words
            }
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

    // ★ 抽题：整份自测全部测，不限数量
    const maxCount = quizWords.length
    const pickedWords = shuffle(quizWords).slice(0, maxCount)

    // 为每题生成选项
    const questions = pickedWords.map(w => {
      const distractors = pickDistractors(w, pickedWords, poolWords, 3)
      const options = shuffle([
        { text: w.meaning, correct: true },
        ...distractors.map(d => ({ text: d, correct: false }))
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
  },

  /** 选择选项 */
  onSelect(e) {
    const { idx } = e.currentTarget.dataset
    if (this.data.showFeedback) return // 防止重复点击

    const q = this.data.currentQ
    const selected = q.options[idx]
    const correct = selected.correct

    this.setData({
      selectedIdx: idx,
      isCorrect: correct,
      showFeedback: true,
      correctCount: correct ? this.data.correctCount + 1 : this.data.correctCount
    })

    // 800ms 后自动下一题
    setTimeout(() => this.nextQuestion(), 800)
  },

  /** 下一题或显示结果 */
  nextQuestion() {
    const { currentIndex, totalCount } = this.data
    const nextIdx = currentIndex + 1

    if (nextIdx >= totalCount) {
      // 答题完毕，显示结果
      if (this._timer) clearInterval(this._timer)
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
    const word = e.currentTarget.dataset.word
    if (word) {
      const tts = require('../../services/ttsService')
      tts.playWord(word)
    }
  },

  /** 获取当前题目的正确选项索引（用于反馈显示） */
  getCorrectIndex(q) {
    if (!q) return -1
    return q.options.findIndex(o => o.correct)
  }
})
