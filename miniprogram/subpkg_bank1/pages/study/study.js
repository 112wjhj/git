const dataManager = require('../../../services/dataManager')
const ttsService = require('../../../services/ttsService')
const wordBanks = require('../../../services/wordBanks')
const sylMap = require('../../services/syllables')
const exampleLookup = require('../../../utils/exampleLookup')
const aiArticleService = require('../../../services/aiArticleService')
const membershipService = require('../../../services/membershipService')

// ★ 造句功能：标记词阈值
const SENTENCE_THRESHOLD = 15
const SENTENCE_THRESHOLD_2 = 20

/**
 * 流式学习：5分钟背 + 2分钟微复习循环，单词不重复
 * 30分钟倒计时仅作参考提示，不强制推进
 */
const STUDY_DURATION  = 300
const REVIEW_DURATION = 120
const TOTAL_DURATION  = 1800

function formatTime(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** 从释义中提词性 */
function parsePos(raw) {
  if (!raw) return ''
  const m = raw.trim().match(/^([a-z]+\.)\s*/i)
  return m ? m[1] : ''
}

/** 编辑距离 */
function editDist(a, b) {
  const m = a.length, n = b.length
  if (m === 0) return n; if (n === 0) return m
  let prev = []; for (let j = 0; j <= n; j++) prev[j] = j
  let curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

/** 最长公共子序列长度 */
function lcsLen(a, b) {
  const m = a.length, n = b.length
  let prev = new Array(n + 1).fill(0)
  for (let i = 1; i <= m; i++) {
    const curr = new Array(n + 1)
    curr[0] = 0
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1])
    }
    prev = curr
  }
  return prev[n]
}

/** Jaccard 相似度 */
function jaccard(setA, setB) {
  const a = new Set(setA), b = new Set(setB)
  let intersect = 0
  for (const x of a) { if (b.has(x)) intersect++ }
  const union = a.size + b.size - intersect
  return union === 0 ? 0 : intersect / union
}

/** 缺音节表时的兜底分词（简单规则） */
function guessSyllables(word) {
  if (!word || word.length < 2) return word
  const w = word.toLowerCase()
  const vowels = 'aeiouy'
  const parts = []
  let i = 0
  while (i < w.length) {
    let seg = w[i++]
    while (i < w.length && vowels.indexOf(w[i]) === -1) seg += w[i++]
    while (i < w.length && vowels.indexOf(w[i]) >= 0) seg += w[i++]
    if (i < w.length && vowels.indexOf(w[i]) === -1) seg += w[i++]
    parts.push(seg)
  }
  return parts.length <= 1 ? word : parts.join('-')
}

