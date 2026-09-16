/**
 * 学习趋势柱状图组件（Canvas 2D）
 * ─────────────────────────────
 * ★ 功能：
 *   - 7天/30天切换
 *   - Canvas 2D 绘制靛蓝渐变柱（每日学习量对比，与全站色调统一）
 *   - 今日柱加深 + X 轴下方小三角标记
 *   - 进入页面柱体从 baseline 生长动画
 *   - 点击/拖动柱体显示 tooltip（新学/复习详情）
 *   - 平板端 max-width 600px 居中（由父页面 wxss 控制）
 */
const dataManager = require('../../services/dataManager')

Component({
  data: {
    range: 7,
    tooltip: null,
    isEmpty: false
  },

  lifetimes: {
    attached() {
      this._canvas = null
      this._ctx = null
      this._dpr = 1
      this._cssWidth = 0
      this._cssHeight = 0
      this._chartData = []
      this._points = []        // 折线数据点坐标 [{x, y, data, index}]
      this._animProgress = 0
      this._firstShow = true
      this._lastDataFingerprint = ''  // ★ 数据指纹，用于切换页面时判断是否需要重绘
      this._tooltipTimer = null
      // 触摸交互状态
      this._touchMode = 'none'  // 'none' | 'tap' | 'drag'
      this._touchStartX = 0
      this._touchStartY = 0
      this._touchMoved = false
      this._touchPoint = null
      this.initCanvas()
    },
    detached() {
      this._canvas = null
      this._ctx = null
      if (this._tooltipTimer) clearTimeout(this._tooltipTimer)
    }
  },

  pageLifetimes: {
    show() {
      // 页面 onShow 时刷新数据（从学习页返回时更新折线）
      if (this._firstShow) {
        this._firstShow = false
        return
      }
      if (!this._ctx) return
      // ★ 数据指纹对比：切换页面回来时，若数据未变化则只静默重绘当前帧（不重启动画），
      //   避免每次切页都看到折线从左到右重新画一遍（视觉卡顿/残留）
      var range = this.data.range
      var chartData = dataManager.getDailyStats(range)
      var fp = chartData.map(function (d) { return d.date + ':' + d.count }).join('|')
      if (fp === this._lastDataFingerprint) {
        this._chartData = chartData
        this.drawChart()  // 静态重绘，无动画
        return
      }
      this.loadData()
    },
    hide() {
      // ★ 离开页面（切 tab / 跳转到其它页）时清空画布内容：
      //   规避 iOS 上原生 canvas 图层穿透——折线图残留在底部 tab 栏之上、或显示在转场空白页上。
      //   仅清空像素（不销毁节点/上下文），残留的即为透明空图层，看不到折线；回来 show() 时正常重绘。
      if (this._ctx) {
        this._ctx.clearRect(0, 0, this._cssWidth, this._cssHeight)
      }
    }
  },

  methods: {
    /** 初始化 Canvas 2D */
    initCanvas() {
      const self = this
      const query = this.createSelectorQuery()
      query.select('#studyChart').fields({ node: true, size: true }).exec(function (res) {
        if (!res || !res[0] || !res[0].node) {
          console.error('[study-chart] canvas node not found')
          return
        }
        const canvas = res[0].node
        const ctx = canvas.getContext('2d')
        const dpr = (wx.getSystemInfoSync().pixelRatio) || 1
        canvas.width = res[0].width * dpr
        canvas.height = res[0].height * dpr
        ctx.scale(dpr, dpr)
        self._canvas = canvas
        self._ctx = ctx
        self._dpr = dpr
        self._cssWidth = res[0].width
        self._cssHeight = res[0].height
        self.loadData()
      })
    },

    /** 加载最近 N 天数据并启动动画 */
    loadData() {
      const range = this.data.range
      const chartData = dataManager.getDailyStats(range)
      const hasData = chartData.some(d => d.count > 0)
      this._chartData = chartData
      // ★ 记录数据指纹（日期+计数序列），切换页面回来时对比，未变化则不重绘
      this._lastDataFingerprint = chartData.map(function (d) { return d.date + ':' + d.count }).join('|')
      this._animProgress = 0
      this.setData({ isEmpty: !hasData })
      if (hasData) {
        this.startAnimation()
      } else {
        this.drawChart()  // 仍然绘制空状态（0值折线）
      }
    },

    /** 从左到右绘制动画 */
    startAnimation() {
      const self = this
      const startTs = Date.now()
      const duration = 800

      function frame() {
        const elapsed = Date.now() - startTs
        let progress = Math.min(elapsed / duration, 1)
        // ease-out cubic
        progress = 1 - Math.pow(1 - progress, 3)
        self._animProgress = progress
        self.drawChart()
        if (progress < 1 && self._canvas) {
          self._canvas.requestAnimationFrame(frame)
        }
      }
      if (this._canvas) {
        this._canvas.requestAnimationFrame(frame)
      }
    },

    /** 读取当前主题模式（与 utils/theme.js 的存储 key 一致） */
    _isDarkTheme() {
      try {
        return wx.getStorageSync('themeMode') === 'dark'
      } catch (e) {
        return false
      }
    },

    /** 按主题返回画布配色（折线/坐标轴/文字/网格线） */
    _getPalette() {
      if (this._isDarkTheme()) {
        return {
          grid: '#2B2C34',                    // 网格线（--color-divider 暗色值）
          axisText: '#757684',                // 坐标轴文字（--color-text-hint 暗色值）
          barTop: '#8B93F8',                  // 柱体渐变顶（暗色提亮靛蓝）
          barBottom: '#6E76E0',               // 柱体渐变底
          today: '#A5B4FC',                   // 今日柱/今日标签（提亮）
          label: '#757684',                   // 普通日期标签
          touchDash: 'rgba(139, 147, 248, 0.5)',
          highlightFill: '#26272F',           // 触摸高亮点底色
          highlightStroke: '#8B93F8'
        }
      }
      return {
        grid: '#F0F0F2',
        axisText: '#9CA3AF',
        barTop: '#818CF8',                    // 柱体渐变顶
        barBottom: '#6366F1',                 // 柱体渐变底（品牌靛蓝）
        today: '#4F46E5',                     // 今日柱加深
        label: '#9CA3AF',
        touchDash: 'rgba(99, 102, 241, 0.5)',
        highlightFill: '#FFFFFF',
        highlightStroke: '#6366F1'
      }
    },

    /** 绘制折线填充图 */
    drawChart() {
      const ctx = this._ctx
      if (!ctx) return
      const w = this._cssWidth
      const h = this._cssHeight
      const data = this._chartData || []
      const range = this.data.range
      const pal = this._getPalette()

      ctx.clearRect(0, 0, w, h)

      // 边距
      const padLeft = 30
      const padRight = 14
      const padTop = 20
      const padBottom = 28
      const chartW = w - padLeft - padRight
      const chartH = h - padTop - padBottom
      // ★ 保存布局度量，供点按命中整列使用
      this._layout = { padLeft: padLeft, padRight: padRight, chartW: chartW, slotW: chartW / (data.length || 1) }

      // 计算 scaleMax
      let maxCount = 0
      data.forEach(d => { if (d.count > maxCount) maxCount = d.count })
      let scaleMax = 5
      while (scaleMax < maxCount) scaleMax += 5
      if (scaleMax <= 0) scaleMax = 5

      // Y 轴刻度（3 段横线）
      ctx.strokeStyle = pal.grid
      ctx.lineWidth = 1
      ctx.fillStyle = pal.axisText
      ctx.font = '10px sans-serif'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      const yTicks = 3
      for (let i = 0; i <= yTicks; i++) {
        const y = padTop + chartH * (1 - i / yTicks)
        ctx.beginPath()
        ctx.moveTo(padLeft, y)
        ctx.lineTo(w - padRight, y)
        ctx.stroke()
        const tickVal = Math.round(scaleMax * i / yTicks)
        ctx.fillText(String(tickVal), padLeft - 4, y)
      }

      // 计算所有柱体坐标（x 为柱中心，y 为柱顶）
      const baselineY = padTop + chartH  // X 轴 Y 坐标
      const slotW = chartW / (data.length || 1)
      const barW = Math.min(Math.max(slotW * 0.52, 3), data.length > 15 ? 8 : 20)
      const points = data.map((d, i) => {
        const x = padLeft + slotW * i + slotW / 2
        const y = d.count > 0
          ? padTop + chartH - (d.count / scaleMax) * chartH
          : baselineY  // 0 值柱贴 X 轴（不绘制）
        return { x, y, data: d, index: i }
      })
      this._points = points

      if (points.length === 0) return

      const animProgress = this._animProgress

      // ===== 柱体（靛蓝渐变，从 baseline 生长动画）=====
      const barGradient = ctx.createLinearGradient(0, padTop, 0, baselineY)
      barGradient.addColorStop(0, pal.barTop)
      barGradient.addColorStop(1, pal.barBottom)
      const todayGradient = ctx.createLinearGradient(0, padTop, 0, baselineY)
      todayGradient.addColorStop(0, pal.today)
      todayGradient.addColorStop(1, pal.barBottom)
      const radius = Math.min(barW / 2, 4)

      points.forEach((p, i) => {
        if (p.data.count <= 0) return
        // 每根柱错峰生长：整体进度内按序号微错开，波浪式立起
        const local = Math.min(Math.max(animProgress * 1.35 - i / points.length * 0.35, 0), 1)
        const h = (baselineY - p.y) * local
        if (h < 0.5) return
        const x = p.x - barW / 2
        const y = baselineY - h
        ctx.fillStyle = i === points.length - 1 ? todayGradient : barGradient
        ctx.beginPath()
        // 圆角柱（仅顶部两角）
        if (ctx.roundRect) {
          ctx.roundRect(x, y, barW, h, [radius, radius, 0, 0])
        } else {
          ctx.moveTo(x, baselineY)
          ctx.lineTo(x, y + radius)
          ctx.arcTo(x, y, x + radius, y, radius)
          ctx.lineTo(x + barW - radius, y)
          ctx.arcTo(x + barW, y, x + barW, y + radius, radius)
          ctx.lineTo(x + barW, baselineY)
          ctx.closePath()
        }
        ctx.fill()
      })

      // ===== 7 天视图：柱顶常驻数字（免点即读；0 值不标，30 天太密不标）=====
      if (range === 7 && animProgress > 0.85) {
        ctx.globalAlpha = Math.min((animProgress - 0.85) / 0.15, 1)
        ctx.font = 'bold 9px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'bottom'
        points.forEach((p, i) => {
          if (p.data.count <= 0) return
          ctx.fillStyle = i === points.length - 1 ? pal.today : pal.barBottom
          ctx.fillText(String(p.data.count), p.x, p.y - 3)
        })
        ctx.globalAlpha = 1
      }

      // ===== 今日标记（最后一根柱的 X 轴下方小三角）=====
      const isTodayIdx = points.length - 1
      if (animProgress > 0.92 && points.length > 0) {
        const today = points[isTodayIdx]
        ctx.fillStyle = pal.today
        ctx.beginPath()
        const tx = today.x
        const ty = baselineY + 2
        ctx.moveTo(tx - 4, ty)
        ctx.lineTo(tx + 4, ty)
        ctx.lineTo(tx, ty + 5)
        ctx.closePath()
        ctx.fill()
      }

      // ===== X 轴日期标签 =====
      points.forEach((p, i) => {
        const isToday = (i === isTodayIdx)
        const showLabel = range === 7 ? true : (i % 5 === 0 || isToday)
        if (showLabel) {
          // ★ 7 天视图显示星期（今天显示"今天"），30 天仍显示日期
          const dateLabel = (range === 7)
            ? (isToday ? '今天' : this._formatWeekday(p.data.dateStr))
            : this._formatDateLabel(p.data.dateStr)
          ctx.fillStyle = isToday ? pal.today : pal.label
          ctx.font = isToday ? 'bold 9px sans-serif' : '9px sans-serif'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          // 今日标签下移避开三角
          const labelY = baselineY + (isToday ? 10 : 6)
          ctx.fillText(dateLabel, p.x, labelY)
        }
      })

      // ===== 触摸指示线（拖动模式下显示）=====
      if (this._touchMode === 'drag' && this._touchPoint) {
        const tp = this._touchPoint
        // 竖直虚线指示线（主题色半透明）
        ctx.strokeStyle = pal.touchDash
        ctx.lineWidth = 1
        ctx.setLineDash([3, 3])
        ctx.beginPath()
        ctx.moveTo(tp.x, padTop)
        ctx.lineTo(tp.x, baselineY)
        ctx.stroke()
        ctx.setLineDash([])

        // 高亮数据点（柱顶圆圈 + 靛蓝描边）
        ctx.fillStyle = pal.highlightFill
        ctx.strokeStyle = pal.highlightStroke
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(tp.x, tp.y, 6, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
    },

    /** "2026-07-18" → "五"（星期几） */
    _formatWeekday(dateStr) {
      const parts = (dateStr || '').split('-')
      if (parts.length < 3) return ''
      const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]))
      return '日一二三四五六'[d.getDay()] || ''
    },

    /** "2026-07-18" → "7/18" */
    _formatDateLabel(dateStr) {
      const parts = (dateStr || '').split('-')
      if (parts.length < 3) return ''
      return parseInt(parts[1]) + '/' + parseInt(parts[2])
    },

    /** 切换 7/30 天 */
    onSwitchRange(e) {
      const range = parseInt(e.currentTarget.dataset.range)
      if (range === this.data.range) return
      this.setData({ range: range, tooltip: null })
      this.loadData()
    },

    /** ===== 触摸交互：长按拖动跟随浮层 ===== */

    onTouchStart(e) {
      const touch = e.touches[0]
      if (!touch) return
      this._touchMode = 'tap'
      this._touchStartX = touch.x
      this._touchStartY = touch.y
      this._touchMoved = false
    },

    onTouchMove(e) {
      const touch = e.touches[0]
      if (!touch) return
      const dx = Math.abs(touch.x - this._touchStartX)
      const dy = Math.abs(touch.y - this._touchStartY)

      // 移动超过阈值（5px），进入拖动模式
      if (this._touchMode === 'tap' && (dx > 5 || dy > 5)) {
        this._touchMode = 'drag'
        // 清除点击 tooltip（避免跟拖动浮层冲突）
        if (this._tooltipTimer) clearTimeout(this._tooltipTimer)
        this.setData({ tooltip: null })
      }

      if (this._touchMode === 'drag') {
        this._touchMoved = true
        this.updateTouchIndicator(touch.x)
      }
    },

    onTouchEnd(e) {
      const wasDrag = this._touchMode === 'drag'
      this._touchMode = 'none'
      this._touchPoint = null

      if (wasDrag) {
        // 拖动结束，清除指示线和浮层
        this.setData({ touchTooltip: null })
        this.drawChart()
      }
      // 短点击由 bindtap 触发 onCanvasTap，这里不处理
    },

    /** 拖动时更新指示线 + 浮层 */
    updateTouchIndicator(touchX) {
      if (!this._points || this._points.length === 0) return

      // 找最近的数据点
      let nearest = null
      let minDist = Infinity
      this._points.forEach(p => {
        const dist = Math.abs(p.x - touchX)
        if (dist < minDist) {
          minDist = dist
          nearest = p
        }
      })

      if (!nearest) return

      this._touchPoint = nearest
      this.drawChart()  // 重绘显示指示线和高亮点

      // 更新拖动浮层
      const d = nearest.data
      const tipW = 140
      let tx = nearest.x - tipW / 2
      tx = Math.min(Math.max(tx, 4), this._cssWidth - tipW - 4)
      let ty = nearest.y - 80
      const showBelow = ty < 4
      if (showBelow) ty = nearest.y + 14

      this.setData({
        touchTooltip: {
          x: tx,
          y: ty,
          dateStr: this._formatDateLong(d.dateStr),
          count: d.count,
          newCount: d.newCount,
          reviewCount: d.reviewCount,
          showBelow: showBelow
        }
      })
    },

    /** "2026-07-18" → "7月18日" */
    _formatDateLong(dateStr) {
      const parts = (dateStr || '').split('-')
      if (parts.length < 3) return ''
      return parseInt(parts[1]) + '月' + parseInt(parts[2]) + '日'
    },

    /** 点击数据点显示 tooltip（找最近点） */
    onCanvasTap(e) {
      // 拖动模式下不触发点击
      if (this._touchMoved) {
        this._touchMoved = false
        return
      }
      const touch = e.touches[0] || e.changedTouches[0]
      if (!touch) return
      const x = touch.x

      if (!this._points || !this._points.length || !this._layout) return

      // ★ 整列命中：点在柱图区内，按列宽换算出是哪一天（比"距柱心30px"宽松得多）
      const L = this._layout
      if (x < L.padLeft - L.slotW / 2 || x > L.padLeft + L.chartW + L.slotW / 2) {
        this.setData({ tooltip: null })
        return
      }
      let idx = Math.floor((x - L.padLeft) / L.slotW)
      idx = Math.max(0, Math.min(idx, this._points.length - 1))
      const nearest = this._points[idx]

      const d = nearest.data
      // tooltip 位置（相对 .chart-body 容器）
      const tipW = 110
      const tipH = 50
      let tx = nearest.x - tipW / 2
      tx = Math.min(Math.max(tx, 4), this._cssWidth - tipW - 4)
      let ty = nearest.y - tipH - 10
      const showBelow = ty < 4
      if (showBelow) ty = nearest.y + 12

      this.setData({
        tooltip: {
          x: tx,
          y: ty,
          dateStr: this._formatDateLabel(d.dateStr),
          count: d.count,
          newCount: d.newCount,
          reviewCount: d.reviewCount,
          showBelow: showBelow
        }
      })

      if (this._tooltipTimer) clearTimeout(this._tooltipTimer)
      this._tooltipTimer = setTimeout(() => {
        this.setData({ tooltip: null })
      }, 3000)
    },

    /** 关闭 tooltip */
    onCloseTooltip() {
      this.setData({ tooltip: null })
      if (this._tooltipTimer) clearTimeout(this._tooltipTimer)
    },

    noop() {}
  }
})
