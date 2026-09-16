const dataManager = require('../../services/dataManager')
const tts = require('../../services/ttsService')

// ★ v2：已掌握模式分页渲染（双列可变行高不适合固定行高虚拟列表，用增量渲染）
const _MASTERED_PAGE = 100
const _LIST_PAGE = 100  // ★ 未学词列表分页渲染（"全部"模式可能数千词，一次 setData 会超限/卡死）

/** 缺音节表时的兜底分词（简单规则，与学习页一致）；无法拆分时返回原单词，保证永远显示单词本身 */
function guessSyllables(word) {
  if (!word || word.length < 2) return word
  const w = word.toLowerCase()
  const vowels = 'aeiouy'
  const parts = []
  let i = 0
  while (i < w.length) {
    let seg = w[i++]
    while (i < w.length && vowels.indexOf(w[i]) === -1) seg += w[i++]
    while (i < w.length && vowels.indexOf(w[i]) >= 0) seg += w[i++]
    if (i < w.length && vowels.indexOf(w[i]) === -1) seg += w[i++]
    parts.push(seg)
  }
  return parts.length <= 1 ? word : parts.join('-')
}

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
    wlPart: 0,
    showWord: true,
    showMeaning: true,
    wlFilter: 'all',    // 'all' | 'marked' | 'known'
    markedCount: 0,
    knownCount: 0,      // ★ 「已认识」记录条数（筛选时点「认识」的词）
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
    partLimit: 5,     // ★ 份号栏折叠：默认一行显示的份数
    partsExpanded: false, // ★ 份号栏是否展开全部
    showSyllables: false, // ★ 音节划分显示模式
    // ★ 精准搜词：输入单词/释义即时搜索整个词库
    searchKeyword: '',
    searching: false,
    searchResults: [],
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
    // ★ 音节划分模式：读取本地持久化的开关状态
    try { this.setData({ showSyllables: !!wx.getStorageSync('qb_wordlist_syllables') }) } catch (e) {}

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
    // ★ 大词库分块存储，必须走 bankStorage.readBank
    try {
      var bankObj = require('../../utils/bankStorage').readBank(bankId)
      if (bankObj && bankObj.words) {
        var fm = {}
        var wm = {}
        bankObj.words.forEach(function (w) { if (w.frq) fm[w.id] = w.frq; wm[w.id] = w })
        this._frqMap = fm
        // ★ 直接修改词对象的 frq 字段（不依赖 _frqMap 间接读取）
        // ★ 同步补充缺失的 meaning/phonetic（与 study 页一致；旧版/云端恢复的生词本可能缺字段）
        var meaningAdded = 0, phoneticAdded = 0
        this._allWords.forEach(function (w) {
          if (!w.frq && fm[w.id]) w.frq = fm[w.id]
          if (wm[w.id]) {
            if (w.meaning === undefined && wm[w.id].meaning !== undefined) { w.meaning = wm[w.id].meaning; meaningAdded++ }
            if (w.phonetic === undefined && wm[w.id].phonetic !== undefined) { w.phonetic = wm[w.id].phonetic; phoneticAdded++ }
          }
        })
        console.log('[wordlist] frq 补充完成:', Object.keys(fm).length, '个词有 frq; 补全释义/音标:', meaningAdded, '/', phoneticAdded)
      } else {
        console.log('[wordlist] qb_bank_ 缓存为空或损坏，等待异步下载')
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
    this._loadPart(this._initPart || 0)  // ★ 默认显示全部份（带 part 参数进入时预选该份）
    this._maybeExpandForCurrentPart()
    this._buildPartInfos()
    // ★ 异步兜底：如果同步没读到（缓存被清），从云端下载后补充
    var self = this
    require('../../services/wordBanks').getBank(bankId).then(function(bank) {
      if (bank && bank.words) {
        var fm2 = {}
        var wm2 = {}
        bank.words.forEach(function(w) { if (w.frq) fm2[w.id] = w.frq; wm2[w.id] = w })
        self._frqMap = fm2
        // ★ 直接修改词对象，并补充缺失的释义/音标
        self._allWords.forEach(function (w) {
          if (!w.frq && fm2[w.id]) w.frq = fm2[w.id]
          if (wm2[w.id]) {
            if (w.meaning === undefined && wm2[w.id].meaning !== undefined) w.meaning = wm2[w.id].meaning
            if (w.phonetic === undefined && wm2[w.id].phonetic !== undefined) w.phonetic = wm2[w.id].phonetic
          }
        })
        // ★ 未学词模式一律重载（wlPart=0 为"全部"模式，同样需要刷新释义/音标/频度）
        if (!self.data.isMastered) self._loadPart(self.data.wlPart)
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
      // ★ 修复（审计 UI域 G3）：删除重复的 setTimeout（原两个相同调用导致 _startQuickMarked 双执行、
      //   TTS 重音、第二次因 _quickLimit 已清零而以"全部"重建列表）
      setTimeout(function () { self3._startQuickMarked() }, 120)
    }
  },

  /** 已掌握模式（★ v2 修复：分页渲染，3000+ 词不再一次性 setData 卡顿） */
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

      this._allWords = masteredWords.map((w, i) => {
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
          // ★ 修复：原来写死 false —— 在「已掌握」列表里标记后，退出再进来又显示成未标记
          //   （标记其实还在 progress 里），此时再点一下反而会把标记取消掉。
          marked: !!(progress[w.id] && progress[w.id].marked),
          id: w.id,
          letter: ((w.word || '')[0] || '').toUpperCase()
        }
      })

      // ★ v2：只渲染首页（前 _MASTERED_PAGE 条），滚动到底加载更多（双列可变行高不适合固定行高虚拟列表）
      this._masteredPage = 0
      this._masteredLoadingMore = false
      const rendered = this._allWords.slice(0, _MASTERED_PAGE).map((w, ri) => Object.assign({}, w, { _realIdx: ri }))

      this.setData({
        bankName: ((plan && plan.bankName) || bank.name) + ' · 已掌握',
        partCount: 0, wlPart: 0, isMastered: true,
        words: rendered,
        masteredTotal: this._allWords.length,
        masteredRendered: rendered.length,
        scopeTotal: this._allWords.length
      })
      // 后台预加载已掌握单词的 tempURL
      // ★ 成本优化：只取播放链接（零 mp3 流量）——词表是浏览页，用户未必逐词听；
      //   mp3 落盘改由 playWord 在"用户真听过"后做（省云存储下行流量）。
      const masteredWordTexts = this._allWords.slice(0, 50).map(w => w.word).filter(Boolean)
      if (masteredWordTexts.length > 0) {
        const tts = require('../../services/ttsService')
        tts.prefetchTempUrls(masteredWordTexts, { skipDownload: true }).catch(() => {})
      }
    } catch (e) {
      console.error(e)
      wx.showToast({ title: '加载失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /** ★ v2：已掌握模式滚动到底 → 追加下一页 */
  onMasteredScrollLower() {
    // ★ 未学词模式：分页增量渲染（"全部"模式全量列表在 _scopeWords）
    if (!this.data.isMastered) {
      if (this._listLoadingMore) return
      var scope = this._scopeWords || []
      var cur = this.data.words || []
      if (cur.length >= scope.length) return
      this._listLoadingMore = true
      var more = scope.slice(cur.length, cur.length + _LIST_PAGE)
      this.setData({ words: cur.concat(more) })
      this._listLoadingMore = false
      if (this.data.showSyllables) this._enrichSyllables()
      return
    }
    if (this._masteredLoadingMore) return
    var all = this._allWords || []
    var rendered = this.data.words || []
    if (rendered.length >= all.length) return
    this._masteredLoadingMore = true
    var next = all.slice(rendered.length, rendered.length + _MASTERED_PAGE).map(function (w, ri) {
      return Object.assign({}, w, { _realIdx: rendered.length + ri })
    })
    // 保留已展开状态（open 字段在 _allWords 上）
    next.forEach(function (nw) {
      var src = all[nw._realIdx]
      if (src && src.open) nw.open = true
    })
    this.setData({ words: rendered.concat(next), masteredRendered: rendered.length + next.length })
    this._masteredLoadingMore = false
  },



  /** 切换份号：点"全部"（part=0）看所有份；再点当前选中的份也回到全部 */
  onPartTap(e) {
    const part = parseInt(e.currentTarget.dataset.part || '0')
    if (part === this.data.wlPart && part === 0) return
    this._loadPart(part === this.data.wlPart ? 0 : part)
    // ★ 跳转该份后收起份数列表
    if (this.data.partsExpanded) this.setData({ partsExpanded: false })
  },

  /** 份号栏展开/收起（省略号） */
  onToggleParts() {
    this.setData({ partsExpanded: !this.data.partsExpanded })
  },

  /** ★ 当前份不在折叠区时自动展开，确保能看到当前份 */
  _maybeExpandForCurrentPart() {
    if (this.data.wlPart > this.data.partLimit && !this.data.partsExpanded) {
      this.setData({ partsExpanded: true })
    }
  },

  /** ★ 右上角"速刷"：选模式 → 选数量 → 速刷 */
  onQuickPickPart() {
    var self = this
    wx.showActionSheet({
      itemList: ['速刷整份词', '速刷难词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked') {
          var progress = dataManager.getProgress(self._bankId)
          var scope = self.data.wlPart || 0
          var partWords = scope > 0 ? (self._allWords || []).filter(function (w) { return w.part === scope }) : (self._allWords || [])
          var hasMarked = false
          for (var i = 0; i < partWords.length; i++) {
            if (progress[partWords[i].id] && progress[partWords[i].id].marked) { hasMarked = true; break }
          }
          if (!hasMarked) { wx.showToast({ title: scope > 0 ? '当前份数暂无难词本单词' : '暂无难词本单词', icon: 'none' }); return }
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
    var part = this.data.wlPart || 0  // 0 = 全部份
    wx.showActionSheet({
      itemList: ['自测整份词', '自测难词'],
      success: function (res) {
        var mode = res.tapIndex === 0 ? 'all' : 'marked'
        if (mode === 'marked') {
          var progress = dataManager.getProgress(self._bankId)
          var partWords = part > 0 ? (self._allWords || []).filter(function (w) { return w.part === part }) : (self._allWords || [])
          var hasMarked = false
          for (var i = 0; i < partWords.length; i++) {
            if (progress[partWords[i].id] && progress[partWords[i].id].marked) { hasMarked = true; break }
          }
          if (!hasMarked) { wx.showToast({ title: part > 0 ? '当前份数暂无难词本单词' : '暂无难词本单词', icon: 'none' }); return }
        }
        self._showCountPicker(function (limit) {
          var url = '/pages/quicktest/quicktest?part=' + part + '&bankId=' + self._bankId
          if (part === 0) url += '&all=1'  // ★ 全部份自测：跨份取所有已学词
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

  /**
   * ★ 统一口径的「已认识」列表（两套数据取并集）
   *   1. 筛选/自测页标「认识」的词 → qb_filter_known_<bankId>（examEngine 写的）
   *   2. 学习页「上滑 = 已认识」的词 → progress[词].known（study / review 页写的）
   *   ★ 修复：原来这里只读第 1 种，所以"上滑标过的词在词表·已认识里根本看不到"。
   */
  _knownUnionList() {
    var byId = {}
    ;(this._allWords || []).forEach(function (w) { if (w && w.id) byId[w.id] = w })
    try {
      (dataManager.getUnknownWords(this._bankId) || []).forEach(function (w) {
        if (w && w.id && !byId[w.id]) byId[w.id] = w
      })
    } catch (e) {}
    var progress = {}
    try { progress = dataManager.getProgress(this._bankId) || {} } catch (e) {}

    var seen = {}
    var out = []
    // 1) 筛选页标「认识」的记录
    ;(this._loadKnownRecord() || []).forEach(function (rec) {
      if (!rec || !rec.word) return
      var k = String(rec.word).toLowerCase()
      if (seen[k]) return
      seen[k] = true
      out.push({
        id: rec.id, word: rec.word,
        phonetic: rec.phonetic || '', meaning: rec.meaning || '', t: rec.t || 0
      })
    })
    // 2) 学习页上滑归入「我认识的词」的词
    Object.keys(progress).forEach(function (wid) {
      var wp = progress[wid]
      if (!wp || !wp.known) return
      var src = byId[wid] || null
      var wd = (src && src.word) || ''
      if (!wd) return
      var k = String(wd).toLowerCase()
      if (seen[k]) return
      seen[k] = true
      out.push({
        id: wid, word: wd,
        phonetic: (src && src.phonetic) || '',
        meaning: (src && src.meaning) || '',
        t: wp.modifiedAt || 0
      })
    })
    out.sort(function (a, b) { return (b.t || 0) - (a.t || 0) })
    return out
  },

  /** 加载单词列表：part > 0 只加载该份，part = 0 加载全部份（"全部"模式） */
  _loadPart(part) {
    // ★ 「已认识」筛选：列表 = 筛选页记录 ∪ 学习页上滑归入的词（两套数据已打通）
    if (this.data.wlFilter === 'known') {
      var recs = this._knownUnionList()
      var bankMap = this._wordMap || {}
      var kProgress = dataManager.getProgress()
      var kIdx = 0
      var items = recs.map(function (rec) {
        var src = bankMap[rec.id] || null
        var parsed = parseMeaning(rec.meaning || (src && src.meaning) || '')
        kIdx += 1
        return {
          idx: kIdx,
          word: rec.word || (src && src.word) || '',
          phonetic: rec.phonetic || (src && src.phonetic) || '',
          syllables: (src && src.syllables) || '',
          frq: (src && src.frq) || 0,
          primary: parsed.primary, rest: parsed.rest, hasMore: parsed.hasMore, pos: parsed.pos,
          // ★ 修复：原来写死 false（同「已掌握」列表），重新进入会把真实标记显示成未标记
          open: false, marked: !!(kProgress[rec.id] && kProgress[rec.id].marked),
          id: rec.id, part: 0, letter: '', known: true, knownAt: rec.t || 0
        }
      })
      this._scopeWords = items
      this.setData({
        wlPart: part, words: items.slice(0, _LIST_PAGE),
        markedCount: 0, knownCount: items.length, scopeTotal: items.length
      })
      // ★ 只预取播放链接、不下载 mp3（与下方列表一致的成本策略）
      var perfCfg = getApp().globalData.perfConfig || { maxListItems: 999 }
      var kTexts = items.map(function (w) { return w.word }).filter(Boolean)
      var kCnt = Math.min(kTexts.length, perfCfg.maxListItems < 999 ? 10 : 50)
      if (kCnt > 0) {
        require('../../services/ttsService').prefetchTempUrls(kTexts.slice(0, kCnt), { skipDownload: true }).catch(function () {})
      }
      return
    }

    const progress = dataManager.getProgress()
    const partWords = part > 0 ? this._allWords.filter(w => w.part === part) : this._allWords
    let idx = 0
    let words = partWords.map((w) => {
      const parsed = parseMeaning(w.meaning || '')
      idx += 1
      const marked = !!(progress[w.id] && progress[w.id].marked)
      return {
        idx,
        word: w.word || '',
        phonetic: w.phonetic || '',
        syllables: w.syllables || '',  // ★ 音节划分模式用（无则切换时补全）
        frq: w.frq || (this._frqMap && this._frqMap[w.id]) || 0,
        primary: parsed.primary,
        rest: parsed.rest,
        hasMore: parsed.hasMore,
        pos: parsed.pos,
        open: false,
        marked,
        id: w.id,
        part: w.part,  // ★ 全部模式下显示份标签用
        letter: ((w.word || '')[0] || '').toUpperCase()
      }
    })
    // ★ 标记计数按当前范围（全部=跨份 / 单份=该份），与筛选无关
    const markedCount = words.filter(w => w.marked).length
    // ★ 标记筛选：只显示标记词，不再与未标记词混排
    if (this.data.wlFilter === 'marked') {
      words = words.filter(w => w.marked)
    }

    // ★ 分页渲染：全量列表存 _scopeWords，先渲染前 _LIST_PAGE 条，滚动到底增量追加
    //   （"全部"模式可能数千词，一次 setData 会逼近 1MB 上限且渲染卡死——表现为"点了没反应"）
    this._scopeWords = words
    const rendered = words.slice(0, _LIST_PAGE)
    this.setData({
      wlPart: part, words: rendered, markedCount: markedCount,
      knownCount: this._knownUnionList().length,    // ★ 与「已认识」筛选同口径（筛选页记录 ∪ 学习页上滑）
      scopeTotal: words.length
    })
    // ★ 音节划分模式开启时，为缺少音节数据的词补全
    if (this.data.showSyllables) this._enrichSyllables()
    // ★ 预加载限制：低端机型只预加载前10个（减少并发网络请求）
    //   ★ 成本优化：只取链接不下载 mp3（skipDownload）——词表浏览页不该预下载全部音频
    var perfConfig = getApp().globalData.perfConfig || { maxListItems: 999 }
    var wordTexts = words.map(function(w) { return w.word }).filter(Boolean)
    var preloadCount = Math.min(wordTexts.length, perfConfig.maxListItems < 999 ? 10 : 50)
    var preloadTexts = wordTexts.slice(0, preloadCount)
    if (preloadTexts.length > 0) {
      const tts = require('../../services/ttsService')
      tts.prefetchTempUrls(preloadTexts, { skipDownload: true }).catch(() => {})
    }
  },

  /** ★ 行右侧"标记/已标记"按钮：toggle progress.marked
   *  标记筛选下取消 → 该行从列表消失；其余场景就地更新按钮态（不重载、保留展开与滚动位置）
   */
  onToggleMarkRow(e) {
    const idx = parseInt(e.currentTarget.dataset.idx || '-1')
    const w = this.data.words[idx]
    if (!w || !w.id) return
    const progress = dataManager.getProgress()
    const wp = progress[w.id]
    if (wp) {
      wp.marked = !wp.marked
      wp.markedAt = wp.marked ? Date.now() : 0
      dataManager.saveProgress(progress)
    } else if (!w.marked) {
      // ★ 首次标记：未学词可能没有进度记录，自动创建（与学习页一致）
      progress[w.id] = { stage: 0, part: w.part, marked: true, markedAt: Date.now() }
      dataManager.saveProgress(progress)
    } else {
      return
    }
    const nowMarked = !w.marked
    // ★ 同步全量列表（分页渲染的数据源），避免后续翻页读到旧状态
    if (this._scopeWords && this._scopeWords[idx]) this._scopeWords[idx].marked = nowMarked
    if (this.data.wlFilter === 'marked' && !nowMarked) {
      this._loadPart(this.data.wlPart)
    } else {
      this.setData({
        ['words[' + idx + '].marked']: nowMarked,
        markedCount: Math.max(0, this.data.markedCount + (nowMarked ? 1 : -1))
      })
    }
  },

  /** 点击释义行：展开/收起（★ 兼容精准搜词结果——搜索时用 searchResults；已掌握模式用 _realIdx 定位 _allWords） */
  onExpand(e) {
    const idx = parseInt(e.currentTarget.dataset.idx || '-1')
    if (idx < 0) { this.onWordTap(e); return }
    // ★ v2：已掌握模式分页渲染——data.words 只是部分，用 _realIdx 定位全量 _allWords
    const realIdx = e.currentTarget.dataset.realIdx
    const masteredMode = this.data.isMastered && !this.data.searching
    if (masteredMode && realIdx !== undefined && realIdx !== '') {
      const all = this._allWords || []
      const ri = parseInt(realIdx)
      const item = all[ri]
      if (!item) return
      if (item.hasMore) {
        item.open = !item.open
        // 收起其他已展开项
        for (var ai = 0; ai < all.length; ai++) { if (ai !== ri && all[ai].open) all[ai].open = false }
        // 增量更新渲染列表中的对应行（_realIdx 匹配）
        var pathIdx = -1
        var rendered = this.data.words || []
        for (var ri2 = 0; ri2 < rendered.length; ri2++) {
          if (rendered[ri2]._realIdx === ri) { pathIdx = ri2; break }
        }
        if (pathIdx >= 0) {
          this.setData({ ['words[' + pathIdx + '].open']: item.open })
        } else {
          this.setData({ words: this.data.words.slice() })
        }
      } else {
        this.onWordTap(e)
      }
      return
    }
    const words = this.data.searching ? this.data.searchResults : this.data.words
    const item = words[idx]
    if (!item) return
    if (item.hasMore) {
      // ★ 展开当前，收起其他
      const updates = {}
      for (var i = 0; i < words.length; i++) {
        if (i !== idx && words[i].open) updates[(this.data.searching ? 'searchResults' : 'words') + '[' + i + '].open'] = false
      }
      updates[(this.data.searching ? 'searchResults' : 'words') + '[' + idx + '].open'] = !item.open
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

  /** ★ 切换音节划分显示模式（状态本地持久化） */
  onToggleSyllables() {
    var on = !this.data.showSyllables
    this.setData({ showSyllables: on })
    try { wx.setStorageSync('qb_wordlist_syllables', on) } catch (e) {}
    if (on) this._enrichSyllables()
  },

  /** ★ 为当前列表单词补音节数据（静态音节表 → 规则算法兜底，与学习页一致） */
  _enrichSyllables() {
    var sylMap = (getApp().globalData && getApp().globalData.syllablesMap) || {}
    var words = this.data.words
    var changed = false
    for (var i = 0; i < words.length; i++) {
      // ★ 只接受字符串音节数据（数字等异常值一律重算，避免 WXS 拆分崩溃导致单词不显示）
      if (typeof words[i].syllables !== 'string' || !words[i].syllables) {
        words[i].syllables = sylMap[words[i].word] || guessSyllables(words[i].word) || ''
        changed = true
      }
    }
    if (changed) this.setData({ words: words })
  },

  /** ★ 精准搜词：输入即时搜索当前词库全部单词（跨份；可搜英文单词或中文释义） */
  onSearchInput(e) {
    const raw = e.detail.value || ''
    this.setData({ searchKeyword: raw })
    const kw = raw.trim()
    if (!kw) {
      this.setData({ searching: false, searchResults: [] })
      this._loadPart(this.data.wlPart)
      return
    }
    const lower = kw.toLowerCase()
    const progress = dataManager.getProgress()
    const matched = (this._allWords || []).filter(w =>
      (w.word || '').toLowerCase().indexOf(lower) >= 0 ||
      (w.meaning || '').toLowerCase().indexOf(lower) >= 0
    ).slice(0, 100)   // ★ 限制结果数，避免大词库刷屏
    const results = matched.map((w, i) => {
      const parsed = parseMeaning(w.meaning || '')
      return {
        idx: i + 1,
        word: w.word || '',
        part: w.part || 1,
        phonetic: w.phonetic || '',
        syllables: w.syllables || '',
        primary: parsed.primary,
        rest: parsed.rest,
        hasMore: parsed.hasMore,
        pos: parsed.pos,
        marked: !!(progress[w.id] && progress[w.id].marked),
        id: w.id
      }
    })
    this.setData({ searching: true, searchResults: results })
  },

  /** ★ 清空搜索，恢复按份显示 */
  onSearchClear() {
    this.setData({ searchKeyword: '', searching: false, searchResults: [] })
    this._loadPart(this.data.wlPart)
  },

  /** 切换筛选：全部 / 标记 / 已认识 */
  onFilter(e) {
    const filter = e.currentTarget.dataset.filter || 'all'
    if (filter === this.data.wlFilter) return
    this.setData({ wlFilter: filter })
    this._loadPart(this.data.wlPart)
  },

  // ===== ★ 「已认识」记录（筛选时点「认识」的词）=====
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

  /** 行内「移出」：从记录里撤销该词（下次筛选会重新问到它） */
  onRemoveKnown(e) {
    const idx = parseInt(e.currentTarget.dataset.idx || '-1')
    const w = this.data.words[idx]
    if (!w || !w.known) return
    var self = this
    var recs = this._loadKnownRecord()
    var left = recs.filter(function (r) { return String(r.word || '').toLowerCase() !== String(w.word || '').toLowerCase() })
    if (left.length === recs.length) return
    this._saveKnownRecord(left)
    wx.showToast({ title: '已移出，下次筛选会重新问到', icon: 'none', duration: 1500 })
    // 就地更新列表与计数（不整表重载，保留滚动位置）
    var words = this.data.words.filter(function (x) { return x !== w })
    words.forEach(function (x, i) { x.idx = i + 1 })
    this._scopeWords = (this._scopeWords || []).filter(function (x) { return x !== w })
    this.setData({ words: words, knownCount: left.length, scopeTotal: this._scopeWords.length })
  },

  /** 清空全部「已认识」记录 */
  onClearKnown() {
    var self = this
    var n = this._loadKnownRecord().length
    if (!n) return
    wx.showModal({
      title: '清空「已认识」记录',
      content: '将清空 ' + n + ' 个已认识单词的记录，下次筛选会重新问到它们。确定吗？',
      confirmText: '清空',
      success: function (res) {
        if (!res.confirm) return
        self._saveKnownRecord([])
        wx.showToast({ title: '已清空', icon: 'success' })
        self._loadPart(self.data.wlPart)
      }
    })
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
          marked: !!(progress[w.id] && progress[w.id].marked)   // ★ 同上：恢复真实标记
        }
      })
    } else {
      const scope = this.data.wlPart || 0
      const rawWords = scope > 0 ? this._allWords.filter(w => w.part === scope) : this._allWords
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
      // ★ 只保留已学过的单词（stage>0，审计 S2：仅存在性会把 stage:0 未学词混入）
      list = list.filter(item => progress[item.id] && progress[item.id].stage > 0)
    }

    if (filter === 'marked') {
      list = list.filter(w => w.marked)
    }

    // ★ 已学单词为 0 时提示
    if (list.length === 0) {
      wx.showToast({ title: filter === 'marked' ? '当前份数暂无难词本单词' : '暂无已学单词，请先学习', icon: 'none' })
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
      wx.showToast({ title: filter === 'marked' ? '没有难词本单词' : '没有单词', icon: 'none' })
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
      wx.showToast({ title: '暂无难词本单词', icon: 'none' })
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
      quickTitle: '难词 · 速刷 ' + list.length + ' 词'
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
