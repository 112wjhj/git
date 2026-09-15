/**
 * 语境短文 — 干净正文 + 小圆点知识卡片
 * ─────────────────────────────
 * ★ 时态自动转中文（tenseMap）
 * ★ 句子精讲：自动整合语法+时态+句型信息
 * ★ 全局开关：显示/收起所有知识卡片
 */
const dataManager = require('../../services/dataManager')
const wordRotation = require('../../utils/wordRotation')
const tenseMap = require('../../utils/tenseMap')
const learningSession = require('../../utils/learningSession')
const contextPool = require('../../utils/contextPool')  // ★ 语境未掌握词池
const bankStorage = require('../../utils/bankStorage')  // ★ 默认智能选词：读词库全量
const aiArticleService = require('../../services/aiArticleService')  // ★ 漫威角色列表
const grammarDiagrams = require('../../utils/grammarDiagrams')  // ★ 语法结构图库

// ★ 语法中英文映射（内联，避免外部文件缓存问题）
var GRAMMAR_MAP = {
  'relative clause': '定语从句', 'adverbial clause': '状语从句',
  'passive voice': '被动语态', 'subjunctive mood': '虚拟语气',
  'inversion': '倒装句', 'emphatic sentence': '强调句',
  'cleft sentence': '分裂句', 'non-finite verbs': '非谓语动词',
  'noun clause': '名词性从句', 'parallel structure': '并列结构',
  'rhetorical question': '修辞问句',
  'relative': '定语从句', 'adverbial': '状语从句',
  'passive': '被动语态', 'subjunctive': '虚拟语气',
  'emphatic': '强调句', 'nonfinite': '非谓语动词', 'parallel': '并列结构'
}
function grammarToChinese(g) {
  if (!g) return ''
  return GRAMMAR_MAP[g.toLowerCase().trim()] || g
}

var GENRES = [
  { key: 'story', icon: '📖', label: '故事' },
  { key: 'news', icon: '📰', label: '新闻' },
  { key: 'science', icon: '🔬', label: '科普' },
  { key: 'essay', icon: '✒️', label: '散文' },
  { key: 'argument', icon: '⚖️', label: '议论文' },
  { key: 'daily', icon: '🏠', label: '日常叙事' },
  { key: 'marvel', icon: '🦸', label: '漫威英雄', vipOnly: true, hasRoles: true }
]

// ★ 按词库匹配的「真题风」专属风格（有明确考试场景的词库才配，置顶展示）
var GENRE_BANK_MAP = {
  cet4:    { key: 'cet4exam',    icon: '🎯', label: '四级真题' },
  cet6:    { key: 'cet6exam',    icon: '🎯', label: '六级真题' },
  gaokao:  { key: 'gaokaoexam',  icon: '🎯', label: '高考真题' },
  quanya:  { key: 'ielts',       icon: '🎯', label: '雅思真题' },
  ky:      { key: 'kaoyan',      icon: '🎯', label: '考研真题' }
}

