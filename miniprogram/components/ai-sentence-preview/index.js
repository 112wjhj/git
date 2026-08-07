/**
 * AI 短文预览弹窗组件
 * ─────────────────────────────
 * 用于学习/复习页面，当场生成短文后弹出预览
 *
 * Properties:
 *   show       {Boolean} 是否显示
 *   article    {Object}  prepareForReader() 预处理后的文章数据
 *   generating {Boolean} 生成中 loading 状态
 *
 * Events:
 *   close  用户关闭弹窗
 *   share  用户点击分享
 *   save   用户点击保存
 */
Component({
  properties: {
    show: { type: Boolean, value: false },
    article: { type: Object, value: null },
    generating: { type: Boolean, value: false },
    sentenceWords: { type: Array, value: [] }
  },

  data: {
    saved: false,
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
    noop() {},

    onClose() {
      this.triggerEvent('close')
    },

    onShare() {
      this.triggerEvent('share')
    },

    onSave() {
      if (this.data.saved) {
        wx.showToast({ title: '已保存', icon: 'none' })
        return
      }
      this.setData({ saved: true })
      this.triggerEvent('save')
      wx.showToast({ title: '已保存到AI短文页', icon: 'success' })
    }
  }
})
