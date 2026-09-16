/**
 * ★ 选择文章页（concept v4）
 *
 * 流程：AI 短文页 →「历史文章」→ 本页选一篇 →「纸质阅读」页
 * 数据：历史来自 aiArticleService.getHistory()；收藏来自 favorite_articles
 * 说明：本页只负责"选"，真正的阅读/标亮/收藏/朗读都在 pages/article-read
 */
const aiArticleService = require('../../services/aiArticleService.js')
const READ_KEY = 'qb_reading_article'
const FAV_KEY = 'favorite_articles'

Page({
  data: {
    tab: 'history',     // history | favorite
    history: [],
    favorites: []
  },

  onLoad() { this._load() },
  // 从阅读页返回时刷新（收藏态可能变了）
  onShow() { this._load() },

  _load() {
    var hist = []
    try { hist = aiArticleService.getHistory() || [] } catch (e) { hist = [] }
    var favList = []
    try { favList = wx.getStorageSync(FAV_KEY) || [] } catch (e) { favList = [] }
    if (!Array.isArray(favList)) favList = []

    var favTitles = {}
    for (var fi = 0; fi < favList.length; fi++) favTitles[favList[fi].title] = true

    // 历史：补日期文案 + 收藏态 + 原始下标（历史详情要按下标取）
    for (var i = 0; i < hist.length; i++) {
      var d = new Date(hist[i].date)
      hist[i]._idx = i
      hist[i].dateText = (d.getMonth() + 1) + '月' + d.getDate() + '日'
      hist[i].isFavorited = !!favTitles[hist[i].title]
    }
    // 收藏：补日期 + 预览
    for (var j = 0; j < favList.length; j++) {
      var fd = new Date(favList[j].date)
      favList[j].dateText = fd.getFullYear() + '-' + (fd.getMonth() + 1) + '-' + fd.getDate()
      favList[j].preview = favList[j].article && favList[j].article.content
        ? String(favList[j].article.content).replace(/\s+/g, ' ').slice(0, 54)
        : ''
    }

    this.setData({ history: hist, favorites: favList })
  },

  onSwitchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab })
  },

  /** 打开历史里的某一篇（归档文章需要先从云端取回完整内容） */
  async onTapHistory(e) {
    var index = e.currentTarget.dataset.index
    var detail = null
    try { detail = aiArticleService.getHistoryDetail(index) } catch (err) { detail = null }
    if (!detail) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    var raw = detail.article
    if (detail.archived && !raw && detail.archivedId) {
      wx.showLoading({ title: '加载中...', mask: true })
      try { var archived = await aiArticleService.getArchivedArticleDetail(detail.archivedId) } catch (err) { archived = null }
      wx.hideLoading()
      if (!archived || !archived.article) {
        wx.showToast({ title: '加载失败，请检查网络后重试', icon: 'none' })
        return
      }
      raw = archived.article
    }
    if (!raw) {
      wx.showToast({ title: '记录已过期', icon: 'none' })
      return
    }
    // ★ 标题兜底：有些历史记录只在外层带 title
    raw = Object.assign({}, raw, { title: raw.title || detail.title || '' })
    var genre = { key: detail.genreKey, label: detail.genre }
    var prepared = aiArticleService.prepareForReader({
      article: raw,
      genre: genre,
      generatedAt: detail.date,
      inputWords: detail.inputWords || []
    })
    this._gotoRead(prepared, raw, genre, this._isFav(raw.title))
  },

  /** 打开收藏的某一篇 */
  onTapFavorite(e) {
    var item = this.data.favorites[e.currentTarget.dataset.index]
    if (!item || !item.article) return
    // ★ 收藏里存的是原始文章（无 title），标题在收藏记录的外层
    var raw = Object.assign({}, item.article, { title: item.title || '' })
    var genre = item.genreData || { key: '', label: item.genre || '' }
    var prepared = aiArticleService.prepareForReader({
      article: raw,
      genre: genre,
      generatedAt: item.date,
      inputWords: (raw.usedWords || []).map(function (w) {
        return typeof w === 'string' ? w : (w.word || '')
      })
    })
    this._gotoRead(prepared, raw, genre, true)
  },

  _isFav(title) {
    if (!title) return false
    try {
      var list = wx.getStorageSync(FAV_KEY) || []
      for (var i = 0; i < list.length; i++) {
        if (list[i].title === title) return true
      }
    } catch (e) {}
    return false
  },

  /** 复制全文仅开发版/体验版开放（与 AI 短文页同一判断） */
  _canCopy() {
    try { return wx.getAccountInfoSync().miniProgram.envVersion !== 'release' } catch (e) { return false }
  },

  /** 把文章交给纸质阅读页（走 storage，避免 URL 传参超长） */
  _gotoRead(prepared, raw, genre, fav) {
    try {
      wx.removeStorageSync(READ_KEY)
      wx.setStorageSync(READ_KEY, {
        article: prepared,
        rawArticle: raw,
        genre: genre,
        isFavorited: !!fav,
        canCopy: this._canCopy()
      })
    } catch (e) {
      wx.showToast({ title: '打开失败，请重试', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/article-read/article-read' })
  },

  onOpenFavorites() { wx.navigateTo({ url: '/pages/favorites/favorites' }) },
  onOpenAiCenter() { wx.navigateTo({ url: '/pages/ai-center/ai-center' }) },
  onBack() { wx.navigateBack() },

  noop() {}
})
