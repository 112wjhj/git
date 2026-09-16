const wordBanks = require('./wordBanks')
const dataManager = require('./dataManager')
const ttsService = require('./ttsService')
const SLOGANS = ['加油！每一遍都在加深记忆 💪','坚持下去，七遍之后就是你的词库 🎯','别急，慢慢来，扎实最重要 🌱','今天多记一个词，明天少一分烦恼 ✨','你已经很棒了，继续前进！🚀','语感就是这样一遍遍磨出来的 🔥','千里之行，始于一词 📖','每认识一个词都是一次胜利 🏆']
const randomSlogan = () => SLOGANS[Math.floor(Math.random() * SLOGANS.length)]
const exampleLookup = require('../utils/exampleLookup')
const motivation = require('../utils/motivation')
const shareImageManager = require('../utils/shareImageManager')

// ★ 词表虚拟列表：每行固定高度（px，与 wxss .wordlist-item 一致）+ 可视窗口行数
const WORDLIST_ITEM_H = 52
const WORDLIST_WINDOW = 12

/**
 * 选词页（exam）公共引擎 — 四分包共享（v2 收敛）
 * ─────────────────────────────
 * ★ 背景：subpkg_bank1~4 的 exam.js 曾是四份复制（约 30KB×4），且已发生代码漂移
 *   （bank2/4 的 _history 存 {word: w} 整词对象 vs bank1/3 存 {word: w.word}），
 *   修 bug 必须同步四份、极易漏。现抽为公共模块，四个分包只留薄壳。
 * ★ 体积：本模块放主包 services/（+30KB，主包 1960→1990KB，仍 <2MB）；
 *   四个分包 exam.js 从 30KB 瘦到 ~1KB（各分包反而减小）。微信规则：分包可 require 主包。
 * ★ 用法（分包薄壳）：
 *   const { createExamPage } = require('../../../services/examEngine')
 *   Page(createExamPage('/subpkg_bank2/pages/exam/exam'))
 */
