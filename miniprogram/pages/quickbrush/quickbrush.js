const dataManager = require('../../services/dataManager')
const tts = require('../../services/ttsService')

/** 从完整释义中剥离词性、切分首要/次要意思（与 wordlist 一致） */
function parseMeaning(raw) {
  if (!raw) return { primary: '', rest: '', pos: '' }
  let s = raw.trim()
  let pos = ''
  const posMatch = s.match(/^([a-z]+\.)\s*/i)
  if (posMatch) { pos = posMatch[1]; s = s.substring(posMatch[0].length) }
  let cut = -1
  const i1 = s.indexOf('；')
  const i2 = s.indexOf('; ')
  if (i1 >= 0 && i2 >= 0) cut = Math.min(i1, i2)
  else if (i1 >= 0) cut = i1
  else if (i2 >= 0) cut = i2
  if (cut > 0 && cut < s.length - 1) {
    const sepLen = s.charAt(cut) === '；' ? 1 : 2
    return { primary: s.substring(0, cut), rest: s.substring(cut + sepLen), pos }
  }
  return { primary: s, rest: '', pos }
}

/** Fisher-Yates 洗牌 */
function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

Page({
  data: {
    quickWords: [],
    quickIdx: 0,
    quickTitle: '',
    showEmpty: false,
    emptyTitle: '',
    emptyMsg: '',
  },

  onLoad(options) {
    this._bankId = options.bankId || ''
    this._part = options.part ? parseInt(options.part) : 0
    this._markedMode = options.markedMode === '1'
    this._hardMode = options.hardMode === '1'  // ★ 攻坚遍模式
    this._makeupTask = options.makeupTask === '1'  // ★ 补签任务模式（刷完即补签）
    this._targetDate = options.targetDate || ''    // ★ 指定补签日期（日历点选），空则补最近断签日
    this._limit = options.limit ? parseInt(options.limit) : 0
    this._load()
  },

  _load() {
    const bankId = this._bankId
    const part = this._part
    let list = []

    if (this._hardMode) {
      // ★ 攻坚遍：从难词本取词（marked=true && failCount>=2），每词重复 2 次强化
      list = dataManager.getHardWords(bankId, part)
      if (list.length > 0) {
        list = shuffle(list).concat(shuffle(list))
      }
    } else {
      const unknownWords = dataManager.getUnknownWords(bankId) || []
      const progress = dataManager.getProgress(bankId)
      list = unknownWords
        .filter(w => this._makeupTask ? true : w.part === part)  // ★ 补签任务模式：不限份，全份已学词都能刷
        // ★ 修复（审计 S2）：只刷已学过的词（stage>0）——exam 建计划会给全部词写 stage:0 条目，
        //   仅用存在性过滤会把大量未学词混入速刷
        .filter(w => progress[w.id] && progress[w.id].stage > 0)
      if (this._markedMode) {
        list = list.filter(w => progress[w.id] && progress[w.id].marked)
      }
    }

    if (list.length === 0) {
      this.setData({
        showEmpty: true,
        emptyTitle: this._hardMode ? '暂无难词' : (this._markedMode ? '暂无标记词' : '暂无已学单词'),
        emptyMsg: this._hardMode ? '连续 2 次点"不记得"的词会进入难词本' : (this._markedMode ? '在学习时点击"没印象"标记单词后再来速刷' : '请先学习这一份的单词再来速刷')
      })
      return
    }

    // 数量限制：随机抽取（攻坚遍不限制）
    if (!this._hardMode) {
      if (this._limit > 0 && list.length > this._limit) {
        list = shuffle(list).slice(0, this._limit)
      } else if (this._limit > 0 && list.length < this._limit) {
        wx.showToast({ title: '已学单词不足，已选择全部 ' + list.length + ' 个', icon: 'none' })
        list = shuffle(list)
      } else {
        list = shuffle(list)
      }
    }

    const quickWords = list.map((w, i) => {
      const p = parseMeaning(w.meaning || '')
      return {
        idx: i + 1,
        id: w.id,
        word: w.word || '',
        phonetic: w.phonetic || '',
        primary: p.primary,
        rest: p.rest,
        pos: p.pos,
      }
    })

    const titlePrefix = this._hardMode ? '攻坚遍' : (this._markedMode ? '标记词' : '整份词')
    this.setData({
      quickWords,
      quickIdx: 0,
      quickTitle: titlePrefix + ' · 速刷 ' + quickWords.length + ' 词',
      showEmpty: false,
    })
    this._play()
  },

  onQuickNext() {
    const next = this.data.quickIdx + 1
    if (next >= this.data.quickWords.length) {
      // ★ 补签任务模式：刷完 → 执行补签并返回
      if (this._makeupTask) {
        this._finishMakeupTask()
        return
      }
      wx.showToast({ title: '已完成速刷', icon: 'none' })
      return
    }
    this.setData({ quickIdx: next })
    this._play()
  },

  /** ★ 补签任务完成：补指定日期（日历点选）或最近断签日期，成功弹窗后返回（中途退出不触发，不会补签） */
  _finishMakeupTask() {
    const info = dataManager.getMakeupInfo()
    // ★ 指定日期优先（日历点选补哪一天）；没有则补最近断签日（missedDays[0]）
    let dateStr = this._targetDate
    if (!dateStr) {
      dateStr = info.missedDays && info.missedDays[0]
    }
    if (!dateStr) {
      wx.showToast({ title: '暂无需补签', icon: 'none' })
      return
    }
    const r = dataManager.doMakeup(dateStr)
    if (r && r.success) {
      wx.showModal({
        title: '✅ 补签成功！',
        content: '连续打卡已恢复，本次补签已记录。',
        showCancel: false,
        confirmText: '好的',
        success: () => wx.navigateBack()
      })
    } else {
      wx.showToast({ title: (r && r.message) || '补签失败', icon: 'none' })
    }
  },

  onQuickPrev() {
    if (this.data.quickIdx <= 0) return
    this.setData({ quickIdx: this.data.quickIdx - 1 })
    this._play()
  },

  _play() {
    const w = this.data.quickWords[this.data.quickIdx]
    if (w && w.word) {
      const word = w.word.replace(/\(.*?\)/g, '').replace(/[^\w\s'\-]/g, '').trim()
      if (word) {
        // ★ 修复（审计 复习域 S7）：保存延时播放句柄，onUnload 清理
        if (this._playTimer) clearTimeout(this._playTimer)
        var self = this
        this._playTimer = setTimeout(function () { tts.playWord(word) }, 100)
      }
    }
  },

  onPlaySound() {
    const w = this.data.quickWords[this.data.quickIdx]
    if (w && w.word) {
      const word = w.word.replace(/\(.*?\)/g, '').replace(/[^\w\s'\-]/g, '').trim()
      if (word) tts.playWord(word)
    }
  },

  /** ★ 修复（审计 复习域 S7）：退出页面停止发音、清理待执行定时器 */
  onHide() {
    try { if (this._playTimer) clearTimeout(this._playTimer) } catch (e) {}
    try { tts.stop() } catch (e) {}
  },
  onUnload() {
    try { if (this._playTimer) clearTimeout(this._playTimer) } catch (e) {}
    try { tts.stop() } catch (e) {}
  },

  onBack() {
    wx.navigateBack()
  },
})
