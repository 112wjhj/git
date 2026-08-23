/**
 * 历史文章阅读器 — 只读模式
 * ─────────────────────────────
 * ★ 展示效果与 practice-article 完全一致
 * ★ 逐句展示 + 分词高亮 + 知识卡片 + 句子精讲
 * ★ 只读：无生成、无笔记、无继续练习
 */
var tenseMap = require('../../../utils/tenseMap')
var grammarDiagrams = require('../../../utils/grammarDiagrams')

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

Page({
  data: {
    article: null,
    genre: null,
    loading: true,
    showAllCards: false,
    individualCardIdx: -1,
    showWordPopup: false,
    popupWord: '',
    popupMeaning: '',
    showGrammarList: false,
    showTenseList: false,
    showPatternList: false
  },

  _wordMeaningMap: {},
  _bankWordSet: {},

  onLoad(options) {
    var data = null

    // 1. 从 globalData.clozeArticleData 获取（语境练习场传递）
    try {
      var app = getApp()
      if (app.globalData.clozeArticleData && app.globalData.clozeArticleData.content) {
        data = {
          article: app.globalData.clozeArticleData,
          genre: null,
          inputWords: app.globalData.clozeArticleData.usedWords || []
        }
      }
    } catch (e) {}

    // 2. 从历史记录获取
    if (!data && options.hist !== undefined) {
      var aiArticleService = require('../../../services/aiArticleService')
      var detail = aiArticleService.getHistoryDetail(parseInt(options.hist))
      if (detail) {
        data = {
          article: detail.article,
          genre: { key: detail.genreKey, label: detail.genre },
          inputWords: detail.inputWords || []
        }
      }
    }

    // 3. 兜底：本地缓存
    if (!data) {
      var aiArticleService2 = require('../../../services/aiArticleService')
      data = aiArticleService2.getCachedArticle()
    }

    if (!data) {
      this.setData({ loading: false })
      wx.showToast({ title: '文章数据丢失', icon: 'none' })
      return
    }

    this._buildMaps(data.article)
    var article = this._processArticle(data.article)
    this.setData({
      article: article,
      genre: data.genre,
      loading: false
    })
  },

  /** 构建词库单词集合 + 释义映射 */
  _buildMaps(article) {
    var bankWordSet = {}
    var wordMeaningMap = {}
    var app = getApp()

    // 从 usedWords 构建
    var usedWords = article.usedWords || article.usedWordsInArticle || []
    usedWords.forEach(function (w) {
      if (typeof w === 'string') {
        bankWordSet[w.toLowerCase()] = true
      }
    })

    // 从 coreWords 构建
    var coreWords = article.coreWords || []
    coreWords.forEach(function (cw) {
      if (cw.word) bankWordSet[cw.word.toLowerCase()] = true
    })

    // 从全局 wordMeaningMap 补充释义
    try {
      var globalMap = app.globalData.wordMeaningMap || {}
      Object.keys(globalMap).forEach(function (k) {
        wordMeaningMap[k] = globalMap[k]
      })
    } catch (e) {}

    // 从全局 fullWordMap 补充
    try {
      if (app.getWordMeaning) {
        // 遍历 bankWordSet 查找释义
        Object.keys(bankWordSet).forEach(function (w) {
          if (!wordMeaningMap[w]) {
            var m = app.getWordMeaning(w)
            if (m) wordMeaningMap[w] = m
          }
        })
      }
    } catch (e) {}

    this._bankWordSet = bankWordSet
    this._wordMeaningMap = wordMeaningMap
  },

  /** ★ 句子分词 + 标签匹配 + 生成句子精讲（从 practice-article 复制） */
  _processArticle(article) {
    var bankWordSet = this._bankWordSet
    var self = this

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

    article.sentences = (article.sentences || []).map(function (s) {
      var key = (s.en || '').trim().toLowerCase()
      var grammar = [], tense = [], pattern = []

      ;(grammarMap[key] || []).forEach(function (g) {
        var dm = grammarDiagrams.matchGrammarDiagram(g.grammar)
        grammar.push({
          name: grammarToChinese(g.grammar),
          explanation: g.explanation || '',
          example: g.example || '',
          diagramKey: dm ? dm.key : ''
        })
      })
      ;(tenseMapRaw[key] || []).forEach(function (t) {
        var dmT = grammarDiagrams.matchGrammarDiagram(t.tense)
        tense.push({
          name: tenseMap.toChinese(t.tense),
          explanation: t.explanation || '',
          example: t.example || '',
          diagramKey: dmT ? dmT.key : ''
        })
      })
      ;(patternMap[key] || []).forEach(function (p) {
        pattern.push({
          name: p.pattern,
          patternCn: self._getPatternCn(p.pattern),
          structure: p.structure || '',
          explanation: p.analysis || p.explanation || '',
          example: p.example || ''
        })
      })

      // ★ 句子精讲配套结构图：优先用本句首个语法点，其次时态
      var analysisDiagramKey = grammar.length && grammar[0].diagramKey
        ? grammar[0].diagramKey
        : (tense.length && tense[0].diagramKey ? tense[0].diagramKey : '')

      var labelGroups = { grammar: grammar, tense: tense, pattern: pattern }

      return {
        en: s.en, zh: s.zh,
        tokens: self._tokenizeSentence(s.en, bankWordSet),
        labelGroups: labelGroups,
        analysis: self._generateAnalysis(labelGroups),
        analysisDiagramKey: analysisDiagramKey
      }
    })

    // 构建全局列表
    article.grammarList = (article.grammarHighlights || []).map(function (g) {
      var dm = grammarDiagrams.matchGrammarDiagram(g.grammar)
      return { type: grammarToChinese(g.grammar), sentence: g.sentence, explanation: g.explanation || '', diagramKey: dm ? dm.key : '' }
    })
    article.tenseList = (article.tenseHighlights || []).map(function (t) {
      var dmT = grammarDiagrams.matchGrammarDiagram(t.tense)
      return { type: tenseMap.toChinese(t.tense), sentence: t.sentence, explanation: t.explanation || '', diagramKey: dmT ? dmT.key : '' }
    })
    article.patternList = (article.sentencePatterns || []).map(function (p) {
      return { type: p.pattern, sentence: p.sentence, explanation: p.analysis || p.explanation || '' }
    })

    return article
  },

  _getPatternCn(pattern) {
    var map = {
      'it is...that...': '强调句结构', 'it was...that...': '强调句结构',
      'never have i...': '倒装句结构', 'if i were...': '虚拟语气结构',
      'the book that...': '定语从句结构', 'when he arrived...': '状语从句结构',
      'what he said...': '名词性从句结构', 'the work was done...': '被动语态结构',
      'emphatic sentence': '强调句结构', 'inversion': '倒装句结构',
      'subjunctive mood': '虚拟语气结构', 'passive voice': '被动语态结构',
      'relative clause': '定语从句结构', 'adverbial clause': '状语从句结构',
      'noun clause': '名词性从句结构'
    }
    if (!pattern) return ''
    return map[pattern.toLowerCase().trim()] || ''
  },

  _generateAnalysis(labelGroups) {
    var parts = []
    labelGroups.pattern.forEach(function (p) {
      var s = '这是' + (p.patternCn || p.name)
      if (p.structure) s += '（' + p.structure + '）'
      if (p.explanation) s += '，' + p.explanation
      parts.push(s)
    })
    labelGroups.tense.forEach(function (t) {
      var s = '时态为' + t.name
      if (t.explanation) s += '，' + t.explanation
      parts.push(s)
    })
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

  /* ===== 交互方法 ===== */

  onToggleAllCards() {
    this.setData({ showAllCards: !this.data.showAllCards, individualCardIdx: -1 })
  },

  onDotTap(e) {
    var idx = parseInt(e.currentTarget.dataset.idx)
    this.setData({ individualCardIdx: this.data.individualCardIdx === idx ? -1 : idx })
  },

  onWordTap(e) {
    var word = e.currentTarget.dataset.word
    if (!word) return
    var lower = word.toLowerCase().replace(/[^a-z'-]/g, '')
    var meaning = this._wordMeaningMap[lower] || ''
    if (!meaning) { try { meaning = getApp().getWordMeaning(lower) || '' } catch (e) {} }
    this.setData({ showWordPopup: true, popupWord: word, popupMeaning: meaning })
  },

  closeWordPopup() { this.setData({ showWordPopup: false }) },

  onToggleGrammarList() { this.setData({ showGrammarList: !this.data.showGrammarList }) },
  onToggleTenseList() { this.setData({ showTenseList: !this.data.showTenseList }) },
  onTogglePatternList() { this.setData({ showPatternList: !this.data.showPatternList }) },

  noop() {},

  onShareAppMessage() {
    var a = this.data.article
    return {
      title: a ? '七遍词 · ' + a.title : '七遍词 · AI 语境短文',
      path: '/pages/index/index'
    }
  }
})