function createExamPage(sharePath) {
  return {
  data: {
    bankId: '', bankName: '',
    words: [], currentWord: null,
    wordIndex: 0, totalWords: 0,
    rememberedCount: 0, forgottenCount: 0,
    progressPercent: 0, showResult: false,
    slogan: '',
    // 词表（★ 虚拟列表：只渲染可视窗口，超大词库不卡）
    showWordList: false,
    wordListRender: [],
    wordListTopPad: 0,
    wordListBottomPad: 0,
    // 遮释义模式（与复习页交互一致）
    hideMeaningMode: false,
    revealed: false,
    // 例句（公共例句库按需查询）
    exampleEn: '',
    exampleZh: '',
    // 自动保存定时器
    _autoSaveTimer: null,
    // ★ 份数选择器
    showPartPicker: false,
    selectedParts: 10,
    customParts: '',
    partOptions: [5, 10, 15, 20, 25, 30],
    unknownCount: 0,
    wordsPerPart: 0
  },

  _unknownWords: null,
  _history: null,
  SAVE_KEY: '',

  onLoad(options) {
    const bankId = options.bankId || ''
    // ★ 追加模式（重新筛选）：从词库广场"学习中"卡片进入，append=1
    this._appendMode = (options.append === '1')
    this.setData({ bankId, bankName: decodeURIComponent(options.bankName || ''), isAppend: this._appendMode, markText: motivation.getStudyTip(), markType: '' })
    this.SAVE_KEY = `qb_exam_save_${bankId}`
    this._unknownWords = []
    this._history = []
    this.loadWords(bankId)
    // 启动自动保存定时器（每5秒存一次，防止onHide不可靠）
    this._autoSaveTimer = setInterval(() => {
      this.saveProgress()
    }, 5000)
  },

  onHide() { this.saveProgress() },
  onUnload() {
    this.saveProgress()
    // 清除定时器
    if (this._autoSaveTimer) {
      clearInterval(this._autoSaveTimer)
      this._autoSaveTimer = null
    }
  },

  /** 从全局音节表补充 syllables（音节表走云端静态数据，app.globalData 共享） */
  _enrichWords(partWords) {
    var sylMap = (getApp().globalData && getApp().globalData.syllablesMap) || {}
    for (const pw of partWords) {
      if (!pw.syllables && sylMap[pw.word]) pw.syllables = sylMap[pw.word]
    }
  },

  /** 从全局 etymologyMap 补充词根词缀字段 */
  _enrichEtymology(words) {
    const app = getApp()
    const map = app && app.globalData && app.globalData.etymologyMap
    console.log('[_enrichEtymology] etymologyMap条数:', map ? Object.keys(map).length : 0, '处理词数:', words.length)
    if (!map) return
    let _enriched = 0
    for (const w of words) {
      const key = (w.word || '').toLowerCase().trim()
      if (map[key] && !w.etymology) {
        w.etymology = map[key]; _enriched++
      }
    }
  },

  /** ★ 精简词对象：丢弃 example/exampleZh/etymText/syllables 等大字段，只保留学习必需字段
   *   （微信单 key 上限 1MB，完整词对象在 3000+ 词时会把 SAVE_KEY 撑爆） */
  _slimWord(w) {
    return w ? {
      id: w.id, word: w.word, phonetic: w.phonetic,
      meaning: w.meaning, frq: w.frq || 0
    } : w
  },

  /** 保存进度到 storage（★ 精简字段 + 单 key 1MB 上限保护） */
  saveProgress() {
    if (this.data.showResult) return
    if (this.data.wordIndex === 0) return
    try {
      var slimUnknown = (this._unknownWords || []).map(w => this._slimWord(w))
      var slimHistory = (this._history || []).map(h => {
        if (!h) return h
        var o = { action: h.action }
        if (h.word) o.word = (typeof h.word === 'string') ? h.word : (h.word.word || '')
        if (h.id) o.id = h.id
        return o
      })
      var payload = {
        wordIndex: this.data.wordIndex,
        rememberedCount: this.data.rememberedCount,
        forgottenCount: this.data.forgottenCount,
        unknownWords: slimUnknown,
        history: slimHistory,
        bankId: this.data.bankId
      }
      var str = JSON.stringify(payload)
      // ★ 单 key 1MB 上限保护：接近上限时降级只保留进度与生词 id（历史记录可重建，丢了不影响学习）
      if (str.length > 900 * 1024) {
        payload.history = []
        payload.unknownWords = slimUnknown.map(w => ({ id: w.id }))
        str = JSON.stringify(payload)
      }
      wx.setStorageSync(this.SAVE_KEY, payload)
    } catch (e) {
      console.error('[exam] 保存进度失败:', e.message || e)
      wx.showToast({ title: '数据保存失败，请检查存储空间', icon: 'none', duration: 2000 })
    }
  },

  /** 恢复进度 */
  restoreProgress() {
    try {
      const saved = wx.getStorageSync(this.SAVE_KEY)
      if (saved && saved.bankId === this.data.bankId && saved.wordIndex > 0 && saved.wordIndex < this.data.totalWords) {
        this._unknownWords = saved.unknownWords || []
        this._history = saved.history || []
        const idx = saved.wordIndex
        this.setData({
          wordIndex: idx,
          currentWord: this._words[idx],
          rememberedCount: saved.rememberedCount,
          forgottenCount: saved.forgottenCount,
          progressPercent: Math.round((idx / this.data.totalWords) * 100)
        })
        wx.showToast({ title: '已恢复上次进度', icon: 'none', duration: 1500 })
        this._playWord()
        this._updateCurrentExample()
        return true
      }
    } catch (e) {}
    return false
  },

  async loadWords(bankId) {
    wx.showLoading({ title: '加载词库...' })
    const bank = await wordBanks.getBank(bankId)
    wx.hideLoading()

    if (!bank) {
      wx.showToast({ title: '词库不存在', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    const words = bank.words
    if (!words || words.length === 0) {
      wx.showToast({ title: '词库为空', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 1500)
      return
    }

    // 诊断 + 音节补充
    this._enrichWords(words)
    this._enrichEtymology(words)
    const sylCnt = words.filter(w => w.syllables).length
    console.log('[exam] 音节覆盖率:', sylCnt + '/' + words.length)
    if (words[1]) console.log('[exam] 示例:', words[1].word, '→', words[1].syllables || '(无)')

    // ★ 全量词表只放在 JS 层 this._words，不传 setData（避免传输 1MB+ 数据）
    this._words = words

    // ★ 追加模式：候选集 = 整本词库 − 当前计划内单词（即用户漏筛的后半段等）
    if (this._appendMode) {
      var appendPlanWords = dataManager.getUnknownWords(bankId) || []
      var appendPlanIds = {}
      for (var api = 0; api < appendPlanWords.length; api++) appendPlanIds[appendPlanWords[api].id] = true
      this._words = words.filter(function (w) { return !appendPlanIds[w.id] })
      this.data.totalWords = this._words.length
      if (this._words.length === 0) {
        wx.showModal({ title: '没有可补充的单词', content: '该词库所有单词都已在学习计划中。', showCancel: false, success: function () { wx.navigateBack() } })
        return
      }
      this.setData({
        bankName: bank.name,
        totalWords: this.data.totalWords,
        currentWord: this._words[0],
        wordIndex: 0,
        showResult: false
      })
      this._playWord()
      this._updateCurrentExample()
      return
    }

    this.data.totalWords = words.length

    if (!this.restoreProgress()) {
      // 新开始：检查其他词库已掌握的单词，询问是否跳过
      const shouldContinue = await this._checkMasteredFromOtherBanks(bankId, this._words, bank.name)
      if (shouldContinue === false) return  // 全部跳过，已导航返回

      this.setData({
        bankName: bank.name,
        totalWords: this.data.totalWords,
        currentWord: this._words[0],
        wordIndex: 0
      })
      this._playWord()
      this._updateCurrentExample()
    } else {
      this.setData({
        bankName: bank.name,
        totalWords: this.data.totalWords
      })
      this._playWord()
      this._updateCurrentExample()
    }
  },

  /** 检查其他词库已掌握的单词，弹出跳过询问 */
  async _checkMasteredFromOtherBanks(bankId, words, bankName) {
    try {
      // 1. 获取所有其他词库的学习计划
      const allPlans = dataManager.getAllStudyPlans()
      const otherPlans = allPlans.filter(p => p.bankId !== bankId)
      if (otherPlans.length === 0) return

      // 2. 收集其他词库中已掌握的单词文本（stage >= 7）
      const masteredSet = new Set()        // 单词文本
      const masteredFrom = new Map()       // 单词 → 来源词库名

      for (const { bankId: otherId, plan } of otherPlans) {
        const progress = dataManager.getProgress(otherId)
        const unknownWords = dataManager.getUnknownWords(otherId)
        if (!unknownWords || unknownWords.length === 0) continue

        // 建立 wordId → word 的映射
        const idToWord = {}
        for (const w of unknownWords) {
          idToWord[w.id] = w.word
        }

        for (const [wordId, wp] of Object.entries(progress)) {
          if (wp && wp.stage >= 7 && idToWord[wordId]) {
            const wordText = idToWord[wordId].toLowerCase()
            if (!masteredSet.has(wordText)) {
              masteredSet.add(wordText)
              masteredFrom.set(wordText, plan.bankName || otherId)
            }
          }
        }
      }

      // 3. 找交集
      const overlapWords = []
      for (const w of words) {
        if (masteredSet.has(w.word.toLowerCase())) {
          overlapWords.push(w)
        }
      }

      if (overlapWords.length === 0) return true  // 无交集，正常继续

      // 4. 统计来源词库
      const sourceBanks = new Set()
      for (const w of overlapWords) {
        sourceBanks.add(masteredFrom.get(w.word.toLowerCase()) || '其他词库')
      }
      const sourceNames = [...sourceBanks].join('、')

      // 5. 弹窗询问
      const confirmed = await new Promise(resolve => {
        wx.showModal({
          title: '跳过已掌握词汇？',
          content: `你在「${sourceNames}」中已掌握 ${overlapWords.length} 个单词（占本词库 ${words.length} 词的 ${Math.round(overlapWords.length / words.length * 100)}%）。\n\n选择「跳过」将自动标记为认识，只筛选剩余新词。`,
          confirmText: '跳过',
          cancelText: '全部保留',
          success: res => resolve(!!res.confirm)
        })
      })

      if (!confirmed) return

      // 6. 跳过：从词表中移除，预标记为认识
      const skipSet = new Set(overlapWords.map(w => w.word.toLowerCase()))
      const remaining = words.filter(w => !skipSet.has(w.word.toLowerCase()))

      this._unknownWords = this._unknownWords || []
      this._history = this._history || []

      // 将跳过的单词标记到 _history（★ 只存 word 文本，不存完整词对象）
      for (const w of overlapWords) {
        this._history.push({ word: w.word, action: 'remember' })
      }

      // 更新词表
      this._words = remaining
      this.data.totalWords = remaining.length

      // 如果全部被跳过了
      if (remaining.length === 0) {
        wx.showModal({
          title: '全部已掌握',
          content: `「${bankName}」中所有单词你都已在其他词库中掌握了！建议换一个词库。`,
          showCancel: false,
          success: () => wx.navigateBack()
        })
        return false  // 告诉 loadWords 中止
      }

      this.setData({
        rememberedCount: overlapWords.length,
        forgottenCount: 0,
        totalWords: remaining.length,
        currentWord: remaining[0],
        wordIndex: 0
      })

      console.log(`[exam] 跨词库去重: 跳过 ${overlapWords.length} 个已掌握词, 剩余 ${remaining.length}`)
      return true  // 正常跳过
    } catch (e) {
      console.warn('[exam] 跨词库去重异常:', e)
      // 出错不影响正常流程
    }
    return true  // 无交集或取消跳过
  },

  /** 播放当前单词发音 */
  _playWord() {
    const w = this.data.currentWord
    if (w && w.word) {
      setTimeout(() => ttsService.playWord(w.word), 150)
    }
    // ★ 后台预取下一个单词的音频 URL（趁当前词播放时偷偷加载）
    this._prefetchNext()
  },

  _prefetchNext() {
    const words = this._words
    const nextIdx = this.data.wordIndex + 1
    if (nextIdx < this.data.totalWords && words && words[nextIdx]) {
      // ★ 云成本审计：原来逐词单条 prefetch（每词 1 次 getTempFileURL 或 DB 读），
      //   改为与学习页一致的批量窗口：每 5 个词一次，窗口滚到头才补一次。
      const from = this._prefetchFrom || 0
      if (nextIdx < from) return  // 本窗口已预取过
      const win = words.slice(nextIdx, nextIdx + 5).map(w => w && w.word).filter(Boolean)
      if (!win.length) return
      this._prefetchFrom = nextIdx + 5
      ttsService.preloadAndPrefetch(win, null, { skipDownload: true }).catch(() => {})
      ttsService.prefetchLocal(win[0])
    }
  },

  onRemember() {
    // ★ 防连点：结果页已显示后不再累计（审计 G3）
    if (this.data.showResult) return
    const { wordIndex, totalWords, rememberedCount } = this.data
    const words = this._words
    const word = words[wordIndex]
    // ★ 学习事件流水（智能调度数据采集）：自测/考试页的「认识」也是一次回忆尝试
    try {
      require('./reviewEventLog').log({
        wordId: word && word.id, word: word && word.word,
        bankId: this.data.bankId || this.data.currentBankId || '',
        rating: 1, stage: -1, due: 0, durationMs: 0, source: 'exam'
      })
    } catch (e) {}
    this._history = this._history || []
    // ★ 只存精简字段（word 必须记录：词表批量标记的勾选预填依赖 h.word，审计 S1）
    this._history.push({ action: 'remember', word: word ? word.word : '' })

    const nextIdx = wordIndex + 1
    if (nextIdx >= totalWords) {
      this.saveProgress()  // 先保存进度再显示结果
      this.showResult(rememberedCount + 1)
      return
    }

    const pct = Math.round((nextIdx / totalWords) * 100)
    this.setData({
      wordIndex: nextIdx, currentWord: words[nextIdx],
      rememberedCount: rememberedCount + 1, progressPercent: pct,
      markText: motivation.getMarkText('known'), markType: 'known',
      revealed: false
    })
    this._playWord()
    this._updateCurrentExample()
    // ★ 不再每次点击都同步写盘：5 秒自动存档 + onHide/onUnload 兜底
    //   （setStorageSync 阻塞主线程，是"点了 2-3 秒才跳下一词"的元凶）
  },

  onForgot() {
    // ★ 防连点：结果页已显示后不再累计（审计 G3）
    if (this.data.showResult) return
    const { wordIndex, totalWords, forgottenCount } = this.data
    const words = this._words
    this._unknownWords = this._unknownWords || []
    const word = words[wordIndex]
    // ★ 学习事件流水（智能调度数据采集）：自测/考试页的「不认识」也是一次回忆尝试
    try {
      require('./reviewEventLog').log({
        wordId: word && word.id, word: word && word.word,
        bankId: this.data.bankId || this.data.currentBankId || '',
        rating: 0, stage: -1, due: 0, durationMs: 0, source: 'exam'
      })
    } catch (e) {}
    // ★ 只存精简字段：完整词对象（含 example/etymText/syllables）随筛选进度平方增长，是 SAVE_KEY 超 1MB 的元凶
    this._unknownWords.push(this._slimWord(word))

    this._history = this._history || []
    // ★ 记录 word（审计 S1：词表勾选预填依赖 h.word）
    this._history.push({ action: 'forgot', word: word ? word.word : '' })

    const nextIdx = wordIndex + 1
    if (nextIdx >= totalWords) {
      // ★ 修复（审计 S3）：最后一个"不认识"的 forgottenCount 累加后再显示结果
      this.setData({ forgottenCount: forgottenCount + 1 })
      this.saveProgress()  // 先保存进度再显示结果
      this.showResult(this.data.rememberedCount)
      return
    }

    const pct = Math.round((nextIdx / totalWords) * 100)
    this.setData({
      wordIndex: nextIdx, currentWord: words[nextIdx],
      forgottenCount: forgottenCount + 1, progressPercent: pct,
      markText: motivation.getMarkText('unknown'), markType: 'unknown',
      revealed: false
    })
    this._playWord()
    this._updateCurrentExample()
    // ★ 存档由 5 秒自动存档 + onHide/onUnload 兜底，点击路径不写盘
  },

  /** 返回上一个单词 */
  onGoBack() {
    if (!this._history || this._history.length === 0) return
    const last = this._history.pop()
    const words = this._words
    const prevIdx = this.data.wordIndex - 1
    if (prevIdx < 0) return

    // 撤销上次操作
    if (last.action === 'remember') {
      this.setData({
        wordIndex: prevIdx, currentWord: words[prevIdx],
        rememberedCount: Math.max(0, this.data.rememberedCount - 1),
        progressPercent: Math.round((prevIdx / this.data.totalWords) * 100),
        revealed: false
      })
    } else {
      this._unknownWords = this._unknownWords || []
      this._unknownWords.pop()
      this.setData({
        wordIndex: prevIdx, currentWord: words[prevIdx],
        forgottenCount: Math.max(0, this.data.forgottenCount - 1),
        progressPercent: Math.round((prevIdx / this.data.totalWords) * 100),
        revealed: false
      })
    }
    this._playWord()
    this._updateCurrentExample()
    // ★ 存档由 5 秒自动存档 + onHide/onUnload 兜底，点击路径不写盘
  },

  // ===== 词表（★ 虚拟列表：只渲染可视窗口，超大词库（如专八 1.2万词）也不卡）=====
  // 每行固定高度（px，与 wxss .wordlist-item 一致）
  onOpenWordList() {
    const words = this._words
    if (!words || !words.length) {
      wx.showToast({ title: '词库未加载，请稍后', icon: 'none' })
      return
    }
    const unknownSet = new Set((this._unknownWords || []).map(w => w.word))
    const answeredSet = new Set()
    if (this._history && this._history.length) {
      for (const h of this._history) {
        if (!h || !h.word) continue
        answeredSet.add(typeof h.word === 'string' ? h.word : (h.word.word || ''))
      }
    }
    // ★ 已认识的词要预勾上：勾选进度落盘后重新进来，要能接着往下勾
    const knownSet = new Set()
    try {
      const rec = this._loadKnownRecord()
      for (const r of rec) { if (r && r.word) knownSet.add(r.word) }
    } catch (e) {}
    // ★ 全量列表只放 JS 层（this._fullList），不进 data——避免 setData 传输/渲染 1.2 万条
    const fullList = words.map((w, i) => ({
      index: i,
      word: w.word,
      meaning: w.meaning,
      answered: answeredSet.has(w.word),
      // 「已认识」记录里的词优先勾上（与「批量标记」的结果口径一致）
      checked: knownSet.has(w.word) || (answeredSet.has(w.word) && !unknownSet.has(w.word)),
    }))
    this._fullList = fullList
    this._fullWordList = fullList
    this._wordListScrollTop = 0
    this.setData({ showWordList: true })
    this._renderWordListWindow()
  },

  /** ★ 虚拟列表：按滚动位置渲染可视窗口（~30 行），用高度占位撑起滚动条 */
  _renderWordListWindow() {
    const list = this._fullList || []
    if (list.length === 0) return
    const st = this._wordListScrollTop || 0
    const buffer = 6
    const start = Math.max(0, Math.floor(st / WORDLIST_ITEM_H) - buffer)
    const count = WORDLIST_WINDOW + buffer * 2
    const renderList = list.slice(start, start + count)
    const totalH = list.length * WORDLIST_ITEM_H
    this.setData({
      wordListRender: renderList,
      wordListTopPad: start * WORDLIST_ITEM_H,
      wordListBottomPad: Math.max(0, totalH - (start + count) * WORDLIST_ITEM_H)
    })
  },

  /** ★ 滚动节流：超过半行才重算窗口（避免频繁 setData） */
  onWordListScroll(e) {
    const st = e.detail.scrollTop
    if (Math.abs(st - (this._wordListScrollTop || 0)) < WORDLIST_ITEM_H / 2) return
    this._wordListScrollTop = st
    this._renderWordListWindow()
  },

  onCloseWordList() {
    this.setData({ showWordList: false })
  },

  /** ★ 勾选切换：更新 JS 层全量数据 + 渲染窗口对应行（虚拟列表下只更新可视行）
   *   ★ 修复：每次勾选都立刻把该词同步进「已认识」记录。
   *     原来勾选只存在内存里，必须点「批量标记」确认才落盘 —— 勾到一半退出去就全丢。 */
  onToggleWord(e) {
    const idx = Number(e.currentTarget.dataset.index)
    const item = this._fullList[idx]
    if (!item) return
    item.checked = !item.checked
    // 单词级立即落盘（幂等）：中途退出 / 切后台 / 被杀进程都不会丢
    this._syncKnownWord(item.word, item.checked)
    const li = this.data.wordListRender.findIndex(x => x.index === idx)
    if (li >= 0) {
      this.setData({ ['wordListRender[' + li + '].checked']: item.checked })
    }
  },

  /** 批量：将勾选的标为认识，其余的标为不认识 */
  onBatchMark() {
    wx.showModal({
      title: '批量标记',
      content: '将已勾选的单词标记为「认识」，其余单词标记为「不认识」？',
      success: res => {
        if (!res.confirm) return
        this.applyBatchMark()
      }
    })
  },

  applyBatchMark() {
    const list = this._fullList || []   // ★ 遍历 JS 层全量（不再依赖 data）
    const words = this._words
    this._unknownWords = []
    this._history = []
    let rememberedCount = 0
    let forgottenCount = 0

    for (let wi = 0; wi < list.length; wi++) {
      const w = list[wi]
      const fullWord = words[w.index]
      if (w.checked) {
        this._history.push({ word: fullWord.word, action: 'remember' })
        rememberedCount++
      } else {
        this._unknownWords.push(this._slimWord(fullWord))
        this._history.push({ word: fullWord.word, action: 'forgot' })
        forgottenCount++
      }
    }

    this.setData({
      showWordList: false,
      rememberedCount, forgottenCount,
      progressPercent: 100
    })
    // ★ 修复（审计 G4）：批量标记结果落盘，防止"结果页退出后重进恢复旧进度"
    //   注意：saveProgress 内部在 showResult 时早退，必须先保存再 showResult
    this.saveProgress()
    this.showResult(rememberedCount)
  },

  /** 切换遮释义模式（与复习页交互一致） */
  onToggleHideMeaning() {
    const newMode = !this.data.hideMeaningMode
    this.setData({ hideMeaningMode: newMode, revealed: false })
    // 关闭遮释义模式时，立刻显示例句
    if (!newMode) {
      this._updateCurrentExample()
    }
  },

  /** 揭示当前单词释义（仅在遮释义模式下生效） */
  onReveal() {
    // ★ 翻卡式筛选：点卡片切换正/背面（不再有遮蔽模式开关）
    this.setData({ revealed: !this.data.revealed })
    this._updateCurrentExample()
  },

  /** 例句：词库自带例句（真题例句）优先，否则查公共词典例句库 */
  _updateCurrentExample() {
    const cw = this.data.currentWord
    if (!cw || !cw.word) {
      this.setData({ exampleEn: '', exampleZh: '' })
      return
    }
    // ★ 词库自带例句：随词库数据下发，直接显示，无需联网
    if (cw.example) {
      this.setData({ exampleEn: cw.example, exampleZh: cw.exampleZh || '' })
      return
    }
    this.setData({ exampleEn: '', exampleZh: '' })
    exampleLookup.fetchExample(cw.word).then(({ en, zh }) => {
      if (this.data.currentWord && this.data.currentWord.word === cw.word) {
        this.setData({ exampleEn: en, exampleZh: zh })
      }
    }).catch(() => {})
  },

  showResult(rememberedCount) {
    this.setData({ showResult: true, rememberedCount, progressPercent: 100 })
    // ★ 不再清除 SAVE_KEY —— 移到了 onFinish 中
  },

  // ===== ★ 跳过筛选，直接开始 =====

  // ===== ★ 「认识」筛选记录（qb_filter_known_<bankId>）=====
  // 背景：用户筛选到一半点「跳过筛选」时，原实现会把全部单词塞进学习计划 ——
  //       等于把刚刚一个个点掉（标为认识）的词又捡回来，筛选白做。
  //       现在把「认识」的词持久化记录下来：跳过时排除它们，且下次筛选/查看仍可沿用。
  // 说明：qb_ 前缀的 key 在云备份白名单内（backupService 默认备份 qb_*），换手机不丢。
  _knownKey() {
    return 'qb_filter_known_' + (this.data.bankId || this.data.currentBankId || 'default')
  },
  _loadKnownRecord() {
    try {
      var raw = wx.getStorageSync(this._knownKey())
      var arr = typeof raw === 'string' ? JSON.parse(raw) : raw
      return Array.isArray(arr) ? arr : []
    } catch (e) { return [] }
  },
  _saveKnownRecord(list) {
    try { wx.setStorageSync(this._knownKey(), JSON.stringify(list || [])) } catch (e) {}
  },
  /**
   * ★ 单个词的「已认识」状态同步（勾上→写入，取消→移除，幂等）
   *   1. 写筛选页自己的记录 qb_filter_known_<bankId>
   *   2. ★ 同时写 progress[词].known —— 这是**学习页上滑「已认识」用的同一个字段**，
   *      也是「我认识的词」列表的数据源。两边打通后，筛选页标的认识 =
   *      学习页不再出现 = 词表「已认识」里能看到，不会再出现"两处对不上"。
   *   3. 修复：原来勾选只存在内存 this._fullList 里，必须点「批量标记」确认才落盘，
   *      勾到一半退出（返回上一页 / 切后台 / 被杀进程）就全丢了。现在每勾一个立刻落盘。
   */
  _syncKnownWord(word, on) {
    if (!word) return
    try {
      // 先解析词对象（拿 id / 音标 / 释义）
      var w = null
      var list = this._words || []
      for (var j = 0; j < list.length; j++) {
        if (list[j] && list[j].word === word) { w = list[j]; break }
      }
      var rec = this._loadKnownRecord()
      var key = String(word).toLowerCase()
      var idx = -1
      for (var i = 0; i < rec.length; i++) {
        if (String((rec[i] && rec[i].word) || '').toLowerCase() === key) { idx = i; break }
      }
      if (on) {
        if (idx < 0) {
          rec.push({
            id: (w && w.id) || word,
            word: word,
            phonetic: (w && w.phonetic) || '',
            meaning: (w && w.meaning) || '',
            t: Date.now()
          })
          this._saveKnownRecord(rec)
        }
      } else {
        if (idx >= 0) {
          rec.splice(idx, 1)
          this._saveKnownRecord(rec)
        }
      }
      // ★ 与「我认识的词」(progress[词].known) 打通
      if (w && w.id) {
        try { dataManager.updateWordProgress(w.id, { known: !!on }, this.data.bankId) } catch (e) {}
      }
    } catch (e) { console.warn('[exam] 同步「已认识」记录失败:', e && e.message) }
  },
  /** 本次筛选里被标为「认识」的词（含词表批量标记的结果，都记在 _history 里） */
  _collectSessionKnown() {
    var out = []
    var seen = {}
    var byWord = {}
    var list = this._words || []
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].word) byWord[list[i].word] = list[i] }
    var hist = this._history || []
    for (var j = 0; j < hist.length; j++) {
      var h = hist[j]
      if (!h || h.action !== 'remember') continue
      var txt = (typeof h.word === 'string') ? h.word : ((h.word && h.word.word) || '')
      if (!txt || seen[txt]) continue
      seen[txt] = 1
      var w = byWord[txt]
      out.push({
        id: (w && w.id) || txt,
        word: txt,
        phonetic: (w && w.phonetic) || '',
        meaning: (w && w.meaning) || '',
        t: Date.now()
      })
    }
    return out
  },
  /** 把本次「认识」的词并入记录，返回 { set, total, added, prev } */
  _persistSessionKnown() {
    var prev = this._loadKnownRecord()
    var merged = prev.slice()
    var set = {}
    for (var i = 0; i < merged.length; i++) {
      var k = String(merged[i].word || '').toLowerCase()
      if (k) set[k] = 1
    }
    var session = this._collectSessionKnown()
    var added = 0
    for (var j = 0; j < session.length; j++) {
      var kk = String(session[j].word || '').toLowerCase()
      if (!kk || set[kk]) continue
      set[kk] = 1
      merged.push(session[j])
      added++
    }
    if (added) this._saveKnownRecord(merged)
    return { set: set, total: merged.length, added: added, prev: prev, merged: merged }
  },

  /** ★ 跳过筛选：把全部单词标为不认识，弹份数选择器 */
  onSkipToStudy() {
    var words = this._words
    if (!words || words.length === 0) {
      wx.showToast({ title: '词库未加载', icon: 'none' })
      return
    }
    // 如果已经在筛选过程中（已勾选了部分单词），弹确认框
    var hasProgress = (this._history && this._history.length > 0)
    if (hasProgress) {
      var self = this
      wx.showModal({
        title: '跳过筛选',
        content: (function (n) {
          return n > 0
            ? '已经筛掉的 ' + n + ' 个「认识」单词会记录下来、不再加入学习计划；其余单词直接加入。'
            : '将把全部 ' + words.length + ' 个单词直接加入学习计划。'
        })(self._collectSessionKnown().length),
        confirmText: '跳过筛选',
        cancelText: '继续筛选',
        success: function (res) {
          if (res.confirm) self._doSkipToStudy(words)
        }
      })
    } else {
      this._doSkipToStudy(words)
    }
  },

  /** 执行跳过：全部单词设为不认识 → 弹份数选择器 */
  _doSkipToStudy(words) {
    // ★ 修复（审计 核心问题4）：快照跳过前的筛选状态，取消份数选择器时还原，
    //   避免"跳过→取消"后 _unknownWords 被全部词污染（继续点认识/不认识计数错乱）
    // ★ 先把本次筛掉的「认识」词持久化（含此前记录），跳过时它们不再进入学习计划
    var known = this._persistSessionKnown()
    this._skipSnapshot = {
      unknownWords: (this._unknownWords || []).slice(),
      history: (this._history || []).slice(),
      rememberedCount: this.data.rememberedCount || 0,
      forgottenCount: this.data.forgottenCount || 0,
      knownRecord: known.prev            // ★ 取消份数选择时回滚「认识」记录
    }
    var knownSet = known.set
    var skippedKnown = 0
    this._unknownWords = words.filter(function (w) {
      if (knownSet[String(w && w.word || '').toLowerCase()]) { skippedKnown++; return false }
      return true
    }).map(function (w) {
      return {
        id: w.id, word: w.word, phonetic: w.phonetic,
        meaning: w.meaning, frq: w.frq || 0
      }
    })
    this._history = []
    this.setData({
      rememberedCount: 0,
      forgottenCount: this._unknownWords.length,
      unknownCount: this._unknownWords.length,
      showPartPicker: true
    })
    console.log('[exam] 跳过筛选：已认识记录', known.total, '词（本次新增', known.added, '），其中', skippedKnown, '词被排除 | 加入计划', this._unknownWords.length, '词')
  },

  // ===== ★ 份数选择器（使用独立组件，catch:tap 防冒泡） =====

  /** 点击"开始学习"→ 弹出份数选择器组件 */
  onShowPartPicker() {
    // ★ 与「跳过筛选」保持一致：正常筛完时也把本次「认识」的词记录下来（避免只有跳过的场景才有记录）
    try {
      var knownRec = this._persistSessionKnown()
      if (knownRec.added) console.log('[exam] 筛选完成：新增「认识」记录', knownRec.added, '词，累计', knownRec.total, '词')
    } catch (e) {}
    var unknownWords = this._unknownWords || []
    if (unknownWords.length === 0) {
      wx.showModal({
        title: '太厉害了！',
        content: '这个词库中的单词你全认识了！试试其他词库吧。',
        showCancel: false,
        success: function () { wx.navigateBack() }
      })
      return
    }
    console.log('[exam] onShowPartPicker, unknownCount:', unknownWords.length)
    this.setData({ showPartPicker: true, unknownCount: unknownWords.length })
  },

  /** ★ 组件确认回调 — 收到份数后：保存计划 → 跳转学习页 */
  onPartConfirm(e) {
    var partCount = parseInt(e.detail.count) || 10
    var freqMode = e.detail.freqMode || 'concentrate'
    var noShuffle = !!(e.detail && e.detail.noShuffle)   // ★ 不打乱单词顺序
    console.log('[exam] onPartConfirm, count:', partCount, 'freqMode:', freqMode, 'noShuffle:', noShuffle)
    this.setData({ showPartPicker: false })
    this._skipSnapshot = null   // ★ 已确认，清除跳过快照

    try {
      // 第一步：清除旧保存点
      try { wx.removeStorageSync(this.SAVE_KEY) } catch (e2) {}

      var bankId = this.data.bankId
      var bankName = this.data.bankName
      var unknownWords = this._unknownWords || []

      if (unknownWords.length === 0) {
        wx.showModal({ title: '提示', content: '没有需要学习的单词', showCancel: false })
        return
      }

      // ★ 追加模式：合并到现有学习计划（不覆盖），完成后从原进度继续
      if (this._appendMode) {
        var appendRes = dataManager.appendUnknownWords(bankId, unknownWords, partCount, freqMode, noShuffle)
        if (!appendRes.success) {
          wx.showModal({ title: '补充失败', content: (appendRes.error || '未知错误'), showCancel: false })
          return
        }
        console.log('[exam] 追加模式已补充单词:', appendRes.appended, '新增份数:', appendRes.newPartCount)
        var appendPkg = wordBanks.getBankPkg(bankId) || 'subpkg_bank1'
        var appendPlan = dataManager.getStudyPlan(bankId)
        var appendCurPart = (appendPlan && appendPlan.currentPart) || 1
        wx.redirectTo({ url: '/' + appendPkg + '/pages/study/study?part=' + appendCurPart })
        return
      }

      // 第二步：分份 + 保存学习计划到 Storage
      var parts = dataManager.splitIntoParts(unknownWords, partCount, bankId, freqMode, noShuffle)
      var wordsWithPart = []
      parts.forEach(function (partWords, partIdx) {
        partWords.forEach(function (w) {
          wordsWithPart.push({
            id: w.id, word: w.word, phonetic: w.phonetic, meaning: w.meaning,
            frq: w.frq || 0, part: partIdx + 1
          })
        })
      })

      dataManager.saveStudyPlan({
        bankId: bankId, bankName: bankName, totalWords: unknownWords.length,
        partCount: partCount, currentPart: 1, createdAt: Date.now(),
        bankVersion: wordBanks.getBankVersion(bankId)
      })

      var progress = {}
      // ★ 紧急修复：先读取已有进度，合并而非覆盖（防止已有 stage 被重置为 0）
      var existingProgress = dataManager.getProgress(bankId) || {}
      wordsWithPart.forEach(function (w) {
        if (existingProgress[w.id] && existingProgress[w.id].stage > 0) {
          // 已有学习进度，保留 stage，只更新 part
          progress[w.id] = existingProgress[w.id]
          progress[w.id].part = w.part
        } else {
          // 新词，初始化 stage=0
          progress[w.id] = {
            wordId: w.id, part: w.part, stage: 0,
            nextReviewAt: 0, forgottenCount: 0
          }
        }
      })
      dataManager.saveProgress(progress)
      dataManager.saveUnknownWords(wordsWithPart)

      console.log('[exam] 学习计划已保存，bankId:', bankId, 'parts:', partCount)

      // 第三步：直接跳转学习页（redirectTo 替换 exam 页，返回时回到词库广场）
      var pkg = wordBanks.getBankPkg(bankId) || 'subpkg_bank1'
      var studyUrl = '/' + pkg + '/pages/study/study?part=1'
      console.log('[exam] 跳转学习页:', studyUrl)
      wx.redirectTo({ url: studyUrl })
    } catch (err) {
      console.error('[exam] 创建学习计划异常:', err)
      wx.showModal({ title: '创建失败', content: err.message || String(err), showCancel: false })
    }
  },

  /** 组件关闭回调（点蒙层或关闭） */
  onPartPickerClose() {
    // ★ 修复（审计 核心问题4）：若从"跳过筛选"弹出且未确认，还原快照状态
    if (this._skipSnapshot) {
      this._unknownWords = this._skipSnapshot.unknownWords
      this._history = this._skipSnapshot.history
      this.setData({
        rememberedCount: this._skipSnapshot.rememberedCount,
        forgottenCount: this._skipSnapshot.forgottenCount,
        unknownCount: this._skipSnapshot.unknownWords.length
      })
      if (this._skipSnapshot.knownRecord) this._saveKnownRecord(this._skipSnapshot.knownRecord)
      this._skipSnapshot = null
      console.log('[exam] 跳过筛选已取消，还原筛选状态与「认识」记录')
    }
    this.setData({ showPartPicker: false })
  },

  onPlaySound() {
    const { currentWord } = this.data
    if (currentWord && currentWord.word) ttsService.playWord(currentWord.word, { throttle: true, showError: true })
  },

  onShareAppMessage() {
    return {
      title: `七遍词 · ${this.data.bankName || '选词'}`,
      // ★ v2 收敛：分享路径由薄壳传入（各分包不同，原硬编码 subpkg_bank1）
      path: `${sharePath}?bankId=${this.data.bankId || ''}`,
    }
  }
  }
}

/** ★ 读取「直接开始」可用的词（排除已认识的），供份数选择器展示数量 */
async function loadDirectWords(bankId) {
  try {
    const bank = await wordBanks.getBank(bankId)
    const allWords = (bank && bank.words) || []
    const existing = dataManager.getProgress(bankId) || {}
    const words = allWords.filter(w => {
      const wp = existing[w.id]
      return !(wp && wp.known)
    })
    return { success: true, words: words, total: words.length }
  } catch (e) {
    return { success: false, error: (e && e.message) || String(e), words: [], total: 0 }
  }
}

/** ★ 词库广场「直接开始」：跳过筛选测试建计划并进入第 1 份
 *  （学习时点「认识」或筛选时划过的词 wp.known = true，会自动排除，不再重复学）
 *  ★ 份数由用户在选择器里决定，不再自动按 40 词/份预分
 */
async function startBankDirectly(bankId, partCount) {
  try {
    const bank = await wordBanks.getBank(bankId)
    const allWords = (bank && bank.words) || []
    if (!allWords.length) return { success: false, error: '词库为空' }
    const existing = dataManager.getProgress(bankId) || {}
    const words = allWords.filter(w => {
      const wp = existing[w.id]
      return !(wp && wp.known)
    })
    if (!words.length) return { success: false, error: '全部单词都已标记为认识' }
    const total = words.length
    // ★ 份数用用户选的（缺省时收敛到词数，避免空份）
    const want = Math.max(1, parseInt(partCount) || 1)
    const parts = dataManager.splitIntoParts(words, Math.min(want, total), bankId, 'concentrate')
    const wordsWithPart = []
    parts.forEach(function (partWords, partIdx) {
      partWords.forEach(function (w) {
        wordsWithPart.push({
          id: w.id, word: w.word, phonetic: w.phonetic, meaning: w.meaning,
          frq: w.frq || 0, part: partIdx + 1
        })
      })
    })
    dataManager.saveStudyPlan({
      bankId: bankId, bankName: (bank && bank.name) || bankId, totalWords: total,
      partCount: parts.length, currentPart: 1, createdAt: Date.now(),
      bankVersion: wordBanks.getBankVersion(bankId)
    })
    const existingProgress = dataManager.getProgress(bankId) || {}
    const progress = {}
    wordsWithPart.forEach(function (w) {
      if (existingProgress[w.id] && existingProgress[w.id].stage > 0) {
        progress[w.id] = existingProgress[w.id]
        progress[w.id].part = w.part
      } else {
        progress[w.id] = { wordId: w.id, part: w.part, stage: 0, nextReviewAt: 0, forgottenCount: 0 }
      }
    })
    dataManager.saveProgress(progress)
    dataManager.saveUnknownWords(wordsWithPart)
    return { success: true, total: total, partCount: parts.length }
  } catch (e) {
    return { success: false, error: (e && e.message) || String(e) }
  }
}

module.exports = { createExamPage: createExamPage, startBankDirectly: startBankDirectly, loadDirectWords: loadDirectWords }
