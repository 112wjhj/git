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

Page({
  data: {
    // ===== 状态区 =====
    masteredCount: 0,
    totalLearned: 0,
    isPro: false,
    canGenerate: false,
    todayGenre: null,

    // ===== 智能选词 =====
    activeFilter: 'recommended',   // all / recommended / hard / fuzzy / fresh
    searchKey: '',
    selectedMap: {},               // { word: true }
    selectedCount: 0,
    recommendedCount: 0,           // 智能推荐自动勾选数
    showRecommendHint: false,      // "已为你智能推荐 X 个单词" 提示
    recommendHintText: '',

    // ===== 列表数据 =====
    displayWords: [],              // 当前筛选+搜索后展示的词
    allLearnedWordsRaw: [],        // 全部已学词（带分类标签）

    // ===== 数量提示 =====
    showWarn15: false,             // 15-20 黄色提醒
    showWarn20: false,             // >20 红色提醒

    // ===== 风格选择 =====
    genres: [],
    selectedGenre: 'random',

    // ===== 生成 =====
    generating: false,

    // ===== 文章展示 =====
    article: null,
    articleGenre: null,
    showArticle: false,
    usedWordCount: 0,
    showStats: false,

    // ===== 逐句翻译 =====
    expandedIndex: -1,
    expandAll: false,
    readCount: 0,
    totalSentences: 0,

    // ===== 历史 =====
    history: [],

    // ===== 付费弹窗 =====
    showPaywall: false,

    // ===== 成就系统 =====
    achievementInfo: null,
    showStreakGift: false,
    streakGiftCoupon: null,

    // ===== TabBar =====
    tabBarPad: 80,

    // ===== ★ 单词释义浮动弹窗 =====
    wordPopup: { show: false, word: '', meaning: '', top: 0, left: 0 }
  },

  // 页面级私有变量（不放 data，不触发渲染）
  _allLearnedWords: [],
  _meaningMap: {},
  _pendingShareUnlock: false,

  onLoad() {
    var genres = aiArticleService.getAllGenres()
    var todayGenre = aiArticleService.getTodayGenre()
    this.setData({ genres: genres, todayGenre: todayGenre })
    this._initData()
  },

  onShow() {
    // 同步自定义 TabBar 选中态（第 4 个 Tab，索引 3）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 })
    }
    this.setData({ tabBarPad: getTabBarPad() })
    // 每次显示刷新数据（用户可能从其他页学了新词）
    this._initData()
    // ★ 清除新短文标记（用户已进入AI短文页）
    try { wx.removeStorageSync('qb_ai_article_new') } catch (e) {}
    // ★ 【沉没成本促单】连续打卡礼包检查
    this._checkStreakGift()
    // ★ 分享解锁检查：从分享对话框返回时触发
    if (this._pendingShareUnlock) {
      this._pendingShareUnlock = false
      this._doShareUnlock()
    }
  },

  // ===== 数据初始化 =====

  _initData() {
    var allWords = this._collectAllLearnedWords()
    this._allLearnedWords = allWords

    var mastered = 0
    for (var i = 0; i < allWords.length; i++) {
      if (allWords[i].stage >= 7) mastered++
    }

    // ====== 【免费/付费判断】======
    var isPro = membershipService.isPro()
    var check = membershipService.canGenerateToday()
    // 免费用户上限 20，付费用户上限 100
    var maxCount = isPro ? 100 : 20
    var wordCount = isPro ? (this.data.wordCount || 30) : 20

    this.setData({
      masteredCount: mastered,
      totalLearned: allWords.length,
      isPro: isPro,
      canGenerate: check.ok,
    })

    // ★ 执行智能推荐
    this._smartRecommend()
    this._refreshHistory()
  },

  /**
   * ★ 遍历所有词库，收集全部已学单词（stage >= 1）
   * 为每个词附加学习状态(status)和抽象词标记(isAbstract)
   * @returns {Array} [{word, meaning, phonetic, bankId, stage, status, isAbstract, isHard, isStale, isRecommended}]
   */
  _collectAllLearnedWords() {
    var allPlans = dataManager.getAllStudyPlans()
    var result = []
    var now = Date.now()
    var sevenDays = 7 * 24 * 3600 * 1000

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
          // ★ 学习状态分类：🟢认识 / 🟡模糊 / 🔴不认识
          var stage = wp.stage || 0
          var status = 'fuzzy'
          if (stage >= 5) status = 'known'
          else if (stage <= 2) status = 'unknown'

          var lastReviewed = wp.lastReviewedAt || 0

          result.push({
            word: w.word,
            meaning: w.meaning || '',
            phonetic: w.phonetic || '',
            bankId: bankId,
            stage: stage,
            status: status,                 // known / fuzzy / unknown
            isAbstract: this._isAbstractWord(w.meaning || ''),
            isHard: stage <= 2,             // 出错词：stage 1-2
            isStale: lastReviewed > 0 && (now - lastReviewed) > sevenDays,  // 长期未复习
            firstStudyAt: wp.firstStudyAt || 0,
            lastReviewedAt: lastReviewed
          })
        }
      }
    }
    return result
  },

  /**
   * ★ 抽象词判断：非具体名词的词汇
   * 启发式规则：释义不以 "n." 开头，或包含抽象概念关键词
   */
  _isAbstractWord(meaning) {
    if (!meaning) return false
    var m = meaning.toLowerCase()
    // 抽象概念关键词
    var abstractKeywords = ['important', 'concept', 'significance', 'quality', 'method',
      'ability', 'situation', 'attitude', 'opinion', 'influence', 'development',
      'experience', 'knowledge', 'progress', 'purpose', 'effect', 'effort']
    // 释义中的抽象词性标记
    var abstractPos = ['vt.', 'vi.', 'v.', 'a.', 'ad.', 'adj.', 'adv.', 'prep.', 'conj.', 'pron.', 'num.', 'art.', 'int.']
    
    // 纯名词且非抽象 → 不是抽象词
    var startsWithN = m.indexOf('n.') === 0 || m.indexOf('n ') === 0
    if (startsWithN) {
      // 检查是否为抽象名词（概念、品质等）
      var abstractNounHints = ['性质', '状态', '关系', '概念', '原理', '方法', '制度', '主义', '性', '度', '力', '感', '论']
      for (var k = 0; k < abstractNounHints.length; k++) {
        if (m.indexOf(abstractNounHints[k]) >= 0) return true
      }
      return false
    }
    
    // 动词/形容词/副词等 → 抽象词
    for (var i = 0; i < abstractPos.length; i++) {
      if (m.indexOf(abstractPos[i]) === 0) return true
    }
    return true
  },

  /**
   * ★★ 智能推荐算法 ★★
   * 优先级：反复出错词 → 抽象难记词 → 长期未复习 → 熟练名词(排除)
   * 
   * a) 反复出错词：stage 1-2 (isHard)，全部自动勾选
   * b) 抽象难记词：isAbstract=true，补足到 8 个
   * c) 长期未复习：isStale=true，补足到 12 个
   * d) 已熟练掌握（stage>=5 且非抽象名词）不自动推荐
   */
  _smartRecommend() {
    var allWords = this._allLearnedWords
    var selectedMap = {}
    var recommendedWords = []

    // ★ a) 反复出错词：stage 1-2，全部自动勾选
    var hardWords = allWords.filter(function (w) { return w.isHard })
    for (var i = 0; i < hardWords.length; i++) {
      if (!selectedMap[hardWords[i].word]) {
        selectedMap[hardWords[i].word] = true
        recommendedWords.push(hardWords[i])
      }
    }

    // ★ b) 抽象难记词：补足到 8 个
    if (recommendedWords.length < 8) {
      var abstractWords = allWords.filter(function (w) {
        return w.isAbstract && !selectedMap[w.word]
      }).sort(function (a, b) { return a.stage - b.stage })  // 优先低 stage
      for (var i = 0; i < abstractWords.length && recommendedWords.length < 8; i++) {
        selectedMap[abstractWords[i].word] = true
        recommendedWords.push(abstractWords[i])
      }
    }

    // ★ c) 长期未复习：补足到 12 个
    if (recommendedWords.length < 12) {
      var staleWords = allWords.filter(function (w) {
        return w.isStale && !selectedMap[w.word]
      }).sort(function (a, b) { return a.lastReviewedAt - b.lastReviewedAt })  // 最久没复习的优先
      for (var i = 0; i < staleWords.length && recommendedWords.length < 12; i++) {
        selectedMap[staleWords[i].word] = true
        recommendedWords.push(staleWords[i])
      }
    }

    // ★ d) 标记推荐词和筛选词列表
    var recommendedSet = {}
    for (var i = 0; i < recommendedWords.length; i++) {
      recommendedSet[recommendedWords[i].word] = true
    }
    for (var i = 0; i < allWords.length; i++) {
      allWords[i].isRecommended = !!recommendedSet[allWords[i].word]
    }

    var selectedCount = Object.keys(selectedMap).length
    var hint = '已为你智能推荐 ' + selectedCount + ' 个最适合语境练习的单词'

    this.setData({
      selectedMap: selectedMap,
      selectedCount: selectedCount,
      recommendedCount: selectedCount,
      showRecommendHint: true,
      recommendHintText: hint,
      activeFilter: 'recommended',
      searchKey: ''
    })

    this._applyFilter()
    this._updateWarnings(selectedCount)
  },

  /**
   * 根据筛选标签+搜索关键词，过滤展示列表
   */
  _applyFilter() {
    var filter = this.data.activeFilter
    var key = (this.data.searchKey || '').toLowerCase()
    var allWords = this._allLearnedWords
    var self = this

    var filtered = allWords.filter(function (w) {
      // 搜索过滤
      if (key) {
        var matchWord = w.word.toLowerCase().indexOf(key) >= 0
        var matchMeaning = (w.meaning || '').toLowerCase().indexOf(key) >= 0
        if (!matchWord && !matchMeaning) return false
      }
      // 标签过滤
      if (filter === 'all') return true
      if (filter === 'recommended') return w.isRecommended
      if (filter === 'hard') return w.isHard
      if (filter === 'fuzzy') return w.status === 'fuzzy'
      if (filter === 'fresh') return w.status === 'unknown'
      return true
    })

    // 排序：推荐词优先，然后按 stage 升序
    filtered.sort(function (a, b) {
      if (a.isRecommended && !b.isRecommended) return -1
      if (!a.isRecommended && b.isRecommended) return 1
      return a.stage - b.stage
    })

    this.setData({ displayWords: filtered })
  },

  // ===== 筛选标签切换 =====

  onFilterChange(e) {
    this.setData({ activeFilter: e.currentTarget.dataset.filter })
    this._applyFilter()
  },

  onSearchInput(e) {
    this.setData({ searchKey: e.detail.value })
    this._applyFilter()
  },

  // ===== 单词勾选 =====

  onWordToggle(e) {
    // 免费用户不可手动调整
    if (!this.data.isPro) {
      this.setData({ showPaywall: true })
      return
    }
    var word = e.currentTarget.dataset.word
    var map = Object.assign({}, this.data.selectedMap)
    if (map[word]) {
      delete map[word]
    } else {
      map[word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
    this._updateWarnings(count)
  },

  onSelectAllFiltered() {
    if (!this.data.isPro) {
      this.setData({ showPaywall: true })
      return
    }
    var map = Object.assign({}, this.data.selectedMap)
    var words = this.data.displayWords
    for (var i = 0; i < words.length; i++) {
      map[words[i].word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
    this._updateWarnings(count)
  },

  onInvertSelection() {
    if (!this.data.isPro) {
      this.setData({ showPaywall: true })
      return
    }
    var map = {}
    var allWords = this._allLearnedWords
    var currentMap = this.data.selectedMap
    for (var i = 0; i < allWords.length; i++) {
      var w = allWords[i].word
      if (!currentMap[w]) map[w] = true
    }
    var count = Object.keys(map).length
    this.setData({ selectedMap: map, selectedCount: count })
    this._updateWarnings(count)
  },

  onClearSelection() {
    if (!this.data.isPro) {
      this.setData({ showPaywall: true })
      return
    }
    this.setData({ selectedMap: {}, selectedCount: 0, showWarn15: false, showWarn20: false })
  },

  /**
   * 数量提醒：15-20 黄色，>20 红色
   */
  _updateWarnings(count) {
    this.setData({
      showWarn15: count > 15 && count <= 20,
      showWarn20: count > 20
    })
  },

  _shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t
    }
  },

  // ===== 风格选择 =====

  onGenreSelect(e) {
    this.setData({ selectedGenre: e.currentTarget.dataset.key })
  },

  // ===== 生成文章 =====

  /**
   * 获取最终用于生成的单词列表
   * 从 selectedMap 中取出已勾选的词
   */
  _getSelectedWords() {
    var map = this.data.selectedMap
    var allWords = this._allLearnedWords
    var selected = []
    for (var i = 0; i < allWords.length; i++) {
      if (map[allWords[i].word]) {
        selected.push({
          word: allWords[i].word,
          meaning: allWords[i].meaning
        })
      }
    }
    return selected
  },

  async onGenerate() {
    if (this.data.generating) return

    var words = this._getSelectedWords()
    if (!words || words.length < 3) {
      wx.showToast({ title: '至少需要 3 个单词', icon: 'none' })
      return
    }

    // ====== 【免费体验逻辑 + 付费判断逻辑】======
    var check = membershipService.canGenerateToday()
    if (!check.ok) {
      // 无额度 → 弹付费弹窗
      this.setData({ showPaywall: true })
      return
    }

    // 消耗额度（pro/dev 无需消耗）
    if (check.reason !== 'pro' && check.reason !== 'dev') {
      var consume = await membershipService.consumeQuota()
      if (!consume.ok) {
        this.setData({ showPaywall: true })
        return
      }
    }

    // ====== 调用云函数生成 ======
    this.setData({ generating: true })
    wx.showLoading({ title: 'AI 正在为你创作，预计 10-15 秒', mask: true })

    try {
      var opts = {
        genreKey: this.data.selectedGenre === 'random' ? undefined : this.data.selectedGenre,
        count: this.data.selectedCount
      }
      var res = await aiArticleService.generateArticle(words, opts, function (poll, max) {
        var elapsed = poll * 2
        wx.showLoading({ title: '正在创作... 已等待 ' + elapsed + ' 秒', mask: true })
      })
      wx.hideLoading()

      if (res.ok) {
        var prepared = aiArticleService.prepareForReader(res.data)
        this._meaningMap = prepared.meaningMap || {}
        this.setData({
          article: prepared,
          articleGenre: res.data.genre,
          showArticle: true,
          usedWordCount: prepared.usedWords.length,
          generating: false,
          showStats: false,
          expandedIndex: -1,
          expandAll: false,
          readCount: 0,
          totalSentences: prepared.sentences ? prepared.sentences.length : 0
        })
        this._readSentences = {}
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
        // ★ 质量不达标或生成失败 → 提供重试按钮
        var self = this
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
    } catch (e) {
      wx.hideLoading()
      this.setData({ generating: false })
      wx.showModal({ title: '网络异常', content: '请检查网络后重试', showCancel: false })
    }
  },

  // ===== 历史记录 =====

  _refreshHistory() {
    var hist = aiArticleService.getHistory()
    for (var i = 0; i < hist.length; i++) {
      var d = new Date(hist[i].date)
      hist[i].dateText = (d.getMonth() + 1) + '月' + d.getDate() + '日'
    }
    this.setData({ history: hist })
  },

  onHistoryTap(e) {
    var index = e.currentTarget.dataset.index
    var detail = aiArticleService.getHistoryDetail(index)
    if (!detail || !detail.article) {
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
      expandedIndex: -1,
      expandAll: false,
      readCount: 0,
      totalSentences: prepared.sentences ? prepared.sentences.length : 0
    })
    this._readSentences = {}
    setTimeout(function () {
      wx.pageScrollTo({ selector: '#article-section', duration: 300 })
    }, 100)
  },

  // ===== 文章交互 =====

  noop() {},

  // ===== ★ 单词点击查词（事件委托）=====

  /**
   * 点击短文中的单词 → 查释义弹窗
   * 通过事件委托在父容器上监听，e.target.dataset.word 携带单词
   */
  onArticleWordTap(e) {
    // 获取被点击的元素
    var target = e.target
    var word = target.dataset.word

    // 点击的是翻译箭头 → 不处理（由 onSentenceTap 处理）
    if (target.dataset.arrow) return

    // 没点到高亮单词 → 关闭弹窗
    if (!word) {
      if (this.data.wordPopup.show) {
        this.onCloseWordPopup()
      }
      return
    }

    // 清理单词：去标点、转小写
    var cleanWord = word.replace(/[^a-zA-Z'-]/g, '').toLowerCase()
    if (!cleanWord) return

    // 从内存映射表查释义
    var meaning = this._meaningMap ? (this._meaningMap[cleanWord] || this._meaningMap[word] || '') : ''
    if (!meaning) {
      // 不在映射表中，不弹窗
      return
    }

    // ★ 计算弹窗位置
    var tapX = 0, tapY = 0
    if (e.detail && typeof e.detail.x === 'number') {
      tapX = e.detail.x
      tapY = e.detail.y
    } else if (e.changedTouches && e.changedTouches[0]) {
      tapX = e.changedTouches[0].clientX
      tapY = e.changedTouches[0].clientY
    } else if (e.touches && e.touches[0]) {
      tapX = e.touches[0].clientX
      tapY = e.touches[0].clientY
    }

    // 获取屏幕尺寸
    var sysInfo = wx.getSystemInfoSync()
    var screenWidth = sysInfo.windowWidth
    var screenHeight = sysInfo.windowHeight

    // 弹窗预估尺寸（px）
    var POPUP_W = screenWidth * 0.7
    var POPUP_H = 100

    // 水平居中于点击位置，不超出屏幕
    var left = tapX - POPUP_W / 2
    if (left < 10) left = 10
    if (left + POPUP_W > screenWidth - 10) left = screenWidth - POPUP_W - 10

    // 垂直：优先在下方，空间不够放上方
    var top = tapY + 20
    if (top + POPUP_H > screenHeight - 10) {
      top = tapY - POPUP_H - 20
    }
    if (top < 10) top = 10

    this.setData({
      wordPopup: {
        show: true,
        word: cleanWord,
        meaning: meaning,
        top: top,
        left: left
      }
    })
  },

  /** 关闭单词弹窗 */
  onCloseWordPopup() {
    this.setData({ 'wordPopup.show': false })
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

  /**
   * 点击句子 → 手风琴模式展开/收起翻译
   * 同一句子再次点击收起，点击其他句子先收起当前再展开新的
   */
  onSentenceTap(e) {
    var index = e.currentTarget.dataset.index
    if (this.data.expandAll) return // 全部展开模式下不响应单句点击
    if (this.data.expandedIndex === index) {
      this.setData({ expandedIndex: -1 })
    } else {
      this.setData({ expandedIndex: index })
    }
    // 记录已读
    if (!this._readSentences) this._readSentences = {}
    this._readSentences[index] = true
    this.setData({ readCount: Object.keys(this._readSentences).length })
  },

  /** 展开/收起全部翻译 */
  onToggleAllTranslations() {
    var expandAll = !this.data.expandAll
    this.setData({ expandAll: expandAll, expandedIndex: -1 })
    // 展开全部时标记全部已读
    if (expandAll && this.data.article && this.data.article.sentences) {
      this._readSentences = {}
      for (var i = 0; i < this.data.article.sentences.length; i++) {
        this._readSentences[i] = true
      }
      this.setData({ readCount: this.data.article.sentences.length })
    }
  },

  // ===== 操作按钮 =====

  /** 重新生成（相同单词和风格） */
  onRegenerate() {
    this.onGenerate()
  },

  /** 换一批单词（重新执行智能推荐） */
  onChangeWords() {
    this._smartRecommend()
    this.onGenerate()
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

  /** 分享按钮点击 → 设标记，onShow 时检查并解锁 */
  onPaywallShare() {
    this._pendingShareUnlock = true
  },

  /** 执行分享解锁 */
  async _doShareUnlock() {
    wx.showLoading({ title: '解锁中...', mask: true })
    var res = await membershipService.shareUnlock()
    wx.hideLoading()
    if (res.ok) {
      wx.showToast({ title: '免费解锁 +1！', icon: 'success' })
      this.setData({ showPaywall: false })
      this._initData()
    } else {
      wx.showToast({ title: '解锁失败，请重试', icon: 'none' })
    }
  },

  // ===== 成就 & 海报 & 报告 =====

  /** 检查连续打卡礼包（app.js 存入 qb_pending_streak_gift） */
  _checkStreakGift() {
    try {
      var coupon = wx.getStorageSync('qb_pending_streak_gift')
      if (coupon) {
        wx.removeStorageSync('qb_pending_streak_gift')
        this.setData({ showStreakGift: true, streakGiftCoupon: coupon })
      }
    } catch (e) {}
  },

  /** 领取打卡礼包 → 弹付费弹窗（自动带优惠券） */
  onStreakGiftClaim() {
    this.setData({ showStreakGift: false, showPaywall: true })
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

  /** ★ 炫耀一下 → 生成成绩单海报 */
  onPoster() {
    var a = this.data.article
    if (!a) return
    var params = {
      mode: 'ai-article',
      articleTitle: encodeURIComponent(a.title || 'AI 专属短文'),
      goldenLine: encodeURIComponent(a.goldenLine || ''),
      genreLabel: encodeURIComponent(this.data.articleGenre ? this.data.articleGenre.label : ''),
      totalStudyDays: this._getTotalStudyDays()
    }
    var q = Object.keys(params).map(function (k) { return k + '=' + params[k] }).join('&')
    wx.navigateTo({ url: '/pages/poster/poster?' + q })
  },

  /** ★ 跳转学习报告页 */
  onReport() {
    wx.navigateTo({ url: '/pages/report/report' })
  },

  onShareAppMessage() {
    // ★ 分享解锁时的文案
    if (this._pendingShareUnlock) {
      return {
        title: '七遍词 · AI 用你的单词写故事，快来试试！',
        path: '/pages/index/index'
      }
    }
    var a = this.data.article
    return {
      title: a ? '我用七遍词读了 AI 专属短文：' + a.title : '七遍词 · AI 语境短文',
      path: '/pages/index/index'
    }
  }
})
