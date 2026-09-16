/**
 * 选词页面 — 三级筛选重构
 * ─────────────────────────────
 * ★ 一级：今日所学 | 各词库（四级/考研/...）
 * ★ 二级：第1份 | 第2份 | ...（仅词库模式，默认选中当前份）
 * ★ 三级：全部单词 | 标记词（仅词库模式）
 * ★ 数据来源：dataManager
 * ★ 回传：prevPage.onWordPickerResult(selectedWords)
 */

// ====== 虚拟列表常量 ======
var ITEM_RPX = 120            // 每行固定高度（rpx），与 wxss 一致
var BUFFER_ROWS = 8           // 上下缓冲行数，猛滑时不露白
var dataManager = require('../../services/dataManager')
var contextPool = require('../../utils/contextPool')
var bankStorage = require('../../utils/bankStorage')

Page({
  data: {
    searchText: '',
    tabList: [],
    activeTab: '',
    partList: [],
    activePart: 0,
    subFilter: 'all',
    visibleList: [],          // 虚拟列表：当前可见窗口的单词（含 vIndex 真实下标）
    total: 0,                 // 过滤后总词数（撑高度用）
    startIndex: 0,            // 可见窗口起始下标
    itemHeight: 60,           // 每行 px 高度（onLoad 按屏宽换算）
    scrollTop: 0,             // 滚动位置
    selectedCount: 0,
    poolMode: false,             // ★ 是否显示"标为语境未掌握"按钮（仅 practice 模式）
    safeAreaBottom: 0,
    emptyHint: '',
    meaningsHidden: false        // ★ 点释义全局遮蔽/显示（true=全部隐藏，显示 ·····）
  },

  _allWords: [],
  _filteredWords: [],
  _viewHeight: 600,           // 列表区可视高度（px）
  _scrollTop: 0,
  _selectedSet: {},
  _casingMap: {},        // ★ wordLower -> 原始词形（跨词库/跨 tab 回传保真用）
  _bankPools: {},        // ★ 词池（语境未掌握）：bankId -> { wordLower:true }，practice 模式按词库缓存
  _banks: [],            // ★ practice 跨词库版：允许选择的词库白名单
  _multiPractice: false, // ★ practice 跨词库版标志（有白名单、无单一 bankId）
  _mode: 'normal',       // 'normal'（AI短文）| 'practice'（语境练习场）
  _bankId: '',           // practice 单词库版限定的词库

  onLoad() {
    var app = getApp()
    var data = (app.globalData && app.globalData._wordPickerData) || {}
    var prevSelected = data.selectedWords || []
    this._selectedSet = {}
    prevSelected.forEach(function (w) {
      if (w) this._selectedSet[w.toLowerCase()] = true
    }.bind(this))

    // ★ 语境练习场模式：
    //   - 单词库版：mode='practice' + bankId（原有行为）
    //   - 跨词库版：mode='practice' + banks 白名单（词库可多选，逐词按所属词库标词池）
    this._mode = data.mode || 'normal'
    this._bankId = data.bankId || ''
    this._banks = (Array.isArray(data.banks) ? data.banks : []).filter(function (b) { return !!b })
    this._multiPractice = (this._mode === 'practice') && !this._bankId && this._banks.length > 0

    // ★ 词形归一映射：跨词库选中词可能来自不同 tab，用调用方传入的全量词表还原原始词形
    //   （onConfirm 只遍历当前 tab 的 _allWords，会漏掉其它 tab 选中的词 → 丢失大小写）
    this._casingMap = {}
    if (Array.isArray(data.allWords)) {
      var casingMap = this._casingMap
      data.allWords.forEach(function (aw) {
        if (aw && aw.word) {
          var lower = aw.word.toLowerCase()
          if (!casingMap[lower]) casingMap[lower] = aw.word
        }
      })
    }

    // ★ 词池（语境未掌握）：仅 practice 模式加载。按词库各自建立池集合缓存：
    //   池成员判断 / 标词写入都按"该词所属词库"独立（跨词库选词时每个词标进自己的词库池）
    this._bankPools = {}
    if (this._mode === 'practice') {
      var self = this
      var poolBanks = this._banks && this._banks.length ? this._banks : (this._bankId ? [this._bankId] : [])
      poolBanks.forEach(function (bk) {
        // ★ 进入选词页时把标记词增量同步进池（只加不删，幂等）
        contextPool.seedMarkedWords(bk, dataManager.getMarkedWords(bk))
        var ps = {}
        contextPool.getPoolWords(bk).forEach(function (w) { if (w) ps[(w || '').toLowerCase()] = true })
        self._bankPools[bk] = ps
      })
    }

    var safeBottom = 0
    var itemPx = 60
    var viewH = 600
    try {
      var sys = wx.getSystemInfoSync()
      safeBottom = sys.safeArea ? (sys.screenHeight - sys.safeArea.bottom) : 0
      // rpx → px：750rpx = 屏幕宽度(px)
      itemPx = Math.round(ITEM_RPX * sys.windowWidth / 750)
      // 列表区可视高 ≈ 窗口高度 - 顶部固定区估算（搜索+tab+批量栏）
      viewH = sys.windowHeight - 180
      if (viewH < 200) viewH = sys.windowHeight * 0.6
    } catch (e) {}
    this._viewHeight = viewH
    this.setData({ safeAreaBottom: safeBottom, itemHeight: itemPx, poolMode: (this._mode === 'practice') })

    this._buildTabList()
  },

  onUnload() {
    var app = getApp()
    if (app.globalData) delete app.globalData._wordPickerData
  },

  // ====== 范围 & 词池辅助 ======

  /** ★ 本次列表涉及的词库计划：
   *   bankId 传入 → 单库；否则跨词库版只返回白名单（_banks），AI短文普通模式返回全部学习计划 */
  _scopePlans(bankId) {
    if (bankId) return [{ bankId: bankId }]
    var plans = dataManager.getAllStudyPlans()
    if (this._banks && this._banks.length) {
      var allow = {}
      this._banks.forEach(function (b) { allow[b] = true })
      plans = plans.filter(function (p) { return !!allow[p.bankId] })
    }
    return plans
  },

  /** ★ 某词是否在其所属词库的语境未掌握池中 */
  _inPoolOf(bankId, word) {
    var bk = bankId || ''
    var set = this._bankPools[bk]
    return !!(set && set[(word || '').toLowerCase()])
  },

  // ====== 一级菜单 ======

  _buildTabList() {
    var self = this
    var tabList = []
    var isSinglePractice = (self._mode === 'practice' && !!self._bankId && !self._multiPractice)

    if (isSinglePractice) {
      // ★ 语境练习场·单词库模式：三个固定入口，数据限定在当前词库
      var todayCount = self._countTodayWords(self._bankId)
      tabList.push({ key: 'today', label: '今日所学', count: todayCount })

      var allCount = self._countBankLearned(self._bankId)
      tabList.push({ key: 'all', label: '全部单词', count: allCount })

      var markedCount = self._countMarkedWords(self._bankId)
      tabList.push({ key: 'marked', label: '难词本', count: markedCount })

      var knownCount = self._countKnownWords(self._bankId)
      tabList.push({ key: 'known', label: '我认识的词', count: knownCount })
    } else {
      // 普通模式（AI短文）/ 语境练习场·跨词库模式：今日所学 + 各词库（词库 tab 展示该词库全部单词，已学在前）
      var todayCount2 = self._countTodayWords()
      tabList.push({ key: 'today', label: '今日所学', count: todayCount2 })

      var knownAll = self._countKnownWords('')
      tabList.push({ key: 'known', label: '我认识的词', count: knownAll })

      var plans = self._scopePlans('')
      plans.forEach(function (p) {
        var bankId = p.bankId
        var bankName = (p.plan && p.plan.bankName) || bankId
        // ★ tab 计数 = 词库全部单词数（与 tab 打开后的列表口径一致）
        var fullCount = 0
        try {
          var bankObj = bankStorage.readBank(bankId)
          fullCount = (bankObj && bankObj.words && bankObj.words.length) || 0
        } catch (e) {}
        tabList.push({ key: 'bank_' + bankId, label: bankName, count: fullCount, bankId: bankId })
      })
    }

    self.setData({ tabList: tabList })
    if (tabList.length > 0) self._switchTab(tabList[0].key)
  },

  _countTodayWords(bankId) {
    var plans = this._scopePlans(bankId)
    var now = new Date()
    var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    var todayEnd = todayStart + 86400000 - 1
    var count = 0
    for (var i = 0; i < plans.length; i++) {
      var progress = dataManager.getProgress(plans[i].bankId)
      for (var wordId in progress) {
        var wp = progress[wordId]
        if (!wp) continue
        var ts = wp.firstStudyAt || wp.lastReviewedAt
        if (ts && ts >= todayStart && ts <= todayEnd) count++
      }
    }
    return count
  },

  _countMarkedWords(bankId) {
    var plans = this._scopePlans(bankId)
    var count = 0
    for (var i = 0; i < plans.length; i++) {
      var progress = dataManager.getProgress(plans[i].bankId)
      for (var wordId in progress) {
        if (progress[wordId] && progress[wordId].marked) count++
      }
    }
    return count
  },

  _countKnownWords(bankId) {
    var plans = this._scopePlans(bankId)
    var count = 0
    for (var i = 0; i < plans.length; i++) {
      var progress = dataManager.getProgress(plans[i].bankId)
      for (var wordId in progress) {
        if (progress[wordId] && progress[wordId].known) count++
      }
    }
    return count
  },

  /** ★ 我认识的词：学习页点「斩」归入的词（wp.known = true） */
  _loadKnownWords(bankId) {
    var self = this
    var plans = this._scopePlans(bankId)
    var words = []
    plans.forEach(function (p) {
      var bk = p.bankId
      var progress = dataManager.getProgress(bk)
      var wordMap = {}
      try {
        var bankObj = bankStorage.readBank(bk)
        ;((bankObj && bankObj.words) || []).forEach(function (w) { wordMap[w.id] = w })
      } catch (e) {}
      try {
        ;(dataManager.getUnknownWords(bk) || []).forEach(function (w) { if (!wordMap[w.id]) wordMap[w.id] = w })
      } catch (e) {}
      for (var wordId in progress) {
        var wp = progress[wordId]
        if (!wp || !wp.known) continue
        var w = wordMap[wordId]
        if (!w) continue
        words.push({
          word: w.word,
          meaning: w.meaning || '',
          phonetic: w.phonetic || '',
          known: true,
          selected: !!self._selectedSet[(w.word || '').toLowerCase()],
          inPool: self._inPoolOf(bk, w.word),
          frq: w.frq || 3,
          sortTime: wp.firstStudyAt || 0,
          _bank: bk
        })
      }
    })
    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  _countBankLearned(bankId) {
    var progress = dataManager.getProgress(bankId)
    var count = 0
    for (var wordId in progress) {
      if (progress[wordId] && progress[wordId].stage >= 1) count++
    }
    return count
  },

  onTabTap(e) {
    this._switchTab(e.currentTarget.dataset.key)
  },

  _switchTab(key) {
    this.setData({ activeTab: key, activePart: 0, partList: [], subFilter: 'all', searchText: '' })

    if (key === 'today') {
      // 单库/跨库都交给 scope（跨库=今日所学聚合多个词库；单库=仅该词库）
      this._loadTodayWords(this._mode === 'practice' && !this._multiPractice ? this._bankId : '')
    } else if (key === 'all') {
      this._loadAllBankWords(this._bankId)
    } else if (key === 'marked') {
      this._loadMarkedWords(this._mode === 'practice' && !this._multiPractice ? this._bankId : '')
    } else if (key === 'known') {
      this._loadKnownWords(this._mode === 'practice' && !this._multiPractice ? this._bankId : '')
    } else if (key.indexOf('bank_') === 0) {
      this._openBankTab(key.substring(5))
    }
  },

  /** ★ 词库 tab：读该词库分份计划，生成「第 N 份」二级菜单，默认落在当前学习的份 */
  _openBankTab(bankId) {
    this._activeBankTab = bankId
    var plan = dataManager.getStudyPlan(bankId)
    var partCount = (plan && plan.partCount) || 0
    var currentPart = (plan && plan.currentPart) || 0
    var plist = []
    if (partCount > 0) {
      plist.push({ part: 0, label: '全部' })
      for (var i = 1; i <= partCount; i++) plist.push({ part: i, label: '第' + i + '份' })
    }
    this.setData({ partList: plist, activePart: currentPart })
    this._loadBankAllWords(bankId, currentPart)
  },

  /** ★ 点份数：只看这一份的词（0 = 全部） */
  onPartTap(e) {
    var part = parseInt(e.currentTarget.dataset.part) || 0
    if (!this._activeBankTab) return
    this.setData({ activePart: part })
    this._loadBankAllWords(this._activeBankTab, part)
  },

  // ====== 今日所学 ======

  _loadTodayWords(bankId) {
    var self = this
    var plans = this._scopePlans(bankId)
    var now = new Date()
    var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    var todayEnd = todayStart + 86400000 - 1
    var words = []

    plans.forEach(function (p) {
      var bk = p.bankId
      var progress = dataManager.getProgress(bk)
      var unknownWords = dataManager.getUnknownWords(bk) || []
      var wordMap = {}
      unknownWords.forEach(function (w) { wordMap[w.id] = w })

      for (var wordId in progress) {
        var wp = progress[wordId]
        if (!wp) continue
        var ts = wp.firstStudyAt || wp.lastReviewedAt
        if (!ts || ts < todayStart || ts > todayEnd) continue
        var w = wordMap[wordId]
        if (!w) continue
        words.push({
          word: w.word,
          meaning: w.meaning || '',
          phonetic: w.phonetic || '',
          marked: !!(wp.marked),
          selected: !!self._selectedSet[(w.word || '').toLowerCase()],
          inPool: self._inPoolOf(bk, w.word),
          frq: w.frq || 3,
          sortTime: ts,
          _bank: bk     // ★ 所属词库（标词池/池状态判断用）
        })
      }
    })

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  // ====== 全部单词（当前词库所有已学单词）======

  _loadAllBankWords(bankId) {
    var self = this
    var progress = dataManager.getProgress(bankId)
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var wordMap = {}
    unknownWords.forEach(function (w) { wordMap[w.id] = w })
    var words = []

    for (var wordId in progress) {
      var wp = progress[wordId]
      if (!wp || wp.stage < 1) continue
      var w = wordMap[wordId]
      if (!w) continue
      words.push({
        word: w.word,
        meaning: w.meaning || '',
        phonetic: w.phonetic || '',
        marked: !!(wp.marked),
        selected: !!self._selectedSet[(w.word || '').toLowerCase()],
        inPool: self._inPoolOf(bankId, w.word),
        frq: w.frq || 3,
        sortTime: wp.firstStudyAt || 0,
        _bank: bankId     // ★ 所属词库（标词池/池状态判断用）
      })
    }

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  // ====== 标记词 ======

  _loadMarkedWords(bankId) {
    var self = this
    var plans = this._scopePlans(bankId)
    var words = []

    plans.forEach(function (p) {
      var bk = p.bankId
      var progress = dataManager.getProgress(bk)
      var unknownWords = dataManager.getUnknownWords(bk) || []
      var wordMap = {}
      unknownWords.forEach(function (w) { wordMap[w.id] = w })

      for (var wordId in progress) {
        var wp = progress[wordId]
        if (!wp || !wp.marked) continue
        var w = wordMap[wordId]
        if (!w) continue
        words.push({
          word: w.word,
          meaning: w.meaning || '',
          phonetic: w.phonetic || '',
          marked: true,
          selected: !!self._selectedSet[(w.word || '').toLowerCase()],
          inPool: self._inPoolOf(bk, w.word),
          frq: w.frq || 3,
          sortTime: wp.markedAt || wp.firstStudyAt || 0,
          _bank: bk     // ★ 所属词库（标词池/池状态判断用）
        })
      }
    })

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  // ====== 词库 → 份数标签 ======

  /** ★ 词库 tab：加载单词 —— partNo=0 显示全部；partNo>0 只看属于该份的词
   *  排序：标记词置顶 → 已学在前 → 按份号升序(第1份→第N份) → 同份内高频在前 → 未学词按高频在前 */
  _loadBankAllWords(bankId, partNo) {
    var self = this
    partNo = partNo || 0
    var progress = dataManager.getProgress(bankId)
    var build = function (bankWords) {
      var list = []
      ;(bankWords || []).forEach(function (w) {
        if (!w || !w.word) return
        var wp = progress[w.id]
        var lower = (w.word || '').toLowerCase()
        // ★ 选中某份时，只显示属于该份的词（分份记录在 progress[id].part）
        if (partNo > 0 && (!wp || (wp.part || 0) !== partNo)) return
        list.push({
          word: w.word,
          meaning: w.meaning || '',
          phonetic: w.phonetic || '',
          marked: !!(wp && wp.marked),
          selected: !!self._selectedSet[lower],
          inPool: self._inPoolOf(bankId, w.word),
          sortTime: (wp && wp.firstStudyAt) || 0,
          frq: w.frq || 3,                     // 考频：1 高 / 2 中 / 3 低
          _part: (wp && wp.part) || 0,         // 分份号（0 = 尚未分份）
          _learned: !!(wp && wp.stage >= 1),   // 是否已学
          _bank: bankId                        // ★ 所属词库（标词池/池状态判断用）
        })
      })
      list.sort(function (a, b) {
        var am = a.marked ? 1 : 0, bm = b.marked ? 1 : 0
        if (am !== bm) return bm - am
        var al = a._learned ? 1 : 0, bl = b._learned ? 1 : 0
        if (al !== bl) return bl - al
        if (al && bl) {
          var pa = a._part > 0 ? a._part : 999
          var pb = b._part > 0 ? b._part : 999
          if (pa !== pb) return pa - pb
        }
        if (a.frq !== b.frq) return a.frq - b.frq
        return a.word.toLowerCase() < b.word.toLowerCase() ? -1 : 1
      })
      self._allWords = list
      self._updateDisplay()
    }
    // 词库全量以 bankStorage 缓存为准（getUnknownWords 可能不含已掌握词）
    try {
      var bankObj = bankStorage.readBank(bankId)
      if (bankObj && bankObj.words && bankObj.words.length) { build(bankObj.words); return }
    } catch (e) {}
    build(dataManager.getUnknownWords(bankId) || [])
  },

  // ====== 更新显示 ======

  _updateDisplay() {
    var search = (this.data.searchText || '').toLowerCase().trim()
    var filtered = []
    for (var i = 0; i < this._allWords.length; i++) {
      var item = this._allWords[i]
      if (search && item.word.toLowerCase().indexOf(search) < 0) continue
      filtered.push(item)
    }

    this._filteredWords = filtered
    this._scrollTop = 0

    // ★ 已选数从全局 _selectedSet 统计（跨 Tab/份数勾选也计入，与回传口径一致）
    var selectedCount = Object.keys(this._selectedSet).length

    var emptyHint = ''
    if (filtered.length === 0) {
      if (this.data.activeTab === 'today') emptyHint = '今天还没有学习单词'
      else if (this.data.subFilter === 'marked') emptyHint = '该份暂无难词本单词'
      else emptyHint = '该词库暂无单词'
    }

    this._selectedCount = selectedCount
    this.setData({ total: filtered.length, selectedCount: selectedCount, scrollTop: 0, emptyHint: emptyHint })
    this._renderWindow()
  },

  // ====== 虚拟列表：根据滚动位置算出可见窗口 ======
  onListScroll(e) {
    var top = e.detail.scrollTop || 0
    // 避免微小滚动频繁 setData（>1px 才重算）
    if (Math.abs(top - this._scrollTop) < this.data.itemHeight * 0.5) return
    this._scrollTop = top
    this._renderWindow()
  },

  _renderWindow() {
    var filtered = this._filteredWords
    if (filtered.length === 0) { this.setData({ startIndex: 0, visibleList: [], padTop: 0, padBottom: 0 }); return }
    var itemH = this.data.itemHeight || 60
    var viewH = this._viewHeight || 600
    var start = Math.max(0, Math.floor(this._scrollTop / itemH) - BUFFER_ROWS)
    var visibleCount = Math.ceil(viewH / itemH) + BUFFER_ROWS * 2
    var end = Math.min(filtered.length, start + visibleCount)
    var visible = []
    for (var i = start; i < end; i++) {
      var it = filtered[i]
      // 给可见项打上真实下标 vIndex，勾选时用它映射回 _filteredWords
      var frqNum = it.frq || it._frq || 3
      visible.push({ word: it.word, meaning: it.meaning, marked: it.marked, selected: it.selected, inPool: it.inPool, vIndex: i, frq: frqNum, frqText: frqNum === 1 ? '高频' : (frqNum === 2 ? '中频' : '低频'), frqCls: frqNum === 1 ? 'f-high' : (frqNum === 2 ? 'f-mid' : 'f-low') })
    }
    // ★ padding 撑高：顶部 padding = 已滚过高度，底部 padding = 剩余高度。
    //   不用超大 spacer/transform，渲染层只持有可见行，setData 不随词库总量变慢。
    var padTop = start * itemH
    var padBottom = Math.max(0, (filtered.length - end) * itemH)
    this.setData({ startIndex: start, visibleList: visible, padTop: padTop, padBottom: padBottom })
  },

  // ====== 搜索（防抖 300ms）======

  onSearch(e) {
    this.setData({ searchText: e.detail.value })
    // ★ 防抖：避免快速输入时频繁重新渲染
    if (this._searchTimer) clearTimeout(this._searchTimer)
    var self = this
    this._searchTimer = setTimeout(function () {
      self._updateDisplay()
    }, 300)
  },

  onClearSearch() {
    if (this._searchTimer) clearTimeout(this._searchTimer)
    this.setData({ searchText: '' })
    this._updateDisplay()
  },

  // ====== 勾选 ======

  /** ★ 点释义：全局切换 遮住/显示 所有单词的释义（不用去顶部找开关） */
  onToggleMeanings() {
    this.setData({ meaningsHidden: !this.data.meaningsHidden })
  },

  onToggleWord(e) {
    // ★ 虚拟列表版：wxml 传 vidx（_filteredWords 真实下标）
    //   visibleList 是 _renderWindow 生成的拷贝对象，与 _filteredWords 不共享引用：
    //   - 视图：setData 路径更新 visibleList[可见位置].selected
    //   - 数据源：手动改 _filteredWords[vidx].selected（供滚动重渲染/全选/回传读取）
    var vidx = parseInt(e.currentTarget.dataset.vidx)
    var item = this._filteredWords && this._filteredWords[vidx]
    if (!item || isNaN(vidx)) return

    var nowSelected = !item.selected
    var wordLower = item.word.toLowerCase()
    if (nowSelected) this._selectedSet[wordLower] = true
    else delete this._selectedSet[wordLower]

    this._selectedCount = (this._selectedCount || 0) + (nowSelected ? 1 : -1)

    // 可见窗口内的位置 = 真实下标 - 窗口起始下标（不在窗口内则不更新视图，滚动到时会带上最新值）
    var updateData = { selectedCount: this._selectedCount }
    var visiblePos = vidx - (this.data.startIndex || 0)
    if (visiblePos >= 0 && visiblePos < (this.data.visibleList || []).length) {
      updateData['visibleList[' + visiblePos + '].selected'] = nowSelected
    }
    this.setData(updateData)
    item.selected = nowSelected  // 同步数据源（拷贝对象，不触发 diff 问题）
  },

  // ====== 标为语境未掌握（词池）======
  // ★ practice 模式可用（单词库限定 / 跨词库皆可）；按词条所属词库加入/移出词池
  onTogglePool(e) {
    if (this._mode !== 'practice') return
    var vidx = parseInt(e.currentTarget.dataset.vidx)
    var item = this._filteredWords && this._filteredWords[vidx]
    if (!item || isNaN(vidx)) return
    var word = item.word
    var wordLower = (word || '').toLowerCase()
    var bank = item._bank || this._bankId || ''   // ★ 词所属词库（跨词库时各词独立落池）
    if (!bank) {
      wx.showToast({ title: '无法标记（缺少词库）', icon: 'none' })
      return
    }
    var nowInPool = !this._inPoolOf(bank, word)
    if (nowInPool) contextPool.addWord(bank, word)
    else contextPool.removeWord(bank, word)
    // 同步内存池集合（保证切 Tab / 滚动重渲染后状态一致）
    if (!this._bankPools[bank]) this._bankPools[bank] = {}
    if (nowInPool) this._bankPools[bank][wordLower] = true
    else delete this._bankPools[bank][wordLower]
    item.inPool = nowInPool
    var updateData = {}
    var visiblePos = vidx - (this.data.startIndex || 0)
    if (visiblePos >= 0 && visiblePos < (this.data.visibleList || []).length) {
      updateData['visibleList[' + visiblePos + '].inPool'] = nowInPool
    }
    this.setData(updateData)
    wx.showToast({ title: nowInPool ? '已加入语境未掌握词池' : '已移出词池', icon: 'none' })
  },

  // ====== 批量操作 ======

  onSelectAll() {
    this._batchSetSelected(true)
  },

  onClearAll() {
    this._batchSetSelected(false)
  },

  _batchSetSelected(target) {
    // ★ 虚拟列表：批量改 _filteredWords 选中态，再重渲染可见窗口拿到最新选中态
    for (var i = 0; i < this._filteredWords.length; i++) {
      var w = this._filteredWords[i]
      w.selected = target
      if (target) this._selectedSet[w.word.toLowerCase()] = true
      else delete this._selectedSet[w.word.toLowerCase()]
    }
    // ★ 已选数从全局 _selectedSet 统计（跨 Tab 口径一致）
    var selectedCount = Object.keys(this._selectedSet).length
    this._selectedCount = selectedCount
    this.setData({ selectedCount: selectedCount })
    this._renderWindow()
  },

  // 分批加载已废弃：虚拟列表按需渲染可见窗口，无需 onLoadMore

  // ====== 确定回传 ======

  onConfirm() {
    // ★ 词表映射：优先用调用方传入的全量词表（跨词库/跨 tab 都能还原词形），
    //   再补当前 tab 词表（O(n)，避免万级词库 + 大量勾选时卡顿）
    var wordMap = {}
    var lowerKeys = Object.keys(this._casingMap || {})
    for (var ci = 0; ci < lowerKeys.length; ci++) {
      wordMap[lowerKeys[ci]] = this._casingMap[lowerKeys[ci]]
    }
    for (var i = 0; i < this._allWords.length; i++) {
      var w = this._allWords[i].word
      var lw = w.toLowerCase()
      if (!wordMap[lw]) wordMap[lw] = w
    }
    var selectedWords = []
    for (var key in this._selectedSet) {
      if (this._selectedSet[key]) {
        selectedWords.push(wordMap[key] || key)
      }
    }

    var pages = getCurrentPages()
    if (pages.length >= 2) {
      var prevPage = pages[pages.length - 2]
      if (prevPage && typeof prevPage.onWordPickerResult === 'function') {
        prevPage.onWordPickerResult(selectedWords)
      }
    }
    wx.navigateBack()
  }
})
