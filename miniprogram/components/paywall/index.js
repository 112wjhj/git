/**
 * 付费弹窗组件 Paywall v2
 * ─────────────────────────────
 * ★ 动态标题：根据 feature 显示 "AI单词详解/语境练习场/AI短文 - 会员专属"
 * ★ 双档价格：月卡 ¥9.9 / 词库永久解锁 ¥18（词库卡仅在有 bankId 时显示）
 * ★ 免费/付费对比 + 会员权益列表
 * ★ 测试解锁：连点标题 5 次（仅开发/体验版）
 *
 * ★ 事件：
 *   paid   — 支付/解锁成功，父级刷新并继续
 *   close  — 用户关闭弹窗
 */
var membershipService = require('../../services/membershipService')

/** 分转元显示：990→¥9.9，1800→¥18 */
function fmtFee(fee) {
  var yuan = fee / 100
  return '¥' + (yuan % 1 === 0 ? String(yuan) : yuan.toFixed(2))
}

/** 内部档位ID → 微信虚拟支付道具ID 映射（旧ID → 新道具ID） */
var PRODUCT_ID_MAP = {
  monthly: 'vip_monthly',
  bank_lifetime: 'unlock_bank'
}

// 各功能场景文案
var FEATURE_META = {
  wordDetail: {
    title: 'AI 单词详解 · 会员专属',
    subtitle: '解锁 AI 联想记忆与联动例句',
    freeText: '基础三维度（词根词缀 / 常见搭配 / 近义词辨析）',
    paidText: 'AI 联想记忆 + 联动例句 + 用这些词生成短文 + 再生成一批'
  },
  context: {
    title: '语境练习场 · 会员专属',
    subtitle: '5 步学习流，全方位吃透每个词',
    freeText: '不可使用',
    paidText: 'AI 短文 → 精读 → 完形填空 → 造句 → 对话 全四模式'
  },
  article: {
    title: 'AI 短文 · 会员专属',
    subtitle: '用你学过的词，AI 写出专属语境短文',
    freeText: '不可使用',
    paidText: '无限生成 · 手动选词 · 可选语法/时态/风格'
  },
  default: {
    title: '会员专属功能',
    subtitle: '开通会员，解锁全部 AI 能力',
    freeText: '部分基础功能',
    paidText: '全部 AI 功能'
  }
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
    bankId: { type: String, value: '' }
  },

  data: {
    meta: FEATURE_META.default,
    monthlyFee: '¥9.9',
    bankFee: '¥18',
    showBankOption: false,      // 仅当 bankId 非空时才显示词库解锁卡
    selectedId: 'monthly',
    paying: false,
    tapCount: 0,
    themeClass: '',
    benefits: [
      'AI 单词详解：联想记忆 + 联动例句',
      '语境练习场：5 步学习流全模式',
      'AI 短文：无限生成 · 语法/时态/风格自选',
      '智能加练：永久免费'
    ]
  },

  lifetimes: {
    attached() {
      this._refresh()
      this._syncTheme()
    }
  },

  observers: {
    'show, feature, bankId': function (show, feature, bankId) {
      if (show) {
        this._refresh(feature, bankId)
        this.setData({ tapCount: 0 })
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
      var monthlyFee = '¥9.9', bankFee = '¥18'
      for (var i = 0; i < prices.length; i++) {
        if (prices[i].id === 'monthly') monthlyFee = fmtFee(prices[i].fee)
        if (prices[i].id === 'bank_lifetime') bankFee = fmtFee(prices[i].fee)
      }

      // 仅当有 bankId 时才显示词库解锁卡
      var bId = bankId !== undefined ? bankId : this.data.bankId
      var showBankOption = !!bId
      // context 场景默认选词库解锁（更划算）；其余默认月卡
      var selectedId = (showBankOption && f === 'context') ? 'bank_lifetime' : 'monthly'

      this.setData({
        meta: meta,
        monthlyFee: monthlyFee,
        bankFee: bankFee,
        showBankOption: showBankOption,
        selectedId: selectedId
      })
    },

    /** 选择价格档位 */
    onSelect(e) {
      this.setData({ selectedId: e.currentTarget.dataset.id })
    },

    /** ====== 点击开通 ====== */
    async onPay() {
      if (this.data.paying) return
      var internalId = this.data.selectedId
      var productId = PRODUCT_ID_MAP[internalId] || internalId
      var bankId = this.data.bankId
      // 词库解锁必须有 bankId
      if (internalId === 'bank_lifetime' && !bankId) {
        wx.showToast({ title: '请先选择词库', icon: 'none' })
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
