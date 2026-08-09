Component({
  properties: {
    show: { type: Boolean, value: false },
    detailData: { type: Array, value: [] }
  },

  data: {
    themeClass: ''
  },

  lifetimes: {
    attached() {
      this._syncTheme()
    }
  },

  observers: {
    show() {
      this._syncTheme()
    }
  },

  methods: {
    _syncTheme() {
      try {
        const dark = wx.getStorageSync('themeMode') === 'dark'
        const tc = dark ? 'theme-dark' : ''
        if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
      } catch (e) {}
    },
    onClose() {
      this.triggerEvent('close')
    },
    /** ★ 点击"开通会员查看完整内容"→ 通知页面打开付费墙 */
    onPreviewLockTap() {
      this.triggerEvent('paywall')
    },
    noop() {}
  }
})
