/**
 * 选词页面 — 三级筛选重构
 * ─────────────────────────────
 * ★ 一级：今日所学 | 各词库（四级/考研/...）
 * ★ 二级：第1份 | 第2份 | ...（仅词库模式，默认选中当前份）
 * ★ 三级：全部单词 | 标记词（仅词库模式）
 * ★ 数据来源：dataManager
 * ★ 回传：prevPage.onWordPickerResult(selectedWords)
 */

var PAGE_SIZE = 50
var LOAD_MORE_SIZE = 30
var dataManager = require('../../services/dataManager')

Page({
  data: {
    searchText: '',
    tabList: [],
    activeTab: '',
    partList: [],
    activePart: 0,
    subFilter: 'all',
    displayList: [],
    selectedCount: 0,
    hasMore: false,
    safeAreaBottom: 0,
    emptyHint: ''
  },

  _allWords: [],
  _filteredWords: [],
  _displayLimit: PAGE_SIZE,
  _selectedSet: {},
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

    var safeBottom = 0
    try {
      var sys = wx.getSystemInfoSync()
      safeBottom = sys.safeArea ? (sys.screenHeight - sys.safeArea.bottom) : 0
    } catch (e) {}
    this.setData({ safeAreaBottom: safeBottom })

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
    this._displayLimit = PAGE_SIZE

    var selectedCount = 0
    for (var k = 0; k < this._allWords.length; k++) {
      if (this._allWords[k].selected) selectedCount++
    }

    var emptyHint = ''
    if (filtered.length === 0) {
      if (this.data.activeTab === 'today') emptyHint = '今天还没有学习单词'
      else if (this.data.subFilter === 'marked') emptyHint = '该份暂无标记词'
      else emptyHint = '该份暂无已学单词'
    }

    this.setData({
      displayList: filtered.slice(0, this._displayLimit),
      hasMore: filtered.length > this._displayLimit,
      selectedCount: selectedCount,
      emptyHint: emptyHint
    })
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
    var word = e.currentTarget.dataset.word
    var wordLower = word.toLowerCase()

    // ★ 在 _allWords 中找到并切换选中状态
    var found = false
    var nowSelected = false
    var allWordsIdx = -1
    for (var i = 0; i < this._allWords.length; i++) {
      if (this._allWords[i].word === word) {
        this._allWords[i].selected = !this._allWords[i].selected
        nowSelected = this._allWords[i].selected
        allWordsIdx = i
        found = true
        break
      }
    }
    if (!found) return

    // ★ 更新 _selectedSet
    if (nowSelected) {
      this._selectedSet[wordLower] = true
    } else {
      delete this._selectedSet[wordLower]
    }

    // ★ 紧急性能优化：局部路径更新，不 setData 整个 displayList
    // 找到该词在 displayList 中的索引
    var displayIdx = -1
    for (var j = 0; j < this.data.displayList.length; j++) {
      if (this.data.displayList[j].word === word) {
        displayIdx = j
        break
      }
    }

    // 局部更新：只改该词的 selected 字段 + 计数器
    var updateData = { selectedCount: this.data.selectedCount + (nowSelected ? 1 : -1) }
    if (displayIdx >= 0) {
      updateData['displayList[' + displayIdx + '].selected'] = nowSelected
    }
    this.setData(updateData)
  },

  // ====== 批量操作 ======

  onSelectAll() {
    for (var i = 0; i < this._filteredWords.length; i++) {
      if (!this._filteredWords[i].selected) {
        this._filteredWords[i].selected = true
        this._selectedSet[this._filteredWords[i].word.toLowerCase()] = true
      }
    }
    this._refreshAfterBatch()
  },

  onClearAll() {
    for (var i = 0; i < this._filteredWords.length; i++) {
      this._filteredWords[i].selected = false
      delete this._selectedSet[this._filteredWords[i].word.toLowerCase()]
    }
    this._refreshAfterBatch()
  },

  _refreshAfterBatch() {
    var selectedCount = 0
    for (var i = 0; i < this._allWords.length; i++) {
      if (this._allWords[i].selected) selectedCount++
    }
    // ★ 性能优化：批量操作时只更新 displayList 的 selected 字段，不重建整个数组
    var displayList = this.data.displayList
    var updates = { selectedCount: selectedCount }
    for (var j = 0; j < displayList.length; j++) {
      var word = displayList[j].word
      // 从 _filteredWords 找到最新的 selected 状态
      var newSelected = false
      for (var k = 0; k < this._filteredWords.length; k++) {
        if (this._filteredWords[k].word === word) {
          newSelected = this._filteredWords[k].selected
          break
        }
      }
      if (displayList[j].selected !== newSelected) {
        updates['displayList[' + j + '].selected'] = newSelected
      }
    }
    this.setData(updates)
  },

  // ====== 分批加载 ======

  onLoadMore() {
    if (!this.data.hasMore) return
    this._displayLimit += LOAD_MORE_SIZE
    this.setData({
      displayList: this._filteredWords.slice(0, this._displayLimit),
      hasMore: this._filteredWords.length > this._displayLimit
    })
  },

  // ====== 确定回传 ======

  onConfirm() {
    var selectedWords = []
    for (var key in this._selectedSet) {
      if (this._selectedSet[key]) {
        var found = false
        for (var i = 0; i < this._allWords.length; i++) {
          if (this._allWords[i].word.toLowerCase() === key) {
            selectedWords.push(this._allWords[i].word)
            found = true
            break
          }
        }
        if (!found) selectedWords.push(key)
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
