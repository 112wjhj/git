/**
 * 付费弹窗组件 Paywall v2
 * ─────────────────────────────
 * ★ 动态标题：根据 feature 显示 "AI单词详解/语境练习场/AI短文 - 会员专属"
 * ★ 三档价格：月卡 ¥9.9 / 季卡 ¥24.9（推荐·更划算）/ 词库永久解锁 ¥18（词库卡始终显示，无 bankId 时先弹词库选择器）
 * ★ 免费/付费对比 + 会员权益列表
 * ★ 测试解锁：连点标题 5 次（仅开发/体验版）
 *
 * ★ 事件：
 *   paid   — 支付/解锁成功，父级刷新并继续
 *   close  — 用户关闭弹窗
 */
var membershipService = require('../../services/membershipService')
var wordBanks = require('../../services/wordBanks')

/** 分转元显示：990→¥9.9，1800→¥18 */
function fmtFee(fee) {
  var yuan = fee / 100
  return '¥' + (yuan % 1 === 0 ? String(yuan) : yuan.toFixed(2))
}

/** 内部档位ID → 微信虚拟支付道具ID 映射（旧ID → 新道具ID） */
var PRODUCT_ID_MAP = {
  monthly: 'vip_monthly',
  quarterly: 'vip_quarterly',
  bank_lifetime: 'unlock_bank'
}

// 各功能场景文案（★ 效果/价值型，诱惑力优先）
var FEATURE_META = {
  wordDetail: {
    title: 'AI 单词详解 · 会员专属',
    subtitle: 'AI 帮你把难词变成故事，过目不忘',
    freeText: '基础三维度（词根词缀 / 常见搭配 / 近义词辨析）',
    paidText: 'AI 联想记忆 + 联动例句 + 用这些词生成短文 + 再生成一批'
  },
  context: {
    title: '语境练习场 · 会员专属',
    subtitle: '学 1 个词顶 5 遍，5 步吃透不遗忘',
    freeText: '基础背词（无 AI 语境练习）',
    paidText: 'AI 短文 → 精读 → 完形 → 造句 → 对话\n+ 真题风格短文 · 语法专项训练'
  },
  article: {
    title: 'AI 短文 · 会员专属',
    subtitle: '你学的词，AI 帮你写成专属英文故事',
    freeText: '基础背词（无 AI 短文）',
    paidText: '无限生成 · 选词自由 · 真题风格 / 语法专项自选'
  },
  default: {
    title: '会员专属功能',
    subtitle: '开通会员，解锁全部 AI 能力',
    freeText: '部分基础功能',
    paidText: '全部 AI 功能'
  }
}

// ★ 简单模式的精简亮点（按场景区分，只保留最主要的功能卖点）
var SIMPLE_BENEFITS_MAP = {
  context: [
    '5 步学习流：短文 → 精读 → 完形 → 造句 → 对话',
    '真题风格短文：四级 / 六级 / 高考 / 雅思 / 考研',
    '语法专项训练：指定句型定向生成短文',
    '无限生成 · 选词自由'
  ],
  article: [
    '你学的词，AI 帮你写成专属英文故事',
    '无限生成 · 选词自由 · 语法/时态/风格自选',
    '真题风格 / 语法专项定向训练',
    'AI 单词详解 + 例句联动'
  ],
  default: [
    '解锁全部 AI 功能',
    '无限生成 · 选词自由',
    '持续更新，会员优先体验'
  ]
}

