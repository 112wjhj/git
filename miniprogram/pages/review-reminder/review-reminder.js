/**
 * 复习页面 — 读文章巩固单词
 * ─────────────────────────────
 * ★ 复习单词浅黄色高亮（区别于词库单词浅蓝色）
 * ★ 逐句翻译 + 单词点击查词
 * ★ 完成复习后标记提醒为已完成
 */
const reviewReminder = require('../../utils/reviewReminder')

Page({
  data: {
    sessionId: '',
    articleTitle: '',
    renderedSentences: [],
    wordPopup: { show: false, word: '', meaning: '' }
  },

  _reviewWords: {},
  _wordMeaningMap: {},

  onLoad(options) {
    var app = getApp()
    var data = app.globalData.reviewData
    if (!data) {
      wx.showToast({ title: '复习数据不存在', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1500)
      return
    }

    this.setData({
      sessionId: options.sessionId || data.sessionId || '',
      articleTitle: data.articleTitle || '复习'
    })

    // 构建复习单词集合
    var self = this
    this._reviewWords = {}
    ;(data.words || []).forEach(function (w) {
      self._reviewWords[w.toLowerCase()] = true
    })

    // 构建释义映射
    this._wordMeaningMap = {}
    try {
      var globalMap = getApp().globalData.wordMeaningMap || {}
      Object.keys(globalMap).forEach(function (k) { self._wordMeaningMap[k] = globalMap[k] })
    } catch (e) {}

    // 处理句子
    var sentences = data.sentences || []
    var rendered = sentences.map(function (s) {
      return {
        segments: self._tokenize(s.en || ''),
        zh: s.zh || '',
        showTranslation: false
      }
    })

    this.setData({ renderedSentences: rendered })
    console.log('[review] 复习页面 | 单词数:', data.words.length, '| 句子数:', rendered.length)
  },

  _tokenize(en) {
    var tokens = []
    var parts = en.split(/(\s+|[.,;:!?"'()\[\]])/)
    var reviewWords = this._reviewWords
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i]
      if (!part) continue
      if (/^[\s.,;:!?"'()\[\]]+$/.test(part)) {
        tokens.push({ type: 'text', content: part })
      } else {
        var lower = part.toLowerCase().replace(/[^a-z'-]/g, '')
        if (reviewWords[lower]) {
          tokens.push({ type: 'review-word', content: part })
        } else {
          tokens.push({ type: 'word', content: part })
        }
      }
    }
    return tokens
  },

  onToggleTranslation(e) {
    var idx = e.currentTarget.dataset.idx
    var key = 'renderedSentences[' + idx + '].showTranslation'
    var update = {}
    update[key] = !this.data.renderedSentences[idx].showTranslation
    this.setData(update)
  },

  onWordTap(e) {
    var word = e.currentTarget.dataset.word
    var lower = word.toLowerCase().replace(/[^a-z'-]/g, '')
    var meaning = this._wordMeaningMap[lower] || ''
    this.setData({ wordPopup: { show: true, word: word, meaning: meaning } })
  },
  onClosePopup() { this.setData({ 'wordPopup.show': false }) },

  onCompleteReview() {
    wx.showModal({
      title: '完成复习',
      content: '今天已经复习过这篇文章了吗？',
      confirmText: '已完成',
      cancelText: '再看看',
      success: (res) => {
        if (res.confirm) {
          reviewReminder.markCompleted(this.data.sessionId)
          // ★ 数据安全：复习完成 → 自动备份
          try { require('../../utils/backupService').autoBackup('rr_' + (this.data.sessionId || '') + '_' + Date.now()) } catch (e) {}
          wx.showModal({
            title: '🎉 复习完成！',
            content: '通过语境记忆，这些单词会越来越熟。明天可以再来读一遍，或者开启新的学习流。',
            showCancel: false,
            confirmText: '返回',
            success: function () { wx.navigateBack() }
          })
        }
      }
    })
  },
  noop() {}
})
