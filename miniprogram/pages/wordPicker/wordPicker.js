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
    emptyHint: ''
  },

  _allWords: [],
  _filteredWords: [],
  _viewHeight: 600,           // 列表区可视高度（px）
  _scrollTop: 0,
  _selectedSet: {},
  _poolSet: {},          // ★ 词池（语境未掌握）词集合，仅 practice 模式使用
  _mode: 'normal',       // 'normal'（AI短文）| 'practice'（语境练习场）
  _bankId: '',           // practice 模式下限定的词库

  onLoad() {
    var app = getApp()
    var data = (app.globalData && app.globalData._wordPickerData) || {}
    var prevSelected = data.selectedWords || []
    this._selectedSet = {}
    prevSelected.forEach(function (w) {
      if (w) this._selectedSet[w.toLowerCase()] = true
    }.bind(this))

    // ★ 语境练习场模式：限定词库
    this._mode = data.mode || 'normal'
    this._bankId = data.bankId || ''
    // ★ 词池（语境未掌握）：仅 practice 模式（有明确 bankId）才加载
    this._poolSet = {}
    if (this._mode === 'practice' && this._bankId) {
      // ★ 进入选词页时把标记词增量同步进池（只加不删，幂等）
      contextPool.seedMarkedWords(this._bankId, dataManager.getMarkedWords(this._bankId))
      var poolWords = contextPool.getPoolWords(this._bankId)
      var ps = {}
      poolWords.forEach(function (w) { if (w) ps[(w || '').toLowerCase()] = true })
      this._poolSet = ps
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
    this.setData({ safeAreaBottom: safeBottom, itemHeight: itemPx, poolMode: (this._mode === 'practice' && !!this._bankId) })

    this._buildTabList()
  },

  onUnload() {
    var app = getApp()
    if (app.globalData) delete app.globalData._wordPickerData
  },

  // ====== 一级菜单 ======

  _buildTabList() {
    var self = this
    var tabList = []

    if (self._mode === 'practice' && self._bankId) {
      // ★ 语境练习场模式：三个固定入口，数据限定在当前词库
      var todayCount = self._countTodayWords(self._bankId)
      tabList.push({ key: 'today', label: '今日所学', count: todayCount })

      var allCount = self._countBankLearned(self._bankId)
      tabList.push({ key: 'all', label: '全部单词', count: allCount })

      var markedCount = self._countMarkedWords(self._bankId)
      tabList.push({ key: 'marked', label: '标记词', count: markedCount })
    } else {
      // 正常模式：今日所学 + 各词库
      var todayCount2 = self._countTodayWords()
      tabList.push({ key: 'today', label: '今日所学', count: todayCount2 })

      var plans = dataManager.getAllStudyPlans()
      plans.forEach(function (p) {
        var bankId = p.bankId
        var bankName = (p.plan && p.plan.bankName) || bankId
        var count = self._countBankLearned(bankId)
        if (count > 0) {
          tabList.push({ key: 'bank_' + bankId, label: bankName, count: count, bankId: bankId })
        }
      })
    }

    self.setData({ tabList: tabList })
    if (tabList.length > 0) self._switchTab(tabList[0].key)
  },

  _countTodayWords(bankId) {
    var plans = bankId ? [{ bankId: bankId }] : dataManager.getAllStudyPlans()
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
    var plans = bankId ? [{ bankId: bankId }] : dataManager.getAllStudyPlans()
    var count = 0
    for (var i = 0; i < plans.length; i++) {
      var progress = dataManager.getProgress(plans[i].bankId)
      for (var wordId in progress) {
        if (progress[wordId] && progress[wordId].marked) count++
      }
    }
    return count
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
      this._loadTodayWords(this._mode === 'practice' ? this._bankId : '')
    } else if (key === 'all') {
      this._loadAllBankWords(this._bankId)
    } else if (key === 'marked') {
      this._loadMarkedWords(this._mode === 'practice' ? this._bankId : '')
    } else if (key.indexOf('bank_') === 0) {
      var bankId = key.substring(5)
      this._loadBankParts(bankId)
    }
  },

  // ====== 今日所学 ======

  _loadTodayWords(bankId) {
    var self = this
    var plans = bankId ? [{ bankId: bankId }] : dataManager.getAllStudyPlans()
    var now = new Date()
    var todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    var todayEnd = todayStart + 86400000 - 1
    var words = []

    plans.forEach(function (p) {
      var bankId = p.bankId
      var progress = dataManager.getProgress(bankId)
      var unknownWords = dataManager.getUnknownWords(bankId) || []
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
          inPool: !!self._poolSet[(w.word || '').toLowerCase()],
          sortTime: ts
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
        inPool: !!self._poolSet[(w.word || '').toLowerCase()],
        sortTime: wp.firstStudyAt || 0
      })
    }

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  // ====== 标记词 ======

  _loadMarkedWords(bankId) {
    var self = this
    var plans = bankId ? [{ bankId: bankId }] : dataManager.getAllStudyPlans()
    var words = []

    plans.forEach(function (p) {
      var bankId = p.bankId
      var progress = dataManager.getProgress(bankId)
      var unknownWords = dataManager.getUnknownWords(bankId) || []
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
          inPool: !!self._poolSet[(w.word || '').toLowerCase()],
          sortTime: wp.markedAt || wp.firstStudyAt || 0
        })
      }
    })

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
  },

  // ====== 词库 → 份数标签 ======

  _loadBankParts(bankId) {
    var self = this
    var plan = dataManager.getStudyPlan(bankId)
    var partCount = (plan && plan.partCount) || 10
    var currentPart = (plan && plan.currentPart) || 1
    var progress = dataManager.getProgress(bankId)
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var partList = []

    for (var p = 1; p <= Math.min(currentPart, partCount); p++) {
      var count = 0
      for (var i = 0; i < unknownWords.length; i++) {
        var w = unknownWords[i]
        if (w.part === p) {
          var wp = progress[w.id]
          if (wp && wp.stage >= 1) count++
        }
      }
      if (count > 0) {
        partList.push({ part: p, label: '第' + p + '份', count: count })
      }
    }

    self.setData({ partList: partList })

    // ★ 默认选中用户当前正在学习的那一份
    var defaultPart = currentPart
    var found = false
    for (var j = 0; j < partList.length; j++) {
      if (partList[j].part === defaultPart) { found = true; break }
    }
    if (!found && partList.length > 0) defaultPart = partList[0].part

    if (partList.length > 0) {
      self._switchPart(defaultPart, bankId)
    } else {
      self._allWords = []
      self._updateDisplay()
    }
  },

  // ====== 切换份 ======

  onPartTap(e) {
    var part = parseInt(e.currentTarget.dataset.part)
    var bankId = this.data.activeTab.substring(5)
    this._switchPart(part, bankId)
  },

  _switchPart(part, bankId) {
    this.setData({ activePart: part, subFilter: 'all' })
    this._loadBankPartWords(bankId, part, 'all')
  },

  // ====== 三级筛选：全部 / 标记词 ======

  onSubFilterTap(e) {
    var filter = e.currentTarget.dataset.filter
    var bankId = this.data.activeTab.substring(5)
    this.setData({ subFilter: filter })
    this._loadBankPartWords(bankId, this.data.activePart, filter)
  },

  _loadBankPartWords(bankId, part, subFilter) {
    var self = this
    var progress = dataManager.getProgress(bankId)
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var words = []

    for (var i = 0; i < unknownWords.length; i++) {
      var w = unknownWords[i]
      if (w.part !== part) continue
      var wp = progress[w.id]
      if (!wp || wp.stage < 1) continue
      // 三级筛选：标记词模式只显示 marked=true
      if (subFilter === 'marked' && !wp.marked) continue
      words.push({
        word: w.word,
        meaning: w.meaning || '',
        phonetic: w.phonetic || '',
        marked: !!(wp.marked),
        selected: !!self._selectedSet[(w.word || '').toLowerCase()],
        inPool: !!self._poolSet[(w.word || '').toLowerCase()],
        sortTime: wp.firstStudyAt || 0
      })
    }

    words.sort(function (a, b) { return b.sortTime - a.sortTime })
    self._allWords = words
    self._updateDisplay()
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
      else if (this.data.subFilter === 'marked') emptyHint = '该份暂无标记词'
      else emptyHint = '该份暂无已学单词'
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
      visible.push({ word: it.word, meaning: it.meaning, marked: it.marked, selected: it.selected, inPool: it.inPool, vIndex: i })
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
  // ★ 仅 practice 模式（有明确 bankId）可用；点击在词池中加入/移出该词
  onTogglePool(e) {
    if (this._mode !== 'practice' || !this._bankId) return
    var vidx = parseInt(e.currentTarget.dataset.vidx)
    var item = this._filteredWords && this._filteredWords[vidx]
    if (!item || isNaN(vidx)) return
    var word = item.word
    var wordLower = (word || '').toLowerCase()
    var nowInPool = !item.inPool
    if (nowInPool) contextPool.addWord(this._bankId, word)
    else contextPool.removeWord(this._bankId, word)
    // 同步内存池集合（保证切 Tab / 滚动重渲染后状态一致）
    if (nowInPool) this._poolSet[wordLower] = true
    else delete this._poolSet[wordLower]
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
    // ★ O(n) 词表映射（原双重循环在万级词库 + 大量勾选时要 1-2 秒）
    var wordMap = {}
    for (var i = 0; i < this._allWords.length; i++) {
      var w = this._allWords[i].word
      wordMap[w.toLowerCase()] = w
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
