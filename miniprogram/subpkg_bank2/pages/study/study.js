const dataManager = require('../../../services/dataManager')
const ttsService = require('../../../services/ttsService')
const wordBanks = require('../../../services/wordBanks')
const exampleLookup = require('../../../utils/exampleLookup')
const studyTips = require('../../../utils/studyTips')
const { getMotivationalText } = require('../../../utils/motivationalTexts')
const motivation = require('../../../utils/motivation')
const aiArticleService = require('../../../services/aiArticleService')
const membershipService = require('../../../services/membershipService')
const wordDetailManager = require('../../../utils/wordDetailManager')
const haptics = require('../../../utils/haptics')
const shareImageManager = require('../../../utils/shareImageManager')

// ★ 造句功能：动态推荐选词工具
const SENTENCE_MAX = 15
const SENTENCE_MIN = 3

/** 动态推荐数量 */
function getRecommendedCount(todayMarkedTotal) {
  if (todayMarkedTotal >= 20) return 12
  if (todayMarkedTotal >= 10) return 8
  if (todayMarkedTotal >= SENTENCE_MIN) return todayMarkedTotal
  return 0
}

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
    showGestureGuide: false,   // ★ 手势引导弹窗（首次进入说明操作逻辑）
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
    progressCollapsed: false,
    topHidden: false,
    showFinish: false,
    finishTitle: '',
    finishDesc: '',
    detailMarkedCount: 0,
    detailMarked: false,
    showDetailPopup: false,
    detailData: [],
    exampleLoading: true,  // 例句是否正在加载
    upcomingReviews: [],
    markedHint: '',    // 标记词提示
    hardWordsHint: '',  // ★ 难词/犹豫提示
    confusables: [],    // 当前单词易混词
    exampleEn: '',      // 当前单词例句（英文）
    exampleZh: '',      // 当前单词例句（中文）
    exampleZhShown: false,  // ★ 例句中文翻译是否展开
    exampleFromBank: false, // ★ 例句来源：true=词库自带真题例句，false=公共词典例句库
    studyTip: '',           // ★ 场景1：学习结束时的背词方法提示
    azIndex: [],
    activeLetter: '',
    // ★ 学习完成面板的"开启复习提醒"按钮数据
    finishReminder: null,
    // ★ AI 造句功能
    aiSentenceWords: [],
    showSentenceConfirm: false,
    articleStatus: '',
    articleBannerText: '',
    articleBannerHidden: false,
    // ★ 选词弹窗
    sentenceSelectOpen: false,
    sentenceSelectWords: [],
    sentenceSelectedMap: {},
    sentenceSelectedCount: 0,
    // ★ AI 造句按钮：锁定/隐藏/付费墙
    aiBtnHidden: false,
    isArticleVip: false,
    showSentencePaywall: false,
    showDetailPaywall: false,
    currentBankId: '',
    // ★ concept v4「卡片即物件」：翻面 / 七遍缺口 / 拖拽 / 只读回看
    flipped: false,
    flyShow: false,
    flyOk: true,
    notches: [],
    wordStageLabel: '新词',
    etyText: '',
    dragX: 0,
    dragRot: 0,
    dragOpacity: 1,
    peekShow: false,
    peekWord: {},
  },

  _allWords: [],
  // ★ concept v4 卡片运行时状态
  _cardWordId: '',
  _cardWord: null,
  _previousWord: null,
  _cardDrag: null,
  _suppressTap: false,
  _cursor: 0,
  _groupStart: 0,
  _displayWords: [],
  _localIdx: 0,
  _smartRepeatCount: {},  // ★ 智能加练：{ wordId: count }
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
    // ★ concept v4：包装 setData —— 只要这一笔在换词，就自动注入卡片态
    //   （七遍缺口 / 阶段文案 / 词根文案 / 翻面复位），避免在 7 处换词代码里重复插入同一段计算
    var origSetData = this.setData.bind(this)
    this.setData = (obj, cb) => {
      if (obj && obj.currentWord) this._withCardState(obj)
      return origSetData(obj, cb)
    }
        console.log('===== [study debug] onLoad 开始 =====')
    // ★ 手势引导弹窗：未设置"不再提示"时先展示操作说明
    //   （点"知道了"本次会话不再打扰；点"以后不再提示"永久关闭）
    try {
      var neverGuide = wx.getStorageSync('qb_study_gesture_never')
      var shownThisSession = false
      try { shownThisSession = !!getApp().globalData._gestureGuideShown } catch (e0) {}
      if (!neverGuide && !shownThisSession) {
        this.setData({ showGestureGuide: true })
        try { getApp().globalData._gestureGuideShown = true } catch (e1) {}
      }
    } catch (e) {}

    console.log('[study debug] options:', JSON.stringify(options))
    const part = parseInt(options.part || '1')
    const bankId = dataManager.getCurrentBankId() || ''
    console.log('[study debug] part:', part, 'bankId:', bankId || '(空)')
    if (!bankId) {
      dataManager.debugStorageState()
      console.error('[study debug] bankId 为空！页面将无法加载数据')
    }
    // ★ 学习轨道：续学点按「实际读写的轨道」隔离，顺序轨 / 乱序轨互不干扰。
    //   注意 bankId 是基础词库 id（getCurrentBankId 始终返回基础 id），
    //   要拿带轨道后缀的 id 必须用 getCurrentTrackId()。
    const trackId = dataManager.getCurrentTrackId() || bankId
    this._isShuffleTrack = dataManager.isCurrentTrackShuffle()
    this.SAVE_KEY = `qb_study_save_${trackId}_${part}`
    this.setData({ part, studyTip: motivation.getStudyTip() })
    this.loadWords(part)
    console.log('[study debug] _examples 状态:', !!this._examples)
    this._initConfusableIndex()
    // ★ 首次进入学习页：发音使用引导
    if (!wx.getStorageSync('audio_guide_shown')) {
      wx.showToast({ title: '点击🔊可听发音，听不到请检查蓝牙或静音', icon: 'none', duration: 3500 })
      wx.setStorageSync('audio_guide_shown', 1)
    }
    // ★ 检查未完成的生成任务
    this._checkPendingGenerate()
    // ★ 初始化 AI 造句按钮状态（隐藏开关 + 会员态）
    this.setData({
      aiBtnHidden: !!wx.getStorageSync('hide_ai_btn'),
      currentBankId: dataManager.getCurrentBankId() || ''
    })
    this._refreshArticleVip()
  },

  onShow() {
    // ★ 刷新会员态（支付后/后台回来）
    this._refreshArticleVip()
    this.setData({ aiBtnHidden: !!wx.getStorageSync('hide_ai_btn') })
    // ★ 修复：从后台/切页回来时，恢复计时器（onHide 已停止，避免"退出还在计时"）
    if (this._phase && this._phase !== 'done' && !this.data.showFinish) {
      if (this._totalRemaining > 0 && !this._totalTimer) this.resumeTotalTimer()
      if (this._phaseRemaining > 0 && !this._phaseTimer) this.resumePhaseTimer()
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

  /** ★ 手势引导：知道了（本次会话不再打扰，下次启动再说） */
  onGuideKnow() {
    this.setData({ showGestureGuide: false })
  },

  /** ★ 手势引导：以后不再提示（永久关闭） */
  onGuideNever() {
    this.setData({ showGestureGuide: false })
    try { wx.setStorageSync('qb_study_gesture_never', 1) } catch (e) {}
  },

  noop() {},

  onHide() { this.saveProgress(); this._commitStudiedWords(); this.stopAllTimers() },
  onUnload() { this.saveProgress(); this._commitStudiedWords(); this.stopAllTimers() },

  loadWords(part) {
    const bankId = dataManager.getCurrentBankId()
    const words = dataManager.getUnknownWords()
    const progress = dataManager.getProgress()
    console.log('[study debug] loadWords — bankId:', bankId,
      'unknownWords:', (words || []).length,
      'progressKeys:', Object.keys(progress).length)

    // _allWords 保留全量（含已学词），保证 restoreProgress 索引一致
    // ★ 乱序轨：只取本份「还没学完」的词 —— 顺序每天都会重排，
    //   跨天续学时以剩余未学词作为新列表，不会重复刷已掌握的词
    const shuffleTrack = dataManager.isCurrentTrackShuffle()
    const partWords = (words || []).filter(w => {
      if (w.part !== part) return false
      const wp = progress && progress[w.id]
      if (wp && wp.known) return false
      if (shuffleTrack) {
        if (wp && wp.stage >= 2) return false
      }
      return true
    })
    console.log('[study debug] part:', part, 'partWords:', partWords.length)

    // ★ 同步读取词库缓存，补充 frq/meaning/phonetic 字段（旧版或云端恢复的 unknown_words 可能缺失）
    var frqMap = {}
    var wordMap = {}
    try {
      var bankObj = require('../../../utils/bankStorage').readBank(bankId)
      if (bankObj && bankObj.words) {
        bankObj.words.forEach(function(w) {
          wordMap[w.id] = w
          if (w.frq) frqMap[w.id] = w.frq
        })
      }
    } catch (e) {}
    partWords.forEach(function(w) {
      if (!w.frq && frqMap[w.id]) w.frq = frqMap[w.id]
      if (w.meaning === undefined && wordMap[w.id] && wordMap[w.id].meaning !== undefined) w.meaning = wordMap[w.id].meaning
      if (w.phonetic === undefined && wordMap[w.id] && wordMap[w.id].phonetic !== undefined) w.phonetic = wordMap[w.id].phonetic
      // ★ 词库自带例句（如刘晓艳真题例句）：随词库数据下发，优先于公共词典例句库
      if (!w.example && wordMap[w.id] && wordMap[w.id].example) {
        w.example = wordMap[w.id].example
        w.exampleZh = wordMap[w.id].exampleZh || ''
      }
    })
    console.log('[study] 同步frqMap:', Object.keys(frqMap).length, '有frq词数:', partWords.filter(function(w){return w.frq}).length)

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
    this._enrichEtymology(partWords)
    const sylCnt = partWords.filter(w => w.syllables).length
    console.log('[study] 音节覆盖率:', sylCnt + '/' + partWords.length)
    if (partWords[1]) console.log('[study] 示例:', partWords[1].word, '→', partWords[1].syllables || '(无)')
    this._allWords = partWords  // 全量列表，索引稳定

    // ★ 异步加载词库，补充 frq / 自带例句（缓存为空或刚被清理时兜底）
    var self = this
    require('../../../services/wordBanks').getBank(bankId).then(function(bank) {
      console.log('[study] 异步词库:', bank && bank.words ? bank.words.length + '词' : '空')
      if (bank && bank.words) {
        var fm = {}
        var exm = {}
        bank.words.forEach(function(w) { if (w.frq) fm[w.id] = w.frq; if (w.example) exm[w.id] = w })
        var updated = false
        var exUpdated = false
        console.log('[study] 异步frqMap:', Object.keys(fm).length, '自带例句:', Object.keys(exm).length)
        for (var i = 0; i < self._allWords.length; i++) {
          var w = self._allWords[i]
          if (!w.frq && fm[w.id]) { w.frq = fm[w.id]; updated = true }
          if (!w.example && exm[w.id]) { w.example = exm[w.id].example; w.exampleZh = exm[w.id].exampleZh || ''; exUpdated = true }
        }
        if (updated && self._displayWords[self._localIdx]) {
          self.setData({ 'currentWord.frq': self._displayWords[self._localIdx].frq || 0 })
        }
        // ★ 词库自带例句刚补上（例如词库缓存刚被清理）：刷新当前词的例句显示
        var cwData = self.data.currentWord
        if (exUpdated && cwData && !cwData.example && exm[cwData.id]) {
          self.setData({
            'currentWord.example': exm[cwData.id].example,
            'currentWord.exampleZh': exm[cwData.id].exampleZh || ''
          })
          self._updateCurrentExample()
        }
      }
    }).catch(function(e){})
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
    // 预载发音：先获取 fileID，再预取 tempURL，播放时秒播
    // ★ 成本 + 音速优化：原来把整份词的 mp3 全量预下载（用户没听到的词也产生云存储下行流量）；
    //   现改为：只批量预取「播放链接」（零 mp3 流量，点击即播），并只为开头 1 个词预落盘 mp3。
    const wordsToPrefetch = this._allWords.slice(0, 20).map(w => w.word)
    if (wordsToPrefetch.length > 0) {
      ttsService.preloadAndPrefetch(wordsToPrefetch, null, { skipDownload: true }).catch(() => {})
      ttsService.prefetchLocal(wordsToPrefetch[0])
    }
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
      // 确保仍然是同一个单词（防止快速翻页时例句错位）
      if (this.data.currentWord && this.data.currentWord.word === cw.word) {
        this.setData({ exampleEn: en, exampleZh: zh, exampleFromBank: false })
      }
    }).catch(() => {})
  },


  /** 从全局音节表补充 syllables（音节表走云端静态数据，app.globalData 共享） */
  _enrichWords(partWords) {
    var sylMap = (getApp().globalData && getApp().globalData.syllablesMap) || {}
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

  /** ★ 三层补充词根词缀（静态库→AI缓存→规则引擎） */
  _enrichEtymology(words) {
    try { require('../../../utils/etymologyLookup').enrichWords(words) } catch (e) {}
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
    // ★ 修复：A-Z 跳转只是"查看"，不改变学习进度！
    //   之前 _cursor = targetIndex 会把"跳到哪"当作"学到哪"，
    //   导致没学过的词被 _commitStudiedWords(0..cursor) 误标记为已背（用户反馈：背20个变35个）
    //   这里保存原进度位置，跳转仅展示该词，不推进已学边界
    this._jumpFromCursor = this._cursor
    this._jumpFromLocalIdx = this._localIdx
    this._jumpFromPhase = this._phase
    // 仅临时更新展示（不改 _cursor 已学语义）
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
      showMeaning: this._isFirstEncounter(w),
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._wordShowTime = Date.now()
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
        part: this.data.part,
        // ★ 乱序轨：顺序每天刷新，续学点必须带上日期，跨天不再复用（否则游标会错位）
        day: require('../../../utils/dailyShuffle').dayKey()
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
      // ★ 乱序轨：单词顺序每天刷新，跨天的续学点游标会指到别的词上 → 当天重新开始
      //   （loadWords 已把未学词放在最前，从第一个词继续即可）
      if (this._isShuffleTrack) {
        const dk = require('../../../utils/dailyShuffle').dayKey()
        if (saved.day && saved.day !== dk) return false
      }

      // 检查边界：cursor 不能超过总数
      let cursor = saved.cursor || 0
      if (cursor >= this._allWords.length) cursor = 0

      let localIdx = saved.localIdx || 0
      let groupStart = saved.groupStart || 0
      // ★ 加固：groupStart 也做边界检查（它和 localIdx 相加会得到 _cursor，
      //   一旦越界，后续 _commitStudiedWords 会读到 undefined 而崩溃）
      if (groupStart < 0 || groupStart >= this._allWords.length) groupStart = 0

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
        showMeaning: phase === 'study' && this._isFirstEncounter(displayWords[localIdx]),
        wordIndex: localIdx,
        localTotal: displayWords.length,
        globalProgress: Math.round((cursor / Math.max(1, this._allWords.length)) * 100)
      })
      this._wordShowTime = Date.now()
      this._updateCurrentExample()
      this._refreshCurrentConfusables()
      this._playCurrentWord()

      // 恢复计时器：接着上次剩余时间继续走，不重置
      this._phaseRemaining = saved.phaseRemaining
      this._totalRemaining = saved.totalRemaining
      if (saved.totalRemaining > 0) this.resumeTotalTimer()
      if (saved.phaseRemaining > 0) this.resumePhaseTimer()

      // ★ 提示语带上剩余时间：避免用户疑惑"标题写 5 分钟学习，倒计时就该从 5 分钟开始"
      var remainMin = Math.ceil((saved.phaseRemaining || 0) / 60)
      wx.showToast({ title: '已恢复上次进度，本组剩余 ' + remainMin + ' 分钟', icon: 'none', duration: 2000 })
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
      showMeaning: this._isFirstEncounter(this._displayWords[0]),
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._wordShowTime = Date.now()
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    // ★ 先启动倒计时，再播放音频——防止 _playCurrentWord 异常中断导致倒计时不启动
    if (this._displayWords.length > 0) {
      this.startPhaseTimer(STUDY_DURATION)
    } else {
      this.finishStudy()
    }
    this._playCurrentWord()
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
    this._wordShowTime = Date.now()
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    // ★ 先启动倒计时，再播放音频
    if (groupWords.length > 0) {
      this.startPhaseTimer(REVIEW_DURATION)
    } else {
      this.afterReview()
    }
    this._playCurrentWord()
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

  /** ★ 智能加练：检查停留时间，超过8秒则追加到队列末尾（仅第5遍及之后复习生效）
   *  ★ 自动生成详解：停留 8 秒 → 所有阶段（学习1-2遍/复习3遍+）都后台预加载 AI 单词详解 */
  _checkSmartRepeat() {
    try {
      var enabled = wx.getStorageSync('smart_repeat_enabled')
      if (enabled === false) return
    } catch (e) {}

    var w = this.data.currentWord
    if (!w || !w.id) return

    var hesitateMs = this._wordShowTime ? Date.now() - this._wordShowTime : 0
    if (hesitateMs < 5000) return

    // ★ 自动生成 AI 单词详解：停留超过 8 秒（已确认卡壳）→ 静默在后台预加载详解
    //   用户下次点词卡/学完后查看时直接命中缓存，秒开（不重复调用，markWord 内部去重）
    //   ★ 所有阶段生效（学习 1-2 遍 / 复习 3 遍+ 都会触发）
    if (hesitateMs >= 8000 && w.word) {
      try {
        var wordDetailManager = require('../../../utils/wordDetailManager')
        wordDetailManager.markWord(w.word, w.meaning || '')
      } catch (e) {}
    }

    // ★ 加练（追加队列）：学习页微复习阶段（本组学完后的"记得/不记得"轮）触发。
    //   修复（审计 核心问题1）：原条件 `stage>=4` 在学习页恒不成立（学习队列只有 stage=2 的词）——
    //   改为"该词已复习过 ≥1 次仍卡壳"即加练，同时给用户"巩固练习"提示
    if (this._phase !== 'review') return
    var progress = dataManager.getProgress()
    var wp = progress[w.id]
    if (!wp) return

    // 检查重复次数（最多3次）
    var count = this._smartRepeatCount[w.id] || 0
    if (count >= 3) return

    this._smartRepeatCount[w.id] = count + 1
    // 追加到队列末尾
    this._displayWords.push(w)
    wx.showToast({ title: '巩固练习：再来一次', icon: 'none', duration: 1200 })
    console.log('[study] 智能加练：', w.word, '第' + (count + 1) + '次追加（停留' + Math.round(hesitateMs / 1000) + 's）')
  },
  _playCurrentWord() {
    const w = this.data.currentWord
    if (w && w.word) {
      var self = this
      setTimeout(() => ttsService.playWord(w.word, {
        onLoading: function (l) { self.setData({ audioLoading: l }) }
      }), 150)
    }
  },

  onPlaySound() {
    const w = this.data.currentWord
    if (w && w.word) {
      var self = this
      ttsService.playWord(w.word, {
        throttle: true,
        showError: true,
        onLoading: function (l) { self.setData({ audioLoading: l }) }
      })
    }
  },

  /** ★ 不熟：学习页的负向信号（智能调度数据采集 + 立刻巩固一次）
   *   - 记 rating=0 到事件流水（与复习页「没印象」同一套数据，供记忆模型/排期研究使用）
   *   - failCount++ / consecutivePass=0（与复习页一致，供难词判定复用）
   *   - 复用本会话已有的「智能加练」计数器：把这个词追加到本份末尾再来一次，每词每份最多 3 次
   *   - 复位 _wordShowTime，避免紧接着的 _checkSmartRepeat 因同一段停留时长重复追加
   */
  onUnfamiliar() {
    if (this._advancing) return
    if (this._jumpFromCursor !== undefined) { this._restoreAfterJump(); return }
    var w = this.data.currentWord
    if (w && w.id) {
      this._currentRating = 0
      try {
        var progress = dataManager.getProgress()
        var wp = progress[w.id]
        if (wp) {
          wp.failCount = (wp.failCount || 0) + 1
          wp.consecutivePass = 0
          dataManager.saveProgress(progress)
        }
      } catch (e) {}
      try {
        this._smartRepeatCount = this._smartRepeatCount || {}
        var count = this._smartRepeatCount[w.id] || 0
        if (count < 3 && this._displayWords) {
          this._smartRepeatCount[w.id] = count + 1
          this._displayWords.push(w)
          wx.showToast({ title: '再巩固一次', icon: 'none', duration: 1200 })
        }
      } catch (e) {}
      this._wordShowTime = Date.now()
    }
    this.onRemember()
  },

  /** ★ 上滑认识：卡片碎裂飞散 → 归入「我认识的词」（known 标记），随后照常推进 */
  onChopWord() {
    if (this._advancing) return
    if (this._jumpFromCursor !== undefined) { this._restoreAfterJump(); return }
    if (!this.data.currentWord) return
    var self = this
    this._advancing = true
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
    // 第三段：清场 → 落库 → 推进
    setTimeout(function () {
      // ★ 顺序修正：先换词（旧卡仍处于透明态，不会闪回旧词），同一渲染批次末尾再清碎片与样式
      self._commitChop()
      self._advancing = false
      self.onRemember()
      self.setData({ chopShow: false, flyShow: false, flyChop: false, dragStyle: '' })
    }, 720)
  },

  /** 斩的落库：known 标记 + 连过计数（在飞出动画结束后执行） */
  _commitChop() {
    var w = this.data.currentWord
    if (w && w.id) {
      this._currentRating = 1
      // ★ 只在"第一次"归入时提示：已在「我认识的词」里的词再上滑，静默推进即可
      //   （卡片本身已给出"已认识 ✓"结果章，重复弹提示只会打扰）
      var firstTime = true
      try {
        var progress = dataManager.getProgress()
        var wp = progress[w.id]
        firstTime = !(wp && wp.known)
        if (wp) {
          wp.known = true
          wp.consecutivePass = (wp.consecutivePass || 0) + 1
        } else {
          // ★ 修复：这个词还没有进度记录（第一遍刚看到就上滑）时，原来什么都不写 ——
          //   表现为"提示说已归入我认识的词，其实没记住"：词表·已认识里找不到它、
          //   下次学习它还会再出现。这里补建记录（与学习页标记、筛选页勾选一致）。
          progress[w.id] = {
            stage: 0,
            part: this.data.part,
            known: true,
            knownAt: Date.now(),
            consecutivePass: 1
          }
        }
        dataManager.saveProgress(progress)
      } catch (e) {}
      if (firstTime) wx.showToast({ title: '已归入我认识的词', icon: 'none', duration: 1200 })
      this._wordShowTime = Date.now()
    }
  },

  onRemember() {
    // ★ 修复（审计 UI域 G7）：防连点——快速双击会连跳两个词（中间词被跳过）
    if (this._advancing) return
    // ★ 修复：如果当前处于 A-Z 跳转查看态，先恢复跳转前的学习位置再继续
    if (this._jumpFromCursor !== undefined) {
      this._restoreAfterJump()
      return
    }
    this._advancing = true
    var self = this
    setTimeout(function () { if (self._advancing) self._advancing = false }, 250)
    this._checkSmartRepeat()
    // ★ 学习事件流水（智能调度数据采集）：学习页每次「记得了」也是一次回忆尝试。
    //   看卡时长必须在 _commitHesitation 重置 _wordShowTime 之前取。
    try {
      var evWord = this.data.currentWord
      if (evWord && evWord.id) {
        var evWp = dataManager.getProgress()[evWord.id] || {}
        require('../../../services/reviewEventLog').log({
          wordId: evWord.id, word: evWord.word, bankId: this.data.currentBankId,
          rating: (this._currentRating === 0) ? 0 : 1,
          stage: (typeof evWp.stage === 'number') ? evWp.stage : -1,
          due: evWp.nextReviewAt || 0,
          durationMs: this._wordShowTime ? (Date.now() - this._wordShowTime) : 0,
          source: 'study'
        })
      }
    } catch (e) {}
    this._currentRating = 1   // ★ 复位：默认「记住了」
    this._commitHesitation()
    if (this._phase !== 'study' && this._phase !== 'review') return
    haptics.light()  // ★ 推进触感
    const nextLocal = this._localIdx + 1

    if (nextLocal < this._displayWords.length) {
      this._localIdx = nextLocal
      if (this._phase === 'study') {
        this._cursor = this._groupStart + this._localIdx  // ★ 同步公式，防止后退后前进多加
        this._studyMax = Math.max(this._studyMax, this._cursor)
        // ★ 紧急修复：每次推进单词时立即保存 stage=2，防止 App 被杀丢失进度
        this._commitStudiedWords()
      }
      this.setData({
        wordIndex: nextLocal,
        currentWord: this._displayWords[nextLocal],
        swapDir: 'next',  // ★ 翻词动画方向
        showMeaning: this._isFirstEncounter(this._displayWords[nextLocal]),
        detailMarked: false,
        globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
      })
      this._wordShowTime = Date.now()
      this._updateCurrentExample()
      this._refreshCurrentConfusables()
      this._playCurrentWord()
      // 预取后面 3~5 个单词
      const prefetchStart = this._cursor + 3
      const prefetchCount = 5
      const upcomingWords = this._allWords.slice(prefetchStart, prefetchStart + prefetchCount).map(w => w.word)
      if (upcomingWords.length > 0) {
        // ★ 只取链接（零 mp3 流量）；下一个词预落盘（用户必定听到 → 本地播放、1 次流量、零延迟）
        ttsService.preloadAndPrefetch(upcomingWords, null, { skipDownload: true }).catch(() => {})
        ttsService.prefetchLocal(upcomingWords[0])
      }
      return
    }

    // 当前阶段单词过完
    if (this._phase === 'study') {
      this._cursor = Math.min(this._groupStart + this._displayWords.length, this._allWords.length)
      // ★ 紧急修复：阶段结束时也立即保存
      this._commitStudiedWords()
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
      wp = { stage: 0, part: this.data.part, marked: true, markedAt: Date.now() }
      progress[w.id] = wp
    } else {
      wp.marked = !wp.marked
      if (wp.marked) { wp.markedAt = Date.now() } else { wp.markedAt = 0 }
    }
    dataManager.saveProgress(progress)
    if (wp.marked) haptics.medium()  // ★ 标记为没印象（答错）触感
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
      // 已加入 → 取消
      wordDetailManager.unmarkWord(w.word)
      this.setData({ detailMarkedCount: wordDetailManager.getMarkedCount(), detailMarked: false })
      return
    }
    var ok = wordDetailManager.markWord(w.word, w.meaning || '')
    if (ok) {
      this.setData({ detailMarkedCount: wordDetailManager.getMarkedCount(), detailMarked: true })
    }
  },

  /** 打开选词弹窗（手动触发，由用户主动点击） */
  onOpenSentenceSelect() {
    var words = this.data.aiSentenceWords.slice()
    if (words.length < SENTENCE_MIN) {
      wx.showToast({ title: '至少标记 ' + SENTENCE_MIN + ' 个单词才能生成', icon: 'none' })
      return
    }
    var recCount = getRecommendedCount(words.length)
    var selectedMap = {}
    for (var i = 0; i < Math.min(recCount, words.length); i++) {
      selectedMap[i] = true
    }
    this.setData({
      sentenceSelectOpen: true,
      sentenceSelectWords: words,
      sentenceSelectedMap: selectedMap,
      sentenceSelectedCount: Math.min(recCount, words.length)
    })
  },

  /** 切换选词弹窗中的单词勾选 */
  onToggleWordSelect(e) {
    var idx = parseInt(e.currentTarget.dataset.idx)
    var map = this.data.sentenceSelectedMap
    var count = this.data.sentenceSelectedCount || 0
    if (map[idx]) {
      map[idx] = false
      count = Math.max(0, count - 1)
    } else {
      if (count >= SENTENCE_MAX) {
        wx.showToast({ title: '最多选择 ' + SENTENCE_MAX + ' 个单词', icon: 'none' })
        return
      }
      map[idx] = true
      count++
    }
    this.setData({ sentenceSelectedMap: map, sentenceSelectedCount: count })
  },

  /** 确认选词并生成 */
  onConfirmSentenceSelect() {
    var words = this.data.sentenceSelectWords
    var map = this.data.sentenceSelectedMap
    var selected = []
    for (var i = 0; i < words.length; i++) {
      if (map[i]) selected.push(words[i])
    }
    if (selected.length < SENTENCE_MIN) {
      wx.showToast({ title: '至少选择 ' + SENTENCE_MIN + ' 个单词', icon: 'none' })
      return
    }
    // 重置弹窗并开始生成
    this.setData({
      sentenceSelectOpen: false,
      aiSentenceWords: selected,
    })
    this._startBackgroundGenerate()
  },

  /** 关闭选词弹窗 */
  onCloseSentenceSelect() {
    this.setData({ sentenceSelectOpen: false })
  },

  /** 确认弹窗 - 立即生成（后台静默，不中断学习） */
  onConfirmGenerate() {
    this.setData({ showSentenceConfirm: false })
    this._startBackgroundGenerate()
  },

  /** ★ AI 短文生成（「笔灵」风格匹配） */
  _startBackgroundGenerate() {
    var self = this
    var words = this.data.aiSentenceWords.slice()
    try { wx.setStorageSync('qb_ai_pending_words', words) } catch (e) {}

    var bannerText = '✨ 短文正在后台生成...'
    self.setData({
      articleStatus: 'generating',
      articleBannerText: bannerText,
      articleBannerHidden: false
    })

    // ★ 付费判断（统一 vipCheck：月卡/词库解锁/分享额度）
    var app = getApp()
    var check = app.vipCheck('article', this.data.currentBankId)
    if (!check.ok) {
      // 非会员：静默忽略，不弹窗不跳转（付费墙仅由用户主动点锁定按钮触发）
      try { wx.removeStorageSync('qb_ai_pending_words') } catch (e) {}
      self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true, aiSentenceWords: [] })
      return
    }

    self._doGenerate(words)
  },

  /** 执行短文生成 */
  _doGenerate(words) {
    var self = this
    aiArticleService.generateArticle(words, {}).then(function (res) {
      if (res.ok) {
        try { wx.removeStorageSync('qb_ai_pending_words') } catch (e) {}
        try { wx.setStorageSync('qb_ai_article_new', true) } catch (e) {}
        self.setData({
          articleStatus: 'done',
          articleBannerText: '✅ 短文已生成，点击查看',
          aiSentenceWords: []
        })
      } else {
        // ★ P1-8：服务端额度/会员拒绝（每日 1 篇限额）→ 友好提示，不再显示"失败重试"
        if (res.code === 'QUOTA') {
          self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true })
          wx.showToast({ title: res.error || '今日免费短文已用完，升级会员可无限生成', icon: 'none', duration: 2500 })
          return
        }
        if (res.code === 'PAYWALL') {
          self.setData({ articleStatus: '', articleBannerText: '', articleBannerHidden: true })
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
        self.setData({ articleStatus: 'failed', articleBannerText: '❌ 短文生成失败，点击重试' })
      }
    }).catch(function () {
      self.setData({ articleStatus: 'failed', articleBannerText: '❌ 网络错误，请重试' })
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

  _checkPendingGenerate() {
    try {
      var pending = wx.getStorageSync('qb_ai_pending_words')
      if (pending && pending.length > 0) {
        // ★ 云成本审计：原来只要待办还在（生成失败时也会保留），每次进学习页都会自动重跑一次
        //   「短文生成」——全项目最贵的一次 AI 调用（aiGenerateArticle：300s 超时 / 1024MB）。
        //   现在同一批词最多自动重试 2 次，之后只显示失败提示条，由用户手动点重试。
        var tryKey = 'qb_ai_pending_try_' + pending.length + '_' + String(pending[0]) + '_' + String(pending[pending.length - 1])
        var tried = 0
        try { tried = wx.getStorageSync(tryKey) || 0 } catch (e) {}
        if (tried >= 2) {
          console.log('[study] AI 短文待办已自动重试', tried, '次，改为手动重试')
          this.setData({ articleStatus: 'failed', articleBannerText: '❌ 短文生成失败，点击重试' })
          return
        }
        try { wx.setStorageSync(tryKey, tried + 1) } catch (e) {}
        this.setData({ aiSentenceWords: pending })
        this._startBackgroundGenerate()
      }
    } catch (e) {}
  },

  /** ★ A-Z 跳转查看后，恢复跳转前的学习位置（记得/上一个时调用） */
  _restoreAfterJump() {
    this._cursor = this._jumpFromCursor
    this._localIdx = this._jumpFromLocalIdx || 0
    this._phase = this._jumpFromPhase || this._phase
    // 恢复正确的展示列表
    if (this._phase === 'review') {
      const end = Math.max(this._cursor, this._studyMax)
      this._displayWords = this._allWords.slice(this._groupStart, end)
    } else {
      this._displayWords = this._allWords.slice(this._cursor)
    }
    if (this._localIdx >= this._displayWords.length) this._localIdx = 0
    this._jumpFromCursor = undefined
    this._jumpFromLocalIdx = undefined
    this._jumpFromPhase = undefined
    this.setData({
      currentWord: this._displayWords[this._localIdx],
      wordIndex: this._localIdx,
      localTotal: this._displayWords.length,
      showMeaning: this._phase === 'study' && this._isFirstEncounter(this._displayWords[this._localIdx])
    })
    this._wordShowTime = Date.now()
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
  },

  /** 回退到上一个单词 */
  onPrevious() {
    // ★ 修复（审计 UI域 G7）：防连点
    if (this._advancing) return
    this._advancing = true
    var self = this
    setTimeout(function () { if (self._advancing) self._advancing = false }, 250)
    // ★ 修复：A-Z 跳转查看态 → 先恢复学习位置（同 onRemember）
    if (this._jumpFromCursor !== undefined) {
      this._restoreAfterJump()
      return
    }
    this._commitHesitation()
    if (this._localIdx <= 0) return
    this._localIdx--
    if (this._phase === 'study') {
      this._cursor = this._groupStart + this._localIdx  // ★ 同步公式，防止后退后前进多加
    }
    const w = this._displayWords[this._localIdx]
    if (!w) return
    this.setData({
      wordIndex: this._localIdx,
      currentWord: w,
      swapDir: 'prev',  // ★ 翻词动画方向
      showMeaning: this._isFirstEncounter(w),
      detailMarked: false,
      globalProgress: Math.round((this._cursor / Math.max(1, this._allWords.length)) * 100)
    })
    this._wordShowTime = Date.now()
    this._updateCurrentExample()
    this._refreshCurrentConfusables()
    this._playCurrentWord()
  },

  // ===== 单词进度 =====

  /** 将已学完的单词标记为 stage=2，立即持久化（仅从未学过的词） */
  _commitStudiedWords() {
    // ★ 修复：提交范围 = 真正学到的位置 _studyMax（而非 _cursor）
    //   _cursor 可能被 A-Z 跳转/后退影响，_studyMax 只在"记得"推进时更新（最可靠）
    var commitEnd = Math.max(this._studyMax, this._cursor)
    // ★ 修复崩溃（Cannot read property 'id' of undefined）：
    //   存档里的游标可能大于当前列表长度 —— 例如上次学到的位置之后，
    //   有些词已被标记为「我认识的词」，loadWords 会把它们筛掉，列表就变短了。
    //   越界后 this._allWords[i] 是 undefined，紧接着取 w.id 就抛异常。
    if (commitEnd > this._allWords.length) {
      console.warn('[study._commitStudiedWords] 游标越界已修正：commitEnd=', commitEnd,
        'allWords=', this._allWords.length)
      commitEnd = this._allWords.length
    }
    if (commitEnd <= 0) return
    const progress = dataManager.getProgress()
    const now = Date.now()
    let committedNew = 0  // ★ 本次新标记 stage=2 的单词数
    let alreadyDone = 0   // ★ 已经有 stage>=2 的单词数（跳过）
    // 使用当前时间而非 _sessionStart：跨天续学时确保复习时间线从实际学习日算起
    for (let i = 0; i < commitEnd; i++) {
      const w = this._allWords[i]
      if (!w || !w.id) continue   // ★ 第二道保险：空位/脏数据直接跳过，不让整页崩掉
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

    // ★ 每日活动流水：精确统计新学（趋势图用，不被后续复习覆盖）
    if (committedNew > 0) dataManager.recordDailyActivity('new', committedNew)

    // ★ 每日目标打卡检查
    var ci = dataManager.tryDailyCheckin()
    if (ci.newlyCheckedIn) {
      var streak = ci.streakDays || 1
      var subscribeMessage = require('../../../utils/subscribeMessage')
      // ★ 记录学习时间（用于自动推荐提醒时间）
      try { subscribeMessage.recordStudyTime() } catch (e) {}
      // ★ 打卡弹窗：增加复习提醒引导，confirm 按钮同步触发订阅授权
      wx.showModal({
        title: '🎉 今日打卡完成',
        content: '连续打卡 ' + streak + ' 天\n💡 开启复习提醒，每天准时背词不遗忘',
        confirmText: '开启提醒',
        cancelText: '稍后',
        success: function (res) {
          if (res.confirm) {
            // ★ 同步调用订阅授权（confirm 点击事件中，符合微信要求）
            subscribeMessage.requestReviewReminder({
              skipCooldown: true,
              onSuccess: function () {
                var status = subscribeMessage.getReminderStatus()
                wx.showToast({ title: '已开启（每天 ' + status.time + '）', icon: 'none' })
              },
              onReject: function () {
                wx.showToast({ title: '已取消，可在首页卡片开启', icon: 'none' })
              },
              onFail: function (err) {
                if (err && err.reason === 'ban') {
                  wx.showModal({ title: '订阅被禁止', content: '请打开微信→设置→隐私→订阅消息授权后重试', showCancel: false })
                } else {
                  wx.showToast({ title: '可在首页卡片开启提醒', icon: 'none' })
                }
              }
            })
          }
        }
      })
    }
  },

  // ===== 完成 =====

  finishStudy() {
    if (this._phase === 'done') return
    this._phase = 'done'
    this.stopAllTimers()

    // ★ 搭子打卡：学习完成自动打卡（fire-and-forget，不阻塞学习流程，失败静默；一份学习只触发一次）
    if (!this._teamCheckinDone) {
      this._teamCheckinDone = true
      try {
        wx.cloud.callFunction({ name: 'teamService', data: { action: 'checkin' } }).catch(function () {})
      } catch (e) {}
    }

    try { wx.removeStorageSync(this.SAVE_KEY) } catch (e) {}

    // 兜底：确保所有已学单词已提交
    this._commitStudiedWords()

    // ★ 用显式 bankId 读取，避免无参 getStudyPlan() 依赖 _currentBankId 同步问题导致返回 null、
    //   进而漏写 lastStudyTime（冷却锚缺失 → getLastStudyTime 兜底返回 now-20h → 永远差一点、永久卡死）
    const plan = dataManager.getStudyPlan(this.data.currentBankId) || dataManager.getStudyPlan()
    if (!plan) return
    // ★ 修复（审计 核心问题2）：记录"本份学完时间"供 20h 冷却判定（reviewCalc.getLastStudyTime 优先读取），
    //   否则冷却锚定 plan.createdAt，第 2 份起学完立即解锁
    try {
      const doneAt = Date.now()
      plan.lastStudyTime = doneAt
      // ★ 彻底修复：写入专用「本份完成锚点」，它是 20h 冷却的唯一可信来源。
      //   firstStudyAt 会在速刷/复习（距上次 >12h）时被刷新为 now，用它当锚点会把冷却无限往前推；
      //   partCompletedAt 只在「本份真正学完」时写入，不受复习影响。
      plan.partCompletedAt = doneAt
      plan.partCompletedPart = this.data.part
      dataManager.saveStudyPlan(plan)
    } catch (e) {}
    // ★ 数据安全：本份学完自动备份（同一份只备份一次，失败由补偿同步重试）
    try {
      require('../../../utils/backupService').autoBackup('study_' + (plan.bankId || '') + '_' + this.data.part + '_' + (this._sessionStart || 0))
    } catch (e) {}

    // 构建今日待复习列表
    // ★ 修复：进度统计以「本组已学到的最远位置」为准，避免回看上一个词后统计漏算
    const done = Math.min(this._allWords.length, Math.max(this._cursor, this._studyMax || 0))
    const partStart = this._groupStart || 0
    const partDone = done - partStart  // ★ 当前这一份的单词数
    const baseTime = this._sessionStart || Date.now()
    const upcomingReviews = [
      { label: '30分钟后（第3遍）', time: new Date(baseTime + 30 * 60 * 1000), count: partDone },
      { label: '12小时后（第4遍）',  time: new Date(baseTime + 12 * 3600 * 1000), count: partDone }
    ].map(r => ({
      label: r.label,
      time: `${String(r.time.getHours()).padStart(2, '0')}:${String(r.time.getMinutes()).padStart(2, '0')}`,
      count: r.count
    }))

    const left = this._allWords.length - done
    let desc = '今日复习提醒'
    if (left > 0) {
      desc = `本份 ${partDone} 个已完成（第1-2遍），累计 ${done} 个，剩余 ${left} 个待背`
    } else {
      desc = `本份 ${partDone} 个已完成，全部 ${done} 个单词已学完`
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
      markedHint = `🏷️ 有 ${markedCount} 个难词，可在词表中筛选查看并重点复习`
    }

    // ★ 犹豫统计 + 难词本检查
    let hardWordsHint = ''
    let hesitateCount = 0
    for (const w of this._allWords) {
      const wp = progress[w.id]
      if (wp && wp.hesitateCount > 0) hesitateCount++
    }
    const hardCount = dataManager.getHardWordCount('', this.data.part)
    if (hardCount > 0) {
      hardWordsHint = `🔥 本份有 ${hardCount} 个难词，点击进入攻坚遍`
    } else if (hesitateCount > 0) {
      hardWordsHint = `⏱️ 你在 ${hesitateCount} 个词上犹豫较久，可能还没真正记住`
    }

    // ★ 场景1：标记词占比 ≥40% 时，提示语境记忆法
    let studyTip = ''
    if (markedCount >= Math.max(3, Math.round(done * 0.4))) {
      studyTip = studyTips.getMarkedManyTip().text
    }

    // ★ 学习完成：未订阅用户显示"开启复习提醒"按钮
    var finishReminder = null
    try {
      var sub1 = require('../../../utils/subscribeMessage')
      if (!sub1.isSubscribed()) {
        finishReminder = { time: sub1.getReminderTime() }
      }
    } catch (e) {}

    // ★ 组装本次所学单词，供 AI 语境短文入口使用
    const aiEntryWords = []
    for (let ai = partStart; ai < done && ai < this._allWords.length; ai++) {
      const aw = this._allWords[ai]
      if (aw && aw.word) {
        aiEntryWords.push({ word: aw.word, meaning: aw.meaning || '' })
      }
    }

    // ★ 完成文案精简：标题 + 一行小字（进度信息合一，不再堆砌）
    var finishTitle = `🎉 本份 ${partDone} 词学完！`
    var finishDesc = left > 0
      ? `累计 ${done} 个，剩余 ${left} 个待背 · 这份单词很快就是你的了`
      : `全部 ${done} 个单词已学完 · 这份单词从此是你的了`

    // ★ 提示三选一（难词 > 标记词 > 背词方法），只显示最高优先级一条，不再堆砌
    var topHint = hardWordsHint || markedHint || studyTip

    haptics.heavy()  // ★ 完成本份触感
    this.setData({
      showFinish: true,
      finishTitle: finishTitle,
      finishDesc: finishDesc,
      upcomingReviews,
      markedHint: topHint,
      hardWordsHint: '',
      studyTip: '',
      finishReminder,
      aiEntryWords,
      posterData: {
        bankId: plan.bankId || '',
        bankName: plan.bankName || '',
        wordsCount: partDone,
        dayDone: plan.currentPart,
        dayTotal: plan.partCount,
        percent: Math.round((plan.currentPart / plan.partCount) * 100)
      }
    })

    // ★ 学完后如果有标记详解的词，延时弹窗
    if (wordDetailManager.getMarkedCount() > 0) {
      var self = this
      setTimeout(function () { self._showDetailPopup() }, 1500)
    }
  },

  /** ★ 显示详解弹窗 + 加载动态两维度（付费） */
  async _showDetailPopup() {
    var details = wordDetailManager.getLoadedDetails()
    this.setData({ showDetailPopup: true, detailData: details })

    // ★ 批量加载动态两维度（loadDynamic 内部已做会员判断，非会员自动锁定，无需消耗额度）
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

  /** ★ 判断单词是否第一次遇到（无学习记录且无标记） */
  _isFirstEncounter(word) {
    if (!word || !word.id) return false
    const progress = dataManager.getProgress()
    const wp = progress[word.id]
    return !wp || (wp.stage === 0 && !wp.marked)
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
      // 换词：把上一个词留作"只读回看"，并把卡片复位到正面
      this._previousWord = this._cardWord
      this._cardWord = { word: w.word, meaning: w.meaning }
      this._cardWordId = w.id
      obj.flipped = false
      obj.dragX = 0
      obj.dragRot = 0
      obj.dragOpacity = 1
      obj.dragStyle = ''
      // ★ 修复：换词时把手势残留也一并清掉（否则中断的上滑光晕 / 结果章会跟到下一个词）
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

  /** 点卡片翻面（释义与三个功能钮在背面） */
  onFlipCard() {
    if (this._suppressTap) { this._suppressTap = false; return }
    this.setData({ flipped: !this.data.flipped })
  },

  /** 拖拽作答：手势优先，按钮只是兜底 */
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

    // ★ 上滑（纵向主导）→ 已认识：整卡"往上 + 往后倒"（上移 + translateZ 后退 + 上缘后倒时上窄下宽）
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

    // ★ 左右滑 → 记住了(绿) / 不熟(灰)：只靠卡片光圈与位移反馈，不出现任何文字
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

    // ★ 未过阈值（滑一半松手）→ 带回弹的自然归位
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

  /** 结果章飞出 → 再走原有逻辑（复用 onRemember/onUnfamiliar，不重复实现） */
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
    if (!prev) {
      var all = this._allWords || []
      var cur = this.data.currentWord
      for (var i = 0; i < all.length; i++) {
        if (cur && all[i].id === cur.id && i > 0) { prev = all[i - 1]; break }
      }
    }
    if (!prev || !prev.word) {
      wx.showToast({ title: '已经是第一个词', icon: 'none' })
      return
    }
    this.setData({ peekShow: true, peekWord: { word: prev.word, meaning: prev.meaning || '' } })
  },

  onClosePeek() { this.setData({ peekShow: false }) },

  /** 阻止冒泡用的空方法（选词弹窗与回看浮层都在用，此前一直未定义） */
  noop() {},

  onShowMeaning: function () {
    this.setData({ showMeaning: true })
  },

  /** ★ 例句折叠：点击展开/收起中文翻译 */
  onToggleExample() {
    this.setData({ exampleZhShown: !this.data.exampleZhShown })
  },

  /** ★ 返回首页：优先回上一页；页面栈太浅（直接进学习）就切回首页 tab */
  onBackHome() {
    try {
      var pages = getCurrentPages()
      if (pages && pages.length > 1) {
        wx.navigateBack()
        return
      }
    } catch (e) {}
    wx.switchTab({ url: '/pages/index/index' })
  },

  /** ★ 跳转攻坚遍（从难词本取词） */
  onStartHardReview() {
    const bankId = dataManager.getCurrentBankId()
    wx.navigateTo({
      url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&part=' + this.data.part + '&hardMode=1'
    })
  },

  onShareAppMessage() {
    return {
      title: '七遍词 · 第' + this.data.part + '份学习',
      path: '/subpkg_bank1/pages/study/study?part=' + this.data.part,
          }
  },

  onSharePoster() {
    const pd = this.data.posterData
    if (!pd) return
    // ★ 海报改为半屏弹层（不再跳转页面，下滑即关闭）
    this.setData({ posterShow: true, posterOptions: pd })
  },

  /** 海报半屏弹层关闭 */
  onPosterClose() {
    this.setData({ posterShow: false })
  },

  /** ★ 学习完成面板：一键开启复习提醒（点击事件同步调用） */
  onEnableReminderInFinish() {
    var self = this
    var sub = require('../../../utils/subscribeMessage')
    sub.requestReviewReminder({
      skipCooldown: true,
      onSuccess: function () {
        var status = sub.getReminderStatus()
        wx.showToast({ title: '已开启（每天 ' + status.time + '）', icon: 'none' })
        self.setData({ finishReminder: null })
      },
      onReject: function () {
        wx.showToast({ title: '已取消', icon: 'none' })
        self.setData({ finishReminder: null })
      },
      onFail: function () {
        wx.showToast({ title: '开启失败，可在首页开启', icon: 'none' })
        self.setData({ finishReminder: null })
      }
    })
  },


  onToggleTopHide() {
    this.setData({ topHidden: !this.data.topHidden })
  },

  onToggleProgress() {
    this.setData({ progressCollapsed: !this.data.progressCollapsed })
  },
})