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
        this.setData({ article: article, generating: false })
        this._loadNotes()
        console.log('[article] 加载已有文章 | 步骤2/回顾')
        return
      }
    }
    this._loadWordList()
  },

  /** ★ 把当前词库的标记词增量同步进语境未掌握词池（只加不删，幂等；不覆盖已有曝光计数） */
  _syncMarkedToPool() {
    var bankId = this.data.bankId
    if (!bankId) return
    var marked = dataManager.getMarkedWords(bankId)
    if (marked && marked.length) contextPool.seedMarkedWords(bankId, marked)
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
    var words = dataManager.getUnknownWords(bankId) || []
    var progress = dataManager.getProgress(bankId) || {}
    var wordMeaningMap = {}
    var allWords = []
    words.forEach(function (w) {
      var wp = progress[w.id]
      if (wp && wp.stage >= 1) {
        allWords.push(w.word)
        if (w.meaning) wordMeaningMap[w.word.toLowerCase()] = w.meaning
      }
    })
    this._allWords = allWords
    this._wordMeaningMap = wordMeaningMap
    try {
      var globalMap = getApp().globalData.wordMeaningMap || {}
      var self = this
      Object.keys(globalMap).forEach(function (k) {
        if (!self._wordMeaningMap[k]) self._wordMeaningMap[k] = globalMap[k]
      })
    } catch (e) {}
    var p = wordRotation.getProgress(bankId, allWords)
    this._unusedWords = p.unusedWords
    this._usedWords = p.usedWords
    this.setData({ rotationProgress: p, unusedWordCount: (p.unusedWords || []).length })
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

  async onGenerate() {
    if (this.data.generating) return
    if (!this._unusedWords || this._unusedWords.length === 0) {
      wx.showToast({ title: '没有可用的未使用单词', icon: 'none' })
      return
    }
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
    wx.showLoading({ title: 'AI 正在创作...', mask: true })
    var useGateway = !!this._useGatewayAndRetry
    this._useGatewayAndRetry = false  // ★ 用完后重置
    try {
      var res = await wx.cloud.callFunction({
        name: 'aiContextArticle',
        data: { bankId: this.data.bankId, genre: this.data.selectedGenre, role: this.data.selectedGenre === 'marvel' ? this.data.selectedMarvelRole : '', unusedWords: this._unusedWords, usedWords: this._usedWords, sessionId: this.data.sessionId, useGateway: useGateway, mode: this.data.genMode || 'coverage', grammar: this.data.specialGrammar || '', priorityWords: contextPool.getPriorityWords(this.data.bankId) },
        config: { timeout: 65000 }  // ★ 65秒超时（云函数60s上限 + 余量）
      })
      var r = res.result || {}
      wx.hideLoading()
      console.log('[practice-article] 云函数返回 | ok:', r.ok, '| cached:', r.cached, '| sessionId:', this.data.sessionId)
      if (r.ok && r.data) {
        var article = r.data
        article.coreWords = article.coreWords || []
        article.grammarHighlights = article.grammarHighlights || []
        article.tenseHighlights = article.tenseHighlights || []
        article.sentencePatterns = article.sentencePatterns || []
        article.usedWordsInArticle = article.usedWordsInArticle || []
        article.usedWords = article.usedWordsInArticle
        if (!article.wordCount && article.content) article.wordCount = article.content.split(/\s+/).length
        article = this._processArticle(article)
        var newProgress = wordRotation.markWordsAsUsed(this.data.bankId, article.usedWordsInArticle)
        // ★ 词池：对实际出现在本文的池内词累加曝光（"连续曝光"计数）
        contextPool.incrementExposureForUsed(this.data.bankId, article.usedWordsInArticle)
        this._unusedWords = newProgress.unusedWords
        this._usedWords = newProgress.usedWords
        this.setData({ article: article, generating: false, rotationProgress: newProgress, showAllCards: false, individualCardIdx: -1 })
        this._loadNotes()
        // ★ 保存到学习流（第1步完成 → 第2步）
        if (this.data.sessionId) {
          learningSession.saveArticle(this.data.bankId, this.data.sessionId, article)
          console.log('[article] 学习流第1步完成，已保存文章')
        }
        wx.showToast({ title: '生成成功', icon: 'success' })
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
    app.globalData._wordPickerData = {
      allWords: allWords,
      selectedWords: this._unusedWords || [],
      bankId: this.data.bankId,   // ★ 限定当前词库
      mode: 'practice'             // ★ 语境练习场模式
    }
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
    this.setData({ unusedWordCount: selectedWords.length })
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

      // ★ 句子精讲配套结构图：优先用本句首个语法点，其次时态；为空则精讲不显示图
      var analysisDiagramKey = grammar.length && grammar[0].diagramKey
        ? grammar[0].diagramKey
        : (tense.length && tense[0].diagramKey ? tense[0].diagramKey : '')

      return {
        en: s.en, zh: s.zh,
        tokens: self._markPhrases(self._tokenizeSentence(s.en, bankWordSet), phrases),
        labelGroups: labelGroups,
        analysis: self._generateAnalysis(labelGroups),
        analysisDiagramKey: analysisDiagramKey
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

  /** ★ 自动生成句子精讲 */
  _generateAnalysis(labelGroups) {
    var parts = []
    // 句型
    labelGroups.pattern.forEach(function (p) {
      var s = '这是' + (p.patternCn || p.name)
      if (p.structure) s += '（' + p.structure + '）'
      if (p.explanation) s += '，' + p.explanation
      parts.push(s)
    })
    // 时态
    labelGroups.tense.forEach(function (t) {
      var s = '时态为' + t.name // 已转中文
      if (t.explanation) s += '，' + t.explanation
      parts.push(s)
    })
    // 语法
    labelGroups.grammar.forEach(function (g) {
      var s = '使用了' + g.name
      if (g.explanation) s += '，' + g.explanation
      parts.push(s)
    })
    return parts.length > 0 ? parts.join('。') + '。' : ''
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
    this.setData({ wordPopup: { show: true, word: word, meaning: meaning } })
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
