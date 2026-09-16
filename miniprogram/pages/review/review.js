const dataManager = require('../../services/dataManager')
const ttsService = require('../../services/ttsService')
const wordBanks = require('../../services/wordBanks')
const exampleLookup = require('../../utils/exampleLookup')
const { getMotivationalText } = require('../../utils/motivationalTexts')
const motivation = require('../../utils/motivation')
const { editDist, lcsLen, jaccard } = require('../../utils/stringDistance')

/** 缺音节表时的兜底分词（简单规则，与学习页一致）；无法拆分时返回原单词，保证永远显示单词本身 */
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
const aiArticleService = require('../../services/aiArticleService')
const membershipService = require('../../services/membershipService')
const wordDetailManager = require('../../utils/wordDetailManager')
const reviewEventLog = require('../../services/reviewEventLog')
const haptics = require('../../utils/haptics')

// ★ 造句功能：动态推荐选词工具
const SENTENCE_MAX = 15
const SENTENCE_MIN = 3

function getRecommendedCount(todayMarkedTotal) {
  if (todayMarkedTotal >= 20) return 12
  if (todayMarkedTotal >= 10) return 8
  if (todayMarkedTotal >= SENTENCE_MIN) return todayMarkedTotal
  return 0
}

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

Page({
  data: {
    topHidden: false,
    reviewType: '', reviewTitle: '', part: 1,
    words: [], currentWord: null, wordIndex: 0,
    totalCount: 0, reviewedCount: 0, progressPercent: 0,
    revealed: false, showDone: false, nextHint: '',
    detailMarkedCount: 0, detailMarked: false, showDetailPopup: false, detailData: [],
    // 打卡信息
    streakDays: 0,
    todayWords: 0,
    // 例句
    exampleEn: '', exampleZh: '', exampleZhShown: false,
    exampleFromBank: false, // ★ 例句来源：true=词库自带真题例句，false=公共词典例句库
    // 等待倒计时
    showWaiting: true,
    waitingTimeText: '',
    waitingPercent: 0,
    waitingTotalMs: 0,
    confusables: [],
    posterData: null,
    hardWordsHint: '',  // ★ 难词/攻坚遍提示
    aiEntryWords: [],  // ★ AI 语境短文入口：本次复习的单词列表
    // ★ AI 造句功能
    aiSentenceWords: [],
    showSentenceConfirm: false,
    sentenceSelectOpen: false,
    sentenceSelectWords: [],
    sentenceSelectedMap: {},
    sentenceSelectedCount: 0,
    articleStatus: '',
    articleBannerText: '',
    articleBannerHidden: false,
    // ★ AI 造句按钮：锁定/隐藏/付费墙
    aiBtnHidden: false,
    isArticleVip: false,
    showSentencePaywall: false,
    showDetailPaywall: false,
    currentBankId: '',
    currentPartHint: '',  // ★ 按份分组复习：当前份提示（如"第1份 · 12词"）
    freeReviewMode: false, // ★ 自主复习模式（学满七遍后自行选份复习）
  },

  _nextReviewAt: 0,
  _waitingTimer: null,
  _smartRepeatCount: {},  // ★ 智能加练：{ wordId: count }
  _prefixIndex: null,
  _saveKey: '',
  _initialTotal: 0,       // 本轮最初的总单词数（用于进度条持久化）
  _wordShowTime: 0,       // ★ 软信号：当前词显示时刻

  onLoad(options) {
    // ★ concept v4：卡片态默认值 + 包装 setData（换词时自动注入"七遍缺口 / 词根文案"并复位翻面）
    this.setData({
      flipped: false, flyShow: false, flyOk: true, notches: [],
      wordStageLabel: '新词', etyText: '', dragX: 0, dragRot: 0, dragOpacity: 1,
      // ★ 手势态（与学习页一致）：swipeHint 控制光圈语义色，stampOpacity/glowStyle 是上滑光晕
      swipeHint: '', stampOpacity: 0, glowStyle: '', flyChop: false,
      chopShow: false,            // ★ 上滑碎裂：碎片迸散开关（与学习页一致）
      peekShow: false, peekWord: {},
      showGestureGuide: false     // ★ 手势引导弹窗
    })
    // ★ 手势引导：未设置"不再提示"时先展示（点"知道了"本次会话不再打扰）
    try {
      var neverGuide = wx.getStorageSync('qb_study_gesture_never')
      var shownThisSession = false
      try { shownThisSession = !!getApp().globalData._gestureGuideShown } catch (e0) {}
      if (!neverGuide && !shownThisSession) {
        this.setData({ showGestureGuide: true })
        try { getApp().globalData._gestureGuideShown = true } catch (e1) {}
      }
    } catch (e) {}
    var origSetData = this.setData.bind(this)
    this.setData = (obj, cb) => {
      if (obj && obj.currentWord) this._withCardState(obj)
      return origSetData(obj, cb)
    }
    console.log('===== [review debug] onLoad 开始 =====')
        console.log('[review debug] options:', JSON.stringify(options))

    // ★ 标记词复习模式
    if (options.markedReview === '1') {
      this._markedReviewMode = true
      // ★ 可选参数：
      //   parts=1,2,3   只复习这些份的标记词（缺省=全部）
      //   sort=desc|part desc=按标记时间倒序（最新优先）; part=按份分组（第1份→第2份，份内最新优先）
      this._markedParts = options.parts
        ? String(options.parts).split(',').map(s => parseInt(s, 10)).filter(n => n > 0)
        : []
      this._markedSort = options.sort === 'part' ? 'part' : 'desc'
      this.setData({ reviewTitle: '难词复习', studyTip: motivation.getStudyTip() })
      this._loadMarkedWords()
      this._initConfusableIndex()
      return
    }

    // ★ 自主复习模式（学满七遍后）：按份复习，不检查时间、不做定时排期
    if (options.free === '1') {
      this._freeReviewMode = true
      const freePart = parseInt(options.part || '1') || 1
      const freeBankId = dataManager.getCurrentBankId() || ''
      this._saveKey = `${SAVE_KEY}_free_${freeBankId}_${freePart}`
      this._nextReviewAt = 0
      this.setData({
        reviewType: 'free',
        freeReviewMode: true,
        part: freePart,
        reviewTitle: '第 ' + freePart + ' 份 · 自主复习',
        studyTip: motivation.getStudyTip()
      })
      this.loadWords('free', freePart, true)
      this._initConfusableIndex()
      this._checkPendingGenerate()
      return
    }

    const type = options.type || '12h'
    const part = parseInt(options.part || '1')
    const nextReviewAt = parseInt(options.nextReviewAt || '0')
    const bankId = dataManager.getCurrentBankId() || ''
    console.log('[review debug] type:', type, 'part:', part,
      'nextReviewAt:', nextReviewAt, 'bankId:', bankId || '(空)')
    if (!bankId) {
      dataManager.debugStorageState()
      console.error('[review debug] bankId 为空！页面将无法加载数据')
    }

    this._nextReviewAt = nextReviewAt > 0 ? nextReviewAt : 0
    this._saveKey = `${SAVE_KEY}_${bankId}_${part}_${type}`
    const expStage = TYPE_STAGE[type] || 0
    this.setData({
      reviewType: type, part,
      reviewTitle: (expStage >= 2 ? dataManager.getRoundLabel(expStage + 1) : '') || TITLES[type] || '复习',
      studyTip: motivation.getStudyTip()
    })

    this.loadWords(type, part)
    this._initConfusableIndex()
    this._checkPendingGenerate()
  },

  onShow() {
    if (this._isUnloading) return
    // ★ 刷新 AI 造句按钮会员态 + 隐藏开关
    this._refreshArticleVip()
    this.setData({ aiBtnHidden: !!wx.getStorageSync('hide_ai_btn'), currentBankId: dataManager.getCurrentBankId() || '' })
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

  /* ====== AI 造句生成短文按钮：锁定/隐藏/付费 ====== */
  _refreshArticleVip() {
    var check = getApp().vipCheck('article', this.data.currentBankId)
    this.setData({ isArticleVip: check.ok })
  },
  /** 非会员点锁定按钮 → 原地弹付费墙，不跳转 */
  onLockedAiBtnTap() {
    this.setData({ showSentencePaywall: true })
  },
  /** 点叉隐藏按钮 → 显示小标志，记录到本地 */
  onHideAiBtn() {
    this.setData({ aiBtnHidden: true })
    try { wx.setStorageSync('hide_ai_btn', true) } catch (e) {}
  },
  /** 点小标志恢复灰色锁定按钮 */
  onShowAiBtn() {
    this.setData({ aiBtnHidden: false })
    try { wx.setStorageSync('hide_ai_btn', false) } catch (e) {}
  },
  /** 付费成功 → 关闭弹窗，刷新按钮为解锁态 */
  onSentencePaywallPaid() {
    this.setData({ showSentencePaywall: false })
    this._refreshArticleVip()
  },
  onSentencePaywallClose() {
    this.setData({ showSentencePaywall: false })
  },

  onHide() {
    this._saveProgress()
    // ★ 修复（审计 UI域 M5）：跳转其他页（页面仍在栈中）时停止发音，避免新页面听到残音
    try { ttsService.stop() } catch (e) {}
  },
  onUnload() {
    this._isUnloading = true
    ttsService.stop()
    this.stopWaitingTimer()
    this._saveProgress()
  },

  /** 持久化复习进度，退出一段时间后回来仍可恢复 */
  _saveProgress(newRC) {
    if (this._markedReviewMode) return  // ★ 标记词模式不保存原有进度
    const { reviewType, part, words, wordIndex, showDone } = this.data
    if (showDone) return  // 复习已完成，不保存（避免覆盖 nextWord 里的 removeStorageSync）
    const reviewedCount = newRC !== undefined ? newRC : this.data.reviewedCount
    if (!reviewType || reviewedCount === 0) return
    const doneIds = words.slice(0, wordIndex).map(w => w.id)
    // ★ 累积合并已复习词：恢复时会按 doneIds 把已复习词从队列剔除（它们已不在当前 words 里），
    //   这里把上一份进度里的 doneIds 并进来，保证一次复习周期内多次退出/恢复，已复习词都不会再次出现；
    //   本批复习完成时 nextWord 会 removeStorageSync 清空，下一轮重新开始。
    let mergedDoneIds = doneIds
    try {
      const prev = wx.getStorageSync(this._saveKey)
      if (prev && prev.doneIds && prev.doneIds.length) {
        const seen = new Set(prev.doneIds)
        for (let di = 0; di < doneIds.length; di++) seen.add(doneIds[di])
        mergedDoneIds = Array.from(seen)
      }
    } catch (e) {}
    try {
      // ★ initialTotal 取 max：既兼容词库更新后列表变长（用当前实际总数），又避免恢复剔除已通过词后总数回落
      const savedTotal = Math.max(this._initialTotal || words.length, words.length)
      wx.setStorageSync(this._saveKey, {
        reviewType, part,
        reviewedCount, wordIndex,
        initialTotal: savedTotal,
        doneIds: mergedDoneIds
      })
      console.log('[review] 保存进度 | 列表总数:', savedTotal, '| 当前索引:', wordIndex, '| 已复习:', reviewedCount, '| 累计剔除:', mergedDoneIds.length)
    } catch (e) {
      console.error('[review] 保存进度失败:', e.message || e)
      wx.showToast({ title: '数据保存失败，请检查存储空间', icon: 'none', duration: 2000 })
    }
  },

  /** 尝试恢复进度：把已复习过的词（doneIds）从当前列表中剔除，剩余未复习词全部保留并从头继续。
   * ★ 修复"中途退出后顺序错乱"：旧实现用"已复习词命中数 rc"当数组下标继续，前提是已复习词
   *   恒为新列表的连续前缀。但"不记得"的词 stage 不变、仍留在重新生成的列表里（"记得了"的词
   *   才会被过滤掉），再叠加智能加练追加/onPrevious/词库更新等，rc 就不再等于"未复习词起点"，
   *   于是已复习词再次出现、未复习词被跳过。改为直接剔除已复习词、从第 1 个未复习词继续。 */
  _tryRestoreProgress(words) {
    try {
      const saved = wx.getStorageSync(this._saveKey)
      if (!saved || saved.reviewType !== this.data.reviewType || saved.part !== this.data.part) return null
      const doneIds = saved.doneIds || []
      if (!doneIds.length) return null
      const doneSet = new Set(doneIds || [])
      const remaining = words.filter(w => !doneSet.has(w.id))
      // 一个都没命中（列表已变 / 词库更新 / 全是新词）→ 按全新处理，不恢复
      if (remaining.length === words.length) return null
      return {
        remaining: remaining,
        reviewedCount: words.length - remaining.length,
        initialTotal: saved.initialTotal || words.length
      }
    } catch (e) { return null }
  },

  /** ★ 标记词复习模式：按份过滤 + 排序，从当前词库收集标记词 */
  _loadMarkedWords() {
    var self = this
    var bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '暂无词库', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    var progress = dataManager.getProgress(bankId)
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var wordMap = {}
    unknownWords.forEach(function (w) { wordMap[w.id] = w })

    // ★ 份过滤集合（缺省=全部）
    var partSet = null
    if (this._markedParts && this._markedParts.length > 0) {
      partSet = {}
      this._markedParts.forEach(function (p) { partSet[p] = true })
    }

    var words = []
    for (var wordId in progress) {
      var wp = progress[wordId]
      if (!wp || !wp.marked) continue
      var wpPart = wp.part || 1
      if (partSet && !partSet[wpPart]) continue
      var w = wordMap[wordId]
      if (!w) continue
      words.push({
        id: w.id,
        word: w.word || '',
        phonetic: w.phonetic || '',
        meaning: w.meaning || '',
        marked: true,
        part: wpPart,
        markedAt: wp.markedAt || wp.firstStudyAt || 0
      })
    }

    if (words.length === 0) {
      wx.showToast({ title: '当前词库暂无难词本单词', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    // ★ 排序：
    //   desc = 按标记时间倒序（最新标记优先）
    //   part = 按份分组（第1份→第2份...，份内按标记时间倒序）
    if (this._markedSort === 'part') {
      words.sort(function (a, b) {
        if (a.part !== b.part) return a.part - b.part
        return (b.markedAt || 0) - (a.markedAt || 0)
      })
    } else {
      words.sort(function (a, b) { return (b.markedAt || 0) - (a.markedAt || 0) })
    }

    // 恢复上次进度（★ 按筛选参数隔离，不同份/排序组合不互相污染）
    var saved = self._getMarkedReviewProgress()
    var startIndex = 0
    if (saved && saved.filterKey === self._getMarkedFilterKey()) {
      startIndex = saved.currentIndex || 0
      if (startIndex >= words.length) startIndex = 0
    }

    self._initialTotal = words.length
    self._markedKnown = 0
    self._markedUnknown = 0

    // ★ 按份分组复习时：顶部显示当前份提示（如"第1份"）
    var curPart = words[startIndex] && words[startIndex].part
    var partHint = ''
    if (self._markedSort === 'part' && curPart) {
      var cnt = 0
      for (var ii = 0; ii < words.length; ii++) { if (words[ii].part === curPart) cnt++ }
      partHint = '第' + curPart + '份 · ' + cnt + '词'
    }

    self.setData({
      showWaiting: false,
      words: words,
      totalCount: words.length,
      currentWord: words[startIndex],
      wordIndex: startIndex,
      reviewedCount: startIndex,
      progressPercent: Math.round(startIndex / words.length * 100),
      currentPartHint: partHint
    })
    self._wordShowTime = Date.now()
    self._playCurrentWord()
    self._updateCurrentExample()
    self._asyncBackfillMeanings(bankId)

    // 预载发音
    // ★ 成本 + 音速优化：原来把本次复习全部词的 mp3 全量预下载（用户没听到的词也产生云存储下行流量）；
    //   现改为：批量预取「播放链接」（零 mp3 流量，点击即播）＋ 只为开头 1 个词预落盘。
    var wordTexts = words.slice(0, 20).map(function (w) { return w.word }).filter(Boolean)
    if (wordTexts.length > 0) {
      ttsService.preloadAndPrefetch(wordTexts, null, { skipDownload: true }).catch(function () {})
      ttsService.prefetchLocal(wordTexts[0])
    }
  },

  /** ★ 标记词筛选参数 key（用于进度隔离） */
  _getMarkedFilterKey() {
    return (this._markedParts && this._markedParts.length ? this._markedParts.join(',') : 'all') + '|' + (this._markedSort || 'desc')
  },

  _getMarkedProgressKey() {
    // ★ 修复：标记词复习进度原本使用全局 key，跨词库会串数据；改为按当前词库隔离
    return 'marked_words_review_progress_' + (dataManager.getCurrentBankId() || 'default')
  },

  _getMarkedReviewProgress() {
    try { return wx.getStorageSync(this._getMarkedProgressKey()) || {} } catch (e) { return {} }
  },

  _saveMarkedReviewProgress(idx, total) {
    try {
      wx.setStorageSync(this._getMarkedProgressKey(), {
        currentIndex: idx, total: total, time: Date.now(),
        filterKey: this._getMarkedFilterKey()
      })
    } catch (e) {}
  },

  _clearMarkedReviewProgress() {
    try { wx.removeStorageSync(this._getMarkedProgressKey()) } catch (e) {}
  },

  /**
   * ★ 本遍复习对应的"已完成遍数"（stage）
   *   优先 URL 显式传入（支持第8遍、第9遍……），否则按复习类型推导；
   *   两者都推不出时返回 0。
   */
  _expectedStage() {
    if (this._freeReviewMode) return 7   // 自主复习：视作七遍后，启用智能加练等后段能力
    return TYPE_STAGE[this.data.reviewType] || 0
  },

  loadWords(type, part, skipTimeCheck) {
    // ★ 本遍期望的 stage：第8遍及以后由 URL 的 stage 参数决定，其余按复习类型推导
    const expectedStage = this._expectedStage()
    if (!expectedStage) {
      wx.showToast({ title: '未知复习类型', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    const bankId = dataManager.getCurrentBankId()
    const allWords = dataManager.getUnknownWords()
    const progress = dataManager.getProgress()
    const now = Date.now()
    console.log('[review debug] loadWords — bankId:', bankId,
      'allWords:', (allWords || []).length,
      'progressKeys:', Object.keys(progress).length,
      'expectedStage:', expectedStage)

    // 按个体 nextReviewAt 加载：stage>=3 时只纳入 review time 已到的词，
    // 避免把不同天学的词混在同一批复习里（每词独立计算复习时间）
    const stage2Only = expectedStage <= 2
    const freeMode = !!this._freeReviewMode
    let words = (allWords || []).filter(w => {
      const wp = progress[w.id]
      if (!wp || wp.part !== part) return false
      if (!wp.firstStudyAt) return false  // ★ 防护：必须有首次学习记录，排除数据不一致的未学词
      if (freeMode) {
        // ★ 自主复习：纳入该份已学满七遍的全部单词，不检查时间（用户想什么时候复习都行）
        return wp.stage >= 7
      }
      if (wp.stage !== expectedStage) return false
      if (!skipTimeCheck && !stage2Only && wp.nextReviewAt > 0 && wp.nextReviewAt > now) return false
      return true
    })
    // ★ 按 word ID 去重（防止 unknown_words 中的重复记录导致复习列表数量膨胀）
    var _seenIds = {}
    var _dedupedWords = []
    for (var _i = 0; _i < words.length; _i++) {
      var _id = words[_i].id || words[_i].word
      if (!_seenIds[_id]) { _seenIds[_id] = true; _dedupedWords.push(words[_i]) }
    }
    if (_dedupedWords.length < words.length) {
      console.warn('[review] ⚠️ 发现重复单词，去重:', words.length, '→', _dedupedWords.length)
    }
    words = _dedupedWords
    console.log('[review debug] 过滤后 words:', words.length,
      '(stage2Only:', stage2Only, 'skipTimeCheck:', !!skipTimeCheck, ')')

    // 从主包音节表补充 syllables 字段
    this._enrichWords(words)
    // 补充标记状态（复用上面已获取的 progress）
    for (const w of words) {
      w.marked = !!(progress[w.id] && progress[w.id].marked)
    }
    // ★ 同步补充 frq 字段（跟 study/wordlist 一致）+ 词库自带例句（真题例句）
    try {
      var bankObj = require('../../utils/bankStorage').readBank(bankId)
      if (bankObj && bankObj.words) {
        var frqMap = {}
        var exMap = {}
        bankObj.words.forEach(function (bw) {
          if (bw.frq) frqMap[bw.id] = bw.frq
          if (bw.example) exMap[bw.id] = bw
        })
        words.forEach(function (w) {
          if (!w.frq && frqMap[w.id]) w.frq = frqMap[w.id]
          if (!w.example && exMap[w.id]) {
            w.example = exMap[w.id].example
            w.exampleZh = exMap[w.id].exampleZh || ''
          }
        })
      }
    } catch (e) {}

    // 修复坏数据：nextReviewAt=0 但 stage 有等待间隔（>=3），用 firstStudyAt 重算
    // ★ 自主复习（七遍后）不再排期，跳过修复
    let repaired = 0
    if (!freeMode && expectedStage < 7) {
      for (const w of words) {
        const wp = progress[w.id]
        if (wp && wp.nextReviewAt === 0 && expectedStage >= 3) {
          const base = wp.firstStudyAt || now
          wp.nextReviewAt = base + (dataManager.getPassOffset(expectedStage) || 0)
          if (!wp.firstStudyAt) wp.firstStudyAt = base
          repaired++
        }
      }
    }
    if (repaired) dataManager.saveProgress(progress)

    // 检查整份是否已到复习时间（提前复习时跳过此检测）
    if (!skipTimeCheck && this._nextReviewAt > 0 && this._nextReviewAt - now > 2000) {
      wx.showToast({ title: '倒计时 ' + Math.ceil((this._nextReviewAt - now) / 60000) + ' 分钟', icon: 'none', duration: 2000 })
      this.startWaitingCountdown()
      return
    }

    if (words.length === 0) {
      console.error('[review debug] 无到期单词！')
      console.log('[review debug] 所有词 stage 分布:',
        (allWords || []).reduce((acc, w) => {
          const wp = progress[w.id]
          const s = wp ? wp.stage : 'noProgress'
          acc['stage' + s] = (acc['stage' + s] || 0) + 1
          return acc
        }, {}))
      console.log('[review debug] 所有词 part 分布:',
        (allWords || []).reduce((acc, w) => {
          acc['part' + w.part] = (acc['part' + w.part] || 0) + 1
          return acc
        }, {}))
      dataManager.debugStorageState()
      // ★ 修复（审计 复习域 S6）：无到期词时显示独立空态，不进入"🎉 今日打卡成功！"庆祝面板
      //   （原实现 setData showDone:true 会显示假的庆祝界面）
      try { wx.removeStorageSync(this._saveKey) } catch (e) {}
      this.setData({
        showWaiting: false, showDone: false, showEmpty: true, progressPercent: 100,
        nextHint: freeMode ? '本份暂无可自主复习的单词' : '没有需要复习的单词'
      })
      return
    }

    // 尝试恢复上次进度：剔除已复习词，剩余未复习词从头继续（杜绝顺序错乱）
    const restored = this._tryRestoreProgress(words)
    if (restored && restored.remaining.length > 0) {
      // ★ initialTotal 用上次保存的原始批次总数（不因已通过的词被剔除而回落），进度条连续不倒退；
      //   新到期词加入时取 max，避免进度条总数小于剩余词数
      this._initialTotal = Math.max(restored.initialTotal, words.length)
      const reviewedCount = this._initialTotal - restored.remaining.length
      console.log('[review] 恢复进度 | 剔除已复习', restored.reviewedCount, '个 | 剩余未复习', restored.remaining.length, '个 | 已复习累计', reviewedCount, '/', this._initialTotal)
      this.setData({
        showWaiting: false,
        words: restored.remaining,
        totalCount: this._initialTotal,
        currentWord: restored.remaining[0],
        wordIndex: 0,
        reviewedCount: reviewedCount,
        progressPercent: Math.min(100, Math.round(reviewedCount / this._initialTotal * 100))
      })
    } else {
      this._initialTotal = words.length
      this.setData({ showWaiting: false, words, totalCount: this._initialTotal, currentWord: words[0], wordIndex: 0, reviewedCount: 0, progressPercent: 0 })
    }
    this._wordShowTime = Date.now()
    this._playCurrentWord()
    this._updateCurrentExample()
    this._asyncBackfillMeanings(bankId)
    // 预载发音：先获取 fileID，再预取 tempURL，播放时秒播
    // ★ 成本 + 音速优化：只取链接（零 mp3 流量），并为下一个词预落盘
    const wordsToPrefetch = (this.data.words || []).slice(0, 20).map(w => w.word)
    if (wordsToPrefetch.length > 0) {
      ttsService.preloadAndPrefetch(wordsToPrefetch, null, { skipDownload: true }).catch(() => {})
      ttsService.prefetchLocal(wordsToPrefetch[0])
    }
  },

  /** ★ 异步补全缺失的释义/音标：本地词库缓存缺失/损坏时，从云端下载词库兜底。
   *  修复旧数据或备份恢复的设备上，复习页只有音节/例句/词根、没有音标释义的问题 */
  _asyncBackfillMeanings(bankId) {
    if (this._backfillTried || !bankId) return
    var list = this.data.words || []
    var need = false
    for (var i = 0; i < list.length; i++) {
      if (!list[i].meaning || !list[i].phonetic) { need = true; break }
    }
    if (!need) return
    this._backfillTried = true
    var self = this
    wordBanks.getBank(bankId).then(function (bank) {
      if (!bank || !bank.words) return
      var map = {}
      bank.words.forEach(function (bw) { if (bw && bw.id) map[bw.id] = bw })
      var words = self.data.words || []
      var changed = false
      var exChanged = false
      words.forEach(function (w) {
        var src = map[w.id]
        if (!src) return
        if (!w.meaning && src.meaning) { w.meaning = src.meaning; changed = true }
        if (!w.phonetic && src.phonetic) { w.phonetic = src.phonetic; changed = true }
        // ★ 词库自带例句（真题例句）：随词库下发，优先于公共词典例句库
        if (!w.example && src.example) { w.example = src.example; w.exampleZh = src.exampleZh || ''; exChanged = true }
      })
      if (!changed && !exChanged) return
      var updates = { words: words }
      var cw = self.data.currentWord
      if (cw && map[cw.id]) {
        if (!cw.meaning && map[cw.id].meaning) cw.meaning = map[cw.id].meaning
        if (!cw.phonetic && map[cw.id].phonetic) cw.phonetic = map[cw.id].phonetic
        if (!cw.example && map[cw.id].example) {
          cw.example = map[cw.id].example
          cw.exampleZh = map[cw.id].exampleZh || ''
          exChanged = true
        }
        updates.currentWord = cw
      }
      self.setData(updates)
      if (exChanged) self._updateCurrentExample()
      // 词库缓存现已就绪，触发生词本自愈写回，其他页面（速刷/自测/词表）一并根治
      try { dataManager.enrichUnknownWords(bankId) } catch (e) {}
      console.log('[review] 云端词库兜底：释义/音标补全完成')
    }).catch(function () {})
  },

  /** 补充 syllables（静态音节表优先，规则算法兜底）+ 三层补充 etymology */
  _enrichWords(words) {
    // ★ 静态音节表（4405 词，质量高于规则拆分）— 走 globalData 共享（云端静态数据加载后原地填充）
    var sylMap = (getApp().globalData && getApp().globalData.syllablesMap) || {}
    for (const pw of words) {
      // ★ 只接受字符串音节数据（数字等异常值一律重算，避免 WXS 拆分崩溃）
      if (typeof pw.syllables !== 'string' || !pw.syllables) {
        pw.syllables = sylMap[pw.word] || guessSyllables(pw.word)
      }
    }
    // ★ 三层补充词根词缀（静态库→AI缓存→规则引擎）
    try { require('../../utils/etymologyLookup').enrichWords(words) } catch (e) {}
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

  /** 更新当前单词例句 — 词库自带例句优先，否则查公共词典例句库 */
  _updateCurrentExample() {
    const cw = this.data.currentWord
    if (!cw || !cw.word) {
      this.setData({ exampleEn: '', exampleZh: '' })
      return
    }
    // ★ 词库自带例句（真题例句）：已随词库下发到本词对象，直接显示，无需联网
    if (cw.example) {
      this.setData({ exampleEn: cw.example, exampleZh: cw.exampleZh || '', exampleFromBank: true })
      return
    }
    // 先清空（避免显示上一个单词的例句）
    this.setData({ exampleEn: '', exampleZh: '', exampleFromBank: false })
    // 异步按需查询（不阻塞 UI）
    exampleLookup.fetchExample(cw.word, cw.meaning).then(({ en, zh }) => {
      if (this.data.currentWord && this.data.currentWord.word === cw.word) {
        this.setData({ exampleEn: en, exampleZh: zh, exampleFromBank: false })
      }
    }).catch(() => {})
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


  _refreshCurrentConfusables() {
    const cw = this.data.currentWord
    if (!cw || !cw.word) { this.setData({ confusables: [] }); return }
    const cf = this._findConfusables(cw.word)
    this.setData({ confusables: cf })
  },

  /** ★ 相似词查找：编辑距离 + 字母相似 + 首尾匹配 + 音节 + 释义（2026-08 恢复） */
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
    const sylStr = cw && cw.syllables ? cw.syllables : (guessSyllables(word) || '')
    const mySyl = String(sylStr).split('-').filter(Boolean)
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
      const itemSylStr = item.syllables || (guessSyllables(item.word) || '')
      const itemSyl = String(itemSylStr).split('-').filter(Boolean)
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

  /** ★ 软信号：记录当前词的犹豫时长（>5秒视为犹豫） */
  _commitHesitation() {
    const w = this.data.currentWord
    if (!w || !w.id || !this._wordShowTime) { this._wordShowTime = Date.now(); return }
    const hesitateMs = Date.now() - this._wordShowTime
    if (hesitateMs >= 5000) {
      const progress = dataManager.getProgress()
      const wp = progress[w.id]
      if (wp) {
        wp.hesitateCount = (wp.hesitateCount || 0) + 1
        dataManager.saveProgress(progress)
      }
    }
    this._wordShowTime = Date.now()
  },

  /** ★ 智能加练：停留超过 5 秒则追加到队列末尾 */
  _checkSmartRepeat() {
    try {
      var enabled = wx.getStorageSync('smart_repeat_enabled')
      if (enabled === false) return
    } catch (e) {}

    // 只在第5遍及之后的复习中生效（expectedStage >= 4）
    var expectedStage = this._expectedStage()
    if (!expectedStage || expectedStage < 4) return

    var w = this.data.currentWord
    if (!w || !w.id) return

    // 标记词复习模式不触发
    if (this._markedReviewMode) return

    var hesitateMs = this._wordShowTime ? Date.now() - this._wordShowTime : 0
    if (hesitateMs < 5000) return

    var count = this._smartRepeatCount[w.id] || 0
    if (count >= 3) return

    this._smartRepeatCount[w.id] = count + 1
    // 追加到队列末尾
    this.data.words.push(w)
    console.log('[review] 智能加练：', w.word, '第' + (count + 1) + '次追加（停留' + Math.round(hesitateMs / 1000) + 's）')
  },

  /** 自动朗读当前单词 */
  _playCurrentWord() {
    const w = this.data.currentWord
    if (w && w.word) {
      setTimeout(() => ttsService.playWord(w.word), 200)
    }
  },

  onPlaySound() {
    const w = this.data.currentWord
    if (w) ttsService.playWord(w.word, { throttle: true, showError: true })
  },

  /* ==================== ★ concept v4：卡片即物件 ==================== */

  /** 换词时注入卡片态：七遍缺口（左缘 7 个点）、阶段文案、词根文案，并复位翻面与拖拽 */
  _withCardState(obj) {
    var w = obj.currentWord
    if (!w || !w.id) return obj
    var stage = 0
    try {
      var wp = dataManager.getProgress()[w.id]
      stage = (wp && wp.stage) ? Math.min(7, wp.stage) : 0
    } catch (e) {}
    if (w.id !== this._cardWordId) {
      this._previousWord = this._cardWord
      this._cardWord = { word: w.word, meaning: w.meaning }
      this._cardWordId = w.id
      obj.flipped = false
      obj.dragX = 0
      obj.dragRot = 0
      obj.dragOpacity = 1
      // ★ 修复：原来漏了 dragStyle —— 换词后卡片仍带着上一次拖拽的 transform，停在偏左/偏右的位置
      obj.dragStyle = ''
      obj.swipeHint = ''
      obj.stampOpacity = 0
      obj.glowStyle = ''
      obj.flyShow = false
      obj.flyChop = false
    }
    obj.wordStageLabel = stage > 0 ? ('第 ' + stage + ' 遍') : '新词'
    var notches = []
    for (var i = 0; i < 7; i++) notches.push({ i: i, p: i < stage })
    obj.notches = notches
    var ety = w.etymology
    obj.etyText = ety ? ('词根：' + ety.r + (ety.m ? ' · ' + ety.m : '')) : ''
    return obj
  },

  /** 点卡片翻面；翻到背面视为"看了释义"（沿用原 onReveal，保证复习统计口径不变） */
  onFlipCard() {
    if (this._suppressTap) { this._suppressTap = false; return }
    var next = !this.data.flipped
    this.setData({ flipped: next })
    if (next && !this.data.revealed) { try { this.onReveal() } catch (e) {} }
  },

  /** 拖拽作答：手势优先，按钮只是兜底（与学习页同一套手感：跟手 + 回弹 + 上滑） */
  onCardTouchStart(e) {
    var t = e.touches && e.touches[0]
    if (!t) return
    this._cardDrag = { x: t.clientX, y: t.clientY, dx: 0, dy: 0, active: true }
  },

  onCardTouchMove(e) {
    var d = this._cardDrag
    var t = e.touches && e.touches[0]
    if (!d || !d.active || !t) return
    d.dx = t.clientX - d.x
    d.dy = t.clientY - d.y
    var adx = Math.abs(d.dx), ady = Math.abs(d.dy)
    if (adx < 2 && ady < 2) return

    // ★ 上滑（纵向主导）→ 已认识（和学习页一致）
    if (d.dy < -24 && ady > adx) {
      var k = Math.min(-d.dy / 150, 1)
      this.setData({
        swipeHint: 'chop',
        stampOpacity: Math.min(k * 1.5, 1),
        glowStyle: 'transform: translateY(' + (-k * 130).toFixed(1) + 'px);',
        // ★ transition:none：拖拽中必须关掉 CSS 过渡，否则卡片永远追不上手指（抖 / 卡中间 / 像只有两个角度）
        dragStyle: 'transition: none; transform-origin: center bottom; transform: perspective(1100px) translateY(' + (-k * 130).toFixed(1) + 'px) translateZ(' + (-k * 85).toFixed(1) + 'px) rotateX(' + (k * 26).toFixed(1) + 'deg) scale(' + (1 - k * 0.05).toFixed(3) + ');'
      })
      return
    }

    // ★ 左右滑 → 记住了(绿) / 不熟(灰)
    var p = Math.min(adx / 120, 1)
    var rot = Math.max(-15, Math.min(15, d.dx / 24))
    var op = Math.max(0.55, 1 - adx / 420)
    this.setData({
      swipeHint: d.dx > 24 ? 'ok' : (d.dx < -24 ? 'no' : ''),
      stampOpacity: 0,
      dragX: d.dx,
      dragRot: Math.round(rot),
      dragOpacity: op,
      dragStyle: 'transition: none; transform: translateX(' + d.dx.toFixed(1) + 'px) rotate(' + rot.toFixed(2) + 'deg) scale(' + (1 - p * 0.025).toFixed(3) + '); opacity: ' + op.toFixed(3) + ';'
    })
  },

  onCardTouchEnd() {
    var d = this._cardDrag
    if (!d || !d.active) return
    d.active = false
    this._cardDrag = null
    var adx = Math.abs(d.dx), ady = Math.abs(d.dy)
    var moved = adx > 2 || ady > 2

    // 过阈值：按主导方向判定（横向/纵向互不干扰）
    if (ady > adx) {
      if (d.dy < -85) { this._suppressTap = true; this.onChopWord(); return }
    } else {
      if (d.dx > 85) { this._suppressTap = true; this.onAnswerOk(); return }
      if (d.dx < -85) { this._suppressTap = true; this.onAnswerNo(); return }
    }

    // ★ 未过阈值（滑一半松手）→ 带回弹的自然归位（原来是瞬间跳回，看着像"卡住不动"）
    if (moved) {
      var self = this
      this.setData({
        swipeHint: '',
        stampOpacity: 0,
        glowStyle: '',
        dragX: 0, dragRot: 0, dragOpacity: 1,
        dragStyle: 'transform-origin: center bottom; transform: perspective(1100px) translateY(0) rotateX(0deg) scale(1); opacity: 1; transition: transform .46s cubic-bezier(.34,1.42,.5,1), opacity .26s ease;'
      })
      clearTimeout(this._snapTimer)
      this._snapTimer = setTimeout(function () { self.setData({ dragStyle: '' }) }, 470)
    } else {
      this.setData({ swipeHint: '', stampOpacity: 0, glowStyle: '' })
    }
  },

  onAnswerOk() { this._flyOut(true) },
  onAnswerNo() { this._flyOut(false) },

  /** ★ 上滑「已认识」：标记 known 后照常推进（与学习页一致；落库在飞出动画结束后） */
  /** ★ 上滑认识：卡片"往上+往后倒"翻卷 → 白光击碎为 14 片 → 归入我认识的词（与学习页完全一致） */
  onChopWord() {
    if (this._advancing) return
    if (!this.data.currentWord) return
    var self = this
    this._advancing = true
    // ★ 不再设置 _flyChop：它只在 _flyOut 里被读取，若残留会让"下一次普通滑动"误触发 _commitChop，
    //   把下一个词错误标记为已认识（碎裂流程自己在第三段调 _commitChop，不需要这个标记）
    // 第一段：继续"往上 + 往后倒"，翻到临界蓄势
    this.setData({
      swipeHint: '',
      stampOpacity: 0,
      glowStyle: '',
      chopShow: false,
      dragStyle: 'transform-origin: center bottom; transform: perspective(1100px) translateY(-150px) translateZ(-100px) rotateX(36deg) scale(0.94); transition: transform .18s cubic-bezier(.2,.9,.3,1);'
    })
    // 第二段：击碎——白光一闪 + 卡片崩解为 14 片 + 结果章
    setTimeout(function () {
      self.setData({
        chopShow: true,
        flyShow: true,
        flyOk: true,
        flyChop: true,
        dragStyle: 'transform-origin: center bottom; transform: perspective(1100px) translateY(-210px) translateZ(-140px) rotateX(58deg) scale(0.84); opacity: 0; transition: transform .16s ease-out, opacity .1s ease-out;'
      })
    }, 170)
    // 第三段：先换词（旧卡仍透明不闪回），同一渲染批次末尾再清碎片与样式
    setTimeout(function () {
      self._commitChop()
      self._advancing = false
      self.onRemember()
      self.setData({ chopShow: false, flyShow: false, flyChop: false, dragStyle: '' })
    }, 720)
  },

  /** ★ 手势引导：知道了（本次会话不再打扰） */
  onGuideKnow() {
    this.setData({ showGestureGuide: false })
  },

  /** ★ 手势引导：以后不再提示（永久关闭） */
  onGuideNever() {
    this.setData({ showGestureGuide: false })
    try { wx.setStorageSync('qb_study_gesture_never', 1) } catch (e) {}
  },

  /** ★ 斩的落库：known 标记 + 连过计数（只在第一次归入时提示） */
  _commitChop() {
    var w = this.data.currentWord
    if (!w || !w.id) return
    // ★ 已在「我认识的词」里的词再上滑，静默推进即可（结果章已给出"已认识 ✓"反馈）
    var firstTime = true
    try {
      var progress = dataManager.getProgress()
      var wp = progress[w.id]
      firstTime = !(wp && wp.known)
      if (wp) {
        wp.known = true
        wp.consecutivePass = (wp.consecutivePass || 0) + 1
      } else {
        // ★ 同学习页：没有进度记录时也要真的把 known 写进去，
        //   否则"提示已归入我认识的词"只是句空话（词表·已认识里找不到、下次还会出现）
        progress[w.id] = {
          stage: 0,
          known: true,
          knownAt: Date.now(),
          consecutivePass: 1
        }
      }
      dataManager.saveProgress(progress)
    } catch (e) {}
    if (firstTime) wx.showToast({ title: '已归入我认识的词', icon: 'none', duration: 1200 })
    this._wordShowTime = Date.now()
  },

  /** 结果章飞出 → 再走原有逻辑（复用 onRemember/onUnfamiliar） */
  _flyOut(ok) {
    if (this._advancing) return
    var self = this
    var chop = this._flyChop === true
    this._flyChop = false
    this.setData({
      flyShow: true,
      flyOk: ok,
      flyChop: chop,
      swipeHint: '',
      stampOpacity: 0,
      glowStyle: '',
      dragX: ok ? 200 : -200,
      dragRot: ok ? 10 : -10,
      dragOpacity: 0,
      // ★ 原来只改了 dragX/dragRot（wxml 没用到这两个），卡片视觉上根本不动 →
      //   换词后仍停在上一次拖拽的位置，这就是"滑到下一个词卡片还在左边"的原因
      dragStyle: 'transform: translateX(' + (ok ? 380 : -380) + 'px) rotate(' + (ok ? 16 : -16) + 'deg) scale(.92); opacity: 0; transition: transform .38s cubic-bezier(.3,.6,.3,1), opacity .34s ease;'
    })
    setTimeout(function () {
      if (chop) self._commitChop()
      if (ok) self.onRemember(); else self.onUnfamiliar()
    }, 360)
  },

  /** 卡面左上箭头：只读回看上一个词（不重复计分） */
  onPeekPrev() {
    var prev = this._previousWord
    if (!prev || !prev.word) {
      wx.showToast({ title: '已经是第一个词', icon: 'none' })
      return
    }
    this.setData({ peekShow: true, peekWord: { word: prev.word, meaning: prev.meaning || '' } })
  },

  onClosePeek() { this.setData({ peekShow: false }) },

  /** 阻止冒泡用的空方法（原 catchtap="noop" 引用但未定义） */
  noop() {},

  onReveal() { this.setData({ revealed: true }) },

  /** ★ 例句折叠：点击展开/收起中文翻译 */
  onToggleExample() { this.setData({ exampleZhShown: !this.data.exampleZhShown }) },

  /** ★ "没印象/不记得"按钮：标记难词 + failCount++ + 推进到下一个词
   *  再次点击取消标记（不推进，让用户继续看）
   */
  onToggleMark() {
    const w = this.data.currentWord
    if (!w) return
    // ★ 事件流水：看卡时长须在 _commitHesitation 重置 _wordShowTime 前取
    const evMs = this._wordShowTime ? Date.now() - this._wordShowTime : 0
    this._checkSmartRepeat()
    this._commitHesitation()

    // ★ 标记词复习模式：只记录"不认识"，不修改 progress
    if (this._markedReviewMode) {
      this._markedUnknown = (this._markedUnknown || 0) + 1
      haptics.medium()  // ★ 答错触感
      reviewEventLog.log({
        wordId: w.id, word: w.word,
        bankId: this.data.currentBankId, rating: 0, stage: -1,
        durationMs: evMs, source: 'marked'
      })
      this._saveMarkedReviewProgress(this.data.wordIndex + 1, this._initialTotal)
      this.nextWord()
      return
    }

    const progress = dataManager.getProgress()
    const mExpStage = this._expectedStage()
    let wp = progress[w.id]
    if (!wp) {
      // ★ 修复（审计 复习域 S16）：loadWords 已保证列表内词必有 wp（stage/firstStudyAt/part 过滤），
      //   此分支实际不可达；防御性 return 避免用错误 stage 写脏数据
      console.warn('[review] 列表词缺失进度条目（防御性跳过）:', w.id)
      return
    }
    wp.marked = !wp.marked
    if (wp.marked) { wp.markedAt = Date.now() } else { wp.markedAt = 0 }

    if (wp.marked) {
      // ★ 标记为"没印象"= 不记得：failCount++ + consecutivePass=0 + 推进
      haptics.medium()  // ★ 答错触感
      reviewEventLog.log({
        wordId: w.id, word: w.word,
        bankId: this.data.currentBankId, rating: 0,
        stage: wp.stage, due: wp.nextReviewAt || 0,
        durationMs: evMs, source: 'review'
      })
      wp.failCount = (wp.failCount || 0) + 1
      wp.consecutivePass = 0
      wp.lastFailAt = Date.now()
      dataManager.saveProgress(progress)
      // 同步内存数组
      var markIdx = this.data.wordIndex
      if (this.data.words[markIdx]) {
        this.setData({ ['words[' + markIdx + '].marked']: true })
      }
      // 推进到下一个词
      this.nextWord()
    } else {
      // 取消标记，不推进（让用户继续看当前词）
      dataManager.saveProgress(progress)
      this.setData({ 'currentWord.marked': false })
      var markIdx2 = this.data.wordIndex
      if (this.data.words[markIdx2]) {
        this.setData({ ['words[' + markIdx2 + '].marked']: false })
      }
    }
  },

  // ===== ★ AI 造句功能 =====

  onMarkForSentence() {
    const w = this.data.currentWord
    if (!w) return
    const words = this.data.aiSentenceWords.slice()
    for (let i = 0; i < words.length; i++) {
      if (words[i].word === w.word) {
        wx.showToast({ title: '已添加过这个词', icon: 'none' })
        return
      }
    }
    words.push({ word: w.word, meaning: w.meaning || '' })
    this.setData({ aiSentenceWords: words })
    wx.showToast({ title: '已添加(' + words.length + ')', icon: 'none' })
  },

  /** ★ 标记当前单词查看详解（后台静默预加载基础三维度），再次点击取消 */
  onMarkForDetail() {
    const w = this.data.currentWord
    if (!w || !w.word) return
    if (this.data.detailMarked) {
      wordDetailManager.unmarkWord(w.word)
      this.setData({ detailMarkedCount: wordDetailManager.getMarkedCount(), detailMarked: false })
      return
    }
    var ok = wordDetailManager.markWord(w.word, w.meaning || '')
    if (ok) {
      this.setData({ detailMarkedCount: wordDetailManager.getMarkedCount(), detailMarked: true })
    }
  },

  onOpenSentenceSelect() {
    var words = this.data.aiSentenceWords.slice()
    if (words.length < SENTENCE_MIN) {
      wx.showToast({ title: '至少标记 ' + SENTENCE_MIN + ' 个单词才能生成', icon: 'none' })
      return
    }
    var recCount = getRecommendedCount(words.length)
    var selectedMap = {}
    for (var i = 0; i < Math.min(recCount, words.length); i++) { selectedMap[i] = true }
    this.setData({
      sentenceSelectOpen: true, sentenceSelectWords: words,
      sentenceSelectedMap: selectedMap, sentenceSelectedCount: Math.min(recCount, words.length)
    })
  },

  onToggleWordSelect(e) {
    var idx = parseInt(e.currentTarget.dataset.idx)
    var map = this.data.sentenceSelectedMap
    var count = this.data.sentenceSelectedCount || 0
    if (map[idx]) { map[idx] = false; count = Math.max(0, count - 1) }
    else {
      if (count >= SENTENCE_MAX) { wx.showToast({ title: '最多选择 ' + SENTENCE_MAX + ' 个单词', icon: 'none' }); return }
      map[idx] = true; count++
    }
    this.setData({ sentenceSelectedMap: map, sentenceSelectedCount: count })
  },

  onConfirmSentenceSelect() {
    var words = this.data.sentenceSelectWords
    var map = this.data.sentenceSelectedMap
    var selected = []
    for (var i = 0; i < words.length; i++) { if (map[i]) selected.push(words[i]) }
    if (selected.length < SENTENCE_MIN) { wx.showToast({ title: '至少选择 ' + SENTENCE_MIN + ' 个单词', icon: 'none' }); return }
    this.setData({ sentenceSelectOpen: false, aiSentenceWords: selected })
    this._startBackgroundGenerate()
  },

  onCloseSentenceSelect() { this.setData({ sentenceSelectOpen: false }) },

  _startBackgroundGenerate() {
    var self = this
    var words = this.data.aiSentenceWords.slice()
    try { wx.setStorageSync('qb_ai_pending_words', words) } catch (e) {}
    // ★ 「笔灵」智能风格匹配
    var genreMatch = aiArticleService.matchGenre(words)
    self._genreMatch = genreMatch
    var bannerText = '✨ 短文正在后台生成中...'
    if (genreMatch.hitCount > 0) {
      bannerText = '✨ 笔灵已匹配【' + genreMatch.genreLabel + '】风格，正在生成...'
    }
    self.setData({
      articleStatus: 'generating',
      articleBannerText: bannerText,
      articleBannerHidden: false
    })
    var check = getApp().vipCheck('article', this.data.currentBankId)
    if (!check.ok) {
      // 非会员：静默忽略，不弹窗不跳转（付费墙仅由用户主动点锁定按钮触发）
      try { wx.removeStorageSync('qb_ai_pending_words') } catch (e) {}
      self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true, aiSentenceWords: [] })
      return
    }
    self._doGenerate(words, genreMatch)
  },

  _doGenerate(words, genreMatch) {
    var self = this
    var opts = {}
    if (genreMatch && genreMatch.genreKey) {
      opts.genreKey = genreMatch.genreKey
    }
    // ★ 沿用上次保存的语法偏好
    try {
      var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
      var grammarKeys = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] })
      if (grammarKeys.length > 0) {
        opts.grammar = grammarKeys
      }
    } catch (e) {}
    aiArticleService.generateArticle(words, opts).then(function (res) {
      if (res.ok) {
        try { wx.removeStorageSync('qb_ai_pending_words'); wx.setStorageSync('qb_ai_article_new', true) } catch (e) {}
        self.setData({ articleStatus: 'done', articleBannerText: '✅ 短文已生成，点击查看', aiSentenceWords: [] })
        setTimeout(function () { if (self.data.articleStatus === 'done') self.setData({ articleBannerHidden: true }) }, 5000)
      } else {
        // ★ P1-8：服务端额度/会员拒绝 → 友好提示
        if (res.code === 'QUOTA') {
          self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true, aiSentenceWords: [] })
          wx.showToast({ title: res.error || '今日免费短文已用完，升级会员可无限生成', icon: 'none', duration: 2500 })
          return
        }
        if (res.code === 'PAYWALL') {
          self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true, aiSentenceWords: [] })
          wx.showModal({
            title: '开通会员',
            content: res.error || '开通会员后可无限生成 AI 短文',
            confirmText: '去开通',
            success: function (m) {
              if (m.confirm) {
                try { wx.navigateTo({ url: '/pages/settings/settings?openVip=1' }) } catch (e) {}
              }
            }
          })
          return
        }
        self.setData({ articleStatus: 'failed', articleBannerText: '⚠️ 短文生成失败，点击重试' })
      }
    }).catch(function () {
      self.setData({ articleStatus: 'failed', articleBannerText: '⚠️ 短文生成失败，点击重试' })
    })
  },

  onArticleBannerTap() {
    if (this.data.articleStatus === 'done') {
      wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
    } else if (this.data.articleStatus === 'failed') {
      this._startBackgroundGenerate()
    }
  },

  _checkPendingGenerate() {
    try {
      var pending = wx.getStorageSync('qb_ai_pending_words')
      if (pending && pending.length > 0) {
        this.setData({ aiSentenceWords: pending })
        this._startBackgroundGenerate()
      }
    } catch (e) {}
  },

  /** ★ 没印象：复习页的负向自评（智能调度数据采集 + 立刻再练一次）
   *   行为与学习页「不熟」一致：记 rating=0 → failCount++/consecutivePass=0 → 追加到队尾一次（每词最多 3 次）。
   *   背景：原来复习页没有负向按钮，负向信号只能靠工具条「难词本」按钮间接触发（"加入难词本" ≠ "我没印象"）。
   */
  onUnfamiliar() {
    var w = this.data.currentWord
    if (!w || !w.id) { this.nextWord(); return }
    var evMs = this._wordShowTime ? Date.now() - this._wordShowTime : 0
    try {
      var progress = dataManager.getProgress()
      var wp = progress[w.id]
      if (wp) {
        wp.failCount = (wp.failCount || 0) + 1
        wp.consecutivePass = 0
        wp.lastFailAt = Date.now()
        dataManager.saveProgress(progress)
      }
    } catch (e) {}
    try {
      var p2 = dataManager.getProgress()
      reviewEventLog.log({
        wordId: w.id, word: w.word, bankId: this.data.currentBankId,
        rating: 0,
        stage: this._markedReviewMode ? -1 : this._expectedStage(),
        due: (p2[w.id] && p2[w.id].nextReviewAt) || 0,
        durationMs: evMs,
        source: this._markedReviewMode ? 'marked' : 'review'
      })
    } catch (e) {}
    try {
      this._smartRepeatCount = this._smartRepeatCount || {}
      var count = this._smartRepeatCount[w.id] || 0
      if (count < 3) {
        this._smartRepeatCount[w.id] = count + 1
        this.data.words.push(w)
        wx.showToast({ title: '再练一次', icon: 'none', duration: 1200 })
      }
    } catch (e) {}
    this.nextWord()
  },

  onRemember() {
    const { currentWord, reviewType } = this.data
    if (!currentWord) return
    // ★ 事件流水：看卡时长须在 _commitHesitation 重置 _wordShowTime 前取
    const evMs = this._wordShowTime ? Date.now() - this._wordShowTime : 0
    haptics.light()  // ★ 答对触感
    this._checkSmartRepeat()
    this._commitHesitation()

    // ★ 标记词复习模式：不计入7遍，不推进 stage
    if (this._markedReviewMode) {
      this._markedKnown = (this._markedKnown || 0) + 1
      reviewEventLog.log({
        wordId: currentWord.id, word: currentWord.word,
        bankId: this.data.currentBankId, rating: 1, stage: -1,
        durationMs: evMs, source: 'marked'
      })
      this._saveMarkedReviewProgress(this.data.wordIndex + 1, this._initialTotal)
      this.nextWord()
      return
    }

    const progress = dataManager.getProgress()
    const wp = progress[currentWord.id]
    const expectedStage = this._expectedStage()
    const now = Date.now()

    if (wp) {
      if (this._freeReviewMode) {
        // ★ 自主复习：不论当前 stage，直接再巩固一遍；学满七遍后不再统一调度 → 不设下一次时间
        reviewEventLog.log({
          wordId: currentWord.id, word: currentWord.word,
          bankId: this.data.currentBankId, rating: 1,
          stage: wp.stage, due: wp.nextReviewAt || 0,
          durationMs: evMs, source: 'free'
        })
        wp.stage = Math.min((wp.stage || 0) + 1, dataManager.MAX_STAGE)
        wp.modifiedAt = now
        wp.nextReviewAt = 0          // ★ 不再排期：用户想什么时候复习就什么时候复习
        if (!wp.firstStudyAt) wp.firstStudyAt = now
        wp.lastReviewedAt = now
        wp.freeReviewCount = (wp.freeReviewCount || 0) + 1
        wp.consecutivePass = (wp.consecutivePass || 0) + 1
        if (wp.consecutivePass >= 2 && dataManager.isHardWord('', this.data.part, currentWord.id)) {
          dataManager.removeHardWord('', this.data.part, currentWord.id)
        }
        dataManager.saveProgress(progress)
        dataManager.recordDailyActivity('review', 1)
      } else if (wp.stage === expectedStage) {
        // ★ 事件流水：计划到期时间/当前 stage 须在改动前取
        reviewEventLog.log({
          wordId: currentWord.id, word: currentWord.word,
          bankId: this.data.currentBankId, rating: 1,
          stage: wp.stage, due: wp.nextReviewAt || 0,
          durationMs: evMs, source: 'review'
        })
        const oldStage = wp.stage
        const newStage = oldStage + 1
        wp.stage = Math.min(newStage, dataManager.MAX_STAGE)
        wp.modifiedAt = now
        // ★ 滚动式推算下一遍：按实际完成时间给足完整间隔，
        //   拖延复习后不再因 nextReviewAt 已过期而"无缝衔接"连环赶进度；
        //   ★ 完成第 7 遍（oldStage=6）后 calcNextReviewRolling 返回 0 → 不再排期，
        //     之后由用户从「自主复习」自选份数随时复习
        wp.nextReviewAt = dataManager.calcNextReviewRolling(oldStage, wp.firstStudyAt || now, now)
        if (!wp.firstStudyAt) wp.firstStudyAt = now
        wp.lastReviewedAt = now
        // ★ 连续通过计数 +1
        wp.consecutivePass = (wp.consecutivePass || 0) + 1
        // ★ 连续 2 次记得 → 移出难词本
        if (wp.consecutivePass >= 2 && dataManager.isHardWord('', this.data.part, currentWord.id)) {
          dataManager.removeHardWord('', this.data.part, currentWord.id)
        }
        dataManager.saveProgress(progress)
        // ★ 每日活动流水：精确统计复习（趋势图用，永久留在当天）
        dataManager.recordDailyActivity('review', 1)
      }
    }

    var ci = dataManager.tryDailyCheckin()
    if (ci.newlyCheckedIn) {
      var streak = ci.streakDays || 1
      wx.showModal({
        title: '🎉 今日打卡完成',
        content: '连续打卡 ' + streak + ' 天',
        confirmText: '去分享',
        cancelText: '知道了',
        success: (res) => {
          if (res.confirm) {
            // ★ 海报改为半屏弹层（不再跳转页面，下滑即关闭）
            this.setData({ posterShow: true, posterOptions: { mode: 'daily', wordsCount: ci.count } })
          }
        }
      })
    }

    this.nextWord()
  },

  /** ★ 显示详解弹窗 + 加载动态两维度（付费） */
  async _showDetailPopup() {
    var details = wordDetailManager.getLoadedDetails()
    console.log('[review] 详解弹窗触发, 词数:', details.length, '| 加载完成:', details.filter(function (d) { return d.loaded }).length)
    this.setData({ showDetailPopup: true, detailData: details })

    // ★ 批量加载动态两维度（loadDynamic 内部已做会员判断，非会员自动锁定）
    var updated = await wordDetailManager.loadDynamic(this.data.currentBankId)
    this.setData({ detailData: updated })
  },

  /** ★ 点击详解弹窗的"开通会员"→ 打开单词详解付费墙 */
  onDetailPaywall() {
    this.setData({ showDetailPaywall: true })
  },
  /** ★ 付费/解锁成功 → 关闭付费墙并重新加载动态内容（例句 + AI 联想记忆） */
  async onDetailPaywallPaid() {
    this.setData({ showDetailPaywall: false })
    var updated = await wordDetailManager.loadDynamic(this.data.currentBankId)
    this.setData({ detailData: updated })
  },
  onDetailPaywallClose() {
    this.setData({ showDetailPaywall: false })
  },

  /** ★ 关闭详解弹窗 + 清空缓存 */
  onCloseDetail() {
    this.setData({ showDetailPopup: false })
    wordDetailManager.clear()
    this.setData({ detailMarkedCount: 0, detailData: [] })
  },

  nextWord() {
    // ★ 修复（审计 UI域 G7）：防连点——快速双击会连续推进两次跳过单词
    if (this._advancing) return
    this._advancing = true
    var self = this
    setTimeout(function () { if (self._advancing) self._advancing = false }, 250)
    const { wordIndex, words, reviewedCount } = this.data
    const nextIdx = wordIndex + 1
    const initialTotal = this._initialTotal || words.length

    if (nextIdx >= words.length) {
      // ★ 标记词复习完成：显示总结，清除进度
      if (this._markedReviewMode) {
        this._clearMarkedReviewProgress()
        // ★ 数据安全：标记词复习完成 → 自动备份
        try { require('../../utils/backupService').autoBackup('review_marked_' + (this.data.bankId || this.data.currentBankId || '') + '_' + Date.now()) } catch (e) {}
        haptics.heavy()  // ★ 完成触感
        this.setData({
          showDone: true,
          reviewedCount: initialTotal,
          totalCount: initialTotal,
          progressPercent: 100,
          markedReviewSummary: {
            total: initialTotal,
            known: this._markedKnown || 0,
            unknown: this._markedUnknown || 0
          },
          nextHint: '难词复习完成，进度已重置'
        })
        // ★ 标记词复习结束同样弹出已标记的详解（之前直接 return，标记的详解被丢弃）
        if (wordDetailManager.getMarkedCount() > 0) {
          var self = this
          setTimeout(function () { self._showDetailPopup() }, 1500)
        }
        return
      }

      // 获取打卡信息
      const streakInfo = dataManager.getStreakInfo()
      // ★ 数据安全：复习完成 → 自动备份（同一份只备份一次）
      try { require('../../utils/backupService').autoBackup('review_' + (this.data.bankId || this.data.currentBankId || '') + '_' + (this.data.part || '') + '_' + Date.now()) } catch (e) {}
      const todayWords = Math.max(streakInfo.todayWords, initialTotal)
      // ★ 组装本次复习的单词，供 AI 语境短文入口使用
      const aiEntryWords = (words || []).map(function (w) {
        return { word: w.word, meaning: w.meaning || '' }
      })

      // ★ 检查难词本：第 7 遍复习（168h）或自主复习时，检查该 part 是否有难词
      let hardWordsHint = ''
      if (this.data.reviewType === '168h' || this._freeReviewMode) {
        const hardCount = dataManager.getHardWordCount('', this.data.part)
        if (hardCount > 0) {
          hardWordsHint = `🔥 本份还有 ${hardCount} 个难词没攻克，建议来一轮攻坚遍`
        }
      }

      haptics.heavy()  // ★ 完成触感
      this.setData({
        showDone: true, reviewedCount: initialTotal, totalCount: initialTotal, progressPercent: 100,
        streakDays: streakInfo.streakDays,
        todayWords: todayWords,
        aiEntryWords: aiEntryWords,
        hardWordsHint: hardWordsHint,
        // ★ 自主复习：不提示"下次复习时间"，一切由用户决定
        nextHint: this._freeReviewMode ? '本份已再巩固一遍，随时可以再来' : ''
      })
      try { wx.removeStorageSync(this._saveKey) } catch (e) {}
      // ★ 复习完后如果有标记详解的词，延时弹窗
      if (wordDetailManager.getMarkedCount() > 0) {
        var self = this
        setTimeout(function () { self._showDetailPopup() }, 1500)
      }
      return
    }

    const newRC = reviewedCount + 1
    // ★ 修复（审计 复习域 S3）：记录"当前词推进后的已答数"，供"上一个"回退时恢复——
    //   reviewedCount 语义是"恢复基数 + 本次已答数"，直接写数组下标在恢复会话后会把进度条打回 0
    this._prevReviewedCount = newRC
    // ★ 按份分组复习时同步当前份提示
    var partHint = this.data.currentPartHint
    if (this._markedSort === 'part' && words[nextIdx] && words[nextIdx].part) {
      var cnt = 0
      for (var ii = 0; ii < words.length; ii++) { if (words[ii].part === words[nextIdx].part) cnt++ }
      partHint = '第' + words[nextIdx].part + '份 · ' + cnt + '词'
    }
    this.setData({
      wordIndex: nextIdx, currentWord: words[nextIdx],
      swapDir: 'next',  // ★ 翻词动画方向
      reviewedCount: newRC,
      // ★ 智能加练会往队列追加单词，reviewedCount 可能超过 initialTotal，进度条封顶 100%
      progressPercent: Math.min(100, Math.round(newRC / initialTotal * 100)),
      revealed: false,
      detailMarked: false,
      currentPartHint: partHint
    })
    this._wordShowTime = Date.now()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
    this._saveProgress(newRC)
    this._updateCurrentExample()
  },

  /** 回退到上一个单词 */
  onPrevious() {
    // ★ 修复（审计 UI域 G7）：防连点
    if (this._advancing) return
    this._advancing = true
    var self = this
    setTimeout(function () { if (self._advancing) self._advancing = false }, 250)
    this._commitHesitation()
    const { wordIndex, words } = this.data
    if (wordIndex <= 0) return
    const prevIdx = wordIndex - 1
    const initialTotal = this._initialTotal || words.length
    // ★ 按份分组复习时同步当前份提示
    var partHint = this.data.currentPartHint
    if (this._markedSort === 'part' && words[prevIdx] && words[prevIdx].part) {
      var cnt = 0
      for (var ii = 0; ii < words.length; ii++) { if (words[ii].part === words[prevIdx].part) cnt++ }
      partHint = '第' + words[prevIdx].part + '份 · ' + cnt + '词'
    }
    this.setData({
      wordIndex: prevIdx,
      currentWord: words[prevIdx],
      swapDir: 'prev',  // ★ 翻词动画方向
      revealed: false,
      detailMarked: false,
      // ★ 关键：进度条同步回退（与单词卡片切换在同一个 setData 中完成）
      //   修复（审计 复习域 S3）：用推进前记录的已答数（含恢复基数），而非数组下标
      reviewedCount: (this._prevReviewedCount !== undefined && this._prevReviewedCount > 0) ? this._prevReviewedCount - 1 : prevIdx,
      progressPercent: Math.round(((this._prevReviewedCount !== undefined && this._prevReviewedCount > 0) ? this._prevReviewedCount - 1 : prevIdx) / initialTotal * 100),
      currentPartHint: partHint
    })
    console.log('[review] 上一个 | 索引:', prevIdx, '| 单词:', words[prevIdx] ? words[prevIdx].word : '无', '| 进度:', Math.round(prevIdx / initialTotal * 100) + '%')
    this._wordShowTime = Date.now()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
    this._updateCurrentExample()
  },

  onToggleTopHide() {
    this.setData({ topHidden: !this.data.topHidden })
  },

  onBackHome() { wx.navigateBack() },

  /** 跳转极速自测 */
  onQuickTest() {
    wx.navigateTo({ url: '/pages/quicktest/quicktest' })
  },

  /** ★ 跳转攻坚遍（从难词本取词） */
  onStartHardReview() {
    const bankId = dataManager.getCurrentBankId()
    wx.navigateTo({
      url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&part=' + this.data.part + '&hardMode=1'
    })
  },

  onShareAppMessage() {
    if (this._freeReviewMode) {
      return { title: '七遍词 · 自主复习', path: '/pages/review-list/review-list' }
    }
    return {
      title: `七遍词 · ${this.data.reviewTitle}`,
      path: `/pages/review/review?type=${this.data.reviewType}&part=${this.data.part}`,
          }
  },

  onSharePoster() {
    const bankId = dataManager.getCurrentBankId() || ''
    const plan = dataManager.getStudyPlan(bankId)
    this.setData({
      posterData: {
        bankId: bankId,
        bankName: (plan && plan.bankName) || '',
        wordsCount: this.data.reviewedCount,
        dayDone: plan ? plan.currentPart : this.data.part,
        dayTotal: plan ? plan.partCount : 10,
        percent: plan ? Math.round((plan.currentPart / plan.partCount) * 100) : 0
      }
    }, () => {
      // ★ 海报改为半屏弹层（不再跳转页面，下滑即关闭）
      this.setData({ posterShow: true, posterOptions: this.data.posterData })
    })
  },

  /** 海报半屏弹层关闭 */
  onPosterClose() {
    this.setData({ posterShow: false })
  }
})
