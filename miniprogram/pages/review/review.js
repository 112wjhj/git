const dataManager = require('../../services/dataManager')
const ttsService = require('../../services/ttsService')
const wordBanks = require('../../services/wordBanks')
const syllables = require('../../services/syllables')

// 复习类型 → 对应 stage（即已完成第几遍，当前要复习下一遍）
const TYPE_STAGE = { '30min': 2, '12h': 3, '36h': 4, '84h': 5, '168h': 6 }
const TITLES = { '30min': '第3遍·30分钟复习', '12h': '第4遍·12小时复习', '36h': '第5遍·36小时复习', '84h': '第6遍·84小时复习', '168h': '第7遍·168小时复习' }
const SAVE_KEY = 'qb_review_progress'

function formatCountdown(ms) {
  if (ms <= 0) return '现在'
  const totalSec = Math.ceil(ms / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  if (h > 0) return `${h} 小时 ${m} 分 ${s} 秒`
  if (m > 0) return `${m} 分 ${s} 秒`
  return `${s} 秒`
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
    reviewType: '', reviewTitle: '', part: 1,
    words: [], currentWord: null, wordIndex: 0,
    totalCount: 0, reviewedCount: 0, progressPercent: 0,
    revealed: false, showDone: false, nextHint: '',
    // 等待倒计时
    showWaiting: true,
    waitingTimeText: '',
    waitingPercent: 0,
    waitingTotalMs: 0,
    confusables: []
  },

  _nextReviewAt: 0,
  _waitingTimer: null,
  _prefixIndex: null,
  _saveKey: '',
  _initialTotal: 0,       // 本轮最初的总单词数（用于进度条持久化）

  onLoad(options) {
    const type = options.type || '12h'
    const part = parseInt(options.part || '1')
    const nextReviewAt = parseInt(options.nextReviewAt || '0')
    const bankId = dataManager.getCurrentBankId() || ''

    this._nextReviewAt = nextReviewAt > 0 ? nextReviewAt : 0
    this._saveKey = `${SAVE_KEY}_${bankId}_${part}_${type}`
    this.setData({
      reviewType: type, part,
      reviewTitle: TITLES[type] || '复习'
    })

    this.loadWords(type, part)
    this._initConfusableIndex()
  },

  onShow() {
    if (this._isUnloading) return
    // 从后台回来时，已在复习中则不做重置
    if (this.data.showDone || this.data.words.length > 0) return
    if (!this.data.showWaiting) return
    // 加 2 秒缓冲，避免毫秒级时间差导致反复切换
    if (this._nextReviewAt > 0 && Date.now() - this._nextReviewAt >= -2000) {
      // 时间已到（或即将到达），直接加载
      this.stopWaitingTimer()
      this.setData({ showWaiting: false })
      this.loadWords(this.data.reviewType, this.data.part)
    } else if (this._nextReviewAt > 0) {
      // 还没到，刷新倒计时显示
      this.startWaitingCountdown()
    } else {
      // nextReviewAt 未设定，直接尝试加载
      this.setData({ showWaiting: false })
      this.loadWords(this.data.reviewType, this.data.part)
    }
  },

  onHide() { this._saveProgress() },
  onUnload() {
    this._isUnloading = true
    ttsService.stop()
    this.stopWaitingTimer()
    this._saveProgress()
  },

  /** 持久化复习进度，退出一段时间后回来仍可恢复 */
  _saveProgress(newRC) {
    const { reviewType, part, words, wordIndex, showDone } = this.data
    if (showDone) return  // 复习已完成，不保存（避免覆盖 nextWord 里的 removeStorageSync）
    const reviewedCount = newRC !== undefined ? newRC : this.data.reviewedCount
    if (!reviewType || reviewedCount === 0) return
    const doneIds = words.slice(0, wordIndex).map(w => w.id)
    wx.setStorageSync(this._saveKey, {
      reviewType, part,
      reviewedCount, wordIndex,
      initialTotal: this._initialTotal,
      doneIds
    })
  },

  /** 尝试恢复进度（基于 doneIds 交叉当前 word 列表） */
  _tryRestoreProgress(words) {
    try {
      const saved = wx.getStorageSync(this._saveKey)
      if (!saved || saved.reviewType !== this.data.reviewType || saved.part !== this.data.part) return false
      const { initialTotal, doneIds } = saved
      if (!initialTotal) return false
      const doneSet = new Set(doneIds || [])
      const rc = words.filter(w => doneSet.has(w.id)).length
      if (rc <= 0) return false
      return { reviewedCount: rc, initialTotal }
    } catch (e) { return false }
  },

  loadWords(type, part, skipTimeCheck) {
    const expectedStage = TYPE_STAGE[type]
    if (expectedStage === undefined) {
      wx.showToast({ title: '未知复习类型', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    const allWords = dataManager.getUnknownWords()
    const progress = dataManager.getProgress()
    const now = Date.now()

    // 按个体 nextReviewAt 加载：stage>=3 时只纳入 review time 已到的词，
    // 避免把不同天学的词混在同一批复习里（每词独立计算复习时间）
    const stage2Only = expectedStage <= 2
    const words = (allWords || []).filter(w => {
      const wp = progress[w.id]
      if (!wp || wp.part !== part) return false
      if (wp.stage !== expectedStage) return false
      if (!skipTimeCheck && !stage2Only && wp.nextReviewAt > 0 && wp.nextReviewAt > now) return false
      return true
    })

    // 从主包音节表补充 syllables 字段
    this._enrichWords(words)
    // 补充标记状态
    const prog = dataManager.getProgress()
    for (const w of words) {
      w.marked = !!(prog[w.id] && prog[w.id].marked)
    }

    // 修复坏数据：nextReviewAt=0 但 stage 有等待间隔（>=3），用 firstStudyAt 或当前时间重算
    let repaired = 0
    const intervals = dataManager.PASS_INTERVALS || {}
    for (const w of words) {
      const wp = prog[w.id]
      if (wp && wp.nextReviewAt === 0 && expectedStage >= 3 && intervals[expectedStage]) {
        const base = wp.firstStudyAt || now
        wp.nextReviewAt = base + intervals[expectedStage]
        if (!wp.firstStudyAt) wp.firstStudyAt = base
        repaired++
      }
    }
    if (repaired) dataManager.saveProgress(prog)

    // 检查整份是否已到复习时间（提前复习时跳过此检测）
    if (!skipTimeCheck && this._nextReviewAt > 0 && this._nextReviewAt - now > 2000) {
      wx.showToast({ title: '倒计时 ' + Math.ceil((this._nextReviewAt - now) / 60000) + ' 分钟', icon: 'none', duration: 2000 })
      this.startWaitingCountdown()
      return
    }

    if (words.length === 0) {
      wx.showToast({ title: '无到期单词', icon: 'none' })
      // 清除旧进度
      try { wx.removeStorageSync(this._saveKey) } catch (e) {}
      this.setData({ showWaiting: false, showDone: true, nextHint: '没有需要复习的单词', progressPercent: 100 })
      return
    }

    // 尝试恢复之前保存的进度（基于当前 word 列表的 doneIds 交叉）
    const restored = this._tryRestoreProgress(words)
    if (restored && restored.initialTotal) {
      // 恢复时用第一次进入时锁定的总数，中途退出也不变
      this._initialTotal = restored.initialTotal
      const rc = Math.min(restored.reviewedCount, this._initialTotal)
      this.setData({
        showWaiting: false, words,
        totalCount: this._initialTotal,
        currentWord: words[0], wordIndex: 0,
        reviewedCount: rc,
        progressPercent: Math.round(rc / this._initialTotal * 100)
      })
    } else {
      this._initialTotal = words.length
      this.setData({ showWaiting: false, words, totalCount: this._initialTotal, currentWord: words[0], wordIndex: 0, reviewedCount: 0, progressPercent: 0 })
    }
    this._playCurrentWord()
  },

  /** 从主包音节表补充 syllables 字段 */
  _enrichWords(words) {
    let added = 0
    for (const pw of words) {
      if (!pw.syllables) {
        if (syllables[pw.word]) {
          pw.syllables = syllables[pw.word]
          added++
        } else {
          pw.syllables = guessSyllables(pw.word)
        }
      }
    }
    if (added) console.log('[review] 补充音节:', added, '个')
  },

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
    } catch(e) {}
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

    // 当前词音节 & 释义词集合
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
      // 1) 编辑距离得分：越近分越高
      if (dist === 1) score += 2
      else if (dist === 2) score += 1.5
      else if (dist <= 3) score += 1

      // 2) 字母顺序相似（LCS 长度接近原词长度）
      const lcs = lcsLen(w, iw)
      if (lcs >= len - 1) score += 1
      else if (lcs >= len - 2 && dist <= 2) score += 0.5

      // 3) 首/尾字母匹配
      if (w[0] === iw[0]) score += 0.5
      if (w[w.length - 1] === iw[iw.length - 1]) score += 0.5

      // 4) 音节相似
      const itemSyl = (item.syllables || guessSyllables(item.word)).split('-').filter(Boolean)
      if (mySyl.length > 1 && itemSyl.length > 1 && jaccard(mySyl, itemSyl) >= 0.3) score += 1

      // 5) 释义相似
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

  // ===== 等待倒计时 =====
  startWaitingCountdown() {
    this.stopWaitingTimer()
    const update = () => {
      const now = Date.now()
      const remaining = this._nextReviewAt - now
      if (remaining <= 0) {
        this.stopWaitingTimer()
        // 到时间了，重新加载
        this.setData({ showWaiting: false })
        this.loadWords(this.data.reviewType, this.data.part)
        return
      }
      // 总共等待的时长 = totalMs；如果没有记录，用当前 remaining 作为总时长近似（实际可能不准）
      let totalMs = this.data.waitingTotalMs || remaining
      if (remaining > totalMs) totalMs = remaining
      const percent = Math.round(((totalMs - remaining) / totalMs) * 100)
      this.setData({
        showWaiting: true,
        waitingTimeText: formatCountdown(remaining),
        waitingPercent: Math.min(99, Math.max(0, percent)),
        waitingTotalMs: totalMs
      })
    }
    update()
    this._waitingTimer = setInterval(update, 1000)
  },

  stopWaitingTimer() {
    if (this._waitingTimer) { clearInterval(this._waitingTimer); this._waitingTimer = null }
  },

  /** 提前复习：跳过倒计时直接开始 */
  onStartEarly() {
    this.stopWaitingTimer()
    this.setData({ showWaiting: false })
    this.loadWords(this.data.reviewType, this.data.part, true)
  },

  // ===== 复习操作 =====

  /** 自动朗读当前单词 */
  _playCurrentWord() {
    const w = this.data.currentWord
    if (w && w.word) {
      setTimeout(() => ttsService.playWord(w.word), 200)
    }
  },

  onPlaySound() {
    const w = this.data.currentWord
    if (w) ttsService.playWord(w.word)
  },

  onReveal() { this.setData({ revealed: true }) },

  /** 切换标记（没印象的词） */
  onToggleMark() {
    const w = this.data.currentWord
    if (!w) return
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
    const i = this.data.wordIndex
    if (this.data.words[i]) this.data.words[i].marked = wp.marked
  },

  onRemember() {
    const { currentWord, reviewType } = this.data
    if (!currentWord) return

    const progress = dataManager.getProgress()
    const wp = progress[currentWord.id]
    const expectedStage = TYPE_STAGE[reviewType]

    if (wp) {
      // 安全防护：只有 stage 匹配才递增，防止阶段跳跃
      if (wp.stage === expectedStage) {
        const newStage = wp.stage + 1
        wp.stage = Math.min(newStage, 7)
        // firstStudyAt 缺省时从当前时间算起，避免 nextReviewAt=0 导致立即到期
        wp.nextReviewAt = dataManager.calcNextReview(newStage, wp.firstStudyAt || Date.now())
        if (!wp.firstStudyAt) wp.firstStudyAt = Date.now()
        dataManager.saveProgress(progress)
      }
    }

    this.nextWord()
  },

  nextWord() {
    const { wordIndex, words, reviewedCount } = this.data
    const nextIdx = wordIndex + 1
    const initialTotal = this._initialTotal || words.length

    if (nextIdx >= words.length) {
      this.setData({
        showDone: true, reviewedCount: initialTotal, totalCount: initialTotal, progressPercent: 100,
        nextHint: '复习完成！七遍过后，永不相忘'
      })
      try { wx.removeStorageSync(this._saveKey) } catch (e) {}
      return
    }

    const newRC = reviewedCount + 1
    this.setData({
      wordIndex: nextIdx, currentWord: words[nextIdx],
      reviewedCount: newRC,
      progressPercent: Math.round(newRC / initialTotal * 100),
      revealed: false
    })
    this._refreshCurrentConfusables()
    this._playCurrentWord()
    this._saveProgress(newRC)
  },

  /** 回退到上一个单词 */
  onPrevious() {
    const { wordIndex, words } = this.data
    if (wordIndex <= 0) return
    const prevIdx = wordIndex - 1
    this.setData({
      wordIndex: prevIdx,
      currentWord: words[prevIdx],
      revealed: false
    })
    this._refreshCurrentConfusables()
    this._playCurrentWord()
  },

  onBackHome() { wx.navigateBack() },

  onShareAppMessage() {
    return {
      title: `七遍词 · ${this.data.reviewTitle}`,
      path: `/pages/review/review?type=${this.data.reviewType}&part=${this.data.part}`
    }
  }
})
