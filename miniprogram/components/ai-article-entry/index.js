/**
 * AI 语境短文入口组件
 * ─────────────────────────────
 * 挂在学习完成页（4 个分包的 study 页共用）。
 *
 * ★ 职责：
 *   1. 展示每日盲盒文体主题
 *   2. 点击时判断免费/付费/分享额度（【免费体验逻辑】+【付费判断逻辑】）
 *   3. 调用云函数生成文章，跳转阅读器
 *   4. 无额度时弹出 paywall 组件（价格锚定 + 分享解锁）
 *
 * ★ 属性：
 *   words: [{word, meaning}] — 本次学过的单词列表
 */
var membershipService = require('../../services/membershipService')
var aiArticleService = require('../../services/aiArticleService')
var dataManager = require('../../services/dataManager')

Component({
  properties: {
    words: { type: Array, value: [] }
  },

  data: {
    genre: null,      // 今日盲盒文体 {key, label, emoji}
    generating: false,
    showPaywall: false
  },

  // ★ 组件私有变量

  lifetimes: {
    attached() {
      this.setData({ genre: aiArticleService.getTodayGenre() })
    }
  },

  methods: {
    async onTap() {
      if (this.data.generating) return
      var words = this.data.words
      if (!words || words.length < 3) {
        wx.showToast({ title: '至少学完 3 个单词才能生成', icon: 'none' })
        return
      }

      // ====== 【付费判断逻辑】统一 vipCheck（月卡/词库解锁/分享额度），按当前词库判断 ======
      var check = getApp().vipCheck('article', dataManager.getCurrentBankId() || '')
      if (!check.ok) {
        this.setData({ showPaywall: true })
        return
      }
      // ====== 生成文章 ======
      this._doGenerate()
    },

    /** 实际生成文章逻辑 */
    async _doGenerate() {
      this.setData({ generating: true })
      wx.showLoading({ title: 'AI 创作中...', mask: true })
      try {
        var words = this.data.words
        var res = await aiArticleService.generateArticle(words)
        wx.hideLoading()
        if (res.ok) {
          // 跨页传递文章数据（避免 URL 超长）
          var k = aiArticleService.putToTransfer(res.data)
          wx.navigateTo({ url: '/subpkg_ai/pages/reader/reader?k=' + k })
        } else {
          wx.showModal({
            title: '生成失败',
            content: res.error || '请稍后重试',
            showCancel: false
          })
        }
      } catch (e) {
        wx.hideLoading()
        wx.showToast({ title: '网络异常，请重试', icon: 'none' })
      } finally {
        this.setData({ generating: false })
      }
    },

    // ===== Paywall 事件处理 =====

    /** 支付/解锁成功 → 关闭弹窗，继续生成 */
    onPaywallPaid(e) {
      this.setData({ showPaywall: false })
      this._doGenerate()
    },

    /** 关闭弹窗 */
    onPaywallClose() {
      this.setData({ showPaywall: false })
    }
  }
})
