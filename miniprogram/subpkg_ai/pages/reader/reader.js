/**
 * AI 语境短文阅读器
 * ─────────────────────────────
 * ★ 职责：
 *   1. 从跨页缓存读取文章数据
 *   2. 渲染高亮生词（点击查看释义）
 *   3. 展示金句、用词统计、未用词
 *
 * ★ 数据来源优先级：
 *   1. URL 参数 k → aiArticleService.getFromTransfer(k)（刚生成的）
 *   2. aiArticleService.getCachedArticle()（本地最新缓存兜底）
 */
var aiArticleService = require('../../../services/aiArticleService')

Page({
  data: {
    article: null,      // 预处理后的文章（含高亮段落）
    genre: null,
    loading: true,
    showWordPopup: false,
    popupWord: '',
    popupMeaning: ''
  },

  _meaningMap: {},

  onLoad(options) {
    var k = options.k || ''
    var data = aiArticleService.getFromTransfer(k)
    if (!data) {
      // 兜底：读本地最新缓存
      data = aiArticleService.getCachedArticle()
    }
    if (!data) {
      this.setData({ loading: false })
      wx.showToast({ title: '文章数据丢失，请重新生成', icon: 'none' })
      return
    }
    var prepared = aiArticleService.prepareForReader(data)
    this._meaningMap = prepared.meaningMap || {}
    this.setData({
      article: prepared,
      genre: data.genre,
      loading: false
    })
  },

  /** 点击高亮生词，弹出释义 */
  onWordTap(e) {
    var word = e.currentTarget.dataset.word
    if (!word) return  // 非高亮片段，忽略
    var meaning = this._meaningMap[word.toLowerCase()] || ''
    this.setData({
      showWordPopup: true,
      popupWord: word,
      popupMeaning: meaning || '（暂无释义）'
    })
  },

  closeWordPopup() {
    this.setData({ showWordPopup: false })
  },

  /** 阻止弹窗内部点击冒泡 */
  noop() {},

  onShareAppMessage() {
    var a = this.data.article
    return {
      title: a ? '我用七遍词读了 AI 专属短文：' + a.title : '七遍词 · AI 语境短文',
      path: '/pages/index/index'
    }
  }
})
