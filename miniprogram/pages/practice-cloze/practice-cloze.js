/**
 * 完形填空 — 智能选词 + 句子级渲染 + 详细解析 + 笔记 + 保存
 * ─────────────────────────────
 * ★ 选词：≥4字母，排除常见词，优先动词/名词/形容词
 * ★ 分布：按段落均匀分配，每段1-3空，间距≥3词
 * ★ 渲染：逐句展示，每句带"译"按钮 + 单词可点击查词
 * ★ 解析：语法/时态/语境详细说明
 * ★ 笔记：每个空可写笔记，存本地
 * ★ 保存：文章+填空结果永久存本地，无数量限制
 * ★ 学习流：保存完形填空结果到学习流（第3步→第4步）
 */
var learningSession = require('../../utils/learningSession')

var COMMON_WORDS = ['the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must', 'shall', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into', 'about', 'but', 'or', 'and', 'if', 'so', 'no', 'not', 'too', 'very', 'just', 'also', 'only', 'than', 'then', 'when', 'how', 'what', 'who', 'where', 'why', 'which', 'this', 'that', 'these', 'those', 'it', 'its', 'he', 'she', 'they', 'we', 'you', 'i', 'my', 'your', 'his', 'her', 'our', 'their', 'me', 'him', 'them', 'us', 'some', 'any', 'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'such', 'own', 'same', 'out', 'up', 'down', 'over', 'under', 'again', 'once', 'here', 'there', 'now', 'one', 'two', 'go', 'get', 'got', 'make', 'made', 'take', 'took', 'come', 'came', 'see', 'saw', 'know', 'knew', 'think', 'thought', 'say', 'said', 'tell', 'told', 'give', 'gave', 'let', 'put', 'run', 'set', 'try', 'ask', 'seem', 'feel', 'leave', 'call', 'good', 'new', 'first', 'last', 'long', 'great', 'little', 'own', 'old', 'right', 'big', 'high', 'different', 'small', 'large', 'next', 'early', 'young', 'important', 'few', 'public', 'bad', 'same', 'able']

