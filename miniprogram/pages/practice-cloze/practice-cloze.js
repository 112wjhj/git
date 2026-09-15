/**
 * 完形填空 — 多套题生成 + 智能选词 + 句子级渲染 + 详细解析 + 笔记 + 保存
 * ─────────────────────────────
 * ★ 多套题：根据目标单词总数自动分套（每套15空），覆盖所有单词
 * ★ 选词：≥4字母，排除常见词，优先动词/名词/形容词
 * ★ 分布：按段落均匀分配，每段1-3空，间距≥3词
 * ★ 渲染：逐句展示，每句带"译"按钮 + 单词可点击查词
 * ★ 解析：语法/时态/语境详细说明
 * ★ 笔记：每个空可写笔记，存本地
 * ★ 保存：文章+填空结果永久存本地，无数量限制
 * ★ 学习流：所有套完成后保存到学习流（第3步→第4步）
 */
var learningSession = require('../../utils/learningSession')
var contextPool = require('../../utils/contextPool')  // ★ 语境未掌握词池
var coachProfile = require('../../services/coachProfile')  // ★ 判分回灌学习档案

var COMMON_WORDS = ['the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'can', 'could', 'should', 'may', 'might', 'must', 'shall', 'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'as', 'into', 'about', 'but', 'or', 'and', 'if', 'so', 'no', 'not', 'too', 'very', 'just', 'also', 'only', 'than', 'then', 'when', 'how', 'what', 'who', 'where', 'why', 'which', 'this', 'that', 'these', 'those', 'it', 'its', 'he', 'she', 'they', 'we', 'you', 'i', 'my', 'your', 'his', 'her', 'our', 'their', 'me', 'him', 'them', 'us', 'some', 'any', 'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'such', 'own', 'same', 'out', 'up', 'down', 'over', 'under', 'again', 'once', 'here', 'there', 'now', 'one', 'two', 'go', 'get', 'got', 'make', 'made', 'take', 'took', 'come', 'came', 'see', 'saw', 'know', 'knew', 'think', 'thought', 'say', 'said', 'tell', 'told', 'give', 'gave', 'let', 'put', 'run', 'set', 'try', 'ask', 'seem', 'feel', 'leave', 'call', 'good', 'new', 'first', 'last', 'long', 'great', 'little', 'own', 'old', 'right', 'big', 'high', 'different', 'small', 'large', 'next', 'early', 'young', 'important', 'few', 'public', 'bad', 'same', 'able']

var BLANKS_PER_SET = 15

Page({
  data: {
    hasData: false,
    articleTitle: '',
    bankId: '',
    bankName: '',
    renderedSentences: [],
    blankCount: 0,
    userAnswers: [],
    results: [],
    submitted: false,
    score: 0,
    allFilled: false,
    scoreText: '',
    wordPopup: { show: false, word: '', meaning: '' },
    clozeNotes: {},
    noteViewPopup: { show: false, text: '' },
    sessionId: '',
    // ★ 多套题
    currentSet: 1,
    totalSets: 1,
    setCompleted: [],       // [true, false, false, ...]
    allSetsDone: false      // 所有套是否全部完成
  },

  _content: '',
  _wordMeaningMap: {},
  _allSets: [],             // 所有套的数据 [{blankWords, renderedSentences, userAnswers, results, submitted, score}]
  _articleData: null,

  onLoad(options) {
    var app = getApp()
    var data = app.globalData.clozeArticleData
    this.setData({ sessionId: (options && options.sessionId) || '' })
    if (!data || !data.content || !data.sentences) {
      this.setData({ hasData: false })
      return
    }
    this._content = data.content
    this._articleData = data
    this._loadNotes(data)
    this._wordMeaningMap = this._buildMeaningMap(data)
    this.setData({
      hasData: true,
      articleTitle: data.title || 'AI 语境短文',
      // ★ bankId 三重兜底：article 内嵌（学习流保存）→ URL 参数 → 全局当前词库
      //   （学习流恢复时 article 曾不含 bankId，导致笔记/保存写错键、第3步无法推进）
      bankId: data.bankId || (options && options.bankId) || (app.globalData.currentBankId || ''),
      bankName: data.bankName || (app.globalData.currentBankName || '')
    })
    this._generateAllSets(data)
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

  // ===== ★ 多套题生成 =====

  /** 生成所有套 */
  _generateAllSets(data) {
    var sentences = data.sentences || []
    var coreWords = data.coreWords || []
    var usedInArticle = data.usedWordsInArticle || data.usedWords || []
    // ★ 用户指定完形词：阅读页点词加入（"我想重点练这个词"）→ 强制优先挖空
    var requestedWords = []
    var reqSeen = {}
    ;(data.requestedClozeWords || []).forEach(function (w) {
      var lw = String(w || '').toLowerCase().trim().replace(/[^a-z'-]/g, '')
      if (!lw || lw.length < 2 || reqSeen[lw]) return
      reqSeen[lw] = true
      requestedWords.push({ word: lw, pos: '', reason: '你指定想重点练习的单词', frequency: '', fromCore: true, requested: true })
    })

    // 1. 构建候选词池（指定词最先入池，确保优先级最高）
    var seen = {}
    var pool = []
    requestedWords.forEach(function (rw) {
      seen[rw.word] = true
      pool.push(rw)
    })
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

    // 2. 过滤：≥4字母，排除常见词（★ 用户指定词不受此限，尊重其选择）
    var candidates = pool.filter(function (w) {
      if (w.requested) return true
      if (w.word.length < 4) return false
      if (COMMON_WORDS.indexOf(w.word) >= 0) return false
      return true
    })

    // 3. 排序优先级（指定词恒最前）
    candidates.sort(function (a, b) {
      var scoreA = a.requested ? 1000 : 0
      var scoreB = b.requested ? 1000 : 0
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

    // 4. 在句子中定位所有候选词的出现位置
    var wordPositions = {}  // word → [{sentenceIdx, matchIndex, matchText, end}]
    for (var ci = 0; ci < candidates.length; ci++) {
      var word = candidates[ci].word
      var positions = []
      for (var s = 0; s < sentences.length; s++) {
        var sentText = sentences[s].en || ''
        var regex = new RegExp('\\b' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
        var match = regex.exec(sentText)
        if (match) {
          positions.push({
            sentenceIdx: s,
            matchIndex: match.index,
            matchText: match[0],
            end: match.index + match[0].length
          })
        }
      }
      if (positions.length > 0) {
        wordPositions[word] = positions
      }
    }

    // 5. 只保留在文章中出现过的候选词
    var availableWords = candidates.filter(function (c) { return wordPositions[c.word] })

    // 6. 分套
    var totalSets = Math.max(1, Math.ceil(availableWords.length / BLANKS_PER_SET))
    var allSets = []
    var usedWordSet = {}  // 全局已挖词（避免不同套挖同一词）

    for (var setIdx = 0; setIdx < totalSets; setIdx++) {
      var start = setIdx * BLANKS_PER_SET
      var end = Math.min(start + BLANKS_PER_SET, availableWords.length)
      var setWords = availableWords.slice(start, end)

      // 为每套选词并定位（排除已挖词）
      var setBlanks = this._selectBlanksForSet(sentences, setWords, usedWordSet)
      allSets.push(this._buildRenderData(sentences, setBlanks))
    }

    this._allSets = allSets
    var setCompleted = []
    for (var i = 0; i < allSets.length; i++) setCompleted.push(false)

    this.setData({
      totalSets: allSets.length,
      currentSet: 1,
      setCompleted: setCompleted,
      allSetsDone: false
    })
    console.log('[cloze] 多套生成完成 | 总词数:', availableWords.length, '| 套数:', allSets.length)
    this._loadSet(0)
  },

  /** 为一套选词并定位（排除已挖词，★ 轮询分配保证均匀分布） */
  _selectBlanksForSet(sentences, setWords, usedWordSet) {
    var sentenceCount = sentences.length
    var targetCount = setWords.length
    var maxPerSentence = Math.ceil(targetCount / sentenceCount)
    if (maxPerSentence < 1) maxPerSentence = 1
    if (maxPerSentence > 3) maxPerSentence = 3
    var selected = []
    var totalSelected = 0
    var sentenceBlankCount = []  // 每个句子已选的空数
    for (var i = 0; i < sentenceCount; i++) sentenceBlankCount[i] = 0

    // ★ 轮询分配：第 1 轮每个句子选 1 个，第 2 轮再选 1 个，依此类推
    for (var round = 0; round < maxPerSentence && totalSelected < targetCount; round++) {
      for (var s = 0; s < sentenceCount && totalSelected < targetCount; s++) {
        if (sentenceBlankCount[s] >= maxPerSentence) continue
        var sentenceText = sentences[s].en || ''
        if (!sentenceText) continue

        // 计算本句已选空的位置（用于间隔检查）
        var existingBlanks = selected.filter(function (b) { return b.sentenceIdx === s })
        var lastEnd = -100
        if (existingBlanks.length > 0) {
          existingBlanks.sort(function (a, b) { return a.position - b.position })
          lastEnd = existingBlanks[existingBlanks.length - 1].end
        }

        // 在本句中找一个还没用过的词
        for (var c = 0; c < setWords.length && totalSelected < targetCount; c++) {
          var word = setWords[c].word
          if (usedWordSet[word]) continue
          if (selected.some(function (b) { return b.answer === word })) continue

          var regex = new RegExp('\\b' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
          var match = regex.exec(sentenceText)
          if (!match) continue

          // 间隔检查：两个空之间至少 3 个词
          var gapText = sentenceText.substring(Math.max(0, lastEnd), match.index)
          var gapWords = gapText.split(/\s+/).filter(function (w) { return w }).length
          if (lastEnd >= 0 && gapWords < 3) continue

          usedWordSet[word] = true
          selected.push({
            answer: word,
            matchedText: match[0],
            position: match.index,
            end: match.index + match[0].length,
            sentenceIdx: s,
            reason: setWords[c].reason || '',
            pos: setWords[c].pos || '',
            frequency: setWords[c].frequency || ''
          })
          sentenceBlankCount[s]++
          totalSelected++
          break  // 本句本轮选了 1 个，跳到下一句
        }
      }
    }

    // 兜底：如果轮询后还有剩余词没选上，在任意句子中选（不限制分布）
    for (var c2 = 0; c2 < setWords.length && totalSelected < targetCount; c2++) {
      var word2 = setWords[c2].word
      if (usedWordSet[word2]) continue
      if (selected.some(function (b) { return b.answer === word2 })) continue

      for (var s2 = 0; s2 < sentenceCount; s2++) {
        var sentText2 = sentences[s2].en || ''
        var regex2 = new RegExp('\\b' + word2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
        var match2 = regex2.exec(sentText2)
        if (match2) {
          usedWordSet[word2] = true
          selected.push({
            answer: word2,
            matchedText: match2[0],
            position: match2.index,
            end: match2.index + match2[0].length,
            sentenceIdx: s2,
            reason: setWords[c2].reason || '',
            pos: setWords[c2].pos || '',
            frequency: setWords[c2].frequency || ''
          })
          sentenceBlankCount[s2]++
          totalSelected++
          break
        }
      }
    }

    // 日志：输出每句的空数分布
    var distribution = sentenceBlankCount.join(',')
    console.log('[cloze] 填空分布 | 每句空数:', distribution, '| 总空数:', totalSelected)
    return selected
  },

  /** 构建渲染数据（一套） */
  _buildRenderData(sentences, selected) {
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

    return {
      blankWords: blankWords,
      renderedSentences: renderedSentences,
      userAnswers: userAnswers,
      results: [],
      submitted: false,
      score: 0,
      blankCount: blankWords.length
    }
  },

  /** 加载第 N 套到 setData */
  _loadSet(setIndex) {
    var setData = this._allSets[setIndex]
    if (!setData) return
    this.setData({
      renderedSentences: setData.renderedSentences,
      blankCount: setData.blankCount,
      userAnswers: setData.userAnswers.slice(),
      results: setData.results,
      submitted: setData.submitted,
      score: setData.score,
      allFilled: false,
      scoreText: '',
      currentSet: setIndex + 1
    })
    console.log('[cloze] 加载第', setIndex + 1, '套 | 空数:', setData.blankCount)
  },

  /** 输入 */
  onInput(e) {
    var idx = e.currentTarget.dataset.idx
    var answers = this.data.userAnswers.slice()
    answers[idx] = e.detail.value
    var allFilled = answers.every(function (a) { return a && a.trim() })
    this.setData({ userAnswers: answers, allFilled: allFilled })
  },

  /** ★ 提交批改 + 标记当前套完成 */
  onSubmit() {
    if (!this.data.allFilled) {
      wx.showToast({ title: '请填写所有空格', icon: 'none' })
      return
    }
    var setIdx = this.data.currentSet - 1
    var setData = this._allSets[setIdx]
    var blankWords = setData.blankWords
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

    // ★ 语境未掌握词池：回写（填错自动入池 / 填对达曝光阈值毕业 / 填错重置计数）
    //   跨词库生成的短文，每个词可能来自不同词库 → 按词所属词库分别回写词池
    var poolResults = []
    for (var pi = 0; pi < blankWords.length; pi++) {
      poolResults.push({ word: blankWords[pi].answer, correct: results[pi].correct })
    }
    var bankMap = (this._articleData && this._articleData.usedWordBanks) || null
    if (bankMap) {
      var grouped = {}
      poolResults.forEach(function (r) {
        var bk = bankMap[(r.word || '').toLowerCase()] || this.data.bankId || ''
        if (!grouped[bk]) grouped[bk] = []
        grouped[bk].push(r)
      }.bind(this))
      Object.keys(grouped).forEach(function (bk) {
        if (grouped[bk].length) contextPool.applyClozeResults(bk, grouped[bk])
      })
    } else {
      contextPool.applyClozeResults(this.data.bankId, poolResults)
    }

    // ★ 判分回灌学习档案：本次练习成绩写入（供 AI 伙伴客观校准，防重复提交）
    if (!setData.submitted) {
      var wrongWords = []
      for (var wi = 0; wi < blankWords.length; wi++) {
        if (!results[wi].correct) wrongWords.push(blankWords[wi].answer)
      }
      var ad = this._articleData || {}
      var gKey = ad.grammar || ''
      var gName = ad.grammarLabel || gKey   // 优先中文名，可读性更好
      var rate = total ? correctCount / total : 0
      coachProfile.addRecentResult({
        grammar: gName,
        score: correctCount,
        total: total,
        rate: rate,
        wrongWords: wrongWords,
        usedWords: blankWords.map(function (b) { return b.answer }),
        time: Date.now()
      })
      // ★ 低分语法点同步沉淀为"薄弱点"事实（正确率 <70%），供长期档案分节引用
      if (gName && rate < 0.7) {
        coachProfile.addFacts([{
          kind: 'weakness',
          theme: gName,
          text: gName + ' 练习正确率 ' + Math.round(rate * 100) + '%，仍需加强'
        }])
      }
      // ★ 高分语法点同步沉淀为"已掌握项"事实（正确率 ≥85%），补齐掌握分节数据源
      if (gName && rate >= 0.85) {
        coachProfile.addFacts([{
          kind: 'mastered',
          theme: gName,
          text: gName + ' 练习正确率 ' + Math.round(rate * 100) + '%，已基本掌握'
        }])
      }
    }

    var total = blankWords.length
    var scoreText = ''
    if (correctCount === total) scoreText = '完美！你已经完全掌握了这些单词。'
    else if (correctCount >= total * 0.8) scoreText = '不错！再巩固一下就能全对了。'
    else if (correctCount >= total * 0.6) scoreText = '继续加油，重点关注红色标记的单词。'
    else scoreText = '别灰心，这是一个学习的好机会。看看解释，再试一次。'

    // 保存当前套数据
    setData.results = results
    setData.submitted = true
    setData.score = correctCount
    setData.userAnswers = userAnswers.slice()

    // 标记当前套完成
    var setCompleted = this.data.setCompleted.slice()
    setCompleted[setIdx] = true
    var allSetsDone = setCompleted.every(function (c) { return c })

    this.setData({
      submitted: true, results: results, score: correctCount, scoreText: scoreText,
      setCompleted: setCompleted, allSetsDone: allSetsDone
    })
    this._saveArticle()
    if (correctCount === total) wx.showToast({ title: '全部正确！', icon: 'success' })

    // ★ 所有套完成时保存到学习流
    if (allSetsDone && this.data.sessionId) {
      this._saveToLearningSession()
    }
  },

  /** ★ 切换到下一套 */
  onNextSet() {
    var next = this.data.currentSet
    if (next >= this.data.totalSets) return
    this._loadSet(next)
  },

  /** 选择特定套 */
  onSelectSet(e) {
    var setNum = parseInt(e.currentTarget.dataset.set)
    this._loadSet(setNum - 1)
  },

  /** 生成详细解释 */
  _generateExplanation(blank, isCorrect) {
    var word = blank.answer
    var pos = (blank.pos || '').toLowerCase()
    var reason = blank.reason || ''
    var parts = []
    if (!isCorrect) parts.push('正确答案是 ' + word + '。')
    if (reason) parts.push(reason)
    if (pos.indexOf('verb') >= 0) parts.push('这是动词，注意时态变化和主谓一致。')
    else if (pos.indexOf('noun') >= 0) parts.push('这是名词，注意单复数和冠词搭配。')
    else if (pos.indexOf('adjective') >= 0) parts.push('这是形容词，注意比较级和修饰位置。')
    else if (pos.indexOf('adverb') >= 0) parts.push('这是副词，注意修饰动词或形容词的位置。')
    else if (pos.indexOf('preposition') >= 0) parts.push('这是介词，注意固定搭配。')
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

  /** ★ 标为语境未掌握：把当前查词加入词池（生成时优先复用） */
  onMarkContextUnmastered() {
    var word = this.data.wordPopup.word
    if (!word) return
    // ★ 跨词库文章：词可能来自其它词库 → 标进它所属词库的词池（没有映射则默认当前词库）
    var bk = this.data.bankId
    try {
      var wb = (this._articleData && this._articleData.usedWordBanks) || null
      if (wb && wb[word.toLowerCase()]) bk = wb[word.toLowerCase()]
    } catch (e) {}
    contextPool.addWord(bk, word)
    this.setData({ 'wordPopup.show': false })
    wx.showToast({ title: '已加入语境未掌握词池', icon: 'none' })
  },

  /** 笔记功能 */
  onWriteNote(e) {
    var idx = e.currentTarget.dataset.idx
    var key = 'user_notes_' + this.data.bankId
    var notes = {}
    try { notes = wx.getStorageSync(key) || {} } catch (e) {}
    var noteKey = this._allSets[this.data.currentSet - 1].blankWords[idx].answer + '_' + idx + '_set' + this.data.currentSet
    this.setData({ notePopup: { show: true, blankIndex: idx, text: notes[noteKey] || '' } })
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

  /** 保存文章+结果到本地 */
  _saveArticle() {
    var key = 'context_articles_' + this.data.bankId
    try {
      var storageCleaner = require('../../utils/storageCleaner')
      var cleanResult = storageCleaner.autoClean()
      if (cleanResult.stillFull) {
        wx.showModal({
          title: '存储空间不足',
          content: '自动清理后空间仍然不足，建议到「成长足迹」页面手动清理缓存。',
          confirmText: '去清理', cancelText: '稍后',
          success: function (res) { if (res.confirm) wx.switchTab({ url: '/pages/profile/profile' }) }
        })
      }
    } catch (e) {}

    var list = []
    try { list = wx.getStorageSync(key) || [] } catch (e) {}
    var app = getApp()
    var articleData = this._articleData || {}
    // 保存所有套的完成情况
    var setsSummary = this._allSets.map(function (s, i) {
      return { setNumber: i + 1, score: s.score, total: s.blankCount, completed: s.submitted }
    })
    list.unshift({
      id: Date.now(),
      title: articleData.title || this.data.articleTitle,
      content: articleData.content || '',
      sentences: articleData.sentences || [],
      coreWords: articleData.coreWords || [],
      totalSets: this.data.totalSets,
      sets: setsSummary,
      currentSet: this.data.currentSet,
      createdAt: Date.now()
    })
    try { wx.setStorageSync(key, list) } catch (e) {}
    console.log('[cloze] 文章已保存 | key:', key, '| 套数:', this.data.totalSets)
  },

  /** 保存到学习流 */
  _saveToLearningSession() {
    var setsData = this._allSets.map(function (s, i) {
      return {
        setNumber: i + 1,
        blanks: s.blankWords,
        userAnswers: s.userAnswers,
        score: s.score,
        total: s.blankCount,
        completed: s.submitted
      }
    })
    learningSession.saveCloze(this.data.bankId, this.data.sessionId, setsData)
    console.log('[cloze] 学习流第3步完成（所有', this.data.totalSets, '套）→ 造句挑战')
  },

  /** 重新填写（当前套） */
  onRetry() {
    var setIdx = this.data.currentSet - 1
    var setData = this._allSets[setIdx]
    var empty = []
    for (var i = 0; i < setData.blankCount; i++) empty[i] = ''
    setData.userAnswers = empty
    setData.results = []
    setData.submitted = false
    setData.score = 0
    // 取消当前套的完成标记
    var setCompleted = this.data.setCompleted.slice()
    setCompleted[setIdx] = false
    this.setData({
      submitted: false, userAnswers: empty, results: [], score: 0, allFilled: false,
      scoreText: '', setCompleted: setCompleted, allSetsDone: false
    })
  },

  /** 继续练习 · 造句挑战（所有套完成后） */
  onContinueSentence() {
    var app = getApp()
    // 收集所有套的单词（优先填错的）
    var allBlanks = []
    var wrongWords = []
    this._allSets.forEach(function (s) {
      s.blankWords.forEach(function (b, i) {
        allBlanks.push(b)
        if (s.results[i] && !s.results[i].correct) {
          wrongWords.push(b.answer)
        }
      })
    })
    app.globalData.sentenceWords = allBlanks.map(function (b) {
      return { word: b.answer, reason: b.reason }
    })
    app.globalData.clozeWrongWords = wrongWords
    if (this.data.sessionId) {
      this._saveToLearningSession()
      wx.navigateTo({
        url: '/pages/practice-sentence/practice-sentence?sessionId=' + this.data.sessionId + '&bankId=' + this.data.bankId + '&bankName=' + encodeURIComponent(this.data.bankName)
      })
    } else {
      wx.navigateBack()
    }
  },

  onGoGenerate() { wx.navigateBack() },
  noop() {},

  /** 加载笔记（只读） */
  _loadNotes(data) {
    var key = 'user_notes_' + (data.bankId || '')
    var allNotes = {}
    try { allNotes = wx.getStorageSync(key) || {} } catch (e) {}
    var articleTitle = data.title || ''
    var notes = allNotes[articleTitle] || {}
    this.setData({ clozeNotes: notes })
  },

  onViewNote(e) {
    var idx = e.currentTarget.dataset.idx
    var note = this.data.clozeNotes[idx]
    if (note) this.setData({ noteViewPopup: { show: true, text: note.text || '' } })
  },
  onCloseNoteView() { this.setData({ 'noteViewPopup.show': false }) }
})

/** 句子分词 */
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
