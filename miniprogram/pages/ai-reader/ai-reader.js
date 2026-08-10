/**
 * AI 语境短文生成工具页
 * ─────────────────────────────
 * ★ 独立 TabBar 页面（第 4 个 Tab），用户主动选词生成 AI 短文
 *
 * ★ 免费/付费逻辑：
 *   免费用户：仅"最近学习"Tab + 固定 20 词 + 1 篇免费额度
 *   付费会员：4 个 Tab 全解锁 + 20-100 词 + 无限生成
 *
 * ★ 数据来源：dataManager 遍历所有词库的 qb_progress_* + qb_bank_*
 *   收集 stage >= 1 的已学单词，按 Tab 筛选后调用云函数生成
 */
var dataManager = require('../../services/dataManager')
var membershipService = require('../../services/membershipService')
var aiArticleService = require('../../services/aiArticleService')
var { getTabBarPad } = require('../../utils/tabBarPad')
var shareImageManager = require('../../utils/shareImageManager')
var ttsService = require('../../services/ttsService')

Page({
  data: {
    // ===== 状态区 =====
    masteredCount: 0,
    totalLearned: 0,
    isPro: false,
    canGenerate: false,
    isGenreVip: false,
    todayGenre: null,
    // ===== 选词（今日所学单词展示 + 跳转独立页面） =====
    selectedMap: {},               // { word: true }
    selectedCount: 0,
    todayWords: [],                // 今日所学单词（倒序，含 word + firstStudyAt）
    currentBankId: '',             // 当前词库ID（paywall 词库解锁用）

    // ===== 风格选择 =====
    genres: [],
    selectedGenre: 'biling',    // 'biling' = 笔灵自动匹配, 或具体 genreKey = 手动选择
    autoGenreMatch: null,       // 智能匹配结果
    showGenreMatch: false,
    showBilingDetail: false,
    showGrammarList: false,     // 句型列表折叠
    showTenseList: false,       // 时态列表折叠

    // ===== 语法句型选择（付费） =====
    grammarOptions: [
      { key: 'relative', label: '定语从句', example: 'The book that I bought...' },
      { key: 'adverbial', label: '状语从句', example: 'Although it was raining...' },
      { key: 'passive', label: '被动语态', example: 'The letter was written by...' },
      { key: 'subjunctive', label: '虚拟语气', example: 'If I were you, I would...' },
      { key: 'inversion', label: '倒装句', example: 'Never have I seen...' },
      { key: 'emphatic', label: '强调句', example: 'It was him who broke...' },
      { key: 'nonfinite', label: '非谓语动词', example: 'Walking home, she noticed...' },
      { key: 'noun_clause', label: '名词性从句', example: 'What he said surprised me.' },
      { key: 'parallel', label: '并列结构', example: 'She likes reading, writing, and singing.' },
      { key: 'rhetorical', label: '修辞问句', example: 'Who could have known?' }
    ],
    tenseOptions: [
      { key: 'present_simple', label: '一般现在时', example: 'She works every day.' },
      { key: 'past_simple', label: '一般过去时', example: 'He walked home yesterday.' },
      { key: 'present_perfect', label: '现在完成时', example: 'I have finished my work.' },
      { key: 'past_perfect', label: '过去完成时', example: 'She had left before I arrived.' },
      { key: 'present_continuous', label: '现在进行时', example: 'They are watching TV now.' },
      { key: 'future_simple', label: '一般将来时', example: 'I will call you tomorrow.' },
      { key: 'active_voice', label: '主动语态为主', example: 'The cat chased the mouse.' },
      { key: 'passive_voice', label: '被动语态为主', example: 'The mouse was chased by the cat.' }
    ],
    selectedGrammar: {},        // { key: true }
    selectedGrammarCount: 0,
    showGrammarPanel: false,    // 语法面板折叠状态
    grammarHighlights: [],      // 生成返回的语法高亮数据
    grammarMissing: [],         // 未使用的语法列表

    // ===== 生成 =====
    generating: false,

    // ===== 文章展示 =====
    article: null,
    articleGenre: null,
    showArticle: false,
    usedWordCount: 0,
    showStats: false,
    isFavorited: false,
    paragraphs: [],

    // ===== 历史 =====
    history: [],
    displayHistory: [],
    historyExpanded: false,
    hiddenHistoryCount: 0,

    // ===== 付费弹窗 =====
    showPaywall: false,

    // ===== 成就系统 =====
    achievementInfo: null,
    showStreakGift: false,
    streakGiftCoupon: null,

    // ===== TabBar =====
    tabBarPad: 80,

    // ===== ★ 单词释义浮动弹窗 =====
    wordPopup: { show: false, word: '', meaning: '', phonetic: '', top: 0, left: 0 },
    // ★ 标亮模式
    highlightMode: false,
    highlightedWords: {}
  },

  // 页面级私有变量（不放 data，不触发渲染）
  _allLearnedWords: [],
  _meaningMap: {},

  onLoad() {
    var genres = aiArticleService.getAllGenres()
    var todayGenre = aiArticleService.getTodayGenre()
    this.setData({ genres: genres, todayGenre: todayGenre })

    // ★ 延迟初始化：让 onLoad 立即返回，不阻塞 Tab 切换
    var self = this
    setTimeout(function () { self._initData() }, 0)
  },

  onShow() {
        // 同步自定义 TabBar 选中态（第 4 个 Tab，索引 3）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
    this.setData({ tabBarPad: getTabBarPad() })
    // ★ 检测是否有外部传入的待勾选单词（来自单词详解弹窗"生成短文"按钮）
    var app = getApp()
    if (app.globalData.pendingAiWordList && app.globalData.pendingAiWordList.length > 0) {
      var pendingList = app.globalData.pendingAiWordList
      app.globalData.pendingAiWordList = null
      this._autoSelectWords(pendingList)
    }
    // ★ 清除新短文标记（用户已进入AI短文页）
    try { wx.removeStorageSync('qb_ai_article_new') } catch (e) {}
    // ★ 【沉没成本促单】连续打卡礼包检查
    this._checkStreakGift()
  },

  onUnload() {
    // ★ 释放大数组，防止内存泄漏
    this._allLearnedWords = null
    this._filteredWords = null
    this._allConfusableSections = null
    this._meaningMap = null
  },

  // ===== 数据初始化 =====

  _initData() {
    var allWords = this._collectAllLearnedWords()
    this._allLearnedWords = allWords

    var mastered = 0
    for (var i = 0; i < allWords.length; i++) {
      if (allWords[i].stage >= 7) mastered++
    }

    // ====== 【付费判断】统一 vipCheck（月卡/永久/词库解锁）======
    // ★ 用 dataManager.getCurrentBankId() 实时取：此时 currentBankId 尚未 setData，且切词库后需取最新值
    var articleCheck = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
    var vs = membershipService.getVipStatus()
    var isPaid = articleCheck.ok && articleCheck.reason !== 'share'  // 月卡/永久/词库解锁
    var maxCount = isPaid ? 100 : 20
    var wordCount = isPaid ? (this.data.wordCount || 30) : 20

    // ★ 今日所学单词（firstStudyAt >= 今天0点，按时间倒序，最近学的在前）
    var todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    var todayStartTs = todayStart.getTime()
    var todayList = []
    for (var ti = 0; ti < allWords.length; ti++) {
      if (allWords[ti].firstStudyAt && allWords[ti].firstStudyAt >= todayStartTs) {
        todayList.push(allWords[ti])
      }
    }
    todayList.sort(function (a, b) { return (b.firstStudyAt || 0) - (a.firstStudyAt || 0) })

    this.setData({
      masteredCount: mastered,
      totalLearned: allWords.length,
      isPro: articleCheck.ok,              // 能生成即会员级显示
      canGenerate: articleCheck.ok,
      isGenreVip: isPaid,                  // 文体风格：月卡/永久/词库解锁可用
      selectedMap: {},             // ★ 初始为空，不自动勾选任何词
      selectedCount: 0,
      todayWords: todayList,        // ★ 今日所学单词（倒序）
      currentBankId: dataManager.getCurrentBankId() || ''  // ★ paywall 词库解锁用
    })

    // ★ 加载上次保存的语法偏好（仅付费会员，share 试用用户不带语法）
    if (isPaid) {
      try {
        var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
        var gCount = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] }).length
        if (gCount > 0) {
          this.setData({ selectedGrammar: savedGrammar, selectedGrammarCount: gCount })
        }
      } catch (e) {}
    }

    this._refreshHistory()
  },

  /**
   * ★ 遍历所有词库，收集全部已学单词（stage >= 1）
   */
  _collectAllLearnedWords() {
    var allPlans = dataManager.getAllStudyPlans()
    var result = []
    var seen = {}  // ★ 去重：同一单词只保留一条（取 stage 最高的）

    for (var i = 0; i < allPlans.length; i++) {
      var p = allPlans[i]
      var bankId = p.bankId
      var progress = dataManager.getProgress(bankId)
      var words = dataManager.getUnknownWords(bankId)
      if (!words || !progress) continue
      for (var j = 0; j < words.length; j++) {
        var w = words[j]
        var wp = progress[w.id]
        if (wp && wp.stage >= 1) {
          var wordLower = (w.word || '').toLowerCase()
          // ★ 去重：已有该词且 stage 更高 → 跳过；已有但 stage 更低 → 替换
          if (seen[wordLower]) {
            var existing = seen[wordLower]
            if ((wp.stage || 0) > existing.stage) {
              existing.bankId = bankId
              existing.stage = wp.stage || 0
              existing.firstStudyAt = wp.firstStudyAt || 0
              existing.lastReviewedAt = wp.lastReviewedAt || 0
            }
            continue
          }
          var item = {
            word: w.word,
            meaning: w.meaning || '',
            phonetic: w.phonetic || '',
            bankId: bankId,
            stage: wp.stage || 0,
            firstStudyAt: wp.firstStudyAt || 0,
            lastReviewedAt: wp.lastReviewedAt || 0,
            isLong: false,
            isConfusable: false,
            confusableWith: ''
          }
          seen[wordLower] = item
          result.push(item)
        }
      }
    }
    return result
  },

  /** ★ 从外部传入单词列表，自动勾选（仅勾选已学过的词） */
  _autoSelectWords(wordList) {
    var map = Object.assign({}, this.data.selectedMap)
    var hit = 0
    if (this._allLearnedWords) {
      for (var i = 0; i < wordList.length; i++) {
        var w = (wordList[i] || '').toString()
        if (!w) continue
        for (var j = 0; j < this._allLearnedWords.length; j++) {
          if (this._allLearnedWords[j].word === w) { map[w] = true; hit++; break }
        }
      }
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
    if (hit > 0) {
      wx.showToast({ title: '已勾选 ' + hit + ' 个难词', icon: 'none' })
    } else {
      wx.showToast({ title: '这些词尚未学习', icon: 'none' })
    }
  },

  /**
   * ★★ 打开选词页面 ★★
   * 将完整已学单词列表和当前已选单词通过 globalData 传递
   */
  onOpenWordPicker() {
    var app = getApp()
    // 构建完整单词列表（含音标、释义、长词标记）
    var allWords = (this._allLearnedWords || []).map(function (w) {
      return {
        word: w.word,
        meaning: w.meaning || '',
        phonetic: w.phonetic || '',
        isLong: w.word.replace(/[^a-zA-Z]/g, '').length >= 8
      }
    })
    // 当前已选单词
    var selectedWords = []
    var map = this.data.selectedMap
    for (var k in map) {
      if (map[k]) selectedWords.push(k)
    }
    app.globalData._wordPickerData = {
      allWords: allWords,
      selectedWords: selectedWords
    }
    wx.navigateTo({ url: '/pages/wordPicker/wordPicker' })
  },

  /**
   * ★★ 选词页面回传回调 ★★
   * 用户在选词页面点"确定"后，通过页面栈调用此方法
   * @param {Array} selectedWords — 用户选中的单词列表
   */
  onWordPickerResult(selectedWords) {
    if (!selectedWords || !Array.isArray(selectedWords)) return
    // 重建 selectedMap
    var map = {}
    for (var i = 0; i < selectedWords.length; i++) {
      map[selectedWords[i]] = true
    }
    // ★ 同步缓存到 JS 层变量，避免 setData 时序问题
    this._selectedWordsCache = selectedWords.slice()
    this.setData({ selectedMap: map, selectedCount: selectedWords.length })
    console.log('[ai-reader] 选词回传 | 选中:', selectedWords.length, '词')
  },

  _shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t
    }
  },

  // ===== 今日单词标签：点击切换选中 =====
  onToggleTodayWord(e) {
    var word = e.currentTarget.dataset.word
    var map = Object.assign({}, this.data.selectedMap)
    if (map[word]) {
      delete map[word]
    } else {
      map[word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
  },

  // ===== 风格选择 =====

  onGenreSelect(e) {
    var key = e.currentTarget.dataset.key
    // ★ 推荐(biling) 所有用户可用；会员专属风格(kaoyan/ielts) 仅会员；其他普通风格所有用户可用
    if (key === 'kaoyan' || key === 'ielts') {
      if (!this.data.isGenreVip) {
        this.setData({ showPaywall: true })
        return
      }
    }
    this.setData({
      selectedGenre: key,
      showGenreMatch: false
    })
  },

  // ===== ★ 语法句型选择（付费） =====

  onToggleGrammarPanel() {
    this.setData({ showGrammarPanel: !this.data.showGrammarPanel })
  },

  onGrammarToggle(e) {
    // ★ 语法仅月卡/永久/词库解锁可用，share 试用用户不可
    var c = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
    if (!c.ok) {
      this.setData({ showPaywall: true })
      return
    }
    var key = e.currentTarget.dataset.key
    var map = Object.assign({}, this.data.selectedGrammar)
    if (map[key]) {
      delete map[key]
    } else {
      map[key] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedGrammar: map, selectedGrammarCount: count })
    // 保存到 localStorage
    try { wx.setStorageSync('lastGrammarSettings', map) } catch (e) {}
  },

  onGrammarTagTap(e) {
    var key = e.currentTarget.dataset.key
    var opt = null
    // 在句型选项和时态选项中查找
    var allOpts = (this.data.grammarOptions || []).concat(this.data.tenseOptions || [])
    for (var i = 0; i < allOpts.length; i++) {
      if (allOpts[i].key === key) { opt = allOpts[i]; break }
    }
    if (opt) {
      wx.showModal({ title: opt.label, content: opt.example, showCancel: false, confirmText: '知道了' })
    }
  },

  // ===== 生成文章 =====

  /**
   * 获取最终用于生成的单词列表
   * 从 selectedMap 中取出已勾选的词
   */
  _getSelectedWords() {
    var map = this.data.selectedMap
    var allWords = this._allLearnedWords || []
    // 构建 word → meaning 映射（小写 key）
    var meaningMap = {}
    for (var i = 0; i < allWords.length; i++) {
      meaningMap[(allWords[i].word || '').toLowerCase()] = allWords[i].meaning || ''
    }
    // ★ 直接从 selectedMap 的 key 取词，不依赖 _allLearnedWords 遍历
    var selected = []
    for (var key in map) {
      if (map[key]) {
        selected.push({
          word: key,
          meaning: meaningMap[key.toLowerCase()] || ''
        })
      }
    }
    return selected
  },

  async onGenerate() {
    if (this.data.generating) return

    // ★ 优先用 _selectedWordsCache（选词回传缓存），避免 setData 时序问题
    var words
    if (this._selectedWordsCache && this._selectedWordsCache.length > 0) {
      var meaningMap = {}
      for (var i = 0; i < (this._allLearnedWords || []).length; i++) {
        meaningMap[(this._allLearnedWords[i].word || '').toLowerCase()] = this._allLearnedWords[i].meaning || ''
      }
      words = this._selectedWordsCache.map(function (w) {
        return { word: w, meaning: meaningMap[w.toLowerCase()] || '' }
      })
      console.log('[ai-reader] onGenerate | 用缓存 _selectedWordsCache:', words.length, '词')
    } else {
      words = this._getSelectedWords()
      console.log('[ai-reader] onGenerate | 用 selectedMap:', Object.keys(this.data.selectedMap).length, '词')
    }
    console.log('[ai-reader] _getSelectedWords | 返回:', words.length, '词')
    if (!words || words.length < 3) {
      wx.showToast({ title: '至少需要 3 个单词', icon: 'none' })
      return
    }

    // ====== 【付费判断逻辑】统一 vipCheck（月卡/词库解锁/分享额度）======
    var check = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
    if (!check.ok) {
      this.setData({ showPaywall: true })
      return
    }

    // ★ 免费用户每日 AI 短文限额：每天 1 次（会员/词库解锁用户不限）
    //   判断依据：reason 为 share（分享试用）或 free 时受限；monthly/lifetime/bank 不限
    if (check.reason === 'share' || check.reason === 'free') {
      if (!this._checkDailyArticleLimit()) return
    }
    // ====== 调用云函数生成 ======
    this.setData({ generating: true })
    wx.showLoading({ title: 'AI 正在为你创作，预计 10-15 秒', mask: true })

    try {
      // ★ 「笔灵」智能风格匹配
      var genreKey = undefined
      if (this.data.selectedGenre === 'biling') {
        var match = aiArticleService.matchGenre(words)
        genreKey = match.genreKey
        this.setData({
          autoGenreMatch: match,
          showGenreMatch: match.hitCount > 0
        })
      } else {
        genreKey = this.data.selectedGenre
      }

      // ★ 构建语法参数（仅付费会员可选语法，share 试用用户不可）
      var grammarKeys = []
      if (this.data.selectedGrammarCount > 0) {
        for (var gk in this.data.selectedGrammar) {
          if (this.data.selectedGrammar[gk]) grammarKeys.push(gk)
        }
      }

      var opts = {
        genreKey: genreKey,
        count: this.data.selectedCount,
        grammar: grammarKeys.length > 0 ? grammarKeys : undefined,
        useGateway: !!this._useGatewayAndRetry  // ★ 用户确认后走资源点
      }
      // ★ 用完后重置标记（避免影响下次调用）
      this._useGatewayAndRetry = false
      var res = await aiArticleService.generateArticle(words, opts, function (poll, max) {
        var elapsed = poll * 2
        wx.showLoading({ title: '正在创作... 已等待 ' + elapsed + ' 秒', mask: true })
      })
      wx.hideLoading()

      if (res.ok) {
        // ★ 生成成功：确认当日额度 +1（免费用户每日 1 次限制）
        this._confirmDailyArticle()
        var prepared = aiArticleService.prepareForReader(res.data)
        this._meaningMap = prepared.meaningMap || {}

        this.setData({
          article: prepared,
          articleGenre: res.data.genre,
          showArticle: true,
          usedWordCount: prepared.usedWords.length,
          generating: false,
          showStats: false,
          paragraphs: prepared.paragraphs,
      isFavorited: false
      })
      this._loadHighlights(prepared.title)
      this._refreshHistory()
        // ★ 风格收集（无皮肤）
        var genreKey = res.data.genre ? res.data.genre.key : ''
        if (genreKey) {
          aiArticleService.addGenreToCollection(genreKey)
        }
        this._initData()
        setTimeout(function () {
          wx.pageScrollTo({ selector: '#article-section', duration: 300 })
        }, 100)
      } else {
        this.setData({ generating: false })
        // ★ 区分限流（429）和其他错误
        var isRateLimit = res.error && res.error.indexOf('429') >= 0
        var self = this
        if (isRateLimit) {
          // ★ 免费额度限流 → 弹窗让用户确认切资源点
          wx.showModal({
            title: 'AI 服务繁忙',
            content: '当前使用人数较多，是否切换至备用通道继续生成？',
            confirmText: '再次尝试',
            cancelText: '稍后再试',
            success: function (r) {
              if (r.confirm) {
                // ★ 用户确认 → 切资源点重新生成
                self._useGatewayAndRetry = true
                self.onGenerate()
              }
            }
          })
        } else {
          // ★ 其他错误 → 提供重试按钮
          wx.showModal({
            title: '生成遇到瓶颈',
            content: res.error || '请稍后重试',
            confirmText: '重新生成',
            cancelText: '换个风格',
            success: function (r) {
              if (r.confirm) {
                self.onGenerate()
              }
            }
          })
        }
      }
    } catch (e) {
      wx.hideLoading()
      this.setData({ generating: false })
      var errMsg = (e && e.message) || '未知错误'
      var isTimeout = errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('超时') >= 0 || errMsg.indexOf('abort') >= 0
      wx.showModal({
        title: isTimeout ? '生成超时' : '生成失败',
        content: isTimeout ? 'AI 生成需要较长时间，请稍后重试' : (errMsg + '，请稍后重试'),
        showCancel: false
      })
    }
  },

  /** ★ 免费用户每日 AI 短文限额检查：每天 1 次；超限弹付费引导 */
  _checkDailyArticleLimit() {
    var today = new Date()
    var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
    var key = 'qb_article_daily_' + todayStr
    try {
      var used = wx.getStorageSync(key) || 0
      if (used >= 1) {
        wx.showModal({
          title: '今日免费额度已用完',
          content: '每天可免费生成 1 篇 AI 短文。开通会员后不限次数，还可解锁全部文体风格！',
          confirmText: '开通会员',
          cancelText: '下次再说',
          success: (res) => {
            if (res.confirm) this.setData({ showPaywall: true })
          }
        })
        return false
      }
      // 记录本次使用（生成成功后才有意义，这里预占位，失败回滚）
      this._dailyLimitPreClaimed = { key: key, used: used }
    } catch (e) {}
    return true
  },

  /** ★ 生成成功后确认当日额度 +1 */
  _confirmDailyArticle() {
    try {
      if (this._dailyLimitPreClaimed) {
        var key = this._dailyLimitPreClaimed.key
        var used = wx.getStorageSync(key) || 0
        wx.setStorageSync(key, used + 1)
        this._dailyLimitPreClaimed = null
      } else {
        // 没有预占位（比如分享额度路径）也正常累计
        var today = new Date()
        var todayStr = today.getFullYear() + '-' + (today.getMonth() + 1) + '-' + today.getDate()
        var k2 = 'qb_article_daily_' + todayStr
        var u2 = wx.getStorageSync(k2) || 0
        wx.setStorageSync(k2, u2 + 1)
      }
    } catch (e) {}
  },

  // ===== 历史记录 =====

  _refreshHistory() {
    var hist = aiArticleService.getHistory()
    var favList = []
    try { favList = wx.getStorageSync('favorite_articles') || [] } catch (e) {}
    var favTitles = {}
    for (var fi = 0; fi < favList.length; fi++) {
      favTitles[favList[fi].title] = true
    }
    for (var i = 0; i < hist.length; i++) {
      var d = new Date(hist[i].date)
      hist[i].dateText = (d.getMonth() + 1) + '月' + d.getDate() + '日'
      hist[i].isFavorited = !!favTitles[hist[i].title]
    }
    this.setData({
      history: hist,
      displayHistory: this.data.historyExpanded ? hist : hist.slice(0, 3),
      hiddenHistoryCount: Math.max(0, hist.length - 3)
    })
  },

  /** ★ 展开/收起历史记录 */
  onToggleHistory() {
    var expanded = !this.data.historyExpanded
    this.setData({
      historyExpanded: expanded,
      displayHistory: expanded ? this.data.history : this.data.history.slice(0, 3)
    })
  },

  /** ★ 历史记录中切换收藏 */
  async onToggleHistoryFav(e) {
    var title = e.currentTarget.dataset.title
    var index = e.currentTarget.dataset.index
    var favKey = 'favorite_articles'
    var list = []
    try { list = wx.getStorageSync(favKey) || [] } catch (e) {}

    var exists = false
    for (var i = 0; i < list.length; i++) {
      if (list[i].title === title) { exists = true; break }
    }

    if (exists) {
      list = list.filter(function (item) { return item.title !== title })
      try { wx.setStorageSync(favKey, list) } catch (e) {}
      wx.showToast({ title: '已取消收藏', icon: 'none' })
      this._refreshHistory()
    } else {
      var hist = aiArticleService.getHistoryDetail(index)
      // ★ 归档文章从云端下载完整数据
      if (hist && hist.archived && !hist.article && hist.archivedId) {
        wx.showLoading({ title: '加载中...', mask: true })
        var archived = await aiArticleService.getArchivedArticleDetail(hist.archivedId)
        wx.hideLoading()
        if (archived) {
          hist.article = archived.article
          hist.inputWords = archived.inputWords || []
        }
      }
      if (hist && hist.article) {
        list.push({
          title: title,
          genre: hist.genre || '',
          date: hist.date || Date.now(),
          article: hist.article,
          genreData: { key: hist.genreKey, label: hist.genre }
        })
        try { wx.setStorageSync(favKey, list) } catch (e) {}
        wx.showToast({ title: '已收藏', icon: 'success' })
      } else {
        wx.showToast({ title: '加载失败，请检查网络', icon: 'none' })
      }
      this._refreshHistory()
    }
  },

  async onHistoryTap(e) {
    var index = e.currentTarget.dataset.index
    var detail = aiArticleService.getHistoryDetail(index)
    if (!detail) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    // ★ 归档文章（本地无完整数据）→ 从云端下载
    if (detail.archived && !detail.article && detail.archivedId) {
      wx.showLoading({ title: '加载中...', mask: true })
      var archived = await aiArticleService.getArchivedArticleDetail(detail.archivedId)
      wx.hideLoading()
      if (!archived || !archived.article) {
        wx.showToast({ title: '加载失败，请检查网络后重试', icon: 'none' })
        return
      }
      detail.article = archived.article
      detail.inputWords = archived.inputWords || []
    }
    if (!detail.article) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    var data = {
      article: detail.article,
      genre: { key: detail.genreKey, label: detail.genre },
      generatedAt: detail.date,
      inputWords: detail.inputWords || []
    }
    var prepared = aiArticleService.prepareForReader(data)
    this._meaningMap = prepared.meaningMap || {}
    this.setData({
      article: prepared,
      articleGenre: data.genre,
      showArticle: true,
      usedWordCount: prepared.usedWords.length,
      showStats: false,
      paragraphs: prepared.paragraphs,
      isFavorited: this._checkIsFavorited(detail)
    })
    this._loadHighlights(prepared.title)
    setTimeout(function () {
      wx.pageScrollTo({ selector: '#article-section', duration: 300 })
    }, 100)
  },

  // ===== 文章交互 =====

  noop() {},

  /** ★ 点击「译」按钮，切换该句中文翻译显示 */
  onTranslate(e) {
    var index = e.currentTarget.dataset.index
    if (index === undefined || index === null) return
    var key = 'article.paragraphs[' + index + '].showZh'
    var current = this.data.article.paragraphs[index]
    if (!current) return
    this.setData({
      [key]: !current.showZh
    })
  },

  /** ★ 切换「笔灵」匹配依据展开/收起 */
  onToggleBiling() {
    this.setData({ showBilingDetail: !this.data.showBilingDetail })
  },

  /** ★ 收藏/取消收藏当前短文 */
  onFavorite() {
    var article = this.data.article
    if (!article) return
    var favKey = 'favorite_articles'
    var list = []
    try { list = wx.getStorageSync(favKey) || [] } catch (e) {}

    if (this.data.isFavorited) {
      // 取消收藏
      var newList = list.filter(function (item) {
        return item.title !== article.title
      })
      try { wx.setStorageSync(favKey, newList) } catch (e) {}
      this.setData({ isFavorited: false })
      wx.showToast({ title: '已取消收藏', icon: 'none' })
    } else {
      // 收藏
      list.push({
        title: article.title,
        genre: this.data.articleGenre ? this.data.articleGenre.label : '',
        date: Date.now(),
        article: { content: article.content || '', sentences: article.sentences || [], grammarHighlights: article.grammarHighlights || [], tenseHighlights: article.tenseHighlights || [], usedWords: article.usedWords || [], goldenLine: article.goldenLine || '' },
        genreData: this.data.articleGenre
      })
      try { wx.setStorageSync(favKey, list) } catch (e) {}
      this.setData({ isFavorited: true })
      wx.showToast({ title: '已收藏', icon: 'success' })
    }
  },

  /** 检查当前短文是否已收藏 */
  _checkIsFavorited(detail) {
    try {
      var list = wx.getStorageSync('favorite_articles') || []
      var title = detail.article ? detail.article.title : (detail.title || '')
      for (var i = 0; i < list.length; i++) {
        if (list[i].title === title) return true
      }
    } catch (e) {}
    return false
  },

  /** ★ 切换句型列表展开/收起 */
  onToggleGrammarList() {
    this.setData({ showGrammarList: !this.data.showGrammarList })
  },

  /** ★ 切换时态列表展开/收起 */
  onToggleTenseList() {
    this.setData({ showTenseList: !this.data.showTenseList })
  },

  // ===== ★ 单词点击查词 =====

  onWordTap(e) {
    var word = e.target.dataset.word
    if (!word) {
      if (this.data.wordPopup.show) this.onCloseWordPopup()
      return
    }
    // ★ 标亮模式：点击单词标亮/取消
    if (this.data.highlightMode) {
      var map = Object.assign({}, this.data.highlightedWords)
      var wl = word.toLowerCase()
      if (map[wl]) delete map[wl]
      else map[wl] = true
      this.setData({ highlightedWords: map })
      var title = this.data.article ? this.data.article.title : ''
      if (title) { try { wx.setStorageSync('article_hl_' + title, Object.keys(map)) } catch (e) {} }
      return
    }

    // 从全局映射表查释义
    var app = getApp()
    var meaning = ''
    if (app && app.getWordMeaning) {
      meaning = app.getWordMeaning(word) || ''
    }
    // 兜底：从本篇 _meaningMap 查
    if (!meaning && this._meaningMap) {
      meaning = this._meaningMap[word] || ''
    }
    // ★ 查不到释义 → 先查本地缓存，再调云函数
    var phonetic = ''
    if (!meaning) {
      var cacheKey = 'word_query_' + word.toLowerCase()
      try {
        var cached = wx.getStorageSync(cacheKey)
        if (cached && cached.meaning) {
          meaning = cached.meaning
          if (cached.phonetic && !phonetic) phonetic = cached.phonetic
        }
      } catch (e) {}
    }
    // 还是查不到 → 显示"查询中..." + 异步调云函数
    if (!meaning) {
      meaning = '查询中...'
      this._queryWordFromCloud(word)
    }

    // ★ 查音标（如果缓存中没有）
    if (!phonetic && app && app.getWordPhonetic) {
      phonetic = app.getWordPhonetic(word) || ''
    }

    // ★ 计算弹窗位置（clientX/clientY = 视口坐标，适合 position:fixed）
    var tapX = 0, tapY = 0
    if (e.changedTouches && e.changedTouches[0]) {
      tapX = e.changedTouches[0].clientX
      tapY = e.changedTouches[0].clientY
    } else if (e.touches && e.touches[0]) {
      tapX = e.touches[0].clientX
      tapY = e.touches[0].clientY
    } else if (e.detail && typeof e.detail.x === 'number') {
      tapX = e.detail.x
      tapY = e.detail.y
    }

    var sysInfo = wx.getWindowInfo()
    var screenWidth = sysInfo.windowWidth
    var screenHeight = sysInfo.windowHeight
    var POPUP_W = screenWidth * 0.72
    var POPUP_H = 120

    var left = tapX - POPUP_W / 2
    if (left < 10) left = 10
    if (left + POPUP_W > screenWidth - 10) left = screenWidth - POPUP_W - 10

    var top = tapY + 24
    if (top + POPUP_H > screenHeight - 10) {
      top = tapY - POPUP_H - 24
    }
    if (top < 10) top = 10

    this.setData({
      wordPopup: {
        show: true,
        word: word,
        meaning: meaning,
        phonetic: phonetic,
        top: top,
        left: left
      }
    })
  },

  /** 关闭单词弹窗 */
  onCloseWordPopup() {
    this.setData({ 'wordPopup.show': false })
  },

  /** ★ 播放单词发音 */
  onPlayWordAudio(e) {
    var word = (e.currentTarget.dataset.word || this.data.wordPopup.word || '').trim()
    if (!word) return
    ttsService.playWord(word, { showError: true })
  },

  /** ★★ 云函数兜底查询单词释义 ★★ */
  async _queryWordFromCloud(word) {
    try {
      var res = await wx.cloud.callFunction({
        name: 'queryWord',
        data: { word: word }
      })
      if (res.result && res.result.ok) {
        var data = res.result
        // 缓存到本地
        try {
          wx.setStorageSync('word_query_' + word.toLowerCase(), {
            meaning: data.meaning,
            phonetic: data.phonetic || '',
            t: Date.now()
          })
        } catch (e) {}
        // 更新弹窗（如果还开着且是同一个词）
        this._updateWordPopup(word, data.meaning, data.phonetic)
      } else {
        this._updateWordPopup(word, '暂无释义', '')
      }
    } catch (e) {
      this._updateWordPopup(word, '查询失败', '')
    }
  },

  /** 更新弹窗内容（如果弹窗还开着且是同一个词） */
  _updateWordPopup(word, meaning, phonetic) {
    if (this.data.wordPopup.show && this.data.wordPopup.word === word) {
      var updates = { 'wordPopup.meaning': meaning }
      if (phonetic) updates['wordPopup.phonetic'] = phonetic
      this.setData(updates)
    }
  },

  /** ★ 标亮模式开关 */
  onToggleHighlightMode() {
    this.setData({ highlightMode: !this.data.highlightMode })
    wx.showToast({ title: this.data.highlightMode ? '标亮模式：点击单词标亮' : '标亮模式已关闭', icon: 'none' })
  },

  /** ★ 加载文章的标亮单词 */
  _loadHighlights(title) {
    var hlMap = {}
    if (title) {
      try {
        var hlList = wx.getStorageSync('article_hl_' + title) || []
        hlList.forEach(function (w) { hlMap[w.toLowerCase()] = true })
      } catch (e) {}
    }
    this.setData({ highlightedWords: hlMap })
  },

  /** 页面滚动时关闭弹窗 */
  onPageScroll() {
    if (this.data.wordPopup.show) {
      this.setData({ 'wordPopup.show': false })
    }
  },

  onToggleStats() {
    this.setData({ showStats: !this.data.showStats })
  },

  // ===== 逐句翻译 =====

  // ===== 操作按钮 =====

  /** 重新生成（相同单词和风格） */
  onRegenerate() {
    this.onGenerate()
  },

  /** 换一批单词（清空选择，回到选词区重新勾选）
   *  ★ 之前清空后直接调 onGenerate → 必弹"至少需要3个单词"，功能失效 */
  onChangeWords() {
    this._selectedWordsCache = null
    this.setData({ selectedMap: {}, selectedCount: 0, article: null })
    // 滚回顶部选词区
    wx.pageScrollTo({ scrollTop: 0, duration: 200 })
  },

  // ===== 付费弹窗 =====

  /** 支付/解锁成功 → 关闭弹窗，刷新会员态，自动继续生成 */
  onPaywallPaid(e) {
    this.setData({ showPaywall: false })
    this._initData()  // 刷新会员态
    this.onGenerate() // 自动继续生成
  },

  /** 关闭弹窗 */
  onPaywallClose() {
    this.setData({ showPaywall: false })
  },

  // ===== 成就 & 海报 & 报告 =====

  /** 检查连续打卡礼包（app.js 存入 qb_pending_streak_gift_<档位>，支持多档位排队领取） */
  _checkStreakGift() {
    try {
      var pending = this._nextPendingGift()
      if (pending) {
        this.setData({ showStreakGift: true, streakGiftCoupon: pending })
      }
    } catch (e) {}
  },

  /** 取下一个待领取的档位奖励（7/14/21... 顺序） */
  _nextPendingGift() {
    try {
      for (var t = 7; t <= 56; t += 7) {
        var key = 'qb_pending_streak_gift_' + t
        var coupon = wx.getStorageSync(key)
        if (coupon) {
          wx.removeStorageSync(key)
          return coupon
        }
      }
      // 兼容旧单键格式
      var old = wx.getStorageSync('qb_pending_streak_gift')
      if (old) {
        wx.removeStorageSync('qb_pending_streak_gift')
        return old
      }
    } catch (e) {}
    return null
  },

  /** 领取打卡礼包 → 直接发放会员天数（领完自动弹下一个） */
  onStreakGiftClaim() {
    var self = this
    var coupon = this.data.streakGiftCoupon || {}
    var days = coupon.days || 1
    var r = membershipService.grantVipDays(days)
    this.setData({ showStreakGift: false })
    wx.showModal({
      title: '🎉 会员奖励已到账',
      content: '连续打卡奖励：' + days + ' 天会员已发放！' + (r.expireAt ? '\n当前会员有效期至 ' + self._fmtExpire(r.expireAt) : ''),
      showCancel: false,
      confirmText: '太棒了',
      success: function () {
        // 刷新会员状态
        var app = getApp()
        if (app && app.globalData) app.globalData.vipStatus = membershipService.getVipStatus()
        // ★ 领取完自动检查下一个待领档位
        var next = self._nextPendingGift()
        if (next) {
          setTimeout(function () {
            self.setData({ showStreakGift: true, streakGiftCoupon: next })
          }, 300)
        }
      }
    })
  },

  /** 格式化会员到期时间 */
  _fmtExpire(ts) {
    if (!ts) return ''
    var d = new Date(ts)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  },

  /** 关闭打卡礼包 */
  onStreakGiftClose() {
    this.setData({ showStreakGift: false })
  },

  /** 计算总学习天数（供海报用） */
  _getTotalStudyDays() {
    var allPlans = dataManager.getAllStudyPlans()
    var dateSet = {}
    for (var i = 0; i < allPlans.length; i++) {
      var progress = dataManager.getProgress(allPlans[i].bankId)
      if (!progress) continue
      for (var id in progress) {
        var wp = progress[id]
        if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
          var d = new Date(wp.firstStudyAt)
          var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate()
          dateSet[key] = true
        }
      }
    }
    return Object.keys(dateSet).length
  },

  /** ★ 炫耀一下 → 生成成绩单海报（半屏弹层，下滑关闭） */
  onPoster() {
    var a = this.data.article
    if (!a) return
    // ★ 组件直传原始值，无需 encodeURIComponent
    this.setData({
      posterShow: true,
      posterOptions: {
        mode: 'ai-article',
        articleTitle: a.title || 'AI 专属短文',
        goldenLine: a.goldenLine || '',
        genreLabel: this.data.articleGenre ? this.data.articleGenre.label : '',
        totalStudyDays: this._getTotalStudyDays()
      }
    })
  },

  /** 海报半屏弹层关闭 */
  onPosterClose() {
    this.setData({ posterShow: false })
  },


  /** ★ 语境练习场入口（所有用户可用，免费用户点"开始新学习流"时弹付费墙） */
  onGoPractice() {
    var bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '请先在词库广场添加词库', icon: 'none' })
      return
    }
    var bankName = ''
    try {
      var plan = dataManager.getStudyPlan(bankId)
      bankName = (plan && plan.bankName) || bankId
    } catch (e) { bankName = bankId }
    wx.navigateTo({ url: '/pages/practice/practice?bankId=' + bankId + '&bankName=' + encodeURIComponent(bankName) })
  },



  onShareAppMessage() {
    var img = shareImageManager.getShareImage('ai-reader')
    var a = this.data.article
    return {
      title: a ? '我用七遍词读了 AI 专属短文：' + a.title : '七遍词 · AI 语境短文',
      path: '/pages/index/index',
      imageUrl: img
    }
  }
})
