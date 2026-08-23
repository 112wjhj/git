var coachProfile = require('../../services/coachProfile')

Component({
  data: {
    x: 0, y: 0,
    btnPx: 56,
    dragging: false,
    moved: false,
    _w: 375, _h: 667, _safeB: 0
  },

  lifetimes: {
    attached: function () { this._restore() }
  },

  methods: {
    _restore: function () {
      var info = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync())
      var w = info.windowWidth
      var h = info.windowHeight
      var safeB = (info.safeArea && info.safeArea.bottom) ? (h - info.safeArea.bottom) : 0
      // ★ 修复（审计 UI域 G1）：按钮实际尺寸按窗口宽度换算（112rpx → px），
      //   平板/Plus 机型边界钳制正确（原固定 56px 在平板下会把按钮拖出屏幕）
      var btnPx = Math.round(w * 112 / 750)
      var pos = null
      try { pos = wx.getStorageSync('qb_coach_fab_pos') } catch (e) {}
      var x, y
      if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
        x = pos.x; y = pos.y
      } else {
        x = w - btnPx - 16
        y = Math.round(h * 0.42)
      }
      // ★ 修复（审计 UI域 G2）：恢复时按当前窗口重新钳制（旋转/分屏/换设备后旧坐标可能越界）
      x = Math.max(0, Math.min(x, w - btnPx))
      y = Math.max(0, Math.min(y, h - btnPx - safeB))
      this.setData({ _w: w, _h: h, _safeB: safeB, btnPx: btnPx, x: x, y: y })
    },

    onTouchStart: function (e) {
      var t = e.touches[0]
      this._sx = t.clientX; this._sy = t.clientY
      this._ox = this.data.x; this._oy = this.data.y
      this.setData({ dragging: true, moved: false })
    },

    onTouchMove: function (e) {
      var t = e.touches[0]
      var dx = t.clientX - this._sx
      var dy = t.clientY - this._sy
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) this.setData({ moved: true })
      var nx = this._ox + dx
      var ny = this._oy + dy
      var btnPx = this.data.btnPx || 56
      var maxX = this.data._w - btnPx
      var maxY = this.data._h - btnPx - this.data._safeB
      nx = Math.max(0, Math.min(nx, maxX))
      ny = Math.max(0, Math.min(ny, maxY))
      this.setData({ x: nx, y: ny })
    },

    onTouchEnd: function () {
      this.setData({ dragging: false })
      try { wx.setStorageSync('qb_coach_fab_pos', { x: this.data.x, y: this.data.y }) } catch (e) {}
      if (this.data.moved) return
      if (!coachProfile.isOnboarded()) {
        wx.navigateTo({ url: '/pages/coach-onboarding/coach-onboarding' })
      } else {
        wx.navigateTo({ url: '/pages/coach/coach' })
      }
    }
  }
})
