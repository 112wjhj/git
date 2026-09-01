/**
 * 学习趋势折线填充图组件（Canvas 2D）
 * ─────────────────────────────
 * ★ 功能：
 *   - 7天/30天切换
 *   - Canvas 2D 绘制折线 + 半透明渐变填充（山峦起伏感）
 *   - 折线颜色 #FF8C42（与打卡火焰色呼应），圆润连接
 *   - 数据点：有数据=实心橙圆+白边，0值=空心灰圆
 *   - 今日标记：X 轴下方小三角 + 日期标签加深
 *   - 进入页面折线从左到右绘制动画
 *   - 点击数据点显示 tooltip（新学/复习详情）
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
          line: '#FF8C42',                    // 折线（火焰色，深底上更醒目）
          fillTop: 'rgba(255, 140, 66, 0.35)',
          fillBottom: 'rgba(255, 140, 66, 0)',
          dotFill: '#FF8C42',                 // 有数据实心点
          dotStroke: '#FFE3CC',               // 数据点描边（暗色下用暖白，替代纯白）
          zeroFill: '#26272F',                // 0 值空心点底色（--color-card 暗色值）
          zeroStroke: '#757684',              // 0 值空心点描边
          today: '#FF8C42',                   // 今日标记/今日标签（提亮）
          label: '#757684',                   // 普通日期标签
          touchDash: 'rgba(255, 140, 66, 0.5)',
          highlightFill: '#26272F',           // 触摸高亮点底色
          highlightStroke: '#FF8C42'
        }
      }
      return {
        grid: '#F0F0F2',
        axisText: '#9CA3AF',
        line: '#FF8C42',
        fillTop: 'rgba(255, 140, 66, 0.3)',
        fillBottom: 'rgba(255, 140, 66, 0)',
        dotFill: '#FF8C42',
        dotStroke: '#FFFFFF',
        zeroFill: '#FFFFFF',
        zeroStroke: '#D1D5DB',
        today: '#FF6B35',
        label: '#9CA3AF',
        touchDash: 'rgba(255, 107, 53, 0.4)',
        highlightFill: '#FFFFFF',
        highlightStroke: '#FF6B35'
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
      const padTop = 18
      const padBottom = 28
      const chartW = w - padLeft - padRight
      const chartH = h - padTop - padBottom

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

      // 计算所有数据点坐标
      const baselineY = padTop + chartH  // X 轴 Y 坐标
      const points = data.map((d, i) => {
        const x = data.length === 1
          ? padLeft + chartW / 2
          : padLeft + (i / (data.length - 1)) * chartW
        const y = d.count > 0
          ? padTop + chartH - (d.count / scaleMax) * chartH
          : baselineY  // 0 值点贴 X 轴
        return { x, y, data: d, index: i }
      })
      this._points = points

      if (points.length === 0) return

      const animProgress = this._animProgress
      const drawW = chartW * animProgress

      // ===== 绘制填充区域 + 折线（带 clip 限制宽度，实现从左到右动画）=====
      if (points.length >= 2) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(padLeft - 2, padTop - 10, drawW + 4, chartH + 20)
        ctx.clip()

        // 1. 半透明渐变填充
        const fillGradient = ctx.createLinearGradient(0, padTop, 0, baselineY)
        fillGradient.addColorStop(0, pal.fillTop)
        fillGradient.addColorStop(1, pal.fillBottom)
        ctx.fillStyle = fillGradient

        ctx.beginPath()
        ctx.moveTo(points[0].x, baselineY)
        ctx.lineTo(points[0].x, points[0].y)
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y)
        }
        ctx.lineTo(points[points.length - 1].x, baselineY)
        ctx.closePath()
        ctx.fill()

        // 2. 折线（暖橙色直线连接，转折处尖角）
        ctx.strokeStyle = pal.line
        ctx.lineWidth = 2
        ctx.lineCap = 'butt'
        ctx.lineJoin = 'miter'
        ctx.beginPath()
        ctx.moveTo(points[0].x, points[0].y)
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y)
        }
        ctx.stroke()

        ctx.restore()
      }

      // ===== 数据点（动画后期淡入）=====
      if (animProgress > 0.8) {
        const dotOpacity = Math.min((animProgress - 0.8) / 0.2, 1)
        points.forEach((p, i) => {
          // 只绘制已经"画到"的点
          const pointProgress = data.length === 1 ? 1 : (p.x - padLeft) / chartW
          if (pointProgress > animProgress + 0.05) return

          ctx.globalAlpha = dotOpacity
          if (p.data.count > 0) {
            // 实心橙色圆点 + 描边
            ctx.fillStyle = pal.dotFill
            ctx.beginPath()
            ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = pal.dotStroke
            ctx.lineWidth = 1.5
            ctx.stroke()
          } else {
            // 空心灰色圆点（0值）
            ctx.fillStyle = pal.zeroFill
            ctx.strokeStyle = pal.zeroStroke
            ctx.lineWidth = 1.5
            ctx.beginPath()
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()
          }
          ctx.globalAlpha = 1
        })
      }

      // ===== 今日标记（最后一个点的 X 轴下方小三角）=====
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
          const dateLabel = this._formatDateLabel(p.data.dateStr)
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

        // 高亮数据点（更大圆圈 + 暖橙描边）
        ctx.fillStyle = pal.highlightFill
        ctx.strokeStyle = pal.highlightStroke
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(tp.x, tp.y, 6, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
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

      if (!this._points || this._points.length === 0) return

      // 找 X 坐标最近的数据点
      let nearest = null
      let minDist = Infinity
      this._points.forEach(p => {
        const dist = Math.abs(p.x - x)
        if (dist < minDist) {
          minDist = dist
          nearest = p
        }
      })

      // 距离太远不响应
      if (!nearest || minDist > 30) {
        this.setData({ tooltip: null })
        return
      }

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
