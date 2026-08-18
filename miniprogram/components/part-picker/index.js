/**
 * 份数选择器组件（完全独立自治）
 * ─────────────────────────────
 * ★ 对外事件：
 *   bind:confirm → { detail: { count: N } }  用户点击"建立"
 *   bind:close   → 用户点击蒙层或关闭
 *
 * ★ 防冒泡设计：
 *   蒙层用 catch:tap="onClose"
 *   弹窗主体用 catch:tap="noop"（阻断冒泡到蒙层）
 *   "建立"按钮用 catch:tap="onConfirm"（阻断一切冒泡）
 */
Component({
  properties: {
    // 父组件控制显示
    show: {
      type: Boolean,
      value: false,
      observer: function (newVal) {
        this._syncTheme()
        // show 变 true 时，同步内部 _visible
        if (newVal) {
          // ★ 默认份数按词数收敛：词数 < 10 时避免产生空份（如标记词本 5 词分 10 份）
          var wc = this.data.wordCount || 0
          var defaultParts = (wc > 0 && wc < 10) ? wc : 10
          this.setData({ _visible: true, selectedParts: defaultParts, freqMode: 'concentrate', noShuffle: false })
          this._updatePreview()
          // ★ 精心排版词库识别（与 dataManager.NO_SHUFFLE_BANKS 一致）
          try {
            var dataManager = require('../../services/dataManager')
            var curated = []
            if (dataManager.getNoShuffleBanks) curated = dataManager.getNoShuffleBanks()
            var bankId = this.data.bankId
            var isCurated = curated.indexOf(bankId) !== -1
            // ★ 所有词库开关默认状态一致（不自动开启），精心编排词库只在点击开关时提示建议
            this.setData({ isCurated: isCurated })
          } catch (e) {}
        }
      }
    },
    // 不认识单词总数
    wordCount: {
      type: Number,
      value: 0,
      observer: function () {
        this._updatePreview()
      }
    },
    // ★ 自定义标题/描述/确认按钮文案（首页"调整份数"复用本组件）
    title: { type: String, value: '选择学习份数' },
    desc: { type: String, value: '' },
    confirmText: { type: String, value: '建立' },
    // ★ 词库 ID：用于识别精心排版词库（如陶然）→ 显示"建议不打乱"提示
    bankId: { type: String, value: '' }
  },

  data: {
    _visible: false,
    selectedParts: 10,
    customParts: '',
    partOptions: [10, 15, 20],
    wordsPerPart: 0,
    freqMode: 'concentrate',
    noShuffle: false,      // ★ 不打乱单词顺序开关
    isCurated: false,      // ★ 精心排版词库（建议不打乱）
    themeClass: ''
  },

  methods: {
    /** 夜间模式同步 */
    _syncTheme: function () {
      try {
        var dark = wx.getStorageSync('themeMode') === 'dark'
        var tc = dark ? 'theme-dark' : ''
        if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
      } catch (e) {}
    },

    /** 更新每份词数预览 */
    _updatePreview: function () {
      var count = this.data.wordCount || 0
      var parts = this.data.selectedParts || 10
      this.setData({ wordsPerPart: Math.ceil(count / parts) })
    },

    /** 选择预设份数 */
    onSelectParts: function (e) {
      var parts = parseInt(e.currentTarget.dataset.parts) || 10
      this.setData({ selectedParts: parts })
      this._updatePreview()
    },

    /** 自定义输入 */
    onCustomPartsInput: function (e) {
      this.setData({ customParts: e.detail.value })
    },

    /** 应用自定义份数 */
    onApplyCustomParts: function () {
      var parts = parseInt(this.data.customParts) || 10
      if (parts < 1) parts = 1
      if (parts > 100) parts = 100
      this.setData({ selectedParts: parts })
      this._updatePreview()
    },

    /**
     * ★ 确认建立 — 核心方法
     * 1. 关闭自己（_visible = false）
     * 2. 向外触发 confirm 事件，携带份数
     * 不做任何其他操作（不跳转、不存数据）
     */
    onConfirm: function () {
      var count = parseInt(this.data.selectedParts) || 10
      var freqMode = this.data.freqMode
      var noShuffle = this.data.noShuffle
      console.log('[part-picker] confirm, count:', count, 'freqMode:', freqMode, 'noShuffle:', noShuffle)
      this.setData({ _visible: false })
      this.triggerEvent('confirm', { count: count, freqMode: freqMode, noShuffle: noShuffle })
    },

    /** ★ 选择考频分配方式 */
    onSelectFreqMode: function (e) {
      this.setData({ freqMode: e.currentTarget.dataset.mode })
    },

    /** ★ 切换"不打乱单词顺序"开关 */
    onToggleNoShuffle: function () {
      this.setData({ noShuffle: !this.data.noShuffle })
      // ★ 精心编排词库（陶然/刘晓艳等）：点开关时提示建议，但选择权交给用户
      if (this.data.isCurated) {
        wx.showToast({ title: '该词库顺序为作者精心编排，建议保持原顺序', icon: 'none', duration: 2000 })
      }
    },

    /** 关闭弹窗 */
    onClose: function () {
      console.log('[part-picker] close')
      this.setData({ _visible: false })
      this.triggerEvent('close')
    },

    /** 空函数 — 用于 catch:tap 阻断冒泡 */
    noop: function () {}
  }
})
