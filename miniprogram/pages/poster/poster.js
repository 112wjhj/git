/**
 * 海报分享 · Canvas 2D 渲染
 * 支持两种模式：
 *   - 日常打卡（默认）
 *   - 结业纪念（mode=graduate）
 */
const BANK_STYLE = require('../../utils/bankStyles')
const { drawGraduatePoster } = require('../../utils/graduatePoster')

const W = 750
const H_DAILY = 1050
const H_GRADUATE = 1100
const H_PROFILE = 1050
const H_AI_ARTICLE = 1100

Page({
  data: {
    posterUrl: '',
    canvasWpx: 0,
    canvasHpx: 0
  },

  _mode: 'daily',
  _bankName: '', _bankIcon: '', _bankColor: '', _bankId: '',
  _wordsCount: 0, _dayDone: 1, _dayTotal: 10, _percent: 0,
  _totalWords: 0, _streakDays: 0, _totalStudyDays: 0,
  _date: '',
  _articleTitle: '', _goldenLine: '', _genreLabel: '',

  onLoad(options) {
    const mode = options.mode || 'daily'
    this._mode = mode

    const sid = decodeURIComponent(options.bankId || '')
    const style = BANK_STYLE[sid] || { color: '#6366F1', icon: '📖' }
    this._bankId = sid
    this._bankName = decodeURIComponent(options.bankName || '七遍词')
    this._bankIcon = style.icon
    this._bankColor = style.color
    this._wordsCount = parseInt(options.wordsCount) || 0
    this._percent = parseInt(options.percent) || 0

    if (mode === 'graduate') {
      this._totalWords = parseInt(options.totalWords) || 0
      this._streakDays = parseInt(options.streakDays) || 0
      this._totalStudyDays = parseInt(options.totalStudyDays) || 0
    } else if (mode === 'profile') {
      this._totalWords = parseInt(options.totalWords) || 0
      this._streakDays = parseInt(options.streakDays) || 0
      this._totalStudyDays = parseInt(options.totalStudyDays) || 0
    } else if (mode === 'ai-article') {
      this._articleTitle = decodeURIComponent(options.articleTitle || 'AI 专属短文')
      this._goldenLine = decodeURIComponent(options.goldenLine || '')
      this._genreLabel = decodeURIComponent(options.genreLabel || '')
      this._totalStudyDays = parseInt(options.totalStudyDays) || 0
    } else {
      this._dayDone = parseInt(options.dayDone) || 1
      this._dayTotal = parseInt(options.dayTotal) || 10
    }

    const d = new Date()
    this._date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`

    const canvasH = mode === 'graduate' ? H_GRADUATE : mode === 'profile' ? H_PROFILE : mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
    const dpr = wx.getSystemInfoSync().pixelRatio || 2
    this.setData({ canvasWpx: W / dpr, canvasHpx: canvasH / dpr }, () => {
      this._drawPoster()
    })
  },

  _canvas: null,
  _qrImage: null,

  _drawPoster() {
    const that = this
    const query = wx.createSelectorQuery()
    query.select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec(res => {
        if (!res[0] || !res[0].node) {
          wx.showToast({ title: '生成失败', icon: 'none' })
          return
        }
        const canvas = res[0].node
        const ctx = canvas.getContext('2d')
        const dpr = wx.getSystemInfoSync().pixelRatio || 2
        const canvasH = this._mode === 'graduate' ? H_GRADUATE : this._mode === 'profile' ? H_PROFILE : this._mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
        // 缓冲区 = 逻辑尺寸 × dpr，确保 ctx.scale(dpr) 后逻辑坐标系(0~750)完整映射到设备像素
        canvas.width = W * dpr
        canvas.height = canvasH * dpr
        ctx.scale(dpr, dpr)

        that._canvas = canvas
        that._loadQRCode(canvas, () => {
          that._render(ctx)
        })
      })
  },

  _loadQRCode(canvas, callback) {
    const QR_LOCAL = '/images/qr_code.jpg'
    const QR_FILE_ID = 'cloud://cloud1-d8gj73kil262dd09a.636c-cloud1-d8gj73kil262dd09a-1440357107/gh_3f7ce76af132_258.jpg'
    let settled = false
    const done = () => { if (!settled) { settled = true; callback() } }
    const guard = setTimeout(() => {
      console.warn('[poster] QR 加载超时')
      this._qrImage = null; done()
    }, 6000)

    // 优先本地图片（零权限、零网络依赖）
    const loadLocal = () => {
      const img = canvas.createImage()
      img.onload = () => { clearTimeout(guard); this._qrImage = img; console.log('[poster] QR 本地加载成功'); done() }
      img.onerror = () => { console.log('[poster] QR 本地无文件，尝试云下载'); loadCloud() }
      img.src = QR_LOCAL
    }

    // 兜底：云下载（需要权限/网络）
    const loadCloud = () => {
      try {
        wx.cloud.downloadFile({
          fileID: QR_FILE_ID,
          success: res => {
            clearTimeout(guard)
            console.log('[poster] QR 云下载成功')
            const img = canvas.createImage()
            img.onload = () => { this._qrImage = img; done() }
            img.onerror = () => { this._qrImage = null; done() }
            img.src = res.tempFilePath
          },
          fail: err => {
            clearTimeout(guard)
            console.warn('[poster] QR 云下载失败:', err)
            this._qrImage = null; done()
          }
        })
      } catch (e) {
        clearTimeout(guard)
        console.warn('[poster] QR 云下载异常:', e)
        this._qrImage = null; done()
      }
    }

    loadLocal()
  },

  _render(ctx) {
    if (this._mode === 'graduate') {
      this._renderGraduate(ctx)
    } else if (this._mode === 'profile') {
      this._renderProfile(ctx)
    } else if (this._mode === 'ai-article') {
      this._renderAiArticle(ctx)
    } else {
      this._renderDaily(ctx)
    }
  },

  /* =============================================
     结业海报
     ============================================= */
  _renderGraduate(ctx) {
    const self = this
    drawGraduatePoster(ctx, W, H_GRADUATE, {
      bankIcon: this._bankIcon,
      bankName: this._bankName,
      color: this._bankColor,
      wordsCount: this._wordsCount,
      totalWords: this._totalWords,
      streakDays: this._streakDays,
      totalStudyDays: this._totalStudyDays,
      date: this._date
    }, this._roundRect.bind(this), this._lightenColor.bind(this), this._qrImage)
    this._exportImage()
  },

  /* =============================================
     成长足迹海报（profile 模式）
     ============================================= */
  _renderProfile(ctx) {
    const w = W, h = H_PROFILE
    const color = '#6366F1'
    const totalWords = this._totalWords
    const streakDays = this._streakDays
    const totalStudyDays = this._totalStudyDays
    const date = this._date

    console.log('[poster] _renderProfile 开始, d=', { totalWords, streakDays, totalStudyDays, date })

    // 背景
    ctx.fillStyle = '#FFFFFF'
    this._roundRect(ctx, 0, 0, w, h, 0)
    ctx.fill()

    // 顶部渐变条
    const grad = ctx.createLinearGradient(0, 0, w, 0)
    grad.addColorStop(0, color)
    grad.addColorStop(1, this._lightenColor(color, 0.3))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, 220)
    ctx.quadraticCurveTo(w / 2, 300, 0, 220)
    ctx.closePath(); ctx.fill()

    // 标题（纯文字，不用 emoji）
    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('成长足迹', w / 2, 100)
    ctx.font = 'bold 36px sans-serif'; ctx.fillText('七遍词', w / 2, 155)
    ctx.font = '22px sans-serif'; ctx.fillText('我的学习数据', w / 2, 190)

    // 日期
    ctx.fillStyle = '#9CA3AF'; ctx.font = '24px sans-serif'; ctx.fillText(date, w / 2, 260)

    // 三列数据卡片（纯文字标签，不用 emoji）
    const cardW = (w - 180) / 3
    const cardH = 140
    const cardY = 310
    const cardGap = 20
    const stats = [
      { label: '词', value: String(totalWords), desc: '累计学习' },
      { label: '天', value: String(streakDays), desc: '连续打卡' },
      { label: '天', value: String(totalStudyDays), desc: '坚持学习' }
    ]

    stats.forEach((s, i) => {
      const cx = 80 + i * (cardW + cardGap)

      // 卡片背景
      ctx.save()
      ctx.fillStyle = '#F5F3FF'
      ctx.shadowColor = 'rgba(99,102,241,0.08)'
      ctx.shadowBlur = 10
      ctx.shadowOffsetY = 2
      this._roundRect(ctx, cx, cardY, cardW, cardH, 16)
      ctx.fill()
      ctx.restore()

      // 数值 + 单位
      ctx.textAlign = 'center'
      const numVal = parseInt(s.value) || 0
      if (s.label === '词') {
        ctx.fillStyle = '#1F2937'
        ctx.font = 'bold 44px sans-serif'
        ctx.fillText(String(numVal), cx + cardW / 2, cardY + 55)
      } else {
        ctx.fillStyle = '#1F2937'
        ctx.font = 'bold 40px sans-serif'
        ctx.fillText(String(numVal) + s.label, cx + cardW / 2, cardY + 55)
      }

      // 描述标签
      ctx.fillStyle = '#6B7280'
      ctx.font = '20px sans-serif'
      ctx.fillText(s.desc, cx + cardW / 2, cardY + 115)
    })

    // 分隔线
    const sepY = cardY + cardH + 40
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(80, sepY); ctx.lineTo(w - 80, sepY); ctx.stroke()

    // 激励语
    ctx.fillStyle = '#6366F1'
    ctx.font = 'bold 28px sans-serif'
    ctx.fillText('每一次坚持，都在让未来更清晰', w / 2, sepY + 60)

    ctx.fillStyle = '#9CA3AF'
    ctx.font = 'italic 22px sans-serif'
    ctx.fillText('不积跬步，无以至千里', w / 2, sepY + 100)

    // 品牌区
    const brandY = sepY + 135
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(80, brandY); ctx.lineTo(w - 80, brandY); ctx.stroke()
    ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'; ctx.fillText('七遍词 · 艾宾浩斯遗忘曲线记忆法', w / 2, brandY + 35)

    // 小程序码
    const qrSize = 160
    const qrX = (w - qrSize) / 2
    const qrY = brandY + 55
    if (this._qrImage) {
      ctx.drawImage(this._qrImage, qrX, qrY, qrSize, qrSize)
    } else {
      // 手绘占位框：云下载超时/失败时确保底部不空白
      ctx.save()
      ctx.fillStyle = '#F9FAFB'
      ctx.strokeStyle = '#D1D5DB'
      ctx.lineWidth = 2
      ctx.setLineDash([8, 6])
      this._roundRect(ctx, qrX, qrY, qrSize, qrSize, 16)
      ctx.fill()
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '32px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText('☁', qrX + qrSize / 2, qrY + 50)
      ctx.font = '20px sans-serif'
      ctx.fillText('扫一扫', qrX + qrSize / 2, qrY + 82)
      ctx.fillText('一起背单词', qrX + qrSize / 2, qrY + 110)
      ctx.restore()
    }
    ctx.fillStyle = '#B0B7C3'; ctx.font = '18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('长按识别小程序码，一起背单词', w / 2, brandY + 230)

    console.log('[poster] _renderProfile 完成 → _exportImage')
    this._exportImage()
  },

  /* =============================================
     AI 短文海报
     ============================================= */
  _renderAiArticle(ctx) {
    const w = W, h = H_AI_ARTICLE
    const color = '#6366F1'
    const title = this._articleTitle || 'AI 专属短文'
    const golden = this._goldenLine || ''
    const genre = this._genreLabel || ''
    const studyDays = this._totalStudyDays || 0
    const date = this._date

    // 背景
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, w, h)

    // 顶部渐变条
    const grad = ctx.createLinearGradient(0, 0, w, 0)
    grad.addColorStop(0, color)
    grad.addColorStop(1, this._lightenColor(color, 0.3))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, 220)
    ctx.quadraticCurveTo(w / 2, 300, 0, 220)
    ctx.closePath(); ctx.fill()

    // 标题区
    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('✨ AI 语境短文', w / 2, 100)
    ctx.font = 'bold 28px sans-serif'
    ctx.fillText('七遍词 · 用你的单词写故事', w / 2, 145)
    ctx.font = '22px sans-serif'
    ctx.fillText(genre ? '文体：' + genre : '', w / 2, 185)

    // 日期
    ctx.fillStyle = '#9CA3AF'; ctx.font = '24px sans-serif'; ctx.fillText(date, w / 2, 255)

    // 文章标题
    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 40px sans-serif'
    // 标题过长时截断
    let displayTitle = title
    if (ctx.measureText(displayTitle).width > w - 120) {
      while (ctx.measureText(displayTitle + '...').width > w - 120 && displayTitle.length > 0) {
        displayTitle = displayTitle.slice(0, -1)
      }
      displayTitle += '...'
    }
    ctx.fillText(displayTitle, w / 2, 340)

    // 分隔线
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(80, 390); ctx.lineTo(w - 80, 390); ctx.stroke()

    // 金句区
    if (golden) {
      // 金句背景
      ctx.fillStyle = '#FFF8EC'
      this._roundRect(ctx, 80, 420, w - 160, 180, 16)
      ctx.fill()

      // 左侧竖线
      ctx.fillStyle = '#F59E0B'
      ctx.fillRect(80, 420, 6, 180)

      // 引号
      ctx.fillStyle = '#F59E0B'; ctx.font = 'bold 48px serif'; ctx.textAlign = 'left'
      ctx.fillText('"', 100, 470)

      // 金句文字（自动换行）
      ctx.fillStyle = '#92400E'; ctx.font = 'italic 26px sans-serif'
      this._drawWrappedText(ctx, golden, 130, 480, w - 220, 40)

      ctx.textAlign = 'center'
    }

    // 学习天数
    const statsY = golden ? 650 : 440
    ctx.fillStyle = '#6366F1'; ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText(studyDays + ' 天', w / 2, statsY)
    ctx.fillStyle = '#6B7280'; ctx.font = '24px sans-serif'
    ctx.fillText('坚持学习', w / 2, statsY + 35)

    // 激励语
    ctx.fillStyle = '#9CA3AF'; ctx.font = 'italic 24px sans-serif'
    ctx.fillText('每一个单词，都是通往世界的钥匙', w / 2, statsY + 100)

    // 品牌
    const brandY = statsY + 140
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(80, brandY); ctx.lineTo(w - 80, brandY); ctx.stroke()
    ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'
    ctx.fillText('七遍词 · AI 语境短文', w / 2, brandY + 35)

    // 小程序码
    const qrSize = 160
    const qrX = (w - qrSize) / 2
    const qrY = brandY + 55
    if (this._qrImage) {
      ctx.drawImage(this._qrImage, qrX, qrY, qrSize, qrSize)
    } else {
      ctx.save()
      ctx.fillStyle = '#F9FAFB'
      ctx.strokeStyle = '#D1D5DB'
      ctx.lineWidth = 2
      ctx.setLineDash([8, 6])
      this._roundRect(ctx, qrX, qrY, qrSize, qrSize, 16)
      ctx.fill(); ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '32px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText('☁', qrX + qrSize / 2, qrY + 50)
      ctx.font = '20px sans-serif'
      ctx.fillText('扫一扫', qrX + qrSize / 2, qrY + 82)
      ctx.fillText('一起背单词', qrX + qrSize / 2, qrY + 110)
      ctx.restore()
    }
    ctx.fillStyle = '#B0B7C3'; ctx.font = '18px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText('长按识别小程序码，一起背单词', w / 2, qrY + qrSize + 30)

    this._exportImage()
  },

  /** Canvas 文字自动换行 */
  _drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
    const chars = text.split('')
    let line = ''
    let lineY = y
    for (let i = 0; i < chars.length; i++) {
      const testLine = line + chars[i]
      if (ctx.measureText(testLine).width > maxWidth && line.length > 0) {
        ctx.fillText(line, x, lineY)
        line = chars[i]
        lineY += lineHeight
        if (lineY > y + lineHeight * 3) break // 最多 4 行
      } else {
        line = testLine
      }
    }
    if (line) ctx.fillText(line, x, lineY)
  },

  /* =============================================
     每日打卡海报
     ============================================= */
  _renderDaily(ctx) {
    const w = W, h = H_DAILY
    const color = this._bankColor
    const icon = this._bankIcon
    const name = this._bankName
    const words = this._wordsCount
    const dayDone = this._dayDone
    const dayTotal = this._dayTotal
    const percent = this._percent
    const date = this._date

    // 背景
    ctx.fillStyle = '#FFFFFF'
    this._roundRect(ctx, 0, 0, w, h, 0)
    ctx.fill()

    // 顶部渐变条
    const grad = ctx.createLinearGradient(0, 0, w, 0)
    grad.addColorStop(0, color)
    grad.addColorStop(1, this._lightenColor(color, 0.3))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, 220)
    ctx.quadraticCurveTo(w / 2, 300, 0, 220)
    ctx.closePath(); ctx.fill()

    // 图标 + 名称
    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'
    ctx.fillText(icon, w / 2, 100)
    ctx.font = 'bold 36px sans-serif'; ctx.fillText(name, w / 2, 155)
    ctx.font = '22px sans-serif'; ctx.fillText('艾宾浩斯遗忘曲线打卡', w / 2, 190)

    // 日期
    ctx.fillStyle = '#9CA3AF'; ctx.font = '24px sans-serif'; ctx.fillText(date, w / 2, 260)

    // 今日词汇
    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 96px sans-serif'; ctx.fillText(String(words), w / 2, 360)
    ctx.fillStyle = '#6B7280'; ctx.font = '26px sans-serif'; ctx.fillText('今日学习词汇', w / 2, 400)

    // 分隔
    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(80, 440); ctx.lineTo(w - 80, 440); ctx.stroke()

    // 进度两列
    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 52px sans-serif'
    ctx.fillText(`第 ${dayDone} 天`, w * 0.27, 510)
    ctx.fillStyle = '#6B7280'; ctx.font = '24px sans-serif'; ctx.fillText('已完成', w * 0.27, 540)

    const remaining = Math.max(0, dayTotal - dayDone)
    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 52px sans-serif'; ctx.fillText(remaining + ' 天', w * 0.73, 510)
    ctx.fillStyle = '#6B7280'; ctx.font = '24px sans-serif'; ctx.fillText('剩余', w * 0.73, 540)

    ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(w / 2, 475); ctx.lineTo(w / 2, 555); ctx.stroke()

    // 进度条
    const barY = 590, barW = w - 160, barX = 80, barH = 20
    ctx.fillStyle = '#F3F4F6'; this._roundRect(ctx, barX, barY, barW, barH, 10); ctx.fill()
    const fillW = Math.max(barH, barW * percent / 100)
    const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0)
    barGrad.addColorStop(0, color); barGrad.addColorStop(1, this._lightenColor(color, 0.3))
    ctx.fillStyle = barGrad; this._roundRect(ctx, barX, barY, fillW, barH, 10); ctx.fill()

    ctx.fillStyle = '#1F2937'; ctx.font = 'bold 48px sans-serif'; ctx.fillText(percent + '%', w / 2, 670)
    ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'; ctx.fillText('整体学习进度', w / 2, 700)

    // 底部语
    ctx.fillStyle = '#9CA3AF'; ctx.font = 'italic 26px sans-serif'; ctx.fillText('每一次坚持，都在让未来更清晰', w / 2, 770)

    // 品牌
    ctx.strokeStyle = '#E5E7EB'; ctx.beginPath(); ctx.moveTo(80, 810); ctx.lineTo(w - 80, 810); ctx.stroke()
    ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'; ctx.fillText('七遍词 · 艾宾浩斯遗忘曲线记忆法', w / 2, 845)

    // 小程序码
    const qrSize = 160
    const qrX = (w - qrSize) / 2
    const qrY = 863
    if (this._qrImage) {
      ctx.drawImage(this._qrImage, qrX, qrY, qrSize, qrSize)
    } else {
      ctx.save()
      ctx.fillStyle = '#F9FAFB'
      ctx.strokeStyle = '#D1D5DB'
      ctx.lineWidth = 2
      ctx.setLineDash([8, 6])
      this._roundRect(ctx, qrX, qrY, qrSize, qrSize, 16)
      ctx.fill()
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '32px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText('☁', qrX + qrSize / 2, qrY + 50)
      ctx.font = '20px sans-serif'
      ctx.fillText('扫一扫', qrX + qrSize / 2, qrY + 82)
      ctx.fillText('一起背单词', qrX + qrSize / 2, qrY + 110)
      ctx.restore()
    }
    ctx.fillStyle = '#B0B7C3'; ctx.font = '18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('长按识别小程序码，一起背单词', w / 2, 1040)

    this._exportImage()
  },

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath()
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y)
    ctx.arcTo(x + w, y, x + w, y + r, r)
    ctx.lineTo(x + w, y + h - r); ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
    ctx.lineTo(x + r, y + h); ctx.arcTo(x, y + h, x, y + h - r, r)
    ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r)
    ctx.closePath()
  },

  _lightenColor(hex, amount) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
    return `rgb(${Math.min(255, Math.round(r + (255 - r) * amount))},${Math.min(255, Math.round(g + (255 - g) * amount))},${Math.min(255, Math.round(b + (255 - b) * amount))})`
  },

  _exportImage() {
    const that = this
    wx.canvasToTempFilePath({
      canvas: this._canvas,
      success: res => { that.setData({ posterUrl: res.tempFilePath }) },
      fail: () => { wx.showToast({ title: '生成失败', icon: 'none' }) }
    }, this)
  },

  onSave() {
    if (!this.data.posterUrl) { wx.showToast({ title: '海报尚未生成', icon: 'none' }); return }
    wx.saveImageToPhotosAlbum({
      filePath: this.data.posterUrl,
      success: () => { wx.showToast({ title: '已保存到相册', icon: 'success' }) },
      fail: () => {
        wx.showModal({
          title: '需要授权', content: '请允许保存图片到相册',
          confirmText: '去设置',
          success: r => { if (r.confirm) wx.openSetting() }
        })
      }
    })
  },

  onShareAppMessage() {
    const title = this._mode === 'graduate'
      ? `🎓 我已完成「${this._bankName}」十七天完整周期！累计背诵 ${this._totalWords} 个单词`
      : this._mode === 'profile'
        ? `📊 成长足迹 · 累计学习 ${this._totalWords} 个单词，连续打卡 ${this._streakDays} 天`
        : this._mode === 'ai-article'
          ? `✨ AI 用我学的单词写了篇英语短文，快来看看！`
          : `我已完成「${this._bankName}」第 ${this._dayDone} 天打卡 · 进度 ${this._percent}%`
    return {
      title,
      path: '/pages/index/index',
      imageUrl: this.data.posterUrl || ''
    }
  }
})