Page({
  data: {
    part: 1,
    groupIndex: 1,
    phaseLabel: '学习',
    stageTitle: '',
    countdownText: '05:00',
    totalTimeText: '30:00',
    currentWord: null,
    wordIndex: 0,
    localTotal: 0,
    globalProgress: 0,
    showMeaning: false,
    showFinish: false,
    finishTitle: '',
    finishDesc: '',
    exampleLoading: true,  // 例句是否正在加载
    upcomingReviews: [],
    markedHint: '',    // 标记词提示
    confusables: [],    // 当前单词易混词
    exampleEn: '',      // 当前单词例句（英文）
    exampleZh: '',      // 当前单词例句（中文）
    exampleLoading: true,
    azIndex: [],
    activeLetter: '',
    // ★ AI 造句功能
    aiSentenceWords: [],
    showSentenceConfirm: false,
    articleStatus: '',
    articleBannerText: '',
    articleBannerHidden: false,
    grammarHintText: '',
  },

  _allWords: [],
  _cursor: 0,
  _groupStart: 0,
  _displayWords: [],
  _localIdx: 0,
  _phase: '',
  _phaseTimer: null,
  _totalTimer: null,
  _phaseRemaining: 0,
  _totalRemaining: 0,
  _phaseDone: false,
  _totalTimeUp: false,
  _studyMax: 0,
  _sessionStart: 0,
  _prefixIndex: null,
  SAVE_KEY: '',

  onLoad(options) {
    console.log('===== [study debug] onLoad 开始 =====')
    console.log('[study debug] options:', JSON.stringify(options))
    const part = parseInt(options.part || '1')
    const bankId = dataManager.getCurrentBankId() || ''
    console.log('[study debug] part:', part, 'bankId:', bankId || '(空)')
    if (!bankId) {
      dataManager.debugStorageState()
      console.error('[study debug] bankId 为空！页面将无法加载数据')
    }
    this.SAVE_KEY = `qb_study_save_${bankId}_${part}`
    this.setData({ part })
    this.loadWords(part)
    console.log('[study debug] _examples 状态:', !!this._examples)
    this._initConfusableIndex()
    // ★ 检查未完成的生成任务
    this._checkPendingGenerate()
  },

  onHide() { this.saveProgress(); this._commitStudiedWords() },
  onUnload() { this.saveProgress(); this._commitStudiedWords(); this.stopAllTimers() },

  loadWords(part) {
    const bankId = dataManager.getCurrentBankId()
    const words = dataManager.getUnknownWords()
    const progress = dataManager.getProgress()
    console.log('[study debug] loadWords — bankId:', bankId,
      'unknownWords:', (words || []).length,
      'progressKeys:', Object.keys(progress).length)

    // _allWords 保留全量（含已学词），保证 restoreProgress 索引一致
    const partWords = (words || []).filter(w => w.part === part)
    console.log('[study debug] part:', part, 'partWords:', partWords.length)

    // 增强诊断：如果 partWords 为空，输出更多信息
    if (!partWords || partWords.length === 0) {
      console.error('[study debug] partWords 为空！')
      console.log('[study debug] 所有 word.part 分布:',
        (words || []).reduce((acc, w) => {
          acc['part' + w.part] = (acc['part' + w.part] || 0) + 1
          return acc
        }, {}))
      console.log('[study debug] 请求的 part:', part)
      dataManager.debugStorageState()
      wx.showToast({ title: '该份没有单词', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    // 检查是否全部已学完
    const unstudied = partWords.filter(w => {
      const wp = progress[w.id]
      return !wp || wp.stage < 2
    })
    if (unstudied.length === 0) {
      wx.showToast({ title: '该份已全部学完', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }
    // 从本地音节表补充 syllables 字段
    this._enrichWords(partWords)
    const sylCnt = partWords.filter(w => w.syllables).length
    console.log('[study] 音节覆盖率:', sylCnt + '/' + partWords.length)
    if (partWords[1]) console.log('[study] 示例:', partWords[1].word, '→', partWords[1].syllables || '(无)')
    this._allWords = partWords  // 全量列表，索引稳定
    // 构建 A-Z 首字母索引
    this._buildAZIndex()
    // 补充标记状态
    const prog = dataManager.getProgress()
    for (const w of this._allWords) {
      w.marked = !!(prog[w.id] && prog[w.id].marked)
    }
    this._sessionStart = Date.now()

    // 尝试恢复上次进度
    if (this.restoreProgress()) return

    // 新鲜开始：跳过已学完的词，从未学第一个开始
    this._cursor = 0
    while (this._cursor < this._allWords.length) {
      const wp = prog[this._allWords[this._cursor].id]
      if (wp && wp.stage >= 2) { this._cursor++ } else { break }
    }
    this._groupStart = this._cursor
    this.startTotalTimer()
    this.enterStudy()
    // 预取单词音频链接
    const wordsToPrefetch = this._allWords.map(w => w.word)
    ttsService.prefetchTempUrls(wordsToPrefetch).catch(() => {})
  },

  /** 更新当前单词例句 — 统一按词查询云函数 */
  _updateCurrentExample() {
    const cw = this.data.currentWord
    if (!cw || !cw.word) {
      this.setData({ exampleEn: '', exampleZh: '' })
      return
    }
    // 先清空（避免显示上一个单词的例句）
    this.setData({ exampleEn: '', exampleZh: '' })
    // 异步按需查询（不阻塞 UI）
    exampleLookup.fetchExample(cw.word).then(({ en, zh }) => {
      // 确保仍然是同一个单词（防止快速翻页时例句错位）
      if (this.data.currentWord && this.data.currentWord.word === cw.word) {
        this.setData({ exampleEn: en, exampleZh: zh })
      }
    }).catch(() => {})
  },

  /** 从本地音节表补充 syllables */
  _enrichWords(partWords) {
    for (const pw of partWords) {
      if (!pw.syllables) {
        if (sylMap[pw.word]) {
          pw.syllables = sylMap[pw.word]
        } else {
          pw.syllables = guessSyllables(pw.word)
        }
      }
    }
  
},

  /** 异步加载完整词库索引，用于易混词检测 */
  async _initConfusableIndex() {
    const bankId = dataManager.getCurrentBankId()
    if (!bankId) return
    const cached = await dataManager.getBank(bankId)
    if (cached && cached.words) {
      this._buildPrefixIndex(cached.words)
      this._refreshCurrentConfusables()
      return
    }
    try {
      const bank = await wordBanks.getBank(bankId)
      if (bank && bank.words) {
        this._buildPrefixIndex(bank.words)
        this._refreshCurrentConfusables()
      }
    } catch (e) {}
  },

  _buildPrefixIndex(words) {
    const idx = {}
    for (const w of words) {
      if (!w.word || w.word.length < 2) continue
      const key = w.word.substring(0, 2).toLowerCase()
      if (!idx[key]) idx[key] = []
      idx[key].push(w)
    }
    this._prefixIndex = idx
  },

  _findConfusables(word) {
    if (!word || !this._prefixIndex || word.length < 2) return []
    if (word.length <= 5) return []

    const w = word.toLowerCase(), len = w.length
    const key = w.substring(0, 2)
    const candidates = this._prefixIndex[key] || []
    const results = []

    const maxLenDiff = len >= 8 ? 5 : 3
    const maxShow = len >= 8 ? 5 : 3

    const cw = this.data.currentWord
    const mySyl = (cw && cw.syllables ? cw.syllables : guessSyllables(word)).split('-').filter(Boolean)
    const myMeaningRaw = (cw && cw.meaning ? cw.meaning : '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean)

    for (const item of candidates) {
      const iw = (item.word || '').toLowerCase()
      if (iw === w || iw.length < 2) continue
      if (Math.abs(iw.length - len) > maxLenDiff) continue

      const dist = editDist(w, iw)
      if (dist < 1 || dist > (len >= 8 ? 4 : 3)) continue

      let score = 0
      if (dist === 1) score += 2
      else if (dist === 2) score += 1.5
      else if (dist <= 3) score += 1

      const lcs = lcsLen(w, iw)
      if (lcs >= len - 1) score += 1
      else if (lcs >= len - 2 && dist <= 2) score += 0.5

      if (w[0] === iw[0]) score += 0.5
      if (w[w.length - 1] === iw[iw.length - 1]) score += 0.5

      const itemSyl = (item.syllables || guessSyllables(item.word)).split('-').filter(Boolean)
      if (mySyl.length > 1 && itemSyl.length > 1 && jaccard(mySyl, itemSyl) >= 0.3) score += 1

      if (myMeaningRaw.length > 1) {
        const imw = (item.meaning || '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean)
        if (imw.length > 1 && jaccard(myMeaningRaw, imw) >= 0.2) score += 0.5
      }

      if (score >= 2) {
        let brief = (item.meaning || '').trim().replace(/^[a-z]+\.\s*/i, '')
        const s1 = brief.indexOf('；'), s2 = brief.indexOf('; ')
        const cut = (s1 >= 0 && s2 >= 0) ? Math.min(s1, s2) : (s1 >= 0 ? s1 : s2)
        if (cut > 0) brief = brief.substring(0, cut)
        results.push({ word: item.word, brief, score })
      }
    }
    results.sort((a, b) => b.score - a.score)
    return results.slice(0, maxShow)
  },

  _refreshCurrentConfusables() {
    const cw = this.data.currentWord
    if (!cw || !cw.word) { this.setData({ confusables: [] }); return }
    const cf = this._findConfusables(cw.word)
    this.setData({ confusables: cf })
  },

  /** 构建 A-Z 首字母索引 */
  _buildAZIndex: function () {
    var words = this._allWords || []
    if (!words || words.length === 0) return
    var index = []
    var seen = {}
    for (var i = 0; i < words.length; i++) {
      var w = words[i]
      var word = (w.word || '').toLowerCase()
      if (!word) continue
      var letter = word.charAt(0)
      if (letter >= 'a' && letter <= 'z' && !seen[letter]) {
        seen[letter] = true
        index.push(letter.toUpperCase())
      }
    }
    this.setData({ azIndex: index })
  },

  /** A-Z 索引点击 */
  onAZTap: function (e) {
    var letter = e.currentTarget.dataset.letter
    if (!letter) return
    this.setData({ activeLetter: letter })
    var targetIndex = -1
    for (var i = 0; i < this._allWords.length; i++) {
      var w = this._allWords[i]
      var word = (w.word || '').toLowerCase()
      if (word.charAt(0) === letter.toLowerCase()) {
        targetIndex = i
        break
      }
    }
    if (targetIndex >= 0) {
      this._jumpToAZWord(targetIndex)
    }
  },

  /** 跳转到 A-Z 索引指定的单词 */
  _jumpToAZWord: function (targetIndex) {
    if (targetIndex < 0 || targetIndex >= this._allWords.length) return
    // 更新 _cursor 和 _localIdx
    this._cursor = targetIndex
    this._localIdx = 0
    this._displayWords = this._allWords.slice(targetIndex)
    var w = this._allWords[targetIndex]

    var gi = Math.max(1, Math.ceil((this._cursor + 1) / Math.ceil(this._allWords.length / 5)))
    this.setData({
      phaseLabel: this._phase === 'review' ? '微复习' : '学习',
      stageTitle: '第 ' + gi + ' 组 · ' + (this._phase === 'review' ? '2分钟复习' : '5分钟学习'),
      currentWord: w,
      wordIndex: 0,
      localTotal: this._displayWords.length,
      showMeaning: false,
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
  },

  /** 保存学习进度到 storage */
  saveProgress() {
    if (this._phase === 'done' || this.data.showFinish) return
    if (!this._allWords || !this._allWords.length) return
    // 即使 cursor=0，只要已经开始学习（phase 已设）就保存
    if (!this._phase && this._cursor === 0) return
    try {
      wx.setStorageSync(this.SAVE_KEY, {
        cursor: this._cursor || 0,
        phase: this._phase || '',
        phaseRemaining: this._phaseRemaining || 0,
        totalRemaining: this._totalRemaining || 0,
        localIdx: this._localIdx || 0,
        groupStart: this._groupStart || 0,
        sessionStart: this._sessionStart || Date.now(),
        part: this.data.part
      })
    } catch (e) {}
  },

  /** 恢复上次学习进度 */
  restoreProgress() {
    try {
      const saved = wx.getStorageSync(this.SAVE_KEY)
      if (!saved || saved.part !== this.data.part) return false
      if (!saved.phase || saved.phase === 'done') return false
      if (!this._allWords || !this._allWords.length) return false

      // 检查边界：cursor 不能超过总数
      let cursor = saved.cursor || 0
      if (cursor >= this._allWords.length) cursor = 0

      let localIdx = saved.localIdx || 0
      let groupStart = saved.groupStart || 0

      const phase = saved.phase
      let displayWords
      if (phase === 'review') {
        displayWords = this._allWords.slice(groupStart, cursor)
      } else {
        displayWords = this._allWords.slice(cursor)
      }
      if (!displayWords || displayWords.length === 0) return false
      if (localIdx >= displayWords.length) localIdx = 0

      this._cursor = cursor
      this._phase = phase
      this._phaseDone = false
      this._localIdx = localIdx
      this._groupStart = groupStart
      this._displayWords = displayWords
      // 恢复会话起始时间；跨天时由 loadWords 已设为 Date.now()，此处覆盖为保存值
      // 保证同日续学单词的 firstStudyAt 一致
      this._sessionStart = saved.sessionStart || this._sessionStart

      const gi = Math.max(1, Math.ceil((cursor + 1) / Math.ceil(this._allWords.length / 5)))

      this.setData({
        phaseLabel: phase === 'review' ? '微复习' : '学习',
        stageTitle: `第 ${gi} 组 · ${phase === 'review' ? '2分钟复习' : '5分钟学习'}`,
        countdownText: formatTime(saved.phaseRemaining || 0),
        totalTimeText: formatTime(saved.totalRemaining || 0),
        currentWord: displayWords[localIdx],
        showMeaning: false,
        wordIndex: localIdx,
        localTotal: displayWords.length,
        globalProgress: Math.round((cursor / Math.max(1, this._allWords.length)) * 100)
      })
      this._updateCurrentExample()
      this._refreshCurrentConfusables()
      this._playCurrentWord()

      // 恢复计时器
      this._phaseRemaining = saved.phaseRemaining
      this._totalRemaining = saved.totalRemaining
      if (saved.totalRemaining > 0) this.resumeTotalTimer()
      if (saved.phaseRemaining > 0) this.resumePhaseTimer()

      wx.showToast({ title: '已恢复上次学习进度', icon: 'none', duration: 1500 })
      return true
    } catch (e) {}
    return false
  },

  // ===== 阶段切换 =====

  enterStudy() {
    this._phase = 'study'
    this._phaseDone = false
    this._groupStart = this._cursor
    this._studyMax = this._cursor    // 重置最远位置
    this._displayWords = this._allWords.slice(this._cursor)
    this._localIdx = 0

    const gi = Math.max(1, Math.ceil((this._cursor + 1) / Math.ceil(this._allWords.length / 5)))
    this.setData({
      phaseLabel: '学习',
      stageTitle: `第 ${gi} 组 · 5分钟学习`,
      countdownText: formatTime(STUDY_DURATION),
      currentWord: this._displayWords[0] || null,
      wordIndex: 0,
      localTotal: this._displayWords.length,
      showMeaning: false,
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
    if (this._displayWords.length > 0) {
      this.startPhaseTimer(STUDY_DURATION)
    } else {
      this.finishStudy()
    }
  },

  enterReview() {
    // ★ 用 _studyMax 而非 _cursor，防止"上一个"回退导致复习漏词
    const end = Math.max(this._cursor, this._studyMax)
    const groupWords = this._allWords.slice(this._groupStart, end)

    // ★ 立即保存刚学完这批词的进度，不等到全部完成
    this._commitStudiedWords()

    this._phase = 'review'
    this._phaseDone = false
    this._displayWords = groupWords
    this._localIdx = 0

    const gi = Math.max(1, Math.ceil((this._cursor + 1) / Math.ceil(this._allWords.length / 5)))
    this.setData({
      phaseLabel: '微复习',
      stageTitle: `第 ${gi} 组 · 2分钟复习`,
      countdownText: formatTime(REVIEW_DURATION),
      currentWord: groupWords[0] || null,
      wordIndex: 0,
      localTotal: groupWords.length,
      showMeaning: false,
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
    if (groupWords.length > 0) {
      this.startPhaseTimer(REVIEW_DURATION)
    } else {
      this.afterReview()
    }
  },

  // ===== 计时器 =====

  startPhaseTimer(seconds) {
    this.stopPhaseTimer()
    this._phaseRemaining = seconds
    this._phaseTimer = setInterval(() => {
      this._phaseRemaining--
      if (this._phaseRemaining <= 0) {
        this.stopPhaseTimer()
        this.setData({ countdownText: '00:00' })
        this.onPhaseTimeout()
      } else {
        this.setData({ countdownText: formatTime(this._phaseRemaining) })
      }
    }, 1000)
  },
  resumePhaseTimer() {
    this.stopPhaseTimer()
    this._phaseTimer = setInterval(() => {
      this._phaseRemaining--
      if (this._phaseRemaining <= 0) {
        this.stopPhaseTimer()
        this.setData({ countdownText: '00:00' })
        this.onPhaseTimeout()
      } else {
        this.setData({ countdownText: formatTime(this._phaseRemaining) })
      }
    }, 1000)
  },
  stopPhaseTimer() {
    if (this._phaseTimer) { clearInterval(this._phaseTimer); this._phaseTimer = null }
  },

  startTotalTimer() {
    this.stopTotalTimer()
    this._totalRemaining = TOTAL_DURATION
    this._totalTimer = setInterval(() => {
      this._totalRemaining--
      if (this._totalRemaining <= 0) {
        this.stopTotalTimer()
        this.setData({ totalTimeText: '00:00' })
        this._onTotalTimeUp()
      } else {
        this.setData({ totalTimeText: formatTime(this._totalRemaining) })
      }
    }, 1000)
  },
  resumeTotalTimer() {
    this.stopTotalTimer()
    this._totalTimer = setInterval(() => {
      this._totalRemaining--
      if (this._totalRemaining <= 0) {
        this.stopTotalTimer()
        this.setData({ totalTimeText: '00:00' })
        this._onTotalTimeUp()
      } else {
        this.setData({ totalTimeText: formatTime(this._totalRemaining) })
      }
    }, 1000)
  },
  stopTotalTimer() {
    if (this._totalTimer) { clearInterval(this._totalTimer); this._totalTimer = null }
  },
  stopAllTimers() { this.stopPhaseTimer(); this.stopTotalTimer() },

  /** 30分钟总计时结束：设标记，等当前组学完+复习完再跳转 */
  _onTotalTimeUp() {
    if (this._phase === 'done' || this.data.showFinish) return
    this._totalTimeUp = true
    wx.showToast({ title: '30分钟已到，学完本组后将自动进入第3遍复习', icon: 'none', duration: 2500 })
  },

  // ===== 超时处理 =====

  onPhaseTimeout() {
    if (this._phaseDone) return
    this._phaseDone = true
    if (this._phase === 'study') {
      this.enterReview()
    } else if (this._phase === 'review') {
      // 复习计时器到期后不自动跳走，继续复习直到用户手动完成
      const gi = Math.max(1, Math.ceil((this._cursor + 1) / Math.ceil(this._allWords.length / 5)))
      this.setData({
        stageTitle: `第 ${gi} 组 · 继续复习（不限时）`
      })
    }
  },

  afterReview() {
    // 30 分钟倒计时已到：跳转复习，不再进入下一组
    if (this._totalTimeUp) {
      this._commitStudiedWords()
      this._phase = 'done'
      this.stopAllTimers()
      try { wx.removeStorageSync(this.SAVE_KEY) } catch (e) {}
      wx.redirectTo({
        url: '/pages/review/review?type=30min&part=' + this.data.part + '&nextReviewAt=0'
      })
      return
    }
    if (this._cursor >= this._allWords.length) {
      this.finishStudy()
    } else {
      this.enterStudy()
    }
  },

  // ===== 用户操作 =====

  /** 播放当前单词发音（自动，无需点喇叭） */
  _playCurrentWord() {
    const w = this.data.currentWord
    if (w && w.word) {
      setTimeout(() => ttsService.playWord(w.word), 150)
    }
  },

  onPlaySound() {
    const w = this.data.currentWord
    if (w && w.word) ttsService.playWord(w.word, { throttle: true, showError: true })
  },

  onRemember() {
    if (this._phase !== 'study' && this._phase !== 'review') return
    const nextLocal = this._localIdx + 1

    if (nextLocal < this._displayWords.length) {
      this._localIdx = nextLocal
      if (this._phase === 'study') {
        this._cursor++
        this._studyMax = Math.max(this._studyMax, this._cursor)
      }
      this.setData({
        wordIndex: nextLocal,
        currentWord: this._displayWords[nextLocal],
        showMeaning: false,
        globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
      })
      this._updateCurrentExample()
      this._refreshCurrentConfusables()
      this._playCurrentWord()
      // 预取后面 3~5 个单词
      const prefetchStart = this._cursor + 3
      const prefetchCount = 5
      const upcomingWords = this._allWords.slice(prefetchStart, prefetchStart + prefetchCount).map(w => w.word)
      if (upcomingWords.length > 0) {
        ttsService.prefetchTempUrls(upcomingWords).catch(() => {})
      }
      return
    }

    // 当前阶段单词过完
    if (this._phase === 'study') {
      this._cursor = Math.min(this._groupStart + this._displayWords.length, this._allWords.length)
    }
    this.setData({ globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100) })

    this.stopPhaseTimer()
    if (this._phase === 'study') {
      this.enterReview()
    } else {
      this.afterReview()
    }
  },

  /** 切换标记（没印象的词） */
  onToggleMark() {
    const w = this.data.currentWord
    if (!w || !w.id) return
    const progress = dataManager.getProgress()
    let wp = progress[w.id]
    if (!wp) {
      // 首次标记时自动创建进度记录
      wp = { stage: 0, part: this.data.part, marked: true }
      progress[w.id] = wp
    } else {
      wp.marked = !wp.marked
    }
    dataManager.saveProgress(progress)
    this.setData({ 'currentWord.marked': wp.marked })
    // 同步内存数组
    const i = this._localIdx
    if (this._displayWords[i]) this._displayWords[i].marked = wp.marked
  },

  // ===== ★ AI 造句功能 =====

  /** 标记当前单词用于造句 */
  onMarkForSentence() {
    const w = this.data.currentWord
    if (!w || !w.id) return
    const words = this.data.aiSentenceWords.slice()
    // 去重
    for (let i = 0; i < words.length; i++) {
      if (words[i].word === w.word) {
        wx.showToast({ title: '已添加过这个词', icon: 'none' })
        return
      }
    }
    words.push({ word: w.word, meaning: w.meaning || '' })
    this.setData({ aiSentenceWords: words })

    // 阈值检测：15 或 20 时弹确认
    if (words.length === SENTENCE_THRESHOLD || words.length === SENTENCE_THRESHOLD_2) {
      // ★ 生成语法提示文字
      var grammarHint = ''
      try {
        var savedG = wx.getStorageSync('lastGrammarSettings') || {}
        var gKeys = Object.keys(savedG).filter(function (k) { return savedG[k] })
        if (gKeys.length > 0) {
          var GL = { relative:'定语从句',adverbial:'状语从句',passive:'被动语态',subjunctive:'虚拟语气',inversion:'倒装句',emphatic:'强调句',nonfinite:'非谓语动词',noun_clause:'名词性从句',parallel:'并列结构',rhetorical:'修辞问句',present_simple:'一般现在时',past_simple:'一般过去时',present_perfect:'现在完成时',past_perfect:'过去完成时',present_continuous:'现在进行时',future_simple:'一般将来时',active_voice:'主动语态',passive_voice:'被动语态为主' }
          var gLabels = gKeys.map(function (k) { return GL[k] || k })
          grammarHint = '语法设置：沿用上次设置（' + gLabels.join('、') + '）'
        } else {
          grammarHint = '语法设置：未指定，去AI短文页可设置语法偏好'
        }
      } catch (e) { grammarHint = '语法设置：未指定' }
      this.setData({ showSentenceConfirm: true, grammarHintText: grammarHint })
    } else {
      wx.showToast({ title: '已添加(' + words.length + ')', icon: 'none' })
    }
  },

  /** 确认弹窗 - 立即生成（后台静默，不中断学习） */
  onConfirmGenerate() {
    this.setData({ showSentenceConfirm: false })
    this._startBackgroundGenerate()
  },

  /** ★ 后台静默生成（集成「笔灵」风格匹配） */
  _startBackgroundGenerate() {
    var self = this
    var words = this.data.aiSentenceWords.slice()

    // 存入 localStorage，防止页面退出丢失
    try { wx.setStorageSync('qb_ai_pending_words', words) } catch (e) {}

    // ★ 「笔灵」智能风格匹配
    var genreMatch = aiArticleService.matchGenre(words)
    self._genreMatch = genreMatch

    // ★ 读取语法设置
    var grammarLabel = ''
    try {
      var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
      var grammarKeys = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] })
      if (grammarKeys.length > 0) {
        var GRAMMAR_LABELS = {
          relative: '定语从句', adverbial: '状语从句', passive: '被动语态', subjunctive: '虚拟语气',
          inversion: '倒装句', emphatic: '强调句', nonfinite: '非谓语动词', noun_clause: '名词性从句',
          parallel: '并列结构', rhetorical: '修辞问句',
          present_simple: '一般现在时', past_simple: '一般过去时', present_perfect: '现在完成时',
          past_perfect: '过去完成时', present_continuous: '现在进行时', future_simple: '一般将来时',
          active_voice: '主动语态', passive_voice: '被动语态为主'
        }
        var labels = grammarKeys.map(function (k) { return GRAMMAR_LABELS[k] || k })
        grammarLabel = '语法：' + labels.join('、')
      } else {
        grammarLabel = '语法：未指定'
      }
    } catch (e) { grammarLabel = '语法：未指定' }

    var bannerText = '✨ 短文正在后台生成中...'
    if (genreMatch.hitCount > 0) {
      bannerText = '✨ 笔灵已匹配【' + genreMatch.genreLabel + '】风格，正在生成...'
    }
    if (grammarLabel && grammarLabel !== '语法：未指定') {
      bannerText += '（' + grammarLabel + '）'
    }

    // 显示提示条
    self.setData({
      articleStatus: 'generating',
      articleBannerText: bannerText,
      articleBannerHidden: false
    })

    // 会员检查
    var check = membershipService.canGenerateToday()
    if (!check.ok) {
      self.setData({
        articleStatus: 'failed',
        articleBannerText: '⚠️ 今日额度已用完，开通会员可无限生成'
      })
      return
    }

    // 消耗额度后生成
    if (check.reason !== 'pro' && check.reason !== 'dev') {
      membershipService.consumeQuota().then(function () {
        self._doGenerate(words, genreMatch)
      }).catch(function () {
        self._doGenerate(words, genreMatch)
      })
    } else {
      self._doGenerate(words, genreMatch)
    }
  },

  /** 执行生成（Promise 模式，不阻塞 UI） */
  _doGenerate(words, genreMatch) {
    var self = this
    var opts = {}
    if (genreMatch && genreMatch.genreKey) {
      opts.genreKey = genreMatch.genreKey
    }
    // ★ 沿用上次保存的语法偏好（付费用户）
    try {
      var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
      var grammarKeys = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] })
      if (grammarKeys.length > 0) {
        opts.grammar = grammarKeys
      }
    } catch (e) {}
    aiArticleService.generateArticle(words, opts).then(function (res) {
      if (res.ok) {
        // 生成成功 - cacheArticle 已在 generateArticle 内部调用
        try {
          wx.removeStorageSync('qb_ai_pending_words')
          wx.setStorageSync('qb_ai_article_new', true)
        } catch (e) {}
        self.setData({
          articleStatus: 'done',
          articleBannerText: '✅ 短文已生成，点击查看',
          aiSentenceWords: []
        })
        // 5 秒后自动收起提示条
        setTimeout(function () {
          if (self.data.articleStatus === 'done') {
            self.setData({ articleBannerHidden: true })
          }
        }, 5000)
      } else {
        self.setData({
          articleStatus: 'failed',
          articleBannerText: '⚠️ 短文生成失败，点击重试'
        })
      }
    }).catch(function () {
      self.setData({
        articleStatus: 'failed',
        articleBannerText: '⚠️ 短文生成失败，点击重试'
      })
    })
  },

  /** 提示条点击 */
  onArticleBannerTap() {
    if (this.data.articleStatus === 'done') {
      wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
    } else if (this.data.articleStatus === 'failed') {
      this._startBackgroundGenerate()
    }
  },

  /** 页面加载时检查未完成的生成任务 */
  _checkPendingGenerate() {
    try {
      var pending = wx.getStorageSync('qb_ai_pending_words')
      if (pending && pending.length > 0) {
        this.setData({ aiSentenceWords: pending })
        this._startBackgroundGenerate()
      }
    } catch (e) {}
  },

  /** 回退到上一个单词 */
  onPrevious() {
    if (this._localIdx <= 0) return
    this._localIdx--
    if (this._phase === 'study') {
      this._cursor--
    }
    const w = this._displayWords[this._localIdx]
    if (!w) return
    this.setData({
      wordIndex: this._localIdx,
      currentWord: w,
      showMeaning: false,
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
  },

  // ===== 单词进度 =====

  /** 将已学完的单词标记为 stage=2，立即持久化（仅从未学过的词） */
  _commitStudiedWords() {
    if (this._cursor <= 0) return
    const progress = dataManager.getProgress()
    const now = Date.now()
    let committedNew = 0  // ★ 本次新标记 stage=2 的单词数
    let alreadyDone = 0   // ★ 已经有 stage>=2 的单词数（跳过）
    // 使用当前时间而非 _sessionStart：跨天续学时确保复习时间线从实际学习日算起
    for (let i = 0; i < this._cursor; i++) {
      const w = this._allWords[i]
      const wp = progress[w.id]
      if (!wp) {
        // 尚无进度条目 → 新建并直接设 stage=2
        progress[w.id] = { part: this.data.part, stage: 2, firstStudyAt: now, nextReviewAt: now + 30 * 60 * 1000, modifiedAt: now }
        committedNew++
      } else if (wp.stage < 2) {
        wp.stage = 2
        wp.modifiedAt = now  // ★ 词级合并时间戳
        // 跨天残留的 firstStudyAt（>12h 前）用当前时间替换
        if (!wp.firstStudyAt || (now - wp.firstStudyAt > 12 * 3600 * 1000)) {
          wp.firstStudyAt = now
        }
        wp.nextReviewAt = (wp.firstStudyAt || now) + 30 * 60 * 1000
        committedNew++
      } else {
        alreadyDone++
      }
    }
    // ★ 诊断日志：输出本次提交的详细统计
    console.log('[study._commitStudiedWords] cursor=', this._cursor,
      'totalAllWords=', this._allWords.length,
      'phase=', this._phase,
      'part=', this.data.part,
      'newlyCommitted=', committedNew,
      'alreadyDone=', alreadyDone,
      'progressKeys=', Object.keys(progress).filter(k => progress[k].stage >= 2).length, 'at stage>=2')
    dataManager.saveProgress(progress)
  },

  // ===== 完成 =====

  finishStudy() {
    if (this._phase === 'done') return
    this._phase = 'done'
    this.stopAllTimers()
    try { wx.removeStorageSync(this.SAVE_KEY) } catch (e) {}

    // 兜底：确保所有已学单词已提交
    this._commitStudiedWords()

    const plan = dataManager.getStudyPlan()
    if (!plan) return

    // 构建今日待复习列表
    const done = this._cursor
    const baseTime = this._sessionStart || Date.now()
    const upcomingReviews = [
      { label: '30分钟后（第3遍）', time: new Date(baseTime + 30 * 60 * 1000), count: done },
      { label: '12小时后（第4遍）',  time: new Date(baseTime + 12 * 3600 * 1000), count: done }
    ].map(r => ({
      label: r.label,
      time: `${String(r.time.getHours()).padStart(2, '0')}:${String(r.time.getMinutes()).padStart(2, '0')}`,
      count: r.count
    }))

    const left = this._allWords.length - done
    let desc = '今日复习提醒'
    if (left > 0) {
      desc = `${done} 个已完成（第1-2遍），${left} 个待背`
    }

    // 统计标记词
    const progress = dataManager.getProgress()
    let markedCount = 0
    for (const w of this._allWords) {
      const wp = progress[w.id]
      if (wp && wp.marked) markedCount++
    }
    let markedHint = ''
    if (markedCount > 0) {
      markedHint = `🏷️ 有 ${markedCount} 个标记词，可在词表中筛选查看并重点复习`
    }

    // ★ 组装本次所学单词，供 AI 语境短文入口使用
    const aiEntryWords = []
    for (let ai = 0; ai < this._cursor && ai < this._allWords.length; ai++) {
      const aw = this._allWords[ai]
      if (aw && aw.word) {
        aiEntryWords.push({ word: aw.word, meaning: aw.meaning || '' })
      }
    }

    this.setData({
      showFinish: true,
      finishTitle: `学完 ${done} 个单词`,
      finishDesc: desc,
      upcomingReviews,
      markedHint,
      aiEntryWords,
      posterData: {
        bankId: plan.bankId || '',
        bankName: plan.bankName || '',
        wordsCount: done,
        dayDone: plan.currentPart,
        dayTotal: plan.partCount,
        percent: Math.round((plan.currentPart / plan.partCount) * 100)
      }
    })
  },

  onShowMeaning: function () {
    this.setData({ showMeaning: true })
  },

  onBackHome() { wx.navigateBack() },

  onShareAppMessage() {
    return {
      title: `七遍词 · 第${this.data.part}份学习`,
      path: `/subpkg_bank1/pages/study/study?part=${this.data.part}`
    }
  },

  onSharePoster() {
    const pd = this.data.posterData
    if (!pd) return
    const q = Object.entries(pd).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    wx.navigateTo({ url: `/pages/poster/poster?${q}` })
  }
})
