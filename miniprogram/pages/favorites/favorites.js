/**
 * 我的收藏 — AI 短文收藏列表
 * ─────────────────────────────
 * ★ 浏览 favorite_articles（含标题/风格/日期/正文），点击回看短文
 * ★ 从 ai-reader 的"收藏"入口进入；取消收藏在 ai-reader 内完成
 */
Page({
  data: {
    favorites: [],
    loading: true,
    empty: false
  },

  onShow() {
    this._loadFavorites()
  },

  _loadFavorites() {
    var list = []
    try { list = wx.getStorageSync('favorite_articles') || [] } catch (e) {}
    // 按收藏时间倒序
    list.sort(function (a, b) { return (b.date || 0) - (a.date || 0) })
    // 格式化日期
    for (var i = 0; i < list.length; i++) {
      var d = new Date(list[i].date || 0)
      list[i]._dateText = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'
    }
    this.setData({ favorites: list, loading: false, empty: list.length === 0 })
  },

  /** 点击收藏项 → 跳 ai-reader 回看 */
  onTapFavorite(e) {
    var idx = e.currentTarget.dataset.index
    var item = this.data.favorites[idx]
    if (!item) return
    if (!item.article || !item.article.content) {
      wx.showToast({ title: '收藏内容不完整（旧版收藏），请重新生成后收藏', icon: 'none' })
      return
    }
    // 通过 globalData 传递收藏文章，ai-reader onShow 检测到后加载
    try {
      getApp().globalData._favoriteToOpen = item
    } catch (e) {}
    wx.navigateTo({ url: '/pages/ai-reader/ai-reader?openFavorite=1' })
  },

  /** 删除收藏 */
  onRemoveFavorite(e) {
    var idx = e.currentTarget.dataset.index
    var list = this.data.favorites.slice()
    list.splice(idx, 1)
    try { wx.setStorageSync('favorite_articles', list) } catch (err) {}
    this.setData({ favorites: list, empty: list.length === 0 })
    wx.showToast({ title: '已取消收藏', icon: 'none' })
  },

  onBack() {
    wx.navigateBack()
  }
})
