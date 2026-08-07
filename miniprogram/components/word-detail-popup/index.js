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
    noop() {}
  }
})
