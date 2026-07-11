/**
 * 付费弹窗组件 Paywall
 * ─────────────────────────────
 * ★ 价格锚定布局：永久卡淡化在上 → 月卡高亮推荐 → 周卡/单次小卡
 * ★ 分享解锁入口：<button open-type="share"> 触发页面分享
 * ★ 优惠券展示：读 membershipService.getCoupon()
 * ★ 测试解锁：连点标题 5 次（仅开发/体验版）
 *
 * ★ 事件：
 *   paid   — 支付/解锁成功，父级刷新并继续
 *   share  — 用户点了分享按钮，父级设标记
 *   close  — 用户关闭弹窗
 */
var membershipService = require('../../services/membershipService')

/** 分转元显示：8800→¥88，1899→¥18.99 */
function fmtFee(fee) {
  var yuan = fee / 100
  return '¥' + (yuan % 1 === 0 ? String(yuan) : yuan.toFixed(2))
}

Component({
  options: {
    addGlobalClass: true
  },

  properties: {
    show: { type: Boolean, value: false }
  },

  data: {
    selectedId: 'monthly',
    coupon: null,
    tapCount: 0,
    paying: false,
    // 显示价格
    lifetimeFee: '¥88',
    monthlyFee: '¥18.99',
    monthlyOriginalFee: '¥18.99',
    monthlyDiscounted: false,
    weeklyFee: '¥6.99',
    singleFee: '¥1.99'
  },

  lifetimes: {
    attached() {
      this._refreshData()
    }
  },

  observers: {
    'show': function (val) {
      if (val) {
        this._refreshData()
        this.setData({ tapCount: 0 })
      }
    }
  },

  methods: {
    /** 刷新价格 + 优惠券数据 */
    _refreshData() {
      var prices = membershipService.getPriceList()
      var coupon = membershipService.getCoupon()

      var lifetime, monthly, weekly, single
      for (var i = 0; i < prices.length; i++) {
        var p = prices[i]
        if (p.id === 'lifetime') lifetime = p
        else if (p.id === 'monthly') monthly = p
        else if (p.id === 'weekly') weekly = p
        else if (p.id === 'single') single = p
      }

      // 有优惠券时默认选中券对应的产品
      var selectedId = coupon ? coupon.target : 'monthly'

      this.setData({
        coupon: coupon,
        selectedId: selectedId,
        lifetimeFee: fmtFee(lifetime ? lifetime.fee : 8800),
        monthlyFee: fmtFee(monthly ? monthly.fee : 1899),
        monthlyOriginalFee: fmtFee(monthly ? monthly.originalFee : 1899),
        monthlyDiscounted: monthly ? monthly.discounted : false,
        weeklyFee: fmtFee(weekly ? weekly.fee : 699),
        singleFee: fmtFee(single ? single.fee : 199)
      })
    },

    /** 选择价格档位 */
    onSelect(e) {
      this.setData({ selectedId: e.currentTarget.dataset.id })
    },

    /** ====== 【付费判断逻辑】点击开通 ====== */
    async onPay() {
      if (this.data.paying) return
      var productId = this.data.selectedId
      this.setData({ paying: true })

      var res = await membershipService.payOrder(productId)

      if (res.ok) {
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
    },

    /** 分享按钮点击 → 通知父级设标记 */
    onShareTap() {
      this.triggerEvent('share')
    },

    /** 关闭弹窗 */
    onClose() {
      this.triggerEvent('close')
    },

    /** ====== 【测试解锁】连点标题 5 次 ====== */
    onTitleTap() {
      var count = this.data.tapCount + 1
      if (count >= 5) {
        var result = membershipService.triggerDevUnlock()
        if (result) {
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
