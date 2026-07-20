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
    activeFilter: 'all',            // all / long / confusable
    searchKey: '',
    selectedMap: {},               // { word: true } — 初始为空，不自动勾选
    selectedCount: 0,

    // ===== 列表数据 =====
    displayWords: [],              // 当前筛选+搜索后展示的词（分页，仅当前页）
    displayPage: 1,                // 当前显示页码
    pageSize: 50,                  // 每页词数
    hasMore: false,                // 是否还有更多
    confusableSections: null,      // 易混词分组展示数据
    confusableEmpty: false,        // 易混词为空

    // ===== 数量提示 =====
    showWarn15: false,             // 15-20 黄色提醒
    showWarn20: false,             // >20 红色提醒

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

    // ===== 付费弹窗 =====
    showPaywall: false,

    // ===== 成就系统 =====
    achievementInfo: null,
    showStreakGift: false,
    streakGiftCoupon: null,

    // ===== TabBar =====
    tabBarPad: 80,

    // ===== ★ 单词释义浮动弹窗 =====
    wordPopup: { show: false, word: '', meaning: '', top: 0, left: 0 },
    // ★ 标亮模式
    highlightMode: false,
    highlightedWords: {}
  },

  // 页面级私有变量（不放 data，不触发渲染）
  _allLearnedWords: [],
  _filteredWords: [],
  _confusablesReady: false,
  _allConfusableSections: [],
  _meaningMap: {},
  _pendingShareUnlock: false,

  onLoad() {
    var genres = aiArticleService.getAllGenres()
    var todayGenre = aiArticleService.getTodayGenre()
    this.setData({ genres: genres, todayGenre: todayGenre })
    // ★ 延迟初始化：让 onLoad 立即返回，不阻塞 Tab 切换
    // _initData 同步遍历5个词库（JSON.parse 几百KB），需要几百毫秒
    // 用 setTimeout 让页面先渲染空状态，数据在下一帧加载
    var self = this
    setTimeout(function () { self._initData() }, 0)
  },

  onShow() {
    // 同步自定义 TabBar 选中态（第 4 个 Tab，索引 3）
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 })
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
    // ★ 分享解锁检查：从分享对话框返回时触发
    if (this._pendingShareUnlock) {
      this._pendingShareUnlock = false
      this._doShareUnlock()
    }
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
      selectedMap: {},             // ★ 初始为空，不自动勾选任何词
      selectedCount: 0
    })

    // ★ 加载上次保存的语法偏好
    try {
      var savedGrammar = wx.getStorageSync('lastGrammarSettings') || {}
      var gCount = Object.keys(savedGrammar).filter(function (k) { return savedGrammar[k] }).length
      if (gCount > 0) {
        this.setData({ selectedGrammar: savedGrammar, selectedGrammarCount: gCount })
      }
    } catch (e) {}

    // ★ 标记长单词和易混词（不勾选，仅标记）
    this._prepareWords()
    this._refreshHistory()
  },

  /**
   * ★ 遍历所有词库，收集全部已学单词（stage >= 1）
   * 为每个词附加基础学习数据（isLong/isConfusable 由 _prepareWords 设置）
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

  /**
   * ★ 准备单词列表：标记长单词和易混词（不勾选任何词）
   */
  _prepareWords() {
    var allWords = this._allLearnedWords

    // ★ 标记长单词：字母数 ≥ 8
    for (var i = 0; i < allWords.length; i++) {
      allWords[i].isLong = allWords[i].word.replace(/[^a-zA-Z]/g, '').length >= 8
      allWords[i].isConfusable = false
      allWords[i].confusableWith = ''
      allWords[i].groupId = -1
    }

    // ★ 易混词改为按需计算（点击"易混词"筛选时才算，避免加载时 O(n²) 卡顿）
    this._confusablesReady = false

    this.setData({ activeFilter: 'all', searchKey: '' })
    this._applyFilter()
  },

  /**
   * ★ Levenshtein 编辑距离算法（滚动数组优化）
   */
  _editDistance(a, b) {
    if (a === b) return 0
    if (!a.length) return b.length
    if (!b.length) return a.length
    var m = a.length, n = b.length
    var prev = new Array(n + 1)
    var curr = new Array(n + 1)
    for (var j = 0; j <= n; j++) prev[j] = j
    for (var i = 1; i <= m; i++) {
      curr[0] = i
      for (var j = 1; j <= n; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
      }
      var tmp = prev; prev = curr; curr = tmp
    }
    return prev[n]
  },

  /**
   * ★★ 易混词判定 + 并查集分组 ★★
   *
   * 1. 按单词长度分桶，只比对长度差 ≤ 1 的桶（性能优化）
   * 2. 编辑距离 ≤ 2 的单词对建立连通关系
   * 3. 并查集合并连通分量 → 易混词组
   * 4. 为每个单词标记 groupId 和 confusableWith
   */
  _markConfusables(allWords) {
    var n = allWords.length
    if (n < 10) return  // 词量太少不分析

    // 预处理：纯字母小写
    var cleanArr = []
    for (var i = 0; i < n; i++) {
      cleanArr.push(allWords[i].word.replace(/[^a-zA-Z]/g, '').toLowerCase())
    }

    // ★ 按长度分桶（只比对 len 和 len+1 的桶）
    var buckets = {}
    for (var i = 0; i < n; i++) {
      var len = cleanArr[i].length
      if (len < 4) continue  // 太短跳过
      if (!buckets[len]) buckets[len] = []
      buckets[len].push(i)
    }
    var lens = Object.keys(buckets).map(Number).sort(function (a, b) { return a - b })

    // ★ 并查集
    var parent = new Array(n)
    for (var i = 0; i < n; i++) parent[i] = i
    function find(x) {
      while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] }
      return x
    }
    function union(a, b) {
      var ra = find(a), rb = find(b)
      if (ra !== rb) parent[ra] = rb
    }

    // ★ 两两比对（仅同长度 + 长度差1的桶）
    for (var bi = 0; bi < lens.length; bi++) {
      var bucket = buckets[lens[bi]]
      // 同长度桶内两两比对
      for (var i = 0; i < bucket.length; i++) {
        for (var j = i + 1; j < bucket.length; j++) {
          var a = cleanArr[bucket[i]]
          var b = cleanArr[bucket[j]]
          if (a === b) continue
          var dist = this._editDistance(a, b)
          if (dist > 0 && dist <= 2) {
            union(bucket[i], bucket[j])
          }
        }
      }
      // 与下一个长度桶比对（长度差1）
      if (bi + 1 < lens.length && lens[bi + 1] === lens[bi] + 1) {
        var nextBucket = buckets[lens[bi + 1]]
        for (var i = 0; i < bucket.length; i++) {
          for (var j = 0; j < nextBucket.length; j++) {
            var a2 = cleanArr[bucket[i]]
            var b2 = cleanArr[nextBucket[j]]
            if (a2 === b2) continue
            var dist2 = this._editDistance(a2, b2)
            if (dist2 > 0 && dist2 <= 2) {
              union(bucket[i], nextBucket[j])
            }
          }
        }
      }
    }

    // ★ 收集易混词组（size ≥ 2 的组才算）
    var groups = {}   // root → [indices]
    for (var i = 0; i < n; i++) {
      if (cleanArr[i].length < 4) continue
      var root = find(i)
      if (!groups[root]) groups[root] = []
      groups[root].push(i)
    }

    var groupList = []   // [[idx, idx, ...], ...]
    var groupWords = {}  // word → groupLabel
    var groupId = 0
    for (var root in groups) {
      var members = groups[root]
      if (members.length < 2) continue  // 单词不成组
      var labels = members.map(function (idx) { return allWords[idx].word })
      var groupLabel = labels.join(' / ')
      for (var mi = 0; mi < members.length; mi++) {
        var idx = members[mi]
        allWords[idx].isConfusable = true
        allWords[idx].confusableWith = labels.filter(function (w) { return w !== allWords[idx].word }).join(', ')
        allWords[idx].groupId = groupId
      }
      groupList.push({ id: groupId, label: groupLabel, words: labels })
      groupId++
    }

    // 存到页面 data 供筛选展示用
    this._confusableGroups = groupList
  },

  /**
   * 根据筛选标签+搜索关键词，过滤展示列表
   */
  _applyFilter() {
    var filter = this.data.activeFilter
    var key = (this.data.searchKey || '').toLowerCase()
    var allWords = this._allLearnedWords

    var filtered = allWords.filter(function (w) {
      if (key) {
        var matchWord = w.word.toLowerCase().indexOf(key) >= 0
        var matchMeaning = (w.meaning || '').toLowerCase().indexOf(key) >= 0
        if (!matchWord && !matchMeaning) return false
      }
      if (filter === 'all') return true
      if (filter === 'long') return !!w.isLong
      if (filter === 'confusable') return !!w.isConfusable
      return true
    })

    // ★ 易混词模式：按组排列
    if (filter === 'confusable') {
      var groups = this._confusableGroups || []
      var groupSections = []
      var groupMap = {}  // groupId → [words]
      var ungrouped = []

      for (var i = 0; i < filtered.length; i++) {
        var w = filtered[i]
        if (w.groupId >= 0 && groupMap[w.groupId]) {
          groupMap[w.groupId].push(w)
        } else if (w.groupId >= 0) {
          groupMap[w.groupId] = [w]
        } else {
          ungrouped.push(w)
        }
      }

      // 按组构建分段数据
      for (var gi = 0; gi < groups.length; gi++) {
        var g = groups[gi]
        if (groupMap[g.id] && groupMap[g.id].length > 0) {
          groupSections.push({
            groupLabel: g.label,
            words: groupMap[g.id]
          })
        }
      }

      // ★ 易混词模式：分页加载组数据，不传 displayWords（避免重复传输）
      this._filteredWords = filtered
      this._allConfusableSections = groupSections
      var maxSections = 20
      this.setData({
        displayWords: [],
        confusableSections: groupSections.slice(0, maxSections),
        confusableEmpty: filtered.length === 0,
        displayPage: 1,
        hasMore: groupSections.length > maxSections
      })
      return
    }

    // ★ 普通模式：分页加载，只传第一页到 setData（避免 13MB 性能问题）
    this._filteredWords = filtered
    var ps = this.data.pageSize || 50
    this.setData({
      displayWords: filtered.slice(0, ps),
      displayPage: 1,
      hasMore: filtered.length > ps,
      confusableSections: null,
      confusableEmpty: filtered.length === 0
    })
  },

  // ===== 筛选标签切换 =====

  onFilterChange(e) {
    var filter = e.currentTarget.dataset.filter
    // ★ 首次点击"易混词"时按需计算（避免加载时 O(n²) 卡顿）
    if (filter === 'confusable' && !this._confusablesReady) {
      var self = this
      wx.showLoading({ title: '计算易混词...' })
      setTimeout(function () {
        self._markConfusables(self._allLearnedWords)
        self._confusablesReady = true
        wx.hideLoading()
        self.setData({ activeFilter: filter })
        self._applyFilter()
      }, 50)
      return
    }
    this.setData({ activeFilter: filter })
    this._applyFilter()
  },

  onSearchInput(e) {
    this.setData({ searchKey: e.detail.value })
    this._applyFilter()
  },

  // ★ 滚动到底部加载下一页
  onScrollToLower() {
    if (!this.data.hasMore) return
    var page = this.data.displayPage + 1
    if (this.data.activeFilter === 'confusable') {
      // 易混词模式：加载更多组
      var maxSections = 20
      var endSec = page * maxSections
      this.setData({
        confusableSections: this._allConfusableSections.slice(0, endSec),
        displayPage: page,
        hasMore: this._allConfusableSections.length > endSec
      })
    } else {
      // 普通模式：加载更多词
      var ps = this.data.pageSize || 50
      var end = page * ps
      this.setData({
        displayWords: this._filteredWords.slice(0, end),
        displayPage: page,
        hasMore: this._filteredWords.length > end
      })
    }
  },

  // ===== 单词勾选 =====

  onWordToggle(e) {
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
    var map = Object.assign({}, this.data.selectedMap)
    var words = this._filteredWords
    for (var i = 0; i < words.length; i++) {
      map[words[i].word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({ selectedMap: map, selectedCount: count })
    this._updateWarnings(count)
  },

  onClearSelection() {
    this.setData({ selectedMap: {}, selectedCount: 0, showWarn15: false, showWarn20: false })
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
    this._updateWarnings(count)
    if (hit > 0) {
      wx.showToast({ title: '已勾选 ' + hit + ' 个难词', icon: 'none' })
    } else {
      wx.showToast({ title: '这些词尚未学习', icon: 'none' })
    }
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
    this.setData({
      selectedGenre: e.currentTarget.dataset.key,
      showGenreMatch: false
    })
  },

  // ===== ★ 语法句型选择（付费） =====

  onToggleGrammarPanel() {
    this.setData({ showGrammarPanel: !this.data.showGrammarPanel })
  },

  onGrammarToggle(e) {
    if (!this.data.isPro) {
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

      // ★ 构建语法参数（仅付费用户）
      var grammarKeys = []
      if (this.data.isPro && this.data.selectedGrammarCount > 0) {
        for (var gk in this.data.selectedGrammar) {
          if (this.data.selectedGrammar[gk]) grammarKeys.push(gk)
        }
      }

      var opts = {
        genreKey: genreKey,
        count: this.data.selectedCount,
        grammar: grammarKeys.length > 0 ? grammarKeys : undefined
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
      var errMsg = (e && e.message) || '未知错误'
      var isTimeout = errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('超时') >= 0 || errMsg.indexOf('abort') >= 0
      wx.showModal({
        title: isTimeout ? '生成超时' : '生成失败',
        content: isTimeout ? 'AI 生成需要较长时间，请稍后重试' : (errMsg + '，请稍后重试'),
        showCancel: false
      })
    }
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
    this.setData({ history: hist })
  },

  /** ★ 历史记录中切换收藏 */
  onToggleHistoryFav(e) {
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
    } else {
      var hist = aiArticleService.getHistoryDetail(index)
      if (hist) {
        list.push({
          title: title,
          genre: hist.genre || '',
          date: hist.date || Date.now(),
          article: hist.article || {},
          genreData: { key: hist.genreKey, label: hist.genre }
        })
        try { wx.setStorageSync(favKey, list) } catch (e) {}
        wx.showToast({ title: '已收藏', icon: 'success' })
      }
    }
    this._refreshHistory()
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
    if (!meaning) return  // 未找到释义，不弹窗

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
        top: top,
        left: left
      }
    })
  },

  /** 关闭单词弹窗 */
  onCloseWordPopup() {
    this.setData({ 'wordPopup.show': false })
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

  /** 换一批单词（清空选择，重新筛选） */
  onChangeWords() {
    this.setData({ selectedMap: {}, selectedCount: 0 })
    this._prepareWords()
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
