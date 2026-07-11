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

    // ===== 单词选择 =====
    activeTab: 'recent',
    selectedCount: 0,
    previewWords: [],

    // ===== 自定义选择 =====
    customWords: [],
    customSelectedMap: {},
    customSearchKey: '',
    customSelectedCount: 0,

    // ===== 数量滑块 =====
    wordCount: 30,
    maxCount: 100,
    minCount: 20,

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
    tabBarPad: 80
  },

  // 页面级私有变量（不放 data，不触发渲染）
  _allLearnedWords: [],
  _tabWords: [],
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
      maxCount: maxCount,
      wordCount: Math.min(wordCount, maxCount),
      skinClass: '',
      achievementInfo: aiArticleService.getAchievementInfo()
    })

    this._loadTabWords(this.data.activeTab || 'recent')
    this._refreshHistory()
  },

  /**
   * ★ 遍历所有词库，收集全部已学单词（stage >= 1）
   * @returns {Array} [{word, meaning, phonetic, bankId, bankName, stage, firstStudyAt, lastReviewedAt}]
   */
  _collectAllLearnedWords() {
    var allPlans = dataManager.getAllStudyPlans()
    var result = []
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
          result.push({
            word: w.word,
            meaning: w.meaning || '',
            phonetic: w.phonetic || '',
            bankId: bankId,
            bankName: p.plan ? p.plan.bankName : bankId,
            stage: wp.stage || 0,
            firstStudyAt: wp.firstStudyAt || 0,
            lastReviewedAt: wp.lastReviewedAt || 0
          })
        }
      }
    }
    return result
  },

  /**
   * 按当前 Tab 筛选/排序单词
   * ★ 结果缓存在 _tabWords，预览和生成都用同一份数据
   */
  _loadTabWords(tab) {
    var allWords = this._allLearnedWords
    var now = Date.now()
    var sevenDays = 7 * 24 * 3600 * 1000
    var tabWords = []

    if (tab === 'recent') {
      // 【最近学习】7 天内学的新词，按时间倒序
      tabWords = allWords.filter(function (w) {
        return w.firstStudyAt > 0 && (now - w.firstStudyAt) <= sevenDays
      }).sort(function (a, b) {
        return b.firstStudyAt - a.firstStudyAt
      })
    } else if (tab === 'weak') {
      // 【掌握不牢】stage 1-4，仍在早期复习周期
      tabWords = allWords.filter(function (w) {
        return w.stage >= 1 && w.stage <= 4
      }).sort(function (a, b) {
        return a.stage - b.stage || b.lastReviewedAt - a.lastReviewedAt
      })
    } else if (tab === 'random') {
      // 【随机抽取】打乱全部已学单词
      tabWords = allWords.slice()
      this._shuffle(tabWords)
    } else if (tab === 'custom') {
      // 【自定义选择】全部已学单词，按字母排序供勾选
      tabWords = allWords.slice().sort(function (a, b) {
        return a.word.localeCompare(b.word)
      })
    }

    this._tabWords = tabWords

    // 预览：前 15 个词
    var previewWords = []
    for (var i = 0; i < Math.min(15, tabWords.length); i++) {
      previewWords.push(tabWords[i].word)
    }

    var selectedCount = tab === 'custom'
      ? this.data.customSelectedCount
      : Math.min(tabWords.length, this.data.wordCount)

    this.setData({
      activeTab: tab,
      selectedCount: selectedCount,
      previewWords: previewWords,
      customWords: tab === 'custom' ? tabWords : this.data.customWords
    })
  },

  _shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1))
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t
    }
  },

  // ===== Tab 切换 =====

  onTabChange(e) {
    var tab = e.currentTarget.dataset.tab
    // ====== 【免费用户限制】仅"最近学习"可用 ======
    if (!this.data.isPro && tab !== 'recent') {
      this.setData({ showPaywall: true })
      return
    }
    this._loadTabWords(tab)
  },

  // ===== 滑块 =====

  onSliderChange(e) {
    var val = e.detail.value
    var selectedCount = this.data.activeTab === 'custom'
      ? this.data.customSelectedCount
      : Math.min(this._tabWords.length, val)
    this.setData({ wordCount: val, selectedCount: selectedCount })
  },

  // ===== 风格选择 =====

  onGenreSelect(e) {
    this.setData({ selectedGenre: e.currentTarget.dataset.key })
  },

  // ===== 生成文章 =====

  /**
   * 获取最终用于生成的单词列表
   * 从 _tabWords 取前 count 个（自定义 Tab 用勾选结果）
   */
  _getSelectedWords() {
    var tab = this.data.activeTab
    var count = this.data.wordCount

    if (tab === 'custom') {
      var map = this.data.customSelectedMap
      var selected = []
      for (var i = 0; i < this._tabWords.length; i++) {
        if (map[this._tabWords[i].word]) {
          selected.push({
            word: this._tabWords[i].word,
            meaning: this._tabWords[i].meaning
          })
        }
      }
      return selected
    }

    return this._tabWords.slice(0, count).map(function (w) {
      return { word: w.word, meaning: w.meaning }
    })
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
        count: this.data.wordCount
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

  // ===== 自定义选择 =====

  onCustomSearch(e) {
    var key = (e.detail.value || '').toLowerCase()
    var allWords = this._allLearnedWords
    var filtered = allWords.filter(function (w) {
      return w.word.toLowerCase().indexOf(key) >= 0 ||
        (w.meaning || '').toLowerCase().indexOf(key) >= 0
    }).sort(function (a, b) {
      return a.word.localeCompare(b.word)
    })
    this.setData({ customSearchKey: e.detail.value, customWords: filtered })
  },

  onCustomToggle(e) {
    var word = e.currentTarget.dataset.word
    var map = Object.assign({}, this.data.customSelectedMap)
    if (map[word]) {
      delete map[word]
    } else {
      map[word] = true
    }
    var count = Object.keys(map).filter(function (k) { return map[k] }).length
    this.setData({
      customSelectedMap: map,
      customSelectedCount: count,
      selectedCount: count
    })
  },

  onCustomSelectAll() {
    var map = {}
    var words = this.data.customWords
    for (var i = 0; i < words.length; i++) {
      map[words[i].word] = true
    }
    this.setData({
      customSelectedMap: map,
      customSelectedCount: words.length,
      selectedCount: words.length
    })
  },

  onCustomClearAll() {
    this.setData({
      customSelectedMap: {},
      customSelectedCount: 0,
      selectedCount: 0
    })
  },

  // ===== 操作按钮 =====

  /** 重新生成（相同单词和风格） */
  onRegenerate() {
    this.onGenerate()
  },

  /** 换一批单词（切随机 Tab 并重新生成） */
  onChangeWords() {
    this._loadTabWords('random')
    this.setData({ activeTab: 'random' })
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