Component({
  options: {
    addGlobalClass: true
  },

  properties: {
    show: { type: Boolean, value: false },
    /** feature: wordDetail | context | article */
    feature: { type: String, value: 'default' },
    /** 词库ID（词库解锁用，context 必传） */
    bankId: { type: String, value: '' },
    /** ★ 简单模式（语境练习场用）：只显示季卡 + 「立即解锁」，隐藏月卡/词库卡/对比/权益列表 */
    simple: { type: Boolean, value: false }
  },

  data: {
    meta: FEATURE_META.default,
    monthlyFee: '¥9.9',
    quarterlyFee: '¥24.9',
    bankFee: '¥18',
    bankName: '',
    selectedId: 'monthly',
    paying: false,
    tapCount: 0,
    themeClass: '',
    // ★ 词库选择器（无 bankId 场景：先选词库再解锁）
    showBankPicker: false,
    availableBanks: [],
    pendingBankId: '',
    benefits: [
      { icon: '📖', title: 'AI 短文', desc: '你学的词写成专属英文故事，无限生成' },
      { icon: '🎯', title: '语境练习场', desc: '短文→精读→完形→造句→对话，5 步吃透' },
      { icon: '🎓', title: '真题风格短文', desc: '四级/六级/高考/雅思/考研真题风，备考更对路', tag: 'new' },
      { icon: '⚙️', title: '语法专项训练', desc: '指定句型定向生成，定语从句/被动/虚拟语气…', tag: 'new' },
      { icon: '🔍', title: 'AI 单词详解', desc: '联想记忆 + 近义辨析 + 例句联动' },
      { icon: '📚', title: '词库永久解锁', desc: '一次付费终身使用，新词库优先体验' },
      { icon: '🌙', title: '更多新功能', desc: '持续更新中，会员优先体验' }
    ],
    // ★ 简单模式：只列主要功能亮点（按场景区分，紧凑不啰嗦）
    simpleBenefits: [
      '解锁全部 AI 功能',
      '无限生成 · 选词自由',
      '持续更新，会员优先体验'
    ]
  },

  lifetimes: {
    attached() {
      this._refresh()
      this._syncTheme()
    }
  },

  observers: {
    'show, feature, bankId, simple': function (show, feature, bankId, simple) {
      if (show) {
        this._refresh(feature, bankId)
        this.setData({ tapCount: 0, showBankPicker: false })
      }
      this._syncTheme()
    }
  },

  methods: {
    /** 同步主题类（夜间模式） */
    _syncTheme() {
      try {
        const dark = wx.getStorageSync('themeMode') === 'dark'
        const tc = dark ? 'theme-dark' : ''
        if (this.data.themeClass !== tc) this.setData({ themeClass: tc })
      } catch (e) {}
    },
    /** 刷新价格 + 场景文案 */
    _refresh(feature, bankId) {
      var f = feature || this.data.feature || 'default'
      var meta = FEATURE_META[f] || FEATURE_META.default

      // 价格从 PRICE_TABLE 派生（改价只改一处）
      var prices = membershipService.getPriceList()
      var monthlyFee = '¥9.9', quarterlyFee = '¥24.9', bankFee = '¥18'
      for (var i = 0; i < prices.length; i++) {
        if (prices[i].id === 'monthly') monthlyFee = fmtFee(prices[i].fee)
        if (prices[i].id === 'quarterly') quarterlyFee = fmtFee(prices[i].fee)
        if (prices[i].id === 'bank_lifetime') bankFee = fmtFee(prices[i].fee)
      }

      // ★ 词库卡始终显示（无 bankId 时走词库选择器流程）
      var bId = bankId !== undefined ? bankId : this.data.bankId
      // 同步加载可选词库列表（wordBanks.getBankList 已合并内置 + 自定义词库）
      this._loadAvailableBanks()
      // 词库卡 desc 显示词库名（有 bankId 时从列表反查）
      var bankName = ''
      if (bId) {
        var banks = this.data.availableBanks
        for (var j = 0; j < banks.length; j++) {
          if (banks[j].id === bId) { bankName = banks[j].name; break }
        }
        if (!bankName) bankName = bId
      }
      // 档位默认：context 且已有词库 → 词库档（更划算）；其余默认季卡（推荐）；
      // 用户已通过词库选择器明确选词库档且有词库 → 保留选择
      // ★ 简单模式：固定季卡（语境练习场只卖季卡，界面最简）
      var prevSelected = this.data.selectedId
      var selectedId
      if (this.data.simple) {
        selectedId = 'quarterly'
      } else if (prevSelected === 'bank_lifetime' && bId) {
        selectedId = 'bank_lifetime'
      } else {
        selectedId = (bId && f === 'context') ? 'bank_lifetime' : 'quarterly'
      }

      this.setData({
        meta: meta,
        monthlyFee: monthlyFee,
        quarterlyFee: quarterlyFee,
        bankFee: bankFee,
        bankName: bankName,
        selectedId: selectedId,
        // ★ 简单模式亮点按场景切换（语境练习场 / AI短文 各有侧重）
        simpleBenefits: SIMPLE_BENEFITS_MAP[f] || SIMPLE_BENEFITS_MAP.default
      })
    },

    /** ★ 加载可选词库列表（本地词库，不新增云调用） */
    _loadAvailableBanks() {
      var list = []
      try {
        // wordBanks.getBankList() 已合并内置词库(BANK_META) + 自定义词库(localStorage)
        var banks = wordBanks.getBankList ? wordBanks.getBankList() : []
        for (var i = 0; i < banks.length; i++) {
          var b = banks[i]
          if (!b || !b.id) continue
          list.push({ id: b.id, name: b.name || b.id, count: b.count || 0 })
        }
      } catch (e) {
        list = []
      }
      this.setData({ availableBanks: list })
    },

    /** 选择价格档位 */
    onSelect(e) {
      var id = e.currentTarget.dataset.id
      // ★ 无 bankId 时点词库卡：先弹词库选择器，暂不切换选中档
      if (id === 'bank_lifetime' && !this.data.bankId) {
        if (this.data.availableBanks.length === 0) {
          wx.showToast({ title: '暂无可解锁词库', icon: 'none' })
          return
        }
        this.setData({ showBankPicker: true })
        return
      }
      this.setData({ selectedId: id })
    },

    /** ★ 词库选择器：选中某个词库 → 锁定 bank_lifetime 档 */
    onPickBank(e) {
      var id = e.currentTarget.dataset.id
      var name = e.currentTarget.dataset.name || id
      this.setData({
        bankId: id,
        bankName: name,
        showBankPicker: false,
        pendingBankId: '',
        selectedId: 'bank_lifetime'
      })
      // 刷新词库档价格显示（价格由 PRICE_TABLE 派生，保持同步）
      var prices = membershipService.getPriceList()
      var bankFee = '¥18'
      for (var i = 0; i < prices.length; i++) {
        if (prices[i].id === 'bank_lifetime') bankFee = fmtFee(prices[i].fee)
      }
      this.setData({ bankFee: bankFee })
    },

    /** 关闭词库选择器 */
    onCloseBankPicker() {
      this.setData({ showBankPicker: false })
    },

    /** ====== 点击开通 ====== */
    async onPay() {
      if (this.data.paying) return
      var internalId = this.data.selectedId
      var productId = PRODUCT_ID_MAP[internalId] || internalId
      var bankId = this.data.bankId
      // ★ 词库解锁必须有 bankId：无 bankId 时先弹词库选择器，不发起支付
      if (internalId === 'bank_lifetime' && !bankId) {
        this._loadAvailableBanks()
        if (this.data.availableBanks.length === 0) {
          wx.showToast({ title: '暂无可解锁词库', icon: 'none' })
        } else {
          this.setData({ showBankPicker: true })
        }
        return
      }
      this.setData({ paying: true })
      try {
        var res = await membershipService.payOrder(productId, bankId)
        if (res.ok) {
          // 刷新 app 内存态
          var app = getApp()
          if (app && app.globalData) {
            app.globalData.vipStatus = membershipService.getVipStatus()
          }
          wx.showToast({ title: '开通成功！', icon: 'success', duration: 1500 })
          var self = this
          setTimeout(function () {
            self.setData({ paying: false })
            self.triggerEvent('paid', { productId: productId })
          }, 1500)
        } else {
          this.setData({ paying: false })
          wx.showToast({ title: res.error || '开通失败', icon: 'none' })
        }
      } catch (e) {
        this.setData({ paying: false })
        var errMsg = (e && e.message) || String(e) || '未知错误'
        wx.showToast({ title: '开通失败：' + errMsg, icon: 'none' })
      }
    },

    /** 关闭弹窗 */
    onClose() {
      // ★ 同时关闭词库选择器（若已打开）
      this.setData({ showBankPicker: false })
      this.triggerEvent('close')
    },

    /** ====== 打开会员服务协议 ======
     * catchtap 绑定：拦截事件冒泡，不会触发 paywall-mask 的 bindtap="onClose"
     */
    onOpenAgreement() {
      wx.navigateTo({ url: '/pages/agreement/agreement' })
    },

    /** ====== 【测试解锁】连点标题 5 次 ====== */
    onTitleTap() {
      var count = this.data.tapCount + 1
      if (count >= 5) {
        if (membershipService.triggerDevUnlock()) {
          wx.showToast({ title: '测试解锁已开启', icon: 'success' })
          this.setData({ tapCount: 0 })
          this.triggerEvent('paid', { devUnlock: true })
          return
        }
      }
      this.setData({ tapCount: count })
    },

    noop() {}
  }
})
