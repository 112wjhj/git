const dataManager = require('../../services/dataManager')
const tts = require('../../services/ttsService')

/** 从完整释义中剥离词性、切分首要/次要意思 */
function parseMeaning(raw) {
  if (!raw) return { primary: '', rest: '', hasMore: false, pos: '' }
  let s = raw.trim()
  let pos = ''
  const posMatch = s.match(/^([a-z]+\.)\s*/i)
  if (posMatch) {
    pos = posMatch[1]
    s = s.substring(posMatch[0].length)
  }
  let cut = -1
  const i1 = s.indexOf('；')
  const i2 = s.indexOf('; ')
  if (i1 >= 0 && i2 >= 0) cut = Math.min(i1, i2)
  else if (i1 >= 0) cut = i1
  else if (i2 >= 0) cut = i2
  if (cut > 0 && cut < s.length - 1) {
    const sepLen = s.charAt(cut) === '；' ? 1 : 2
    return { primary: s.substring(0, cut), rest: s.substring(cut + sepLen), hasMore: true, pos }
  }
  return { primary: s, rest: '', hasMore: false, pos }
}

Page({
  data: {
    bankName: '',
    partCount: 10,
    wlPart: 1,
    showWord: true,
    showMeaning: true,
    wlFilter: 'all',    // 'all' | 'marked'
    markedCount: 0,
    words: [],          // [{idx, word, ...}]
    isMastered: false,   // 是否"已掌握"模式

    // 速刷模式
    quickMode: false,
    quickWords: [],
    quickIdx: 0,
    quickRevealed: false,
    quickTitle: '',

    currentPart: 1,   // ★ 当前已学到第几份（自测按钮置灰判断）
    partInfos: [],    // ★ 每份考频分布 [{part, high, mid, low}]
  },

  _allWords: [],        // 全量未知词（含 part 字段）或已掌握词
  _bankId: '',
  _mode: 'unlearned',   // 'unlearned' | 'mastered'

  onLoad(options) {
    const bankId = options.bankId || dataManager.getCurrentBankId()
    this._bankId = bankId
    this._mode = options.mode || 'unlearned'
    this._initPart = options.part ? parseInt(options.part) : 0
    this._autoQuick = options.quick === '1'
    this._autoQuickMarked = options.quickMarked === '1'
    this._quickLimit = options.limit ? parseInt(options.limit) : 0
    dataManager.setCurrentBankId(bankId)

    if (this._mode === 'mastered') {
      this._initMastered(bankId)
    } else {
      this._initUnlearned(bankId)
    }
  },

  /** 未学词模式 */
  _initUnlearned(bankId) {
    const plan = dataManager.getStudyPlan(bankId)
    const rawWords = dataManager.getUnknownWords(bankId)
    this._allWords = rawWords || []
    this._frqMap = {}

    // ★ 同步从 qb_bank_ 缓存读取 frq，直接修改词对象（跟 study 页面完全一致）
    try {
      var bankRaw = wx.getStorageSync('qb_bank_' + bankId)
      if (bankRaw) {
        var bankObj = typeof bankRaw === 'string' ? JSON.parse(bankRaw) : bankRaw
        if (bankObj && bankObj.words) {
          var fm = {}
          bankObj.words.forEach(function (w) { if (w.frq) fm[w.id] = w.frq })
          this._frqMap = fm
          // ★ 直接修改词对象的 frq 字段（不依赖 _frqMap 间接读取）
          this._allWords.forEach(function (w) { if (!w.frq && fm[w.id]) w.frq = fm[w.id] })
          console.log('[wordlist] frq 补充完成:', Object.keys(fm).length, '个词有 frq')
        } else {
          console.log('[wordlist] qb_bank_ 缓存无 words 字段')
        }
      } else {
        console.log('[wordlist] qb_bank_ 缓存为空，等待异步下载')
      }
    } catch (e) {
      console.warn('[wordlist] frq 同步读取异常:', e.message)
    }

    this.setData({
      bankName: (plan && plan.bankName) || '',
      partCount: (plan && plan.partCount) || 10,
      currentPart: (plan && plan.currentPart) || 1,
      isMastered: false
    })
    this._loadPart(this._initPart || 1)
    this._buildPartInfos()
    // ★ 异步兜底：如果同步没读到（缓存被清），从云端下载后补充
    var self = this
    require('../../services/wordBanks').getBank(bankId).then(function(bank) {
      if (bank && bank.words) {
        var fm2 = {}
        bank.words.forEach(function(w) { if (w.frq) fm2[w.id] = w.frq })
        self._frqMap = fm2
        // ★ 直接修改词对象
        self._allWords.forEach(function (w) { if (!w.frq && fm2[w.id]) w.frq = fm2[w.id] })
        if (self.data.wlPart) self._loadPart(self.data.wlPart)
        self._buildPartInfos()
      }
    }).catch(function(e){})
    // ★ 从首页"速刷"跳入：自动进入该份速刷模式
    if (this._autoQuick) {
      this._autoQuick = false
      var self2 = this
      setTimeout(function () { self2._startQuick('all') }, 120)
    }
    if (this._autoQuickMarked) {
      this._autoQuickMarked = false
      var self3 = this
      setTimeout(function () { self3._startQuickMarked() }, 120)
      setTimeout(function () { self3._startQuickMarked() }, 120)
    }
  },

  /** 已掌握模式 */
  async _initMastered(bankId) {
    const wordBanks = require('../../services/wordBanks')
    wx.showLoading({ title: '加载中...' })
    try {
      let bank = await dataManager.getBank(bankId)
      if (!bank || !bank.words) {
        bank = await wordBanks.getBank(bankId)
      }
      if (!bank || !bank.words) {
        wx.showToast({ title: '词库数据未加载', icon: 'none' })
        return
      }
      const progress = dataManager.getProgress(bankId)
      const plan = dataManager.getStudyPlan(bankId)
      const masteredWords = bank.words.filter(w => {
        const wp = progress[w.id]
        return wp && wp.stage >= 7
      })

      this._allWords = masteredWords

      const words = masteredWords.map((w, i) => {
        const parsed = parseMeaning(w.meaning || '')
      return {
        idx: i + 1,
        word: w.word || '',
        phonetic: w.phonetic || '',
        frq: w.frq || 0,
        primary: parsed.primary,
          rest: parsed.rest,
          hasMore: parsed.hasMore,
          pos: parsed.pos,
          open: false,
          marked: false,
          id: w.id,
          letter: ((w.word || '')[0] || '').toUpperCase()
        }
      })

      this.setData({
        bankName: ((plan && plan.bankName) || bank.name) + ' · 已掌握',
        partCount: 0, wlPart: 0, isMastered: true, words
      })
      // 后台预加载已掌握单词的 tempURL
      const masteredWordTexts = words.map(w => w.word).filter(Boolean)
      if (masteredWordTexts.length > 0) {
        const tts = require('../../services/ttsService')
        tts.prefetchTempUrls(masteredWordTexts).catch(() => {})
      }
    } catch (e) {
      console.error(e)
      wx.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },



  /** 切换份号 */
  onPartTap(e) {
    const part = parseInt(e.currentTarget.dataset.part || '1')
    if (part === this.data.wlPart) return
    this._loadPart(part)
  },

  /** ★ 右上角"速刷"：选模式 → 选数量 → 速刷 */
  onQuickPickPart() {
    var self = this
    wx.showActionSheet({
      itemList: ['速刷整份词', '速刷标记词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked') {
          var progress = dataManager.getProgress(self._bankId)
          var partWords = (self._allWords || []).filter(function (w) { return w.part === self.data.wlPart })
          var hasMarked = false
          for (var i = 0; i < partWords.length; i++) {
            if (progress[partWords[i].id] && progress[partWords[i].id].marked) { hasMarked = true; break }
          }
          if (!hasMarked) { wx.showToast({ title: '当前份数暂无标记词', icon: 'none' }); return }
        }
        self._showCountPicker(function (limit) {
          self._quickLimit = limit
          self._startQuick(mode)
        })
      }
    })
  },

  /** ★ 右上角"自测"：选模式 → 选数量 → 跳转 */
  onSelfTestPickPart() {
    var self = this
    var part = this.data.wlPart
    wx.showActionSheet({
      itemList: ['自测整份词', '自测标记词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked') {
          var progress = dataManager.getProgress(self._bankId)
          var partWords = (self._allWords || []).filter(function (w) { return w.part === part })
          var hasMarked = false
          for (var i = 0; i < partWords.length; i++) {
            if (progress[partWords[i].id] && progress[partWords[i].id].marked) { hasMarked = true; break }
          }
          if (!hasMarked) { wx.showToast({ title: '当前份数暂无标记词', icon: 'none' }); return }
        }
        self._showCountPicker(function (limit) {
          var url = '/pages/quicktest/quicktest?part=' + part + '&bankId=' + self._bankId
          if (mode === 'marked') url += '&markedMode=1'
          if (limit > 0) url += '&limit=' + limit
          wx.navigateTo({ url: url })
        })
      }
    })
  },

  /** ★ 数量选择弹窗 */
  _showCountPicker(cb) {
    wx.showActionSheet({
      itemList: ['15 个', '30 个', '50 个', '全部'],
      success: function (res) {
        var limit = [15, 30, 50, 0][res.tapIndex]
        cb(limit)
      },
      fail: function () {}
    })
  },

  /** ★ 选择份数弹窗（只列出已学到的份） */
  _pickPart(cb) {
    var cur = this.data.currentPart || 1
    var items = []
    for (var i = 1; i <= cur && i <= this.data.partCount; i++) {
      items.push('第' + i + '份')
    }
    if (items.length === 0) {
      wx.showToast({ title: '还没有已学的份', icon: 'none' })
      return
    }
    wx.showActionSheet({
      itemList: items,
      success: function (res) { cb(res.tapIndex + 1) },
      fail: function () {}
    })
  },

  /** 加载某一份的单词 */
  /** ★ 计算每份的考频分布 */
  _buildPartInfos() {
    var self = this
    var partCount = this.data.partCount || 10
    var partInfos = []
    for (var p = 1; p <= partCount; p++) {
      var partWords = (this._allWords || []).filter(function(w) { return w.part === p })
      var high = 0, mid = 0, low = 0
      partWords.forEach(function(w) {
        var frq = w.frq || (self._frqMap && self._frqMap[w.id]) || 0
        if (frq === 1) high++
        else if (frq === 2) mid++
        else if (frq === 3) low++
      })
      partInfos.push({ part: p, high: high, mid: mid, low: low })
    }
    console.log('[wordlist] _buildPartInfos: partCount=' + partCount + ' partInfos=' + partInfos.length + ' allWords=' + (this._allWords || []).length + ' isMastered=' + this.data.isMastered + ' quickMode=' + this.data.quickMode)
    this.setData({ partInfos: partInfos })
  },

  _loadPart(part) {
    const progress = dataManager.getProgress()
    const partWords = this._allWords.filter(w => w.part === part)
    let words = partWords.map((w, i) => {
      const parsed = parseMeaning(w.meaning || '')
      const idx = i + 1
      const marked = !!(progress[w.id] && progress[w.id].marked)
      return {
        idx,
        word: w.word || '',
        phonetic: w.phonetic || '',
        frq: w.frq || (this._frqMap && this._frqMap[w.id]) || 0,
        primary: parsed.primary,
        rest: parsed.rest,
        hasMore: parsed.hasMore,
        pos: parsed.pos,
        open: false,
        marked,
        id: w.id,
        letter: ((w.word || '')[0] || '').toUpperCase()
      }
    })
    // ★ 筛选逻辑：「全部」保持原序，「标记」标记词在前+未标记在后
    const markedWords = words.filter(w => w.marked)
    const normalWords = words.filter(w => !w.marked)
    const filter = this.data.wlFilter
    if (filter === 'marked') {
      // 标记词在前，未标记在后，中间加分隔标记
      words = markedWords.concat(normalWords)
    }
    // 'all' 模式保持原序，不重排

    this.setData({ wlPart: part, words: words, markedCount: markedWords.length })
    // ★ 预加载限制：低端机型只预加载前10个（减少并发网络请求）
    var perfConfig = getApp().globalData.perfConfig || { maxListItems: 999 }
    var wordTexts = words.map(function(w) { return w.word }).filter(Boolean)
    var preloadCount = Math.min(wordTexts.length, perfConfig.maxListItems < 999 ? 10 : 50)
    var preloadTexts = wordTexts.slice(0, preloadCount)
    if (preloadTexts.length > 0) {
      const tts = require('../../services/ttsService')
      tts.prefetchTempUrls(preloadTexts).catch(() => {})
    }
  },

  /** 点击释义行：展开/收起 */
  onExpand(e) {
    const idx = parseInt(e.currentTarget.dataset.idx || '-1')
    if (idx < 0) { this.onWordTap(e); return }
    const words = this.data.words
    const item = words[idx]
    if (!item) return
    if (item.hasMore) {
      // ★ 展开当前，收起其他
      const updates = {}
      for (var i = 0; i < words.length; i++) {
        if (i !== idx && words[i].open) updates['words[' + i + '].open'] = false
      }
      updates['words[' + idx + '].open'] = !item.open
      this.setData(updates)
    } else {
      // 单释义词：朗读
      this.onWordTap(e)
    }
  },

  /** 切换单词列 */
  onToggleWord() {
    this.setData({ showWord: !this.data.showWord })
  },

  /** 切换释义列 */
  onToggleMeaning() {
    this.setData({ showMeaning: !this.data.showMeaning })
  },

  /** 切换筛选：全部 / 标记 */
  onFilter(e) {
    const filter = e.currentTarget.dataset.filter || 'all'
    if (filter === this.data.wlFilter) return
    this.setData({ wlFilter: filter })
    this._loadPart(this.data.wlPart)
  },

  /** 点击单词朗读 */
  onWordTap(e) {
    let word = e.currentTarget.dataset.word
    if (!word) return
    word = word.replace(/\(.*?\)/g, '').replace(/[^\w\s'\-]/g, '').trim()
    if (!word) return
    tts.playWord(word, { throttle: true, showError: true })
  },

  onBack() {
    wx.navigateBack()
  },

  // ===== 速刷模式 =====

  /** 点击速刷按钮 */
  onQuickStart() {
    wx.showActionSheet({
      itemList: ['标记单词', '当前份全部单词'],
      success: res => {
        const filter = res.tapIndex === 0 ? 'marked' : 'all'
        this._startQuick(filter)
      }
    })
  },

  _startQuick(filter) {
    let list
    const progress = dataManager.getProgress()
    const part = this.data.wlPart

    if (this._mode === 'mastered') {
      // 已掌握模式：用全部已掌握词
      list = this._allWords.map((w, i) => {
        const parsed = parseMeaning(w.meaning || '')
        return {
          idx: i + 1,
          id: w.id,
          word: w.word || '',
          phonetic: w.phonetic || '',
          meaning: w.meaning || '',
          primary: parsed.primary,
          rest: parsed.rest,
          pos: parsed.pos,
          marked: false
        }
      })
    } else {
      const rawWords = this._allWords.filter(w => w.part === part)
      list = rawWords.map((w, i) => {
        const parsed = parseMeaning(w.meaning || '')
        return {
          idx: i + 1,
          id: w.id,
          word: w.word || '',
          phonetic: w.phonetic || '',
          meaning: w.meaning || '',
          primary: parsed.primary,
          rest: parsed.rest,
          pos: parsed.pos,
          marked: !!(progress[w.id] && progress[w.id].marked)
        }
      })
      // ★ 只保留已学过的单词（progress 中有记录的）
      list = list.filter(item => progress[item.id])
    }

    if (filter === 'marked') {
      list = list.filter(w => w.marked)
    }

    // ★ 已学单词为 0 时提示
    if (list.length === 0) {
      wx.showToast({ title: filter === 'marked' ? '当前份数暂无标记词' : '暂无已学单词，请先学习', icon: 'none' })
      return
    }

    // ★ 数量限制：从已学词池中随机抽取指定数量
    var limit = this._quickLimit || 0
    this._quickLimit = 0
    if (limit > 0 && list.length > limit) {
      var shuffled = list.slice()
      for (var si = shuffled.length - 1; si > 0; si--) {
        var sj = Math.floor(Math.random() * (si + 1))
        var st = shuffled[si]; shuffled[si] = shuffled[sj]; shuffled[sj] = st
      }
      list = shuffled.slice(0, limit)
    } else if (limit > 0 && list.length < limit) {
      // ★ 已学单词不足，使用全部
      wx.showToast({ title: '已学单词不足，已选择全部 ' + list.length + ' 个', icon: 'none' })
    }

    if (list.length === 0) {
      wx.showToast({ title: filter === 'marked' ? '没有标记单词' : '没有单词', icon: 'none' })
      return
    }

    this.setData({
      quickMode: true,
      quickWords: list,
      quickIdx: 0,
      quickRevealed: true,
      quickTitle: (filter === 'marked' ? '标记' : '全部') + ' · 速刷 ' + list.length + ' 词'
    })
    this._playQuickWord()
  },

  /** ★ 速刷所有份的标记词（跨份） */
  _startQuickMarked() {
    var progress = dataManager.getProgress()
    var list = []
    var idx = 0
    for (var i = 0; i < (this._allWords || []).length; i++) {
      var w = this._allWords[i]
      var wp = progress[w.id]
      if (wp && wp.marked) {
        var parsed = parseMeaning(w.meaning || '')
        idx++
        list.push({
          idx: idx,
          id: w.id,
          word: w.word || '',
          phonetic: w.phonetic || '',
          meaning: w.meaning || '',
          primary: parsed.primary,
          rest: parsed.rest,
          pos: parsed.pos,
          marked: true
        })
      }
    }
    if (list.length === 0) {
      wx.showToast({ title: '暂无标记词', icon: 'none' })
      return
    }
    // ★ 数量限制
    var limit = this._quickLimit || 0
    this._quickLimit = 0
    if (limit > 0 && list.length > limit) {
      var shuffled = list.slice()
      for (var si = shuffled.length - 1; si > 0; si--) {
        var sj = Math.floor(Math.random() * (si + 1))
        var st = shuffled[si]; shuffled[si] = shuffled[sj]; shuffled[sj] = st
      }
      list = shuffled.slice(0, limit)
    } else if (limit > 0 && list.length < limit) {
      wx.showToast({ title: '已学单词不足，已选择全部 ' + list.length + ' 个', icon: 'none' })
    }
    this.setData({
      quickMode: true,
      quickWords: list,
      quickIdx: 0,
      quickRevealed: true,
      quickTitle: '标记词 · 速刷 ' + list.length + ' 词'
    })
    this._playQuickWord()
  },

  onExitQuick() { this.setData({ quickMode: false }) },

  onQuickNext() {
    const { quickIdx, quickWords } = this.data
    const next = quickIdx + 1
    if (next >= quickWords.length) {
      wx.showToast({ title: '已完成速刷', icon: 'none' })
      return
    }
    this.setData({ quickIdx: next, quickRevealed: false })
    this._playQuickWord()
  },

  onQuickPrev() {
    const { quickIdx } = this.data
    if (quickIdx <= 0) return
    this.setData({ quickIdx: quickIdx - 1, quickRevealed: false })
    this._playQuickWord()
  },

  _playQuickWord() {
    const w = this.data.quickWords[this.data.quickIdx]
    if (w && w.word) {
      const word = w.word.replace(/\(.*?\)/g, '').replace(/[^\w\s'\-]/g, '').trim()
      if (word) {
        setTimeout(() => tts.playWord(word), 100)
      }
    }
  },

  onShareAppMessage() {
    return {
      title: '七遍词 · 词表',
      path: '/pages/wordlist/wordlist?bankId=' + (this._bankId || '')
    }
  }
})
