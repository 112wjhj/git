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

    // ★ daily / profile / ai-article / graduate 模式优先用 AI 生成完整海报，失败降级到 Canvas
    if (mode === 'daily' || mode === 'profile' || mode === 'ai-article' || mode === 'graduate') {
      wx.showLoading({ title: '生成专属海报中…', mask: true })
      this._generateFullPoster(function (ok) {
        wx.hideLoading()
        if (ok) return  // AI 生图成功，posterUrl 已设置，不需要 Canvas
        // 降级到 Canvas 绘制
        if (this._unloading) return
        this._loadBgImage(function () {
          if (this._unloading) return
          this.setData({ canvasWpx: W / dpr, canvasHpx: canvasH / dpr }, function () {
            setTimeout(function () { this._drawPoster() }.bind(this), 100)
          }.bind(this))
        }.bind(this))
      }.bind(this))
    } else {
      // graduate / ai-article 模式仍用 Canvas
      wx.showLoading({ title: '生成海报中…', mask: true })
      this._loadBgImage(() => {
        wx.hideLoading()
        if (this._unloading) return
        this.setData({ canvasWpx: W / dpr, canvasHpx: canvasH / dpr }, () => {
          setTimeout(() => { this._drawPoster() }, 100)
        })
      })
    }
  },

  /**
   * ★★ AI 生成完整海报（把用户数据全写进 prompt，让 AI 自主设计）★★
   * 成功 → posterUrl 直接为图片路径，不需要 Canvas
   * 失败 → 降级到 Canvas 绘制
   */
  _generateFullPoster(callback) {
    var data = {
      bankName: this._bankName || '七遍词',
      icon: this._bankIcon || '📖',
      words: this._wordsCount || 0,
      dayDone: this._dayDone || 1,
      dayTotal: this._dayTotal || 10,
      remaining: Math.max(0, (this._dayTotal || 10) - (this._dayDone || 1)),
      percent: this._percent || 0,
      date: this._date,
      streakDays: this._streakDays || 0,
      totalWords: this._totalWords || 0,
      totalStudyDays: this._totalStudyDays || 0,
      mode: this._mode,
      articleTitle: this._articleTitle || 'AI 专属短文',
      goldenLine: this._goldenLine || '',
      genreLabel: this._genreLabel || ''
    }

    var prompt = '请生成一张精美的竖版英语学习打卡海报图片（竖版比例3:4）。\n\n'
    prompt += '海报上必须准确显示以下文字内容（必须精确渲染每一个汉字和数字，不能出错）：\n'

    if (this._mode === 'ai-article') {
      prompt += '— 主标题：✨ AI 语境短文\n'
      prompt += '— 文章标题：' + data.articleTitle + '\n'
      if (data.genreLabel) prompt += '— 文体：' + data.genreLabel + '\n'
      if (data.goldenLine) prompt += '— 金句：' + data.goldenLine + '\n'
      prompt += '— 坚持学习：' + data.totalStudyDays + ' 天\n'
      prompt += '— 日期：' + data.date + '\n'
      prompt += '— 底部文字：七遍词 · AI 语境短文\n'
    } else if (this._mode === 'graduate') {
      prompt += '— 主标题：🎓 结业纪念\n'
      prompt += '— 词库名称：' + data.bankName + '\n'
      prompt += '— 累计背诵：' + data.totalWords + ' 词\n'
      prompt += '— 连续打卡：' + data.streakDays + ' 天\n'
      prompt += '— 坚持学习：' + data.totalStudyDays + ' 天\n'
      prompt += '— 日期：' + data.date + '\n'
      prompt += '— 底部文字：七遍词 · 结业纪念\n'
    } else if (this._mode === 'profile') {
      prompt += '— 标题：' + data.bankName + '\n'
      prompt += '— 累计学习：' + data.totalWords + ' 词\n'
      prompt += '— 连续打卡：' + data.streakDays + ' 天\n'
      prompt += '— 坚持学习：' + data.totalStudyDays + ' 天\n'
      prompt += '— 日期：' + data.date + '\n'
      prompt += '— 底部文字：七遍词 · 成长足迹\n'
    } else {
      prompt += '— 标题：' + data.bankName + '\n'
      prompt += '— 副标题：艾宾浩斯遗忘曲线打卡\n'
      prompt += '— 日期：' + data.date + '\n'
      prompt += '— 今日学习词汇：' + data.words + '\n'
      prompt += '— 已完成：第 ' + data.dayDone + ' 天\n'
      prompt += '— 剩余：' + data.remaining + ' 天\n'
      prompt += '— 整体进度：' + data.percent + '%\n'
      prompt += '— 底部文字：七遍词 · 艾宾浩斯遗忘曲线记忆法\n'
    }

    prompt += '\n设计要求：\n'
    prompt += '1. 【最重要】必须准确渲染上述所有中文文字和阿拉伯数字，每个字都必须清晰可读，绝对不能有错别字或变形\n'
    if (this._mode === 'ai-article') {
      prompt += '2. 数字艺术风格，神秘梦幻，色调为紫色到深蓝渐变\n'
      prompt += '3. 装饰元素：四角有发光的书页、漂浮的字母粒子、星空和星座连线\n'
      prompt += '4. 边缘有精致的几何光线装饰\n'
      prompt += '5. 金句区域用柔和光晕高亮\n'
      prompt += '6. 整体风格：神秘、梦幻、科技感\n'
    } else if (this._mode === 'graduate') {
      prompt += '2. 金色温暖水彩画风格，庄重华丽\n'
      prompt += '3. 装饰元素：四角有金色月桂叶花环、丝带蝴蝶结、星星和证书\n'
      prompt += '4. 边缘有精致的蕾丝花纹边框\n'
      prompt += '5. 整体风格：庄重、华丽、有仪式感、庆祝氛围\n'
    } else if (this._mode === 'profile') {
      prompt += '2. 水彩画风格，温暖治愈，色调为绿色到金色渐变\n'
      prompt += '3. 装饰元素：四角有小树苗成长、阳光透叶光影、蝴蝶和花朵\n'
      prompt += '4. 边缘有精致的藤蔓花纹\n'
      prompt += '5. 整体风格：温暖、成长、治愈\n'
    } else {
      prompt += '2. 水彩画风格，精致唯美，色调温暖（靛蓝、紫色、浅粉渐变）\n'
      prompt += '3. 装饰元素：四角有精美藤蔓花纹，边缘有几何花纹边框\n'
      prompt += '4. 装饰包括：翻开的书本、羽毛笔、墨水瓶、星星、花朵等水彩插画\n'
      prompt += '5. 整体风格：温暖、精致、有仪式感\n'
    }
    prompt += '7. 排版要有层次感，数字要大而醒目，文字清晰\n'
    prompt += '8. 竖版海报比例（宽:高 = 3:4）\n'

    console.log('[poster] AI生成完整海报, prompt长度:', prompt.length)

    wx.cloud.callFunction({
      name: 'generateImage-ujRnxk',
      data: { prompt: prompt }
    }).then(res => {
      if (res.result && res.result.success && res.result.imageUrl) {
        console.log('[poster] AI生图成功:', res.result.imageUrl.substring(0, 60))
        wx.downloadFile({
          url: res.result.imageUrl,
          success: dl => {
            // ★ 合成小程序码到 AI 图片右下角
            this._composeQRCode(dl.tempFilePath, callback)
          },
          fail: () => {
            console.warn('[poster] 图片下载失败')
            callback(false)
          }
        })
      } else {
        console.warn('[poster] AI生图失败:', res.result)
        callback(false)
      }
    }).catch(e => {
      console.warn('[poster] AI生图异常:', e.message)
      callback(false)
    })
  },

  /**
   * ★★ 将小程序码合成到 AI 海报图片右下角 ★★
   * 1. 获取 Canvas 节点
   * 2. 画 AI 图（全画布）
   * 3. 画白色圆角底托 + 小程序码（右下角）
   * 4. 导出合成后的图片
   */
  _composeQRCode(aiImagePath, callback) {
    var self = this
    var query = wx.createSelectorQuery()
    query.select('#posterCanvas')
      .fields({ node: true })
      .exec(function (res) {
        if (!res[0] || !res[0].node) {
          // Canvas 不可用，直接用 AI 原图
          self.setData({ posterUrl: aiImagePath })
          callback(true)
          return
        }

        var canvas = res[0].node
        var ctx = canvas.getContext('2d')
        var W = 750, H = 1050
        canvas.width = W
        canvas.height = H

        // 加载 AI 图片
        var aiImg = canvas.createImage()
        aiImg.onload = function () {
          // 1. 画 AI 图（全画布）
          ctx.drawImage(aiImg, 0, 0, W, H)

          // 2. 画白色圆角底托
          var qrSize = 90
          var qrX = W - qrSize - 30
          var qrY = H - qrSize - 30
          ctx.fillStyle = 'rgba(255,255,255,0.92)'
          self._roundRect(ctx, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 12)
          ctx.fill()

          // 3. 画小程序码
          var drawQR = function () {
            if (self._qrImage) {
              ctx.drawImage(self._qrImage, qrX, qrY, qrSize, qrSize)
            }
            // 4. 导出合成图片
            self._canvas = canvas
            wx.canvasToTempFilePath({
              canvas: canvas,
              success: function (exportRes) {
                self.setData({ posterUrl: exportRes.tempFilePath })
                console.log('[poster] ✅ AI海报+小程序码 合成完成')
                callback(true)
              },
              fail: function () {
                // 导出失败，用 AI 原图
                self.setData({ posterUrl: aiImagePath })
                callback(true)
              }
            }, self)
          }

          // 如果二维码已加载，直接画；否则先加载
          if (self._qrImage) {
            drawQR()
          } else {
            self._loadQRCode(canvas, function () {
              drawQR()
            })
          }
        }
        aiImg.onerror = function () {
          // AI 图加载失败，直接用原路径
          self.setData({ posterUrl: aiImagePath })
          callback(true)
        }
        aiImg.src = aiImagePath
      })
  },

  onUnload() {
    this._unloading = true
    if (this._canvas) {
      try { this._canvas = null } catch (e) {}
    }
  },

  _canvas: null,
  _qrImage: null,
  _bgImage: null,        // ★ AI 生成的海报背景图
  _bgTempPath: '',       // ★ 背景图临时文件路径

  /**
   * ★ 加载 AI 生成的海报背景图
   *   1. 检查 localStorage 缓存 → 从云存储下载
   *   2. 无缓存 → 调 generateImage-ujRnxk 生图 → 下载 → 上传云存储 → 缓存
   *   3. 失败则用纯色背景兜底
   */
  _loadBgImage(callback) {
    var cacheKey = 'poster_bg_' + (this._mode || 'daily')

    // 1. 检查 localStorage 缓存
    try {
      var cached = wx.getStorageSync(cacheKey)
      if (cached && cached.fileID) {
        console.log('[poster] 背景图缓存命中:', cached.fileID)
        wx.cloud.downloadFile({
          fileID: cached.fileID,
          success: res => { this._bgTempPath = res.tempFilePath; callback() },
          fail: () => { this._generateBg(callback) }
        })
        return
      }
    } catch (e) {}
    this._generateBg(callback)
  },

  _generateBg(callback) {
    var prompts = {
      daily: '精美的英语学习海报背景插画，四角装饰有藤蔓花纹和翻开的书本、羽毛笔、墨水瓶等学习元素的水彩插画，边缘有精致的几何花纹边框装饰，中间是大面积浅色留白区域，整体色调为柔和的靛蓝紫粉渐变，水彩画风格，精致唯美，适合叠加文字，无人物无文字',
      graduate: '精美的结业纪念海报背景插画，四角装饰有金色月桂叶花环、丝带蝴蝶结、星星和证书等庆祝元素的水彩插画，边缘有精致的蕾丝花纹边框，中间大面积留白，金色温暖渐变色调，水彩画风格，庄重华丽，适合叠加文字，无人物无文字',
      profile: '精美的成长主题海报背景插画，四角装饰有小树苗成长、阳光透过树叶的光影、蝴蝶和花朵等自然元素的水彩插画，边缘有精致的藤蔓花纹，中间大面积留白，绿色到金色渐变，水彩画风格，温暖治愈，适合叠加文字，无人物无文字',
      'ai-article': '精美的AI语境短文海报背景插画，四角装饰有发光的书页、漂浮的字母粒子、星空和星座连线等科技文学元素，边缘有精致的几何光线装饰，中间大面积留白，紫色到深蓝渐变，数字水彩混合风格，神秘梦幻，适合叠加文字，无人物无文字'
    }
    var prompt = prompts[this._mode] || prompts.daily
    console.log('[poster] 生成AI背景图:', this._mode)

    wx.cloud.callFunction({
      name: 'generateImage-ujRnxk',
      data: { prompt: prompt }
    }).then(res => {
      if (res.result && res.result.success && res.result.imageUrl) {
        wx.downloadFile({
          url: res.result.imageUrl,
          success: dl => {
            this._bgTempPath = dl.tempFilePath
            // 上传云存储持久化
            wx.cloud.uploadFile({
              cloudPath: 'poster_bg/' + (this._mode || 'daily') + '_' + Date.now() + '.png',
              filePath: dl.tempFilePath,
              success: up => {
                try { wx.setStorageSync('poster_bg_' + (this._mode || 'daily'), { fileID: up.fileID, t: Date.now() }) } catch (e) {}
                console.log('[poster] ✅ 背景图已缓存')
              }
            })
            callback()
          },
          fail: () => { console.warn('[poster] 背景图下载失败'); callback() }
        })
      } else {
        console.warn('[poster] AI生图失败:', res.result)
        callback()
      }
    }).catch(e => { console.warn('[poster] AI生图异常:', e.message); callback() })
  },

  _drawPoster() {
    if (this._unloading) return
    const that = this
    const query = wx.createSelectorQuery()
    query.select('#posterCanvas')
      .fields({ node: true, size: true })
      .exec(res => {
        if (that._unloading) return
        if (!res[0] || !res[0].node) {
          console.warn('[poster] Canvas 节点未找到，延迟重试')
          setTimeout(() => { if (!that._unloading) that._drawPoster() }, 200)
          return
        }
        try {
          const canvas = res[0].node
          const ctx = canvas.getContext('2d')
          const dpr = wx.getSystemInfoSync().pixelRatio || 2
          const canvasH = that._mode === 'graduate' ? H_GRADUATE : that._mode === 'profile' ? H_PROFILE : that._mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
          canvas.width = W * dpr
          canvas.height = canvasH * dpr
          ctx.scale(dpr, dpr)

          that._canvas = canvas
          that._loadQRCode(canvas, () => {
            if (that._unloading) return
            // ★ 如果有 AI 背景图，加载为 Canvas Image 再渲染
            if (that._bgTempPath) {
              var bgImg = canvas.createImage()
              bgImg.onload = function () { that._bgImage = bgImg; that._render(ctx) }
              bgImg.onerror = function () { that._render(ctx) }
              bgImg.src = that._bgTempPath
            } else {
              that._render(ctx)
            }
          })
        } catch (e) {
          console.error('[poster] _drawPoster 异常:', e.message)
          wx.showToast({ title: '海报生成失败', icon: 'none' })
        }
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

    // ★ 背景：AI 背景图 + 半透明遮罩（确保文字可读），无背景图时用纯白
    if (this._bgImage) {
      ctx.drawImage(this._bgImage, 0, 0, w, h)
      // 半透明白色遮罩
      ctx.fillStyle = 'rgba(255,255,255,0.88)'
      ctx.fillRect(0, 0, w, h)
    } else {
      ctx.fillStyle = '#FFFFFF'
      this._roundRect(ctx, 0, 0, w, h, 0)
      ctx.fill()
    }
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

    // ===== 1. 背景：AI 背景图 + 淡遮罩（让背景透出来）=====
    if (this._bgImage) {
      ctx.drawImage(this._bgImage, 0, 0, w, h)
      // 从上到下渐变遮罩：顶部淡（50%）、中部稍强（70%）、底部淡（50%）
      var bgMask = ctx.createLinearGradient(0, 0, 0, h)
      bgMask.addColorStop(0, 'rgba(255,255,255,0.45)')
      bgMask.addColorStop(0.35, 'rgba(255,255,255,0.75)')
      bgMask.addColorStop(0.7, 'rgba(255,255,255,0.6)')
      bgMask.addColorStop(1, 'rgba(255,255,255,0.45)')
      ctx.fillStyle = bgMask
      ctx.fillRect(0, 0, w, h)
    } else {
      // 兜底：品牌色渐变背景
      var fallback = ctx.createLinearGradient(0, 0, w, h)
      fallback.addColorStop(0, this._lightenColor(color, 0.6))
      fallback.addColorStop(1, '#FFFFFF')
      ctx.fillStyle = fallback
      ctx.fillRect(0, 0, w, h)
    }

    // ===== 2. 顶部：品牌区（文字直接在背景图上，用阴影增强可读性）=====
    ctx.textAlign = 'center'
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.25)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 2
    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 48px sans-serif'
    ctx.fillText(icon, w / 2, 85)
    ctx.font = 'bold 38px sans-serif'
    ctx.fillText(name, w / 2, 140)
    ctx.font = '22px sans-serif'
    ctx.fillText('艾宾浩斯遗忘曲线打卡', w / 2, 175)
    ctx.restore()

    // 日期（在背景图上，带阴影）
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.2)'
    ctx.shadowBlur = 6
    ctx.fillStyle = '#FFFFFF'
    ctx.font = '24px sans-serif'
    ctx.fillText(date, w / 2, 225)
    ctx.restore()

    // ===== 3. 中部：白色半透明圆角卡片 =====
    var cardX = 60, cardY = 270, cardW = w - 120, cardH = 400
    // 卡片阴影
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.12)'
    ctx.shadowBlur = 20
    ctx.shadowOffsetY = 4
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    this._roundRect(ctx, cardX, cardY, cardW, cardH, 24)
    ctx.fill()
    ctx.restore()

    // 卡片内：今日词汇大数字
    ctx.fillStyle = color
    ctx.font = 'bold 88px sans-serif'
    ctx.fillText(String(words), w / 2, cardY + 100)
    ctx.fillStyle = '#6B7280'
    ctx.font = '26px sans-serif'
    ctx.fillText('今日学习词汇', w / 2, cardY + 135)

    // 分隔线
    ctx.strokeStyle = '#E5E7EB'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cardX + 40, cardY + 170)
    ctx.lineTo(cardX + cardW - 40, cardY + 170)
    ctx.stroke()

    // 进度两列
    ctx.fillStyle = '#1F2937'
    ctx.font = 'bold 44px sans-serif'
    ctx.fillText('第 ' + dayDone + ' 天', w * 0.3, cardY + 230)
    ctx.fillStyle = '#9CA3AF'
    ctx.font = '22px sans-serif'
    ctx.fillText('已完成', w * 0.3, cardY + 258)

    var remaining = Math.max(0, dayTotal - dayDone)
    ctx.fillStyle = '#1F2937'
    ctx.font = 'bold 44px sans-serif'
    ctx.fillText(remaining + ' 天', w * 0.7, cardY + 230)
    ctx.fillStyle = '#9CA3AF'
    ctx.font = '22px sans-serif'
    ctx.fillText('剩余', w * 0.7, cardY + 258)

    // 中间竖线
    ctx.strokeStyle = '#E5E7EB'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(w / 2, cardY + 200)
    ctx.lineTo(w / 2, cardY + 275)
    ctx.stroke()

    // 进度条（圆角+渐变）
    var barY2 = cardY + 310
    var barW2 = cardW - 80
    var barX2 = cardX + 40
    var barH2 = 18
    ctx.fillStyle = '#F3F4F6'
    this._roundRect(ctx, barX2, barY2, barW2, barH2, 9)
    ctx.fill()
    var fillW2 = Math.max(barH2, barW2 * percent / 100)
    var barGrad2 = ctx.createLinearGradient(barX2, 0, barX2 + barW2, 0)
    barGrad2.addColorStop(0, color)
    barGrad2.addColorStop(1, this._lightenColor(color, 0.3))
    ctx.fillStyle = barGrad2
    this._roundRect(ctx, barX2, barY2, fillW2, barH2, 9)
    ctx.fill()

    // 百分比
    ctx.fillStyle = '#1F2937'
    ctx.font = 'bold 36px sans-serif'
    ctx.fillText(percent + '%', w / 2, cardY + 365)
    ctx.fillStyle = '#9CA3AF'
    ctx.font = '20px sans-serif'
    ctx.fillText('整体进度', w / 2, cardY + 388)

    // ===== 4. 底部：激励语 =====
    ctx.fillStyle = '#6B7280'
    ctx.font = 'italic 24px sans-serif'
    ctx.fillText('每一次坚持，都在让未来更清晰', w / 2, 720)

    // ===== 5. 二维码区（白色半透明卡片）=====
    var qrCardY = 760
    var qrCardH = 240
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.1)'
    ctx.shadowBlur = 16
    ctx.shadowOffsetY = 3
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    this._roundRect(ctx, w / 2 - 130, qrCardY, 260, qrCardH, 20)
    ctx.fill()
    ctx.restore()

    var qrSize = 140
    var qrX = (w - qrSize) / 2
    var qrY = qrCardY + 20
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
      ctx.font = '28px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('扫码', qrX + qrSize / 2, qrY + 55)
      ctx.font = '18px sans-serif'
      ctx.fillText('一起背单词', qrX + qrSize / 2, qrY + 90)
      ctx.restore()
    }

    ctx.fillStyle = '#9CA3AF'
    ctx.font = '18px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('长按识别小程序码', w / 2, qrCardY + qrCardH - 20)

    // 底部品牌
    ctx.fillStyle = '#B0B7C3'
    ctx.font = '18px sans-serif'
    ctx.fillText('七遍词 · 艾宾浩斯遗忘曲线记忆法', w / 2, 1030)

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
