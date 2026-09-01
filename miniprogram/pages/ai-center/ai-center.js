/**
 * AI 学习中心 — 聚合入口（改进12）
 * ─────────────────────────────
 * 把 AI 相关能力集中在一个入口：AI短文 / 语境练习场 / AI教练 / 语法专项 / 我的收藏
 */
Page({
  data: {
    entries: [
      { key: 'reader', icon: '📝', title: 'AI 短文', desc: '用学过的词生成专属短文，在语境中记单词', url: '/pages/ai-reader/ai-reader' },
      { key: 'practice', icon: '🌊', title: '语境练习场', desc: 'AI短文 / 完形填空 / 造句挑战 / 情景对话', url: '/pages/practice/practice' },
      { key: 'coach', icon: '🤖', title: 'AI 学习教练', desc: '语法诊断 + 对话答疑，你的专属英语老师', url: '/pages/coach/coach' },
      { key: 'special', icon: '🎯', title: '语法专项', desc: '时态 / 句式 / 高级语法沉浸式训练', url: '/pages/practice-special/practice-special' },
      { key: 'favorites', icon: '📌', title: '我的收藏', desc: '收藏的 AI 短文都在这里', url: '/pages/favorites/favorites' }
    ]
  },

  onTapEntry(e) {
    var idx = e.currentTarget.dataset.index
    var entry = this.data.entries[idx]
    if (!entry) return
    wx.navigateTo({ url: entry.url })
  },

  onBack() {
    wx.navigateBack()
  }
})