Page({
  data: {
    bankId: '',
    bankName: '',
    genres: GENRES,
    selectedGenre: 'story',
    isGenreVip: false,          // ★ 漫威风格会员态
    marvelRoles: [],            // ★ 漫威角色列表
    selectedMarvelRole: 'auto', // ★ 漫威选中角色
    showMarvelRoles: false,     // ★ 漫威角色选择器展开
    genreLabel: '故事',
    genMode: 'coverage',   // ★ 生成模式：coverage（单词覆盖优先，默认）/ beauty（故事优美优先）
    specialGrammar: '',    // ★ 专项训练：指定句型（如 relative）
    specialGrammarLabel: '',  // ★ 句型中文名（专项训练提示）
    generating: false,
    article: null,
    errorMsg: '',
    // ★ 全局开关：显示/收起所有知识卡片
    showAllCards: false,
    showAllCoreWords: false,   // ★ 核心单词收起/展开
    // ★ 单句卡片控制（-1=无）
    individualCardIdx: -1,
    showCoverage: false,
    isFavorited: false,
    rotationProgress: { used: 0, total: 0, percent: 0, round: 1 },
    unusedWordCount: 0,
    manualPicked: false,    // ★ 是否已手动选词（false = 默认 AI 智能挑选整本已学词）
    multiBankHint: '',      // ★ 跨词库选词提示（会员跨词库时显示）
    wordPopup: { show: false, word: '', meaning: '' },
    sentenceNotes: {},      // {sentenceIdx: {text, updatedAt}}
    notePopup: { show: false, sentenceIdx: -1, text: '' },
    sessionId: '',
    isStep2: false,
    isReview: false,
    // ★ 语法结构图
    diagramOpen: {},        // {sentenceIdx_grammarIdx: true} 精讲卡片内折叠状态
    introDiagram: null      // 专项训练前导图 {key, name, desc}，null=不显示
  },

  _allWords: [],
  _unusedWords: [],
  _usedWords: [],
  _wordMeaningMap: {},
  _smartDefaultCache: null,   // ★ 默认智能选词结果缓存（未手动选词时用，每次进入页面算一次）

  onLoad(options) {
    this.setData({
      bankId: options.bankId || '',
      bankName: decodeURIComponent(options.bankName || '词库'),
      sessionId: options.sessionId || '',
      isStep2: options.step === '2',
      isReview: options.review === '1',
      specialGrammar: options.grammar || '',   // ★ 专项训练：指定句型（如 relative）
      specialGrammarLabel: decodeURIComponent(options.grammarLabel || '')  // ★ 句型中文名
    })
    // ★ 语境未掌握词池：进入语境练习场即把标记词增量同步进池（只加不删）
    this._syncMarkedToPool()
    // ★ 按词库组装风格（考试词库 → 真题风置顶）
    var genres = this._buildGenres()
    // ★ 支持外部指定默认风格（如"真题风格短文"入口传入 genre=真题 key）
    var presetGenre = options.genre || ''
    var defaultGenre = (genres[0] && genres[0].key) || 'story'
    var matchedLabel = ''
    for (var gi = 0; gi < genres.length; gi++) {
      if (genres[gi].key === presetGenre) { defaultGenre = presetGenre; matchedLabel = genres[gi].label; break }
    }
    // ★ 入口传入的具体模板名（如"故事星球·旅行"）优先作为展示名，比通用风格名更贴合推荐
    var defaultLabel = options.genreLabel ? decodeURIComponent(options.genreLabel) : (matchedLabel || defaultGenre)
    // ★ 漫威为会员专属：从教练/其它入口带进来也需拦截，非会员退回普通风格（与 onGenreSelect 一致）
    var isGenreVip = false
    try { isGenreVip = getApp().vipCheck('context', this.data.bankId || '').ok } catch (e) {}
    if (defaultGenre === 'marvel' && !isGenreVip) {
      defaultGenre = (genres[0] && genres[0].key) || 'story'
      defaultLabel = (genres[0] && genres[0].label) || defaultGenre
    }
    this.setData({ genres: genres, selectedGenre: defaultGenre, genreLabel: defaultLabel, isGenreVip: isGenreVip, marvelRoles: aiArticleService.MARVEL_ROLES || [] })

    // ★ 专项训练前导图：带 grammar 参数进入（专项训练/教练推荐跳转）且匹配到结构图 → 先弹图作"先行组织者"
    if (this.data.specialGrammar) {
      // 支持多选（逗号分隔）：逐个匹配，取第一个命中（多选时弹第一张图引导）
      var gParts = String(this.data.specialGrammar).split(',').map(function (p) { return p.trim() }).filter(Boolean)
      var introDm = null
      for (var gi2 = 0; gi2 < gParts.length; gi2++) {
        introDm = grammarDiagrams.matchGrammarDiagram(gParts[gi2])
        if (introDm) break
      }
      if (introDm) {
        var introName = this.data.specialGrammarLabel || introDm.name
        this.setData({ introDiagram: { key: introDm.key, name: introName, desc: introDm.desc } })
      }
    }
    // 步骤2/回顾模式：从学习流加载已有文章
    if ((this.data.isStep2 || this.data.isReview) && this.data.sessionId) {
      var sessions = learningSession.getSessions(this.data.bankId)
      var session = sessions.find((s) => s.sessionId === this.data.sessionId)
      if (session && session.article) {
        // ★ 先设置 _allWords（否则 _processArticle 里 bankWordSet 为空 → 单词不高亮）
        this._allWords = (session.article.usedWords || []).map(function (w) { return w })
        var article = this._processArticle(session.article)
        article.usedWordsInArticle = article.usedWords || []
        article.coreWords = article.coreWords || []
        // ★ 完形指定词：从学习流恢复（若有历史指定则保留，否则空数组）
        article.requestedClozeWords = article.requestedClozeWords || []
        this.setData({ article: article, generating: false })
        this._loadNotes()
        console.log('[article] 加载已有文章 | 步骤2/回顾')
        return
      }
    }
    this._loadWordList()
  },

  /** ★ 把标记词增量同步进语境未掌握词池（只加不删，幂等；不覆盖已有曝光计数）
   *   跨词库模式下对所有有权限词库播种（让各词库的标记词都成为可用素材） */
  _syncMarkedToPool() {
    var self = this
    var banks = this._resolveAccessibleBanks()
    ;(banks || []).forEach(function (b) {
      var marked = dataManager.getMarkedWords(b)
      if (marked && marked.length) contextPool.seedMarkedWords(b, marked)
    })
  },

  /** ★ 按当前词库组装风格列表：真题风优先（热点主题已下线，蜘蛛侠仅限 AI短文页） */
  _buildGenres() {
    var bankId = this.data.bankId || ''
    var exam = GENRE_BANK_MAP[bankId]
    if (!exam) return GENRES
    // 真题风次之（去重）
    return [exam].concat(GENRES.filter(function (g) { return g.key !== exam.key }))
  },

  _loadWordList() {
    var bankId = this.data.bankId
    if (!bankId) return
    var self = this

    // ★ 词源范围：先求"可跨词库"的库列表（当前词库恒在首位）
    //   会员分层：月卡/季卡=全部有权限词库；词库永久解锁(18元)=仅已解锁词库；其他=当前词库
    var banks = this._resolveAccessibleBanks()
    var multi = banks.length > 1

    var wordMeaningMap = {}
    var allWords = []          // 去重后的候选词（跨库聚合）
    var wordBankMap = {}       // wordLower -> bankId（标词池/曝光/轮换按所属词库归位）
    var bankWordSet = {}       // bankId -> [词]（各词库自己的已学词，供轮换初始化/归位）
    var seen = {}
    var bankOrder = []

    banks.forEach(function (b) {
      var words = dataManager.getUnknownWords(b) || []
      var progress = dataManager.getProgress(b) || {}
      var bankWords = []
      words.forEach(function (w) {
        var wp = progress[w.id]
        if (!wp || wp.stage < 1) return
        var wword = w.word
        var lower = (wword || '').toLowerCase()
        bankWords.push(wword)
        if (!seen[lower]) {
          seen[lower] = true
          allWords.push(wword)
          if (w.meaning) wordMeaningMap[lower] = w.meaning
        }
        if (!wordBankMap[lower]) wordBankMap[lower] = b
      })
      bankWordSet[b] = bankWords
      bankOrder.push(b)
    })

    // ★ 全局释义兜底（跨词库词若无释义，尽量从全局词义表补齐）
    try {
      var globalMap = getApp().globalData.wordMeaningMap || {}
      Object.keys(globalMap).forEach(function (k) {
        if (!wordMeaningMap[k]) wordMeaningMap[k] = globalMap[k]
      })
    } catch (e) {}

    this._allWords = allWords
    this._wordMeaningMap = wordMeaningMap
    this._wordBankMap = wordBankMap
    this._bankWordSet = bankWordSet
    this._accessibleBanks = banks
    this._multi = multi
    // ★ 跨词库提示文案（生成页可见）
    var multiHint = ''
    if (multi) {
      var hintBanks = []
      try {
        banks.forEach(function (b) {
          var bp = dataManager.getStudyPlan(b)
          hintBanks.push((bp && bp.bankName) || (b === bankId ? self.data.bankName : b))
        })
      } catch (e) {}
      multiHint = '✨ 已开启跨 ' + banks.length + ' 个词库选词（' + hintBanks.join(' / ') + '）'
    }

    // ★ 轮换数据按各词库各自维护；这里把"未使用词"汇总作为本页默认候选
    //   - 当前词库：沿用 wordRotation.getRotationData（保持旧版初始化行为）
    //   - 其它词库：只读 peek，不初始化/不写回（避免跨库页面污染还没练的词库状态）
    var unusedMap = {}
    var usedMap = {}
    var roundMax = 1
    banks.forEach(function (b) {
      var data = (b === bankId)
        ? wordRotation.getRotationData(b, bankWordSet[b] || [])
        : wordRotation.peekRotationData(b)
      if (!data) return
      if ((data.round || 1) > roundMax) roundMax = data.round || 1
      ;(data.unusedWords || []).forEach(function (w) { if (w) unusedMap[(w || '').toLowerCase()] = w })
      ;(data.usedWords || []).forEach(function (w) { if (w) usedMap[(w || '').toLowerCase()] = w })
    })
    var unusedWords = []
    for (var uk in unusedMap) unusedWords.push(unusedMap[uk])
    var usedWords = []
    for (var vk in usedMap) usedWords.push(usedMap[vk])

    var usedCount = Object.keys(usedMap).length
    var total = usedCount + Object.keys(unusedMap).length
    var p = {
      used: usedCount,
      total: total,
      percent: total > 0 ? Math.round((usedCount / total) * 100) : 0,
      round: roundMax,
      unusedWords: unusedWords,
      usedWords: usedWords
    }
    this._unusedWords = unusedWords
    this._usedWords = usedWords
    // ★ 入口"可选"计数：跨词库时显示总候选词数（更直观，避免 0 的错觉）；
    //   单词库时保持"未用词数"语义
    var entryCount = multi ? (allWords || []).length : (unusedWords || []).length
    this.setData({ rotationProgress: p, unusedWordCount: entryCount, multiBankHint: multiHint })
    console.log('[article] 词源词库:', banks.length, '个 | 候选:', allWords.length, '词 | 未用:', unusedWords.length, '词')
  },

  /**
   * ★★ 默认智能选词（用户不手动勾选时使用）
   * 候选全集 = 当前词库「整本已学词」（stage≥1）；
   * 打分：未掌握词池 > 标记词 > 高频(frq) > 难记(答错/犹豫) > 近期学过，
   * 基础功能词/过短词剔除、已掌握(stage7)降权、本轮已用过降权（避免同篇词反复出现）。
   * 返回按分数排序的候选词（原始词形）。
   */
  _smartDefaultWords(maxN) {
    maxN = maxN || 60
    var bankId = this.data.bankId || ''
    if (!bankId) return []

    // 词池（本库未掌握词，必须置顶）
    var poolSet = {}
    try {
      ;(contextPool.getPoolWords(bankId) || []).forEach(function (w) { if (w) poolSet[w.toLowerCase()] = true })
    } catch (e) {}
    // 本轮已用词（轮换数据，避免同样一批词反复出现）
    var usedLower = {}
    try {
      var rot = wordRotation.peekRotationData(bankId)
      ;((rot && rot.usedWords) || []).forEach(function (w) { if (w) usedLower[(w || '').toLowerCase()] = true })
    } catch (e) {}

    // 基础功能词黑名单
    var basic = {}
    ;('a an the and or but if of at by for with about into through during before after to from up down in out on off over under again then once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just should now must may might shall i me my we our us you your he him his she her it its they them their what which who whom this that these those am is are was were be been being have has had having do does did doing would could ought because while also well even much many like get got make made say said says').split(' ').forEach(function (w) { basic[w] = true })

    var progress = dataManager.getProgress(bankId) || {}
    var cand = []
    var seen = {}
    var addCand = function (word, meaning, frq, wp) {
      if (!word) return
      var lower = word.toLowerCase()
      if (seen[lower]) { seen[lower].wp = seen[lower].wp || wp || null; return }
      seen[lower] = { word: word, meaning: meaning || '', frq: frq || 3, wp: wp || null }
      cand.push(seen[lower])
    }

    // 词源：优先读词库全量缓存（带考频），仅收已学词（progress.stage≥1）
    var bankObj = null
    try { bankObj = bankStorage.readBank(bankId) } catch (e) {}
    if (bankObj && bankObj.words && bankObj.words.length) {
      ;(bankObj.words).forEach(function (w) {
        if (!w || !w.word) return
        var wp = progress[w.id]
        if (!(wp && wp.stage >= 1)) return
        addCand(w.word, w.meaning || '', w.frq, wp)
      })
    } else {
      // 兜底：生词本
      ;(dataManager.getUnknownWords(bankId) || []).forEach(function (w) {
        if (!w || !w.word) return
        var wp = progress[w.id]
        if (!(wp && wp.stage >= 1)) return
        addCand(w.word, w.meaning || '', w.frq || 3, wp)
      })
    }
    // 词池词强制纳入（可能不在已学过滤内）
    try {
      ;(contextPool.getPoolWords(bankId) || []).forEach(function (w) {
        if (!w) return
        if (!seen[w.toLowerCase()]) {
          addCand(w, '', 3, null)
        }
      })
    } catch (e) {}

    var now = Date.now()
    var scored = []
    cand.forEach(function (c) {
      var word = c.word || ''
      var lower = word.toLowerCase()
      var letters = word.replace(/[^a-zA-Z]/g, '').length
      var isPool = !!poolSet[lower]
      // 基础词/过短词：不进默认候选（池内未掌握词除外）
      if (!isPool && (letters < 4 || basic[lower])) return
      var wp = c.wp
      var isMarked = !!(wp && wp.marked)
      var s = 0
      if (isPool) s += 1000000
      if (wp) {
        if (isMarked) s += 300000
        s += (wp.failCount || 0) * 6000
        s += (wp.hesitateCount || 0) * 3000
        if (wp.stage >= 7) s -= 200000        // 已掌握降权
        var last = wp.lastReviewedAt || wp.firstStudyAt || 0
        if (last && now - last < 3 * 86400000) s += 5000        // 近期学过
        else if (last && now - last < 7 * 86400000) s += 2000
      }
      if (c.frq === 1) s += 20000
      else if (c.frq === 2) s += 6000
      if (letters >= 5 && letters <= 9) s += 3000
      if (letters >= 12) s -= 5000
      // 本轮已写过的普通词轻微降权（不硬排除：整本都可被 AI 挑，仅避免次次同一批）
      if (usedLower[lower] && !isPool && !isMarked) s -= 10000
      scored.push({ word: word, s: s })
    })
    scored.sort(function (a, b) { return b.s - a.s })
    return scored.slice(0, maxN).map(function (x) { return x.word })
  },

  /** ★ 计算本页可跨库选词的词库列表（当前词库恒在首位；其余按会员权限筛选） */
  _resolveAccessibleBanks() {
    var self = this
    var current = this.data.bankId || ''
    var result = []
    var seen = {}
    if (current) { seen[current] = true; result.push(current) }
    try {
      var plans = dataManager.getAllStudyPlans() || []
      plans.forEach(function (p) {
        var b = p.bankId
        if (!b || seen[b]) return
        try {
          if (b === current || getApp().vipCheck('context', b).ok) {
            seen[b] = true
            result.push(b)
          }
        } catch (e2) {}
      })
    } catch (e) {}
    return result
  },

  onGenreSelect(e) {
    var key = e.currentTarget.dataset.key
    // ★ 在 this.data.genres（含动态前置的真题风）中查找，而非固定 GENRES 常量
    //   （真题风不在 GENRES 里，之前选中后 genreLabel 被置空）
    var list = this.data.genres || GENRES
    var genre = list.find(function (g) { return g.key === key })
    // ★ 漫威英雄是会员专属风格，非会员提示开通
    if (key === 'marvel' && !this.data.isGenreVip) {
      wx.showModal({
        title: '漫威英雄 · 会员专属',
        content: '让 AI 以钢铁侠、蜘蛛侠、美国队长等英雄为主角生成原创冒险故事。开通会员即可使用。',
        confirmText: '去开通', cancelText: '知道了',
        success: function (res) { if (res.confirm) wx.switchTab({ url: '/pages/profile/profile' }) }
      })
      return
    }
    this.setData({
      selectedGenre: key,
      genreLabel: genre ? genre.label : '',
      showMarvelRoles: key === 'marvel',
      selectedMarvelRole: key === 'marvel' ? (this.data.selectedMarvelRole || 'auto') : 'auto'
    })
  },

  // ★ 漫威英雄角色选择
  onMarvelRoleSelect(e) {
    this.setData({ selectedMarvelRole: e.currentTarget.dataset.key })
  },

  /** ★ 生成模式切换：coverage（单词覆盖优先）/ beauty（故事优美优先） */
  onSelectGenMode(e) {
    var mode = e.currentTarget.dataset.mode
    this.setData({ genMode: mode })
  },

  /** ★ 当前生效候选词：手动确认过 → 用人工选择；否则 → 默认 AI 智能挑选整本已学词 */
  _currentCandidates() {
    if (this.data.manualPicked) return this._unusedWords || []
    var smart = this._getSmartDefaultWords()
    if (smart && smart.length) return smart
    return this._unusedWords || []
  },

  /** ★ 默认智能候选缓存（懒计算一次） */
  _getSmartDefaultWords() {
    if (this._smartDefaultCache) return this._smartDefaultCache
    this._smartDefaultCache = this._smartDefaultWords(60)
    return this._smartDefaultCache
  },

  async onGenerate() {
    if (this.data.generating) return
    var isManual = !!this.data.manualPicked
    var candidates = this._currentCandidates()
    if (!candidates || candidates.length === 0) {
      // 兜底：轮换剩余 / 已学词
      var fallback = (this._bankWordSet && this._bankWordSet[this.data.bankId]) || this._allWords || []
      candidates = fallback.slice(0, 60)
      if (!candidates || candidates.length === 0) {
        wx.showToast({ title: '没有可用的已学单词，先去学习或手动选词', icon: 'none' })
        return
      }
    }
    this._unusedWords = candidates
    // ★ P1-7 修复：语境练习场为付费功能，生成前统一 vipCheck（与 practice 主页拦截同口径），
    //   堵住"教练推荐/分享链接直跳 practice-article 绕过付费墙"的漏洞
    try {
      var vipOk = getApp().vipCheck('context', this.data.bankId || '').ok
      if (!vipOk) {
        this.setData({ generating: false })
        wx.hideLoading()
        wx.showModal({
          title: '开通会员',
          content: '语境练习场是会员功能，开通会员或解锁当前词库后可无限使用',
          confirmText: '去开通',
          cancelText: '暂不',
          success: function (m) {
            if (m.confirm) {
              try { wx.navigateTo({ url: '/pages/settings/settings?openVip=1' }) } catch (e) {}
            }
          }
        })
        return
      }
    } catch (e) { /* vipCheck 异常不阻塞生成（服务端还有 authService 兜底） */ }
    this.setData({ generating: true, errorMsg: '', article: null })
    // ★ 等待提示改用页面自绘浮层（native showLoading 标题有长度限制会截断长文案）
    var useGateway = !!this._useGatewayAndRetry
    this._useGatewayAndRetry = false  // ★ 用完后重置
    try {
      // ★ 默认（AI 智能挑选整本已学词）不传"已用(避开)"清单——候选本身已按需去重，
      //   避免云端把刚挑出的重点词当"已用"避开；手动选词时沿用轮换已用清单
      var sendUsed = isManual ? (this._usedWords || []) : []
      var baseData = { bankId: this.data.bankId, bankName: this.data.bankName || '', genre: this.data.selectedGenre, role: this.data.selectedGenre === 'marvel' ? this.data.selectedMarvelRole : '', unusedWords: this._unusedWords, usedWords: sendUsed, sessionId: this.data.sessionId, useGateway: useGateway, mode: this.data.genMode || 'coverage', grammar: this.data.specialGrammar || '', priorityWords: this._gatherPriorityWords() }
      var res = await wx.cloud.callFunction({
        name: 'aiContextArticle',
        data: baseData,
        config: { timeout: 65000 }  // 首次提交（worker 模式秒回 pending / 或同步兜底）
      })
      var r = res.result || {}
      wx.hideLoading()
      console.log('[practice-article] 云函数返回 | ok:', r.ok, '| pending:', r.pending, '| cached:', r.cached, '| sessionId:', this.data.sessionId)
      // ★ 云托管 worker 模式：已提交长任务，进入轮询取结果
      if (r.ok && r.pending && r.taskId) {
        return this._pollWorkerResult(r.taskId, baseData)
      }
      if (r.ok && r.data) {
        this._applyArticleResult(r.data)
      } else {
        // ★ 区分限流（429）和其他错误
        var errMsg = r.error || '生成失败，请重试'
        var isRateLimit = errMsg.indexOf('429') >= 0 || errMsg.indexOf('繁忙') >= 0
        var self = this
        if (isRateLimit) {
          wx.showModal({
            title: 'AI 服务繁忙',
            content: '当前使用人数较多，是否切换至备用通道继续生成？',
            confirmText: '再次尝试',
            cancelText: '稍后再试',
            success: function (modalRes) {
              if (modalRes.confirm) {
                // ★ 用户确认 → 切资源点重新生成
                self._useGatewayAndRetry = true
                self.onGenerate()
              }
            }
          })
          this.setData({ generating: false })
        } else {
          // ★ 服务端鉴权拒绝（P1-7）：提示开通会员 / 额度已用完
          if (r.code === 'PAYWALL') {
            this.setData({ generating: false })
            wx.showModal({
              title: '开通会员',
              content: r.error || '语境练习场是会员功能，开通会员或解锁当前词库后可无限使用',
              confirmText: '去开通',
              cancelText: '暂不',
              success: function (m) {
                if (m.confirm) {
                  try { wx.navigateTo({ url: '/pages/settings/settings?openVip=1' }) } catch (e) {}
                }
              }
            })
            return
          }
          if (r.code === 'QUOTA') {
            this.setData({ generating: false })
            wx.showToast({ title: r.error || '今日免费次数已用完', icon: 'none' })
            return
          }
          this.setData({ generating: false, errorMsg: errMsg })
        }
      }
    } catch (e) {
      wx.hideLoading()
      console.error('[practice-article] 生成异常:', e)
      this.setData({ generating: false, errorMsg: '生成超时或网络异常，请重试' })
    }
  },

  /**
   * ★ 云托管 worker 模式轮询：长文生成在云托管跑（无 60s 限制），本页每 3s 向云函数问一次结果
   */
  async _pollWorkerResult(taskId, baseData) {
    var self = this
    var maxPolls = 100  // 轮数上限（真正终止条件是下面的总时长预算）
    // ★ 云成本审计：原来是固定 3 秒 × 最多 100 轮云函数调用（每轮还带一次会员库读 + 一次 worker HTTP）。
    //   改为指数退避（3s → 15s 封顶）+ 总时长预算，结果一出现就停，正常 5~10 轮。
    var delay = 3000
    var deadline = Date.now() + 300 * 1000
    // ★ 等待 UI 由页面浮层（loading-overlay）展示，不重复弹原生 toast
    for (var i = 0; i < maxPolls; i++) {
      await new Promise(function (r) { setTimeout(r, delay) })
      delay = Math.min(Math.round(delay * 1.6), 15000)
      if (Date.now() > deadline) break
      var res2
      try {
        res2 = await wx.cloud.callFunction({
          name: 'aiContextArticle',
          data: Object.assign({ action: 'poll', taskId: taskId }, baseData),
          config: { timeout: 15000 }
        })
      } catch (e) {
        console.warn('[practice-article] 轮询异常(继续等):', (e && e.message) || e)
        continue
      }
      var r2 = res2.result || {}
      if (r2.ok && r2.data) {
        wx.hideLoading()
        self._applyArticleResult(r2.data)
        return
      }
      if (r2.ok && r2.pending) continue
      // 明确失败
      wx.hideLoading()
      self.setData({ generating: false, errorMsg: r2.error || '生成失败，请重试' })
      wx.showModal({ title: '生成失败', content: r2.error || '生成失败，请重试', showCancel: false })
      return
    }
    wx.hideLoading()
    self.setData({ generating: false, errorMsg: '生成超时，请重试' })
    wx.showModal({ title: '生成超时', content: '生成耗时较长，请稍后再试一次', showCancel: false })
  },

  /**
   * ★ 拿到 AI 返回文章后的统一落地处理（首次成功 / 轮询成功共用）
   */
  _applyArticleResult(raw) {
    var self = this
    var article = raw || {}
    article.coreWords = article.coreWords || []
    article.grammarHighlights = article.grammarHighlights || []
    article.tenseHighlights = article.tenseHighlights || []
    article.sentencePatterns = article.sentencePatterns || []
    article.usedWordsInArticle = article.usedWordsInArticle || []
    article.usedWords = article.usedWordsInArticle
    // ★ 兜底词数：以逐句英文为准（页面按 sentences 逐句渲染）；无逐句再退回 content
    if (!article.wordCount) {
      var wc = 0
      ;(article.sentences || []).forEach(function (s) { if (s && s.en) wc += s.en.trim().split(/\s+/).filter(Boolean).length })
      if (wc > 0) article.wordCount = wc
      else if (article.content) {
        if (typeof article.content === 'string') article.wordCount = article.content.split(/\s+/).length
        else if (Array.isArray(article.content)) article.wordCount = article.content.join(' ').split(/\s+/).length
      }
    }
    article = this._processArticle(article)

    // ★ 跨词库模式下，把"文中用词 → 所属词库"映射打进文章对象，
    //   供后续完形填空按词所属词库回写词池（毕业判定落对库）
    if (this._multi && this._wordBankMap) {
      var uwb = {}
      var bankIdForMap = this.data.bankId || ''
      ;(article.usedWordsInArticle || []).forEach(function (w) {
        var lower = (w || '').toLowerCase()
        if (!uwb[lower]) uwb[lower] = (self._wordBankMap[lower]) || bankIdForMap
      })
      ;(article.coreWords || []).forEach(function (cw) {
        var word = (cw && cw.word) || ''
        var lower = word.toLowerCase()
        if (lower && !uwb[lower]) uwb[lower] = self._wordBankMap[lower] || bankIdForMap
      })
      article.usedWordBanks = uwb
    }

    // ★ 轮换 / 词池曝光按"词所属词库"归位：
    //   跨库选词时，文章用到的每个词各自回自己词库的轮换与语境未掌握词池，
    //   不会把其它词库的词写进当前词库的轮换数据里（避免污染）
    var bankId = this.data.bankId
    var groups = {}
    var unmapped = []    // 词源词库不可知（如选词页选了非本库候选外的词）→ 不写任何轮换
    ;(article.usedWordsInArticle || []).forEach(function (w) {
      var lower = (w || '').toLowerCase()
      var bk = (self._wordBankMap && self._wordBankMap[lower])
      if (bk) {
        if (!groups[bk]) groups[bk] = []
        groups[bk].push(w)
      } else {
        unmapped.push(w)
      }
    })
    for (var bk in groups) {
      if (!groups[bk] || !groups[bk].length) continue
      // ★ 只给"已有轮换数据"的词库更新轮换（避免给没练过的词库凭空建脏数据）；
      //   当前词库必然有数据（_loadWordList 已初始化）
      var hasRotation = (bk === bankId) || !!wordRotation.peekRotationData(bk)
      if (hasRotation) wordRotation.markWordsAsUsed(bk, groups[bk])
      // ★ 词池：对实际出现在本文的池内词累加曝光（"连续曝光"计数，池内无此词则天然跳过）
      contextPool.incrementExposureForUsed(bk, groups[bk])
    }
    // 未归属词只在当前词库词池里尝试曝光（池内无此词则无副作用）
    if (unmapped.length) contextPool.incrementExposureForUsed(bankId, unmapped)

    // ★ 汇总各词库轮换进度（多库 = 聚合展示）
    var p = this._aggregateRotation()
    this._unusedWords = p.unusedWords || []
    this._usedWords = p.usedWords || []
    article.requestedClozeWords = article.requestedClozeWords || []   // ★ 指定完形词容器（保持存在）
    this.setData({ article: article, generating: false, rotationProgress: p, showAllCards: false, individualCardIdx: -1 })
    this._loadNotes()
    // ★ 保存到学习流（第1步完成 → 第2步）
    if (this.data.sessionId) {
      learningSession.saveArticle(this.data.bankId, this.data.sessionId, article)
      console.log('[article] 学习流第1步完成，已保存文章')
    }
    wx.showToast({ title: '生成成功', icon: 'success' })
  },

  /** ★ 生成时的"语境未掌握"优先词：
   *   单库 → 仅当前词库词池（原逻辑）；多库 → 聚合"本次所选用词所属词库"的词池，
   *   只收录与本次练习相关的未掌握词，避免无关词库的词池干扰。 */
  _gatherPriorityWords() {
    var banks = this._accessibleBanks || []
    if (!banks || banks.length <= 1) return contextPool.getPriorityWords(this.data.bankId || '')
    // 收集本次选词覆盖到的词库（以 wordBankMap 反查）
    var usedBanks = {}
    var self = this
    ;(this._unusedWords || []).forEach(function (w) {
      var bk = self._wordBankMap && self._wordBankMap[(w || '').toLowerCase()]
      if (bk) usedBanks[bk] = true
    })
    if (!usedBanks[this.data.bankId]) usedBanks[this.data.bankId] = true
    var out = []
    var seen = {}
    Object.keys(usedBanks).forEach(function (bk) {
      var list = contextPool.getPriorityWords(bk)
      list.forEach(function (w) {
        var lw = (w || '').toLowerCase()
        if (!lw || seen[lw]) return
        seen[lw] = true
        out.push(lw)
      })
    })
    return out
  },

  /** ★ 汇总所有参与词库的轮换进度（单库时与旧逻辑等价） */
  _aggregateRotation() {
    var self = this
    var banks = (this._accessibleBanks && this._accessibleBanks.length) ? this._accessibleBanks : [this.data.bankId || '']
    var unusedMap = {}
    var usedMap = {}
    var roundMax = 1
    banks.forEach(function (b) {
      if (!b) return
      var data = (b === self.data.bankId)
        ? wordRotation.getRotationData(b, self._bankWordSet[b] || [])
        : wordRotation.peekRotationData(b)
      if (!data) return
      if ((data.round || 1) > roundMax) roundMax = data.round || 1
      ;(data.unusedWords || []).forEach(function (w) { if (w) unusedMap[(w || '').toLowerCase()] = w })
      ;(data.usedWords || []).forEach(function (w) { if (w) usedMap[(w || '').toLowerCase()] = w })
    })
    var unusedWords = []
    for (var uk in unusedMap) unusedWords.push(unusedMap[uk])
    var usedWords = []
    for (var vk in usedMap) usedWords.push(usedMap[vk])
    var usedCount = Object.keys(usedMap).length
    var total = usedCount + Object.keys(unusedMap).length
    return {
      used: usedCount,
      total: total,
      percent: total > 0 ? Math.round((usedCount / total) * 100) : 0,
      round: roundMax,
      unusedWords: unusedWords,
      usedWords: usedWords
    }
  },

  /**
   * ★ 打开选词页面
   * 将完整单词列表和当前已选单词通过 globalData 传递
   */
  onOpenWordPicker() {
    var app = getApp()
    // 构建完整单词列表（含释义）
    var meaningMap = this._wordMeaningMap || {}
    var allWords = (this._allWords || []).map(function (w) {
      return {
        word: w,
        meaning: meaningMap[w.toLowerCase()] || ''
      }
    })
    // ★ 会员可跨词库时：让选词页列出多个词库（各词库内仍保留"标未掌握"按钮）；
    //   仅词库解锁用户（如 18 元单库永久）仍维持单词库行为
    var canCross = !!(this._accessibleBanks && this._accessibleBanks.length > 1)
    // 预设选词 = 当前生效候选（默认=AI 智能挑选整本已学词；手动过=上次选择）
    var pickerData = {
      allWords: allWords,
      selectedWords: this._currentCandidates() || [],
      mode: 'practice'             // ★ 语境练习场模式
    }
    if (canCross) {
      pickerData.banks = this._accessibleBanks.slice()   // ★ 跨词库白名单
    } else {
      pickerData.bankId = this.data.bankId || ''          // ★ 单词库限定（原行为）
    }
    app.globalData._wordPickerData = pickerData
    wx.navigateTo({ url: '/pages/wordPicker/wordPicker' })
  },

  /**
   * ★ 选词页面回传回调
   * 用户在选词页面点"确定"后，通过页面栈调用此方法
   * @param {Array} selectedWords — 用户选中的单词列表
   */
  onWordPickerResult(selectedWords) {
    if (!selectedWords || !Array.isArray(selectedWords)) return
    this._unusedWords = selectedWords
    this.setData({ unusedWordCount: selectedWords.length, manualPicked: true })
    console.log('[article] 选词回传 | 选中:', selectedWords.length, '词')
    wx.showToast({ title: '已选 ' + selectedWords.length + ' 个单词', icon: 'none' })
  },

  /** ★ 句子分词 + 时态转中文 + 匹配标签 + 生成句子精讲 */
  _processArticle(article) {
    var bankWordSet = {}
    this._allWords.forEach(function (w) { bankWordSet[w.toLowerCase()] = true })
    var wordMeaningMap = this._wordMeaningMap
    var self = this

    // ★★ 兜底：AI 返回没有 sentences 时，用 content 段落生成（保证正文不空白）
    //   （AI 格式不稳定：可能返回 sentences 空数组/缺失 → 页面只剩按钮和统计）
    if (!article.sentences || article.sentences.length === 0) {
      var paras = article.content || []
      if (typeof paras === 'string') paras = paras.split('\n')
      article.sentences = paras.filter(function (p) { return p && p.trim() }).map(function (p) {
        return { en: p.trim(), zh: '', tokens: [], labelGroups: { grammar: [], tense: [], pattern: [] }, analysis: '' }
      })
      console.log('[article] ★ sentences 为空，已用 content 兜底生成:', article.sentences.length, '句')
    }

    var grammarMap = {}, tenseMapRaw = {}, patternMap = {}
    ;(article.grammarHighlights || []).forEach(function (g) {
      var key = (g.sentence || '').trim().toLowerCase()
      if (!grammarMap[key]) grammarMap[key] = []
      grammarMap[key].push(g)
    })
    ;(article.tenseHighlights || []).forEach(function (t) {
      var key = (t.sentence || '').trim().toLowerCase()
      if (!tenseMapRaw[key]) tenseMapRaw[key] = []
      tenseMapRaw[key].push(t)
    })
    ;(article.sentencePatterns || []).forEach(function (p) {
      var key = (p.sentence || '').trim().toLowerCase()
      if (!patternMap[key]) patternMap[key] = []
      patternMap[key].push(p)
    })

    article.sentences = article.sentences.map(function (s) {
      var key = (s.en || '').trim().toLowerCase()
      var grammar = [], tense = [], pattern = []
      var phrases = []   // ★ 本句语法搭配短语（词组级高亮用）

      ;(grammarMap[key] || []).forEach(function (g) {
        var dm = grammarDiagrams.matchGrammarDiagram(g.grammar)  // ★ 匹配结构图（key/全称/中文名均可）
        grammar.push({
          name: grammarToChinese(g.grammar),
          phrase: g.phrase || '',   // ★ 具体搭配（如 "must have studied"），前端词组高亮 + 知识卡片展示
          explanation: g.explanation || '',
          example: g.example || '',
          diagramKey: dm ? dm.key : ''   // ★ 结构图 key（空=无图，卡片不显示图入口）
        })
        if (g.phrase) phrases.push(g.phrase)
      })
      // ★ 时态名称转中文
      ;(tenseMapRaw[key] || []).forEach(function (t) {
        var dmT = grammarDiagrams.matchGrammarDiagram(t.tense)  // ★ 时态也匹配结构图（时间轴）
        tense.push({
          name: tenseMap.toChinese(t.tense),
          explanation: t.explanation || '',
          example: t.example || '',
          diagramKey: dmT ? dmT.key : ''   // ★ 时态结构图 key（空=无图）
        })
      })
      ;(patternMap[key] || []).forEach(function (p) {
        var patternCn = self._getPatternCn(p.pattern)
        pattern.push({
          name: p.pattern,
          patternCn: patternCn,
          structure: p.structure || '',
          explanation: p.analysis || p.explanation || '',
          example: p.example || ''
        })
      })

      var labelGroups = { grammar: grammar, tense: tense, pattern: pattern }

      // ★ 句子精讲：优先用 AI 在生成时就写好的整句精讲（详细、与语法/句型卡片不重复）；
      //   旧文章/缓存无 analysis 时留空（wxml 按 item.analysis 有值才渲染），不重复拼卡片内容
      var analysisText = (s && s.analysis && String(s.analysis).trim()) ? String(s.analysis).trim() : ''

      return {
        en: s.en, zh: s.zh,
        tokens: self._markPhrases(self._tokenizeSentence(s.en, bankWordSet), phrases),
        labelGroups: labelGroups,
        analysis: analysisText
      }
    })
    return article
  },

  /** ★ 词组级高亮：把语法搭配短语（如 "must have studied" / "With the exam approaching"）在句子的 tokens 中标记出来 */
  _markPhrases(tokens, phrases) {
    if (!phrases || phrases.length === 0) return tokens
    var full = ''
    var idxMap = []
    tokens.forEach(function (t, i) {
      idxMap.push({ start: full.length, len: (t.text || '').length, idx: i })
      full += (t.text || '')
    })
    var lowerFull = full.toLowerCase()
    phrases.forEach(function (ph) {
      if (!ph) return
      var needle = String(ph).trim().toLowerCase()
      if (!needle) return
      var pos = lowerFull.indexOf(needle)
      if (pos < 0) return
      var end = pos + needle.length
      idxMap.forEach(function (m) {
        if (m.start < end && m.start + m.len > pos) tokens[m.idx].isPhrase = true
      })
    })
    return tokens
  },

  /** ★ 句型名称→中文解释映射 */
  _getPatternCn(pattern) {
    var map = {
      'it is...that...': '强调句结构',
      'it was...that...': '强调句结构',
      'never have i...': '倒装句结构',
      'if i were...': '虚拟语气结构',
      'the book that...': '定语从句结构',
      'when he arrived...': '状语从句结构',
      'what he said...': '名词性从句结构',
      'the work was done...': '被动语态结构',
      'emphatic sentence': '强调句结构',
      'inversion': '倒装句结构',
      'subjunctive mood': '虚拟语气结构',
      'passive voice': '被动语态结构',
      'relative clause': '定语从句结构',
      'adverbial clause': '状语从句结构',
      'noun clause': '名词性从句结构'
    }
    if (!pattern) return ''
    var lower = pattern.toLowerCase().trim()
    return map[lower] || ''
  },

  _tokenizeSentence(en, bankWordSet) {
    var tokens = []
    var parts = en.split(/(\s+|[.,;:!?"'()\[\]])/)
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i]
      if (!part) continue
      if (/^[\s.,;:!?"'()\[\]]+$/.test(part)) {
        tokens.push({ text: part, isWord: false })
      } else {
        var lower = part.toLowerCase().replace(/[^a-z'-]/g, '')
        tokens.push({ text: part, isWord: true, isBankWord: !!bankWordSet[lower] })
      }
    }
    return tokens
  },

  /* ===== ★ 全局开关：显示/收起所有知识卡片 ===== */
  onToggleAllCards() {
    this.setData({ showAllCards: !this.data.showAllCards, individualCardIdx: -1 })
  },

  /* ★ 语法结构图：精讲卡片内折叠切换（key = 句子idx_语法idx） */
  onToggleDiagram(e) {
    var key = e.currentTarget.dataset.key
    if (!key) return
    var open = Object.assign({}, this.data.diagramOpen)
    if (open[key]) delete open[key]
    else open[key] = true
    this.setData({ diagramOpen: open })
  },

  /* ★ 专项训练前导图：关闭 */
  onCloseIntro() {
    this.setData({ introDiagram: null })
  },

  /** ★ 核心单词收起/展开 */
  onToggleCoreWords() {
    this.setData({ showAllCoreWords: !this.data.showAllCoreWords })
  },

  /* ★ 小圆点：单句卡片切换 */
  onDotTap(e) {
    var idx = parseInt(e.currentTarget.dataset.idx)
    this.setData({ individualCardIdx: this.data.individualCardIdx === idx ? -1 : idx })
  },

  /* ===== 单词查词 ===== */
  onWordTap(e) {
    var word = e.currentTarget.dataset.word
    var lower = word.toLowerCase().replace(/[^a-z'-]/g, '')
    var meaning = this._wordMeaningMap[lower] || ''
    if (!meaning) { try { meaning = getApp().getWordMeaning(lower) || '' } catch (e) {} }
    // ★ 判断该词是否已被指定为完形练习词（按钮状态）
    var reqList = (this.data.article && this.data.article.requestedClozeWords) || []
    var isRequested = reqList.indexOf(lower) >= 0
    this.setData({ wordPopup: { show: true, word: word, meaning: meaning, requested: isRequested } })
  },

  /** ★ 太基础的词（指定挖空无意义） */
  _isTooBasicClozeWord(lower) {
    var basic = { 'the': 1, 'a': 1, 'an': 1, 'and': 1, 'or': 1, 'but': 1, 'of': 1, 'in': 1, 'on': 1, 'at': 1, 'to': 1, 'for': 1, 'with': 1, 'from': 1, 'by': 1, 'as': 1, 'is': 1, 'are': 1, 'was': 1, 'were': 1, 'be': 1, 'been': 1, 'it': 1, 'its': 1, 'this': 1, 'that': 1, 'these': 1, 'those': 1, 'i': 1, 'you': 1, 'he': 1, 'she': 1, 'we': 1, 'they': 1, 'my': 1, 'your': 1, 'his': 1, 'her': 1, 'our': 1, 'their': 1, 'me': 1, 'him': 1, 'them': 1, 'us': 1, 'have': 1, 'has': 1, 'had': 1, 'do': 1, 'does': 1, 'did': 1, 'will': 1, 'would': 1, 'can': 1, 'could': 1, 'should': 1, 'not': 1, 'no': 1, 'so': 1, 'then': 1 }
    return !!basic[lower]
  },

  /** ★ 指定/取消指定该词为完形练习词（存到当前文章对象，随学习流保存） */
  onRequestClozeWord() {
    var wp = this.data.wordPopup
    if (!wp || !wp.word) return
    var lower = wp.word.toLowerCase().replace(/[^a-z'-]/g, '')
    if (!lower || lower.length < 2 || this._isTooBasicClozeWord(lower)) {
      wx.showToast({ title: '这个词太基础，不适合做完形题', icon: 'none' })
      return
    }
    var article = this.data.article || {}
    var reqList = (article.requestedClozeWords || []).slice()
    var idx = reqList.indexOf(lower)
    if (idx >= 0) {
      reqList.splice(idx, 1)
      wx.showToast({ title: '已取消指定', icon: 'none' })
    } else {
      reqList.push(lower)
      wx.showToast({ title: '已指定：进入完形填空时将优先练习', icon: 'none' })
    }
    article.requestedClozeWords = reqList
    this.setData({ article: article, wordPopup: Object.assign({}, wp, { requested: idx < 0 }) })
    // ★ 同步保存学习流（若在会话内），保证从学习流第3步进入完形时也带指定词
    if (this.data.sessionId) {
      try { learningSession.saveArticle(this.data.bankId, this.data.sessionId, article) } catch (e) {}
    }
  },
  onClosePopup() { this.setData({ 'wordPopup.show': false }) },

  onToggleCoverage() { this.setData({ showCoverage: !this.data.showCoverage }) },
  onFavorite() {
    if (!this.data.article) return
    this.setData({ isFavorited: !this.data.isFavorited })
    wx.showToast({ title: this.data.isFavorited ? '已收藏' : '已取消收藏', icon: 'none' })
  },
  onContinuePractice() {
    // ★ 保存笔记到学习流（第2步完成 → 第3步）
    if (this.data.sessionId) {
      learningSession.saveNotes(this.data.bankId, this.data.sessionId, this.data.sentenceNotes)
      console.log('[article] 学习流第2步完成，精读→完形填空')
    }
    // 传递文章数据给完形填空页面
    var app = getApp()
    app.globalData.clozeArticleData = {
      title: this.data.article.title,
      content: this.data.article.content,
      coreWords: this.data.article.coreWords,
      sentences: this.data.article.sentences,
      usedWordsInArticle: this.data.article.usedWordsInArticle,
      usedWords: this.data.article.usedWords,
      bankId: this.data.bankId,
      bankName: this.data.bankName,
      // ★ 阅读页指定的完形练习词（进入完形优先挖空）
      requestedClozeWords: (this.data.article && this.data.article.requestedClozeWords) || [],
      // ★ 专项语法回灌：从专项训练入口带入的 grammar，供完形提交后写进学习档案
      grammar: this.data.specialGrammar || '',
      grammarLabel: this.data.specialGrammarLabel || ''
    }
    wx.navigateTo({ url: '/pages/practice-cloze/practice-cloze?sessionId=' + this.data.sessionId + '&bankId=' + this.data.bankId })
  },
  onBack() { wx.navigateBack() },
  noop() {},

  /* ===== ★ 笔记功能 ===== */

  /** 加载当前文章的笔记 */
  _loadNotes() {
    if (!this.data.article) return
    var key = 'user_notes_' + this.data.bankId
    var allNotes = {}
    try { allNotes = wx.getStorageSync(key) || {} } catch (e) {}
    var articleTitle = this.data.article.title || ''
    var notes = allNotes[articleTitle] || {}
    this.setData({ sentenceNotes: notes })
    console.log('[article] 加载笔记 | 文章:', articleTitle, '| 笔记数:', Object.keys(notes).length)
  },

  /** 点击"写笔记"按钮 */
  onWriteNote(e) {
    var idx = e.currentTarget.dataset.idx
    var notes = this.data.sentenceNotes
    var existing = notes[idx] ? notes[idx].text : ''
    this.setData({ notePopup: { show: true, sentenceIdx: idx, text: existing } })
  },

  onNoteInput(e) { this.setData({ 'notePopup.text': e.detail.value }) },

  /** 保存笔记 */
  onSaveNote() {
    var idx = this.data.notePopup.sentenceIdx
    var text = (this.data.notePopup.text || '').trim()
    var notes = Object.assign({}, this.data.sentenceNotes)

    if (text) {
      notes[idx] = { text: text, updatedAt: Date.now() }
    } else {
      delete notes[idx]
    }

    // 写入本地 Storage
    var key = 'user_notes_' + this.data.bankId
    var allNotes = {}
    try { allNotes = wx.getStorageSync(key) || {} } catch (e) {}
    var articleTitle = (this.data.article && this.data.article.title) || ''
    if (text) {
      allNotes[articleTitle] = notes
    } else {
      delete allNotes[articleTitle]
      allNotes[articleTitle] = notes // 保留空对象
    }
    try { wx.setStorageSync(key, allNotes) } catch (e) {}

    this.setData({ sentenceNotes: notes, 'notePopup.show': false })
    wx.showToast({ title: text ? '笔记已保存' : '笔记已删除', icon: 'none' })
  },

  /** 删除笔记 */
  onDeleteNote(e) {
    var idx = e.currentTarget.dataset.idx
    var notes = Object.assign({}, this.data.sentenceNotes)
    delete notes[idx]
    var key = 'user_notes_' + this.data.bankId
    var allNotes = {}
    try { allNotes = wx.getStorageSync(key) || {} } catch (e) {}
    var articleTitle = (this.data.article && this.data.article.title) || ''
    allNotes[articleTitle] = notes
    try { wx.setStorageSync(key, allNotes) } catch (e) {}
    this.setData({ sentenceNotes: notes })
    wx.showToast({ title: '笔记已删除', icon: 'none' })
  },

  onCloseNote() { this.setData({ 'notePopup.show': false }) }
})