Page({
  data: {
    hasData: false,
    articleTitle: '',
    bankId: '',
    bankName: '',
    renderedSentences: [],   // 逐句渲染数据
    blankCount: 0,
    userAnswers: [],         // 用户输入
    results: [],             // 批改结果
    submitted: false,
    score: 0,
    allFilled: false,
    scoreText: '',
    wordPopup: { show: false, word: '', meaning: '' },
    clozeNotes: {},               // 句子笔记（只读）{sentenceIdx: {text}}
    noteViewPopup: { show: false, text: '' },
    sessionId: ''
  },

  _content: '',
  _wordMeaningMap: {},
  _blankWords: [],           // 被挖空的单词列表 [{answer, reason, pos, sentenceIdx}]

  onLoad(options) {
    var app = getApp()
    var data = app.globalData.clozeArticleData
    this.setData({ sessionId: (options && options.sessionId) || '' })
    if (!data || !data.content || !data.sentences) {
      this.setData({ hasData: false })
      return
    }
    this._content = data.content

    // ★ 加载短文阅读时写的笔记（只读展示）
    this._loadNotes(data)
    this._wordMeaningMap = this._buildMeaningMap(data)
    this.setData({
      hasData: true,
      articleTitle: data.title || 'AI 语境短文',
      bankId: data.bankId || '',
      bankName: data.bankName || ''
    })
    this._generateCloze(data)
  },

  _buildMeaningMap(data) {
    var map = {}
    var app = getApp()
    try {
      var globalMap = app.globalData.wordMeaningMap || {}
      Object.keys(globalMap).forEach(function (k) { map[k] = globalMap[k] })
    } catch (e) {}
    return map
  },

  /** ★ 选词 + 分布 + 渲染 */
  _generateCloze(data) {
    var sentences = data.sentences || []
    var coreWords = data.coreWords || []
    var usedInArticle = data.usedWordsInArticle || data.usedWords || []

    // 1. 构建候选词池
    var coreMap = {}
    coreWords.forEach(function (cw) {
      var w = (cw.word || '').toLowerCase().trim()
      if (w) coreMap[w] = cw
    })
    var pool = []
    var seen = {}
    coreWords.forEach(function (cw) {
      var w = (cw.word || '').toLowerCase().trim()
      if (!w || seen[w]) return
      seen[w] = true
      pool.push({ word: w, pos: cw.pos || '', reason: cw.reason || '', frequency: cw.frequency || '', fromCore: true })
    })
    usedInArticle.forEach(function (w) {
      w = (w || '').toLowerCase().trim()
      if (!w || seen[w]) return
      seen[w] = true
      pool.push({ word: w, pos: '', reason: '词库单词', frequency: '', fromCore: false })
    })

    // 2. 过滤：≥4字母，排除常见词，优先5-10字母
    var candidates = pool.filter(function (w) {
      if (w.word.length < 4) return false
      if (COMMON_WORDS.indexOf(w.word) >= 0) return false
      return true
    })

    // 3. 排序优先级：动词 > 名词/形容词 > coreWords > 长度5-10
    candidates.sort(function (a, b) {
      var scoreA = 0, scoreB = 0
      var posA = (a.pos || '').toLowerCase(), posB = (b.pos || '').toLowerCase()
      if (posA.indexOf('verb') >= 0) scoreA += 3
      if (posA.indexOf('noun') >= 0 || posA.indexOf('adjective') >= 0) scoreA += 2
      if (a.fromCore) scoreA += 1
      if (a.word.length >= 5 && a.word.length <= 10) scoreA += 1
      if (posB.indexOf('verb') >= 0) scoreB += 3
      if (posB.indexOf('noun') >= 0 || posB.indexOf('adjective') >= 0) scoreB += 2
      if (b.fromCore) scoreB += 1
      if (b.word.length >= 5 && b.word.length <= 10) scoreB += 1
      return scoreB - scoreA
    })

    // 4. 在句子中定位，按段落/句子均匀分布
    var targetCount = Math.min(15, Math.max(10, candidates.length))
    var sentenceCount = sentences.length
    var blanksPerSentence = Math.ceil(targetCount / sentenceCount)
    var selected = []
    var usedWords = {}
    var totalSelected = 0

    for (var s = 0; s < sentenceCount && totalSelected < targetCount; s++) {
      var sentence = sentences[s]
      var sentenceText = sentence.en || ''
      var foundInSentence = 0
      var lastEnd = -100

      for (var c = 0; c < candidates.length && totalSelected < targetCount && foundInSentence < blanksPerSentence; c++) {
        var word = candidates[c].word
        if (usedWords[word]) continue

        var regex = new RegExp('\\b' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
        var match = regex.exec(sentenceText)
        if (!match) continue

        // 间隔检查：至少3个词
        var gapText = sentenceText.substring(Math.max(0, lastEnd), match.index)
        var gapWords = gapText.split(/\s+/).filter(function (w) { return w }).length
        if (lastEnd >= 0 && gapWords < 3) continue

        usedWords[word] = true
        selected.push({
          answer: word,
          matchedText: match[0],
          position: match.index,
          end: match.index + match[0].length,
          sentenceIdx: s,
          reason: candidates[c].reason || '',
          pos: candidates[c].pos || '',
          frequency: candidates[c].frequency || ''
        })
        lastEnd = match.index + match[0].length
        foundInSentence++
        totalSelected++
      }
    }

    // 5. 构建逐句渲染数据
    var blankIdx = 0
    var blankWords = []
    var userAnswers = []
    var renderedSentences = sentences.map(function (sent, sIdx) {
      var sentenceBlanks = selected.filter(function (b) { return b.sentenceIdx === sIdx })
      var segments = []
      var lastEnd = 0
      var sentText = sent.en || ''

      sentenceBlanks.forEach(function (blank) {
        if (blank.position > lastEnd) {
          segments = segments.concat(_tokenize(sentText.substring(lastEnd, blank.position)))
        }
        var idx = blankIdx++
        blankWords.push({
          answer: blank.answer,
          reason: blank.reason,
          pos: blank.pos,
          frequency: blank.frequency,
          sentenceIdx: sIdx
        })
        userAnswers.push('')
        segments.push({
          type: 'blank',
          blankIndex: idx,
          answer: blank.answer,
          reason: blank.reason,
          width: Math.min(200, Math.max(80, blank.answer.length * 24)) + 'rpx'
        })
        lastEnd = blank.end
      })
      if (lastEnd < sentText.length) {
        segments = segments.concat(_tokenize(sentText.substring(lastEnd)))
      }

      return {
        segments: segments,
        zh: sent.zh || '',
        showTranslation: false
      }
    })

    this._blankWords = blankWords
    this.setData({
      renderedSentences: renderedSentences,
      blankCount: blankWords.length,
      userAnswers: userAnswers,
      results: [],
      submitted: false,
      score: 0,
      allFilled: false
    })
    console.log('[cloze] 出题完成 | 填空数:', blankWords.length, '| 句子数:', renderedSentences.length)
  },

  /** 输入 */
  onInput(e) {
    var idx = e.currentTarget.dataset.idx
    var answers = this.data.userAnswers.slice()
    answers[idx] = e.detail.value
    var allFilled = answers.every(function (a) { return a && a.trim() })
    this.setData({ userAnswers: answers, allFilled: allFilled })
  },

  /** ★ 提交批改 + 详细解释 */
  onSubmit() {
    if (!this.data.allFilled) {
      wx.showToast({ title: '请填写所有空格', icon: 'none' })
      return
    }
    var blankWords = this._blankWords
    var userAnswers = this.data.userAnswers
    var results = []
    var correctCount = 0

    for (var i = 0; i < blankWords.length; i++) {
      var userAns = (userAnswers[i] || '').toLowerCase().trim()
      var correctAns = blankWords[i].answer.toLowerCase().trim()
      var isCorrect = userAns === correctAns
      if (isCorrect) correctCount++
      results[i] = {
        correct: isCorrect,
        userAnswer: userAns,
        explanation: this._generateExplanation(blankWords[i], isCorrect)
      }
    }

    var total = blankWords.length
    var scoreText = ''
    if (correctCount === total) scoreText = '完美！你已经完全掌握了这些单词。'
    else if (correctCount >= total * 0.8) scoreText = '不错！再巩固一下就能全对了。'
    else if (correctCount >= total * 0.6) scoreText = '继续加油，重点关注红色标记的单词。'
    else scoreText = '别灰心，这是一个学习的好机会。看看解释，再试一次。'

    this.setData({ submitted: true, results: results, score: correctCount, scoreText: scoreText })
    this._saveArticle()
    // ★ 保存到学习流（第3步完成 → 第4步）
    if (this.data.sessionId) {
      learningSession.saveCloze(this.data.bankId, this.data.sessionId, {
        blanks: this._blankWords,
        userAnswers: this.data.userAnswers,
        score: correctCount,
        total: this.data.blankCount
      })
      console.log('[cloze] 学习流第3步完成，完形填空→造句挑战')
    }
    if (correctCount === total) wx.showToast({ title: '全部正确！', icon: 'success' })
  },

  /** ★ 生成详细解释 */
  _generateExplanation(blank, isCorrect) {
    var word = blank.answer
    var pos = (blank.pos || '').toLowerCase()
    var reason = blank.reason || ''
    var parts = []

    if (!isCorrect) parts.push('正确答案是 ' + word + '。')
    if (reason) parts.push(reason)

    if (pos.indexOf('verb') >= 0) {
      parts.push('这是动词，注意时态变化和主谓一致。')
    } else if (pos.indexOf('noun') >= 0) {
      parts.push('这是名词，注意单复数和冠词搭配。')
    } else if (pos.indexOf('adjective') >= 0) {
      parts.push('这是形容词，注意比较级和修饰位置。')
    } else if (pos.indexOf('adverb') >= 0) {
      parts.push('这是副词，注意修饰动词或形容词的位置。')
    } else if (pos.indexOf('preposition') >= 0) {
      parts.push('这是介词，注意固定搭配。')
    }

    if (parts.length === 0) parts.push('该单词在句中起到关键的语境作用，理解它有助于把握整句含义。')
    return parts.join(' ')
  },

  /** 翻译切换 */
  onToggleTranslation(e) {
    var idx = e.currentTarget.dataset.idx
    var key = 'renderedSentences[' + idx + '].showTranslation'
    var update = {}
    update[key] = !this.data.renderedSentences[idx].showTranslation
    this.setData(update)
  },

  /** 单词查词 */
  onWordTap(e) {
    var word = e.currentTarget.dataset.word
    var lower = word.toLowerCase().replace(/[^a-z'-]/g, '')
    var meaning = this._wordMeaningMap[lower] || ''
    if (!meaning) { try { meaning = getApp().getWordMeaning(lower) || '' } catch (e) {} }
    this.setData({ wordPopup: { show: true, word: word, meaning: meaning } })
  },
  onClosePopup() { this.setData({ 'wordPopup.show': false }) },

  /** ★ 笔记功能 */
  onWriteNote(e) {
    var idx = e.currentTarget.dataset.idx
    var key = 'user_notes_' + this.data.bankId
    var notes = {}
    try { notes = wx.getStorageSync(key) || {} } catch (e) {}
    var noteKey = this._blankWords[idx].answer + '_' + idx
    this.setData({
      notePopup: { show: true, blankIndex: idx, text: notes[noteKey] || '' }
    })
    this._currentNoteKey = noteKey
    this._noteStorageKey = key
  },
  onNoteInput(e) { this.setData({ 'notePopup.text': e.detail.value }) },
  onSaveNote() {
    var notes = {}
    try { notes = wx.getStorageSync(this._noteStorageKey) || {} } catch (e) {}
    var text = (this.data.notePopup.text || '').trim()
    if (text) notes[this._currentNoteKey] = text
    else delete notes[this._currentNoteKey]
    try { wx.setStorageSync(this._noteStorageKey, notes) } catch (e) {}
    this.setData({ 'notePopup.show': false })
    wx.showToast({ title: text ? '笔记已保存' : '笔记已删除', icon: 'none' })
  },
  onCloseNote() { this.setData({ 'notePopup.show': false }) },

  /** ★ 保存文章+结果到本地 */
  _saveArticle() {
    var key = 'context_articles_' + this.data.bankId

    // ★ 保存前执行自动清理（静默，不影响核心数据）
    try {
      var storageCleaner = require('../../utils/storageCleaner')
      var cleanResult = storageCleaner.autoClean()
      if (cleanResult.cleaned) {
        console.log('[cloze] 自动清理完成, 释放:', cleanResult.freedKB, 'KB')
      }
      // 如果清理后仍不足，提示用户手动清理
      if (cleanResult.stillFull) {
        wx.showModal({
          title: '存储空间不足',
          content: '自动清理后空间仍然不足，建议到「成长足迹」页面手动清理缓存。',
          confirmText: '去清理',
          cancelText: '稍后',
          success: function (res) {
            if (res.confirm) wx.switchTab({ url: '/pages/profile/profile' })
          }
        })
      }
    } catch (e) { console.warn('[cloze] 自动清理异常:', e) }

    var list = []
    try { list = wx.getStorageSync(key) || [] } catch (e) {}
    var app = getApp()
    var articleData = app.globalData.clozeArticleData || {}
    list.unshift({
      id: Date.now(),
      title: articleData.title || this.data.articleTitle,
      content: articleData.content || '',
      sentences: articleData.sentences || [],
      coreWords: articleData.coreWords || [],
      blanks: this._blankWords,
      userAnswers: this.data.userAnswers,
      score: this.data.score,
      total: this.data.blankCount,
      createdAt: Date.now()
    })
    // ★ 永久保存，不限制数量
    try { wx.setStorageSync(key, list) } catch (e) {}
    console.log('[cloze] 文章已保存 | key:', key, '| 总数:', list.length)
  },

  /** 重新填写 */
  onRetry() {
    var empty = []
    for (var i = 0; i < this.data.blankCount; i++) empty[i] = ''
    this.setData({ submitted: false, userAnswers: empty, results: [], score: 0, allFilled: false })
  },

  /** 继续练习 · 造句挑战 */
  onContinueSentence() {
    var app = getApp()
    app.globalData.sentenceWords = this._blankWords.map(function (b) {
      return { word: b.answer, reason: b.reason }
    })
    // ★ 学习流：第3步完成，进入第4步（造句挑战页面）
    if (this.data.sessionId) {
      learningSession.saveCloze(this.data.bankId, this.data.sessionId, {
        blanks: this._blankWords, userAnswers: this.data.userAnswers, score: this.data.score, total: this.data.blankCount
      })
      // 传递完形填空中填错的单词（供造句挑战优先选择）
      var wrongWords = []
      if (this.data.results) {
        this._blankWords.forEach(function (b, i) {
          if (this.data.results[i] && !this.data.results[i].correct) {
            wrongWords.push(b.answer)
          }
        }, this)
      }
      app.globalData.clozeWrongWords = wrongWords
      wx.navigateTo({
        url: '/pages/practice-sentence/practice-sentence?sessionId=' + this.data.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
      })
    } else {
      wx.navigateBack()
      setTimeout(function () { wx.showToast({ title: '造句挑战即将上线', icon: 'none' }) }, 500)
    }
  },

  onGoGenerate() { wx.navigateBack() },
  noop() {},

  /** ★ 加载笔记（只读） */
  _loadNotes(data) {
    var key = 'user_notes_' + (data.bankId || '')
    var allNotes = {}
    try { allNotes = wx.getStorageSync(key) || {} } catch (e) {}
    var articleTitle = data.title || ''
    var notes = allNotes[articleTitle] || {}
    this.setData({ clozeNotes: notes })
    console.log('[cloze] 加载笔记 | 数量:', Object.keys(notes).length)
  },

  /** 点击笔记标记查看（只读） */
  onViewNote(e) {
    var idx = e.currentTarget.dataset.idx
    var note = this.data.clozeNotes[idx]
    if (note) {
      this.setData({ noteViewPopup: { show: true, text: note.text || '' } })
    }
  },

  onCloseNoteView() { this.setData({ 'noteViewPopup.show': false }) }
})

/** 句子分词：标记词库单词 */
function _tokenize(text) {
  var tokens = []
  var parts = text.split(/(\s+|[.,;:!?"'()\[\]])/)
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i]
    if (!part) continue
    if (/^[\s.,;:!?"'()\[\]]+$/.test(part)) {
      tokens.push({ type: 'text', content: part })
    } else {
      tokens.push({ type: 'word', content: part })
    }
  }
  return tokens
}
