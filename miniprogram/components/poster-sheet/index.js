/**
 * 海报分享 · 半屏弹层组件（Canvas 2D 渲染）
 * ─────────────────────────────
 * ★ 从 pages/poster 页面迁移为半屏组件：
 *   - 上滑弹出、下滑手势/点遮罩/点 ✕ 均可关闭，不再强制跳转页面
 *   - 用法：<poster-sheet show="{{posterShow}}" options="{{posterOptions}}" bind:close="onPosterClose" />
 *   - options: { mode, bankId, bankName, wordsCount, percent, dayDone, dayTotal,
 *               totalWords, streakDays, totalStudyDays, articleTitle, goldenLine, genreLabel }
 * ★ 模式：daily（日常打卡）| graduate（结业）| profile（成长足迹）| ai-article（AI短文）
 * ★ 分享：组件内 open-type="share" 按钮触发宿主页面的 onShareAppMessage
 */
const BANK_STYLE = require('../../utils/bankStyles')
const { drawGraduatePoster } = require('../../utils/graduatePoster')

const W = 750
const H_DAILY = 1050
const H_GRADUATE = 1100
const H_PROFILE = 1050
const H_AI_ARTICLE = 1100

const MODE_TITLES = {
  daily: '打卡海报',
  graduate: '结业纪念海报',
  profile: '成长足迹海报',
  'ai-article': 'AI 短文海报'
}

/* ===== ★ 海报风格模板系统（固定 6 套，保证"每张有差异但都像同一产品"）=====
 * 每套固定：背景/文字/点缀配色 + 核心插画元素 + 氛围关键词
 * 生成时按模式 + 用户数据抽取一套，不完全随机（防止风格失控翻车） */
var POSTER_STYLES = [
  { key: 'blank',    name: '高级留白学习风', bg: '米白色背景', ink: '深墨绿色文字', accent: '暖橙色点缀', elements: '一本翻开的书、一盏小台灯、两片银杏叶', mood: '安静、坚持、专注' },
  { key: 'campus',   name: '校园清新插画风', bg: '浅天空蓝背景', ink: '深蓝色文字', accent: '嫩绿色点缀', elements: '几本书、一支铅笔、一张便签纸', mood: '清新、朝气' },
  { key: 'game',     name: '游戏化成长风',   bg: '深蓝紫渐变背景', ink: '纯白色文字', accent: '金色点缀', elements: '三颗金色星星、一个小奖杯、一段成长阶梯', mood: '成就感、仪式感' },
  { key: 'magazine', name: '极简杂志风',     bg: '浅灰色背景', ink: '纯黑色文字', accent: '靛蓝色点缀', elements: '一张单词卡片、一条细线框', mood: '极简、高级' },
  { key: 'journal',  name: '温暖纸感手账风', bg: '奶油色纸张纹理背景', ink: '深棕色文字', accent: '橘粉色点缀', elements: '便签纸、一杯咖啡、一页日历', mood: '温暖、治愈' },
  { key: 'tech',     name: '蓝白科技学习风', bg: '浅蓝白渐变背景', ink: '深灰蓝色文字', accent: '亮蓝色点缀', elements: '一条进度条、一副耳机、一个时钟', mood: '高效、清爽' },
  // ★ 第二批：4 套场景氛围风（温暖晨光 / 简约几何 / 星夜书页 / 植物阳光）
  { key: 'morning',  name: '温暖晨光风',   bg: '柔和清晨阳光穿过树叶洒落的暖金奶油色调', ink: '暖棕色文字', accent: '晨光金点缀', elements: '晨光中一张书桌上有一本翻开的笔记本、一支笔、一杯冒热气的咖啡', mood: '温暖、宁静、充满希望' },
  { key: 'geo',      name: '简约几何风',   bg: '浅蓝到暖粉的柔和渐变', ink: '深蓝色文字', accent: '金色点缀', elements: '几何线条构成的山峰轮廓，一条金色光线从山脚蜿蜒爬到山顶（象征坚持和成长）', mood: '极简、现代、优雅' },
  { key: 'night',    name: '星夜书页风',   bg: '深蓝色夜空', ink: '暖金色文字', accent: '星光点缀', elements: '几颗明亮的星星、星光洒在一本翻开的书上、书页有柔和光晕', mood: '沉静、深邃、专注' },
  { key: 'plant',    name: '植物阳光风',   bg: '浅米色背景', ink: '深绿色文字', accent: '嫩绿色点缀', elements: '一株嫩绿的小植物从翻开的书页中生长出来、向着柔和的阳光伸展', mood: '生命力、成长、清新' }
]

/** 随机主标题（仅打卡海报用；其他模式用固定标题） */
var POSTER_TITLES = [
  '今天也在悄悄变厉害',
  '背单词的人，正在偷偷发光',
  '今天的努力，明天会有答案',
  '每一个单词都算数',
  '又完成了一次学习任务',
  '你比昨天更会一点英语了',
  '今天的词汇量又升级了',
  '把背词变成每天的小习惯'
]

/** 按模式 + 打卡天数选风格模板（数据驱动，非纯随机）；★ 不与上次重复 */
function _pickStyle(mode, streakDays) {
  var pool = POSTER_STYLES
  if (mode === 'graduate') {
    pool = POSTER_STYLES.filter(function (s) { return s.key === 'game' || s.key === 'blank' || s.key === 'geo' })
  } else if (mode === 'ai-article') {
    pool = POSTER_STYLES.filter(function (s) { return s.key === 'tech' || s.key === 'game' || s.key === 'night' })
  } else if (mode === 'profile') {
    pool = POSTER_STYLES.filter(function (s) { return s.key === 'journal' || s.key === 'blank' || s.key === 'campus' || s.key === 'plant' || s.key === 'morning' })
  } else if (streakDays >= 30) {
    pool = POSTER_STYLES.filter(function (s) { return s.key === 'game' || s.key === 'blank' || s.key === 'magazine' || s.key === 'geo' || s.key === 'night' })
  } else if (streakDays > 0 && streakDays <= 7) {
    pool = POSTER_STYLES.filter(function (s) { return s.key === 'journal' || s.key === 'campus' || s.key === 'morning' || s.key === 'plant' })
  }
  // ★ 避免连续两次同一风格
  var lastKey = ''
  try { lastKey = wx.getStorageSync('poster_last_style') || '' } catch (e) {}
  var filtered = pool.filter(function (s) { return s.key !== lastKey })
  if (filtered.length > 0) pool = filtered
  var picked = pool[Math.floor(Math.random() * pool.length)]
  try { wx.setStorageSync('poster_last_style', picked.key) } catch (e) {}
  return picked
}

/** 打卡海报主标题：30% 概率用坚持天数，否则随机金句 */
function _pickTitle(streakDays) {
  if (streakDays >= 2 && Math.random() < 0.3) {
    return '你已经坚持了 ' + streakDays + ' 天'
  }
  return POSTER_TITLES[Math.floor(Math.random() * POSTER_TITLES.length)]
}

Component({
  properties: {
    show: { type: Boolean, value: false },
    options: { type: Object, value: {} }
  },

  data: {
    posterUrl: '',
    canvasWpx: 0,
    canvasHpx: 0,
    dragY: 0,
    title: '打卡海报'
  },

  observers: {
    show(val) {
      if (val) {
        this._unloading = false
        this.setData({ posterUrl: '', dragY: 0 })
        this._init(this.data.options || {})
      }
    }
  },

  lifetimes: {
    created() {
      this._mode = 'daily'
      this._bankName = ''; this._bankIcon = ''; this._bankColor = ''; this._bankId = ''
      this._wordsCount = 0; this._dayDone = 1; this._dayTotal = 10; this._percent = 0
      this._totalWords = 0; this._streakDays = 0; this._totalStudyDays = 0
      this._date = ''
      this._articleTitle = ''; this._goldenLine = ''; this._genreLabel = ''
      this._canvas = null; this._qrImage = null; this._bgImage = null; this._bgTempPath = ''
      this._unloading = false
    },
    detached() {
      this._unloading = true
      this._canvas = null
    }
  },

  methods: {
    // ====== 弹层交互 ======

    onMaskTap() { this.onClose() },
    noop() {},

    onClose() {
      this._unloading = true
      this.setData({ show: false, dragY: 0, posterUrl: '' })
      this.triggerEvent('close')
    },

    /** 下滑手势关闭（只绑定在顶部抓手区，不拦截内容滚动） */
    onGripTouchStart(e) {
      this._gripY = e.touches[0].clientY
    },
    onGripTouchMove(e) {
      var dy = e.touches[0].clientY - this._gripY
      if (dy > 0) this.setData({ dragY: dy })
    },
    onGripTouchEnd() {
      if (this.data.dragY > 100) this.onClose()
      else this.setData({ dragY: 0 })
    },

    // ====== 初始化（原页面 onLoad） ======

    _init(options) {
      const mode = options.mode || 'daily'
      this._mode = mode

      const sid = options.bankId || ''
      const style = BANK_STYLE[sid] || { color: '#6366F1', icon: '📖' }
      this._bankId = sid
      this._bankName = options.bankName || '七遍词'
      this._bankIcon = style.icon
      this._bankColor = style.color
      this._wordsCount = parseInt(options.wordsCount) || 0
      this._percent = parseInt(options.percent) || 0

      if (mode === 'graduate' || mode === 'profile') {
        this._totalWords = parseInt(options.totalWords) || 0
        this._streakDays = parseInt(options.streakDays) || 0
        this._totalStudyDays = parseInt(options.totalStudyDays) || 0
        this._todayCount = parseInt(options.todayCount) || 0
      } else if (mode === 'ai-article') {
        this._articleTitle = options.articleTitle || 'AI 专属短文'
        this._goldenLine = options.goldenLine || ''
        this._genreLabel = options.genreLabel || ''
        this._totalStudyDays = parseInt(options.totalStudyDays) || 0
      } else {
        this._dayDone = parseInt(options.dayDone) || 1
        this._dayTotal = parseInt(options.dayTotal) || 10
      }

      const d = new Date()
      this._date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`

      this.setData({ title: MODE_TITLES[mode] || '打卡海报' })
      this._startGeneration()
    },

    /** 生成海报（AI 优先，Canvas 兜底）；首次打开和"换一张"共用 */
    _startGeneration() {
      const canvasH = this._mode === 'graduate' ? H_GRADUATE : this._mode === 'profile' ? H_PROFILE : this._mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
      const dpr = wx.getWindowInfo ? (wx.getWindowInfo().pixelRatio || 2) : 2
      this._generateFullPoster((ok) => {
        if (ok) return  // AI 生图成功，posterUrl 已设置
        if (this._unloading) return
        this._loadBgImage(() => {
          if (this._unloading) return
          this.setData({ canvasWpx: W / dpr, canvasHpx: canvasH / dpr }, () => {
            setTimeout(() => { this._drawPoster() }, 100)
          })
        })
      })
    },

    /** ★ 换一张：重新随机风格模板 + 主标题，再生成一次 */
    onRegenerate() {
      if (this._regenerating) return
      this._regenerating = true
      this.setData({ posterUrl: '' })
      var self = this
      this._generateFullPoster(function (ok) {
        self._regenerating = false
        if (ok) return
        if (self._unloading) return
        // AI 失败 → Canvas 兜底（同首次生成）
        var canvasH = self._mode === 'graduate' ? H_GRADUATE : self._mode === 'profile' ? H_PROFILE : self._mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
        var dpr = wx.getWindowInfo ? (wx.getWindowInfo().pixelRatio || 2) : 2
        self._loadBgImage(function () {
          if (self._unloading) return
          self.setData({ canvasWpx: W / dpr, canvasHpx: canvasH / dpr }, function () {
            setTimeout(function () { self._drawPoster() }, 100)
          })
        })
      })
    },

    /**
     * ★★ AI 生成完整海报（提示词 v3：固定风格模板 + 用户数据 + 负面限制）★★
     * 成功 → posterUrl 直接为图片路径；失败 → 降级到 Canvas 绘制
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

      // ★ 数据不足时从全局补打卡天数（影响风格选择和主标题）
      if (!data.streakDays) {
        try {
          var streakInfo = require('../../services/dataManager').getStreakInfo()
          if (streakInfo && streakInfo.streakDays) data.streakDays = streakInfo.streakDays
        } catch (e) {}
      }

      // ★ 选风格模板（数据驱动）+ 选主标题
      var style = _pickStyle(this._mode, data.streakDays)
      this._currentStyle = style
      var mainTitle
      if (this._mode === 'graduate') mainTitle = '结业纪念'
      else if (this._mode === 'profile') mainTitle = '成长足迹'
      else if (this._mode === 'ai-article') mainTitle = 'AI 语境短文'
      else mainTitle = _pickTitle(data.streakDays)

      // ===== 按指南结构拼提示词：角色 → 比例/平面 → 风格模板 → 文案数据 → 排版 → 负面限制 =====
      var prompt = '你是一名专业的教育类产品视觉设计师，正在为背单词小程序设计一张高质量竖版学习分享海报。\n\n'
      prompt += '画面比例为 3:4，适合手机端展示和分享。整体为平面设计稿，平面无透视。\n\n'
      prompt += '风格为「' + style.name + '」：' + style.bg + '，' + style.ink + '，' + style.accent + '，氛围：' + style.mood + '。\n'
      prompt += '画面中只点缀以下简洁插画元素：' + style.elements + '，克制不堆砌。\n\n'

      prompt += '【必须精确渲染的文字】每个汉字和数字都必须清晰、正确、不变形：\n'
      prompt += '— 主标题（最大最醒目）：' + mainTitle + '\n'
      if (this._mode === 'ai-article') {
        prompt += '— 文章标题：' + data.articleTitle + '\n'
        if (data.genreLabel) prompt += '— 文体：' + data.genreLabel + '\n'
        if (data.goldenLine) prompt += '— 金句：' + data.goldenLine + '\n'
        prompt += '— 坚持学习：' + data.totalStudyDays + ' 天\n'
      } else if (this._mode === 'graduate') {
        prompt += '— 词库名称：' + data.bankName + '\n'
        prompt += '— 累计背诵：' + data.totalWords + ' 词\n'
        prompt += '— 连续打卡：' + data.streakDays + ' 天\n'
      } else if (this._mode === 'profile') {
        // ★ 动态统计项：优先级 连续打卡 > 今日学习 > 累计学习 > 坚持学习
        //   某一项为 0 则不显示，保证海报上至少有一项有意义的数据
        var profileStats = this._buildProfileStats()
        prompt += '— 词库名称：' + data.bankName + '\n'
        for (var si = 0; si < profileStats.length; si++) {
          prompt += '— ' + profileStats[si].desc + '：' + profileStats[si].value + '\n'
        }
      } else {
        prompt += '— 副标题：' + data.bankName + '\n'
        prompt += '— 数据标签：今日学习 ' + data.words + ' 词｜第 ' + data.dayDone + '/' + data.dayTotal + ' 天｜进度 ' + data.percent + '%\n'
      }
      prompt += '— 日期：' + data.date + '\n'
      prompt += '— 底部小字：七遍词\n\n'

      prompt += '【排版要求】\n'
      prompt += '主标题最大，副标题次之，数据标签作为辅助信息；居中对齐、层级分明、大量留白。\n\n'

      // ★ 负面限制（明显降低翻车率）
      prompt += '【负面限制】\n'
      prompt += '不要出现错字、乱码、重复文字。\n'
      prompt += '不要出现人物、脸部、手指。\n'
      prompt += '不要出现恐怖、阴暗、压抑的画面。\n'
      prompt += '不要过于花哨的电商促销风。\n'
      prompt += '不要低清晰度、模糊、噪点过多。\n'
      prompt += '不要让文字贴边，所有文字保留安全边距。\n'
      prompt += '不要生成多余的英文说明、代码、Markdown 符号。\n'
      prompt += '不要出现无关商品、广告弹窗、杂乱背景。\n'

      console.log('[poster-sheet] AI生成完整海报, prompt长度:', prompt.length)

      wx.cloud.callFunction({
        name: 'generateImage-ujRnxk',
        data: { prompt: prompt }
      }).then(res => {
        if (res.result && res.result.success && res.result.imageUrl) {
          console.log('[poster-sheet] AI生图成功:', res.result.imageUrl.substring(0, 60))
          wx.downloadFile({
            url: res.result.imageUrl,
            success: dl => {
              // ★ 合成小程序码到 AI 图片右下角
              this._composeQRCode(dl.tempFilePath, callback)
            },
            fail: () => {
              console.warn('[poster-sheet] 图片下载失败')
              callback(false)
            }
          })
        } else {
          console.warn('[poster-sheet] AI生图失败:', res.result)
          callback(false)
        }
      }).catch(e => {
        console.warn('[poster-sheet] AI生图异常:', e.message)
        callback(false)
      })
    },

    /** 将小程序码合成到 AI 海报图片右下角 */
    _composeQRCode(aiImagePath, callback) {
      var self = this
      var query = self.createSelectorQuery().in(self)
      query.select('#posterCanvas')
        .fields({ node: true })
        .exec(function (res) {
          if (!res[0] || !res[0].node) {
            self.setData({ posterUrl: aiImagePath })
            callback(true)
            return
          }

          var canvas = res[0].node
          var ctx = canvas.getContext('2d')
          var W = 750, H = 1050
          canvas.width = W
          canvas.height = H

          var aiImg = canvas.createImage()
          aiImg.onload = function () {
            ctx.drawImage(aiImg, 0, 0, W, H)

            var qrSize = 90
            var qrX = W - qrSize - 30
            var qrY = H - qrSize - 30
            ctx.fillStyle = 'rgba(255,255,255,0.92)'
            self._roundRect(ctx, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 12)
            ctx.fill()

            var drawQR = function () {
              if (self._qrImage) {
                ctx.drawImage(self._qrImage, qrX, qrY, qrSize, qrSize)
              }
              self._canvas = canvas
              wx.canvasToTempFilePath({
                canvas: canvas,
                success: function (exportRes) {
                  self.setData({ posterUrl: exportRes.tempFilePath })
                  console.log('[poster-sheet] ✅ AI海报+小程序码 合成完成')
                  callback(true)
                },
                fail: function () {
                  self.setData({ posterUrl: aiImagePath })
                  callback(true)
                }
              }, self)
            }

            if (self._qrImage) {
              drawQR()
            } else {
              self._loadQRCode(canvas, function () { drawQR() })
            }
          }
          aiImg.onerror = function () {
            self.setData({ posterUrl: aiImagePath })
            callback(true)
          }
          aiImg.src = aiImagePath
        })
    },

    /** ★ 成长足迹海报统计项：优先级 连续打卡 > 今日学习 > 累计学习 > 坚持学习
     *   为 0 的项不显示；全 0（全新用户）显示启程占位 */
    _buildProfileStats() {
      var stats = []
      if (this._streakDays > 0) stats.push({ value: this._streakDays + ' 天', desc: '连续打卡' })
      if (this._todayCount > 0) stats.push({ value: this._todayCount + ' 词', desc: '今日学习' })
      if (this._totalWords > 0) stats.push({ value: this._totalWords + ' 词', desc: '累计学习' })
      if (this._totalStudyDays > 0 && stats.length < 3) stats.push({ value: this._totalStudyDays + ' 天', desc: '坚持学习' })
      stats = stats.slice(0, 3)
      if (stats.length === 0) stats.push({ value: '第 1 天', desc: '学习启程' })
      return stats
    },

    /** 加载海报背景图（Canvas 兜底模式用）：缓存 → AI 生成 → 纯色兜底 */
    _loadBgImage(callback) {
      var cacheKey = 'poster_bg_' + (this._mode || 'daily')

      try {
        var cached = wx.getStorageSync(cacheKey)
        if (cached && cached.fileID) {
          console.log('[poster-sheet] 背景图缓存命中:', cached.fileID)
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
      // ★ 提示词 v2：简约扁平风背景，与主提示词风格统一
      var prompts = {
        daily: '现代简约扁平插画风格的学习主题海报背景，靛蓝到紫罗兰柔和渐变（#6366F1 → #8B5CF6），四角只有极少量简洁装饰（一本翻开的书、几颗小星星），中央大面积干净留白，无人物、无文字、无花纹边框',
        graduate: '现代简约扁平插画风格的结业纪念海报背景，温暖金色柔和渐变，四角只有极少量简洁装饰（学士帽、月桂叶），中央大面积干净留白，无人物、无文字、无花纹边框',
        profile: '现代简约扁平插画风格的成长主题海报背景，绿色到浅金柔和渐变，四角只有极少量简洁装饰（小树苗、几片叶子），中央大面积干净留白，无人物、无文字、无花纹边框',
        'ai-article': '现代简约扁平插画风格的科技文学海报背景，紫色到深蓝柔和渐变，四角只有极少量简洁装饰（发光字母粒子、翻开的书），中央大面积干净留白，无人物、无文字、无花纹边框'
      }
      var prompt = prompts[this._mode] || prompts.daily
      console.log('[poster-sheet] 生成AI背景图:', this._mode)

      wx.cloud.callFunction({
        name: 'generateImage-ujRnxk',
        data: { prompt: prompt }
      }).then(res => {
        if (res.result && res.result.success && res.result.imageUrl) {
          wx.downloadFile({
            url: res.result.imageUrl,
            success: dl => {
              this._bgTempPath = dl.tempFilePath
              wx.cloud.uploadFile({
                cloudPath: 'poster_bg/' + (this._mode || 'daily') + '_' + Date.now() + '.png',
                filePath: dl.tempFilePath,
                success: up => {
                  try { wx.setStorageSync('poster_bg_' + (this._mode || 'daily'), { fileID: up.fileID, t: Date.now() }) } catch (e) {}
                  console.log('[poster-sheet] ✅ 背景图已缓存')
                }
              })
              callback()
            },
            fail: () => { console.warn('[poster-sheet] 背景图下载失败'); callback() }
          })
        } else {
          console.warn('[poster-sheet] AI生图失败:', res.result)
          callback()
        }
      }).catch(e => { console.warn('[poster-sheet] AI生图异常:', e.message); callback() })
    },

    _drawPoster() {
      if (this._unloading) return
      const that = this
      const query = that.createSelectorQuery().in(that)
      query.select('#posterCanvas')
        .fields({ node: true, size: true })
        .exec(res => {
          if (that._unloading) return
          if (!res[0] || !res[0].node) {
            console.warn('[poster-sheet] Canvas 节点未找到，延迟重试')
            setTimeout(() => { if (!that._unloading) that._drawPoster() }, 200)
            return
          }
          try {
            const canvas = res[0].node
            const ctx = canvas.getContext('2d')
            const dpr = wx.getWindowInfo ? (wx.getWindowInfo().pixelRatio || 2) : 2
            const canvasH = that._mode === 'graduate' ? H_GRADUATE : that._mode === 'profile' ? H_PROFILE : that._mode === 'ai-article' ? H_AI_ARTICLE : H_DAILY
            canvas.width = W * dpr
            canvas.height = canvasH * dpr
            ctx.scale(dpr, dpr)

            that._canvas = canvas
            that._loadQRCode(canvas, () => {
              if (that._unloading) return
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
            console.error('[poster-sheet] _drawPoster 异常:', e.message)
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
        console.warn('[poster-sheet] QR 加载超时')
        this._qrImage = null; done()
      }, 6000)

      const loadLocal = () => {
        const img = canvas.createImage()
        img.onload = () => { clearTimeout(guard); this._qrImage = img; console.log('[poster-sheet] QR 本地加载成功'); done() }
        img.onerror = () => { console.log('[poster-sheet] QR 本地无文件，尝试云下载'); loadCloud() }
        img.src = QR_LOCAL
      }

      const loadCloud = () => {
        try {
          wx.cloud.downloadFile({
            fileID: QR_FILE_ID,
            success: res => {
              clearTimeout(guard)
              console.log('[poster-sheet] QR 云下载成功')
              const img = canvas.createImage()
              img.onload = () => { this._qrImage = img; done() }
              img.onerror = () => { this._qrImage = null; done() }
              img.src = res.tempFilePath
            },
            fail: err => {
              clearTimeout(guard)
              console.warn('[poster-sheet] QR 云下载失败:', err)
              this._qrImage = null; done()
            }
          })
        } catch (e) {
          clearTimeout(guard)
          console.warn('[poster-sheet] QR 云下载异常:', e)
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

    /* ===== 结业海报 ===== */
    _renderGraduate(ctx) {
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

    /* ===== 成长足迹海报（profile 模式） ===== */
    _renderProfile(ctx) {
      const w = W, h = H_PROFILE
      const color = '#6366F1'
      const totalWords = this._totalWords
      const streakDays = this._streakDays
      const totalStudyDays = this._totalStudyDays
      const date = this._date

      console.log('[poster-sheet] _renderProfile 开始, d=', { totalWords, streakDays, totalStudyDays, date })

      if (this._bgImage) {
        ctx.drawImage(this._bgImage, 0, 0, w, h)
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

      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText('成长足迹', w / 2, 100)
      ctx.font = 'bold 36px sans-serif'; ctx.fillText('七遍词', w / 2, 155)
      ctx.font = '22px sans-serif'; ctx.fillText('我的学习数据', w / 2, 190)

      ctx.fillStyle = '#9CA3AF'; ctx.font = '24px sans-serif'; ctx.fillText(date, w / 2, 260)

      // ★ 动态统计项：优先级 连续打卡 > 今日学习 > 累计学习 > 坚持学习（0 值不显示）
      const stats = this._buildProfileStats()
      const statCount = stats.length
      const cardGap = 20
      const cardW = (w - 160 - (statCount - 1) * cardGap) / statCount
      const cardH = 140
      const cardY = 310

      stats.forEach((s, i) => {
        const cx = 80 + i * (cardW + cardGap)

        ctx.save()
        ctx.fillStyle = '#F5F3FF'
        ctx.shadowColor = 'rgba(99,102,241,0.08)'
        ctx.shadowBlur = 10
        ctx.shadowOffsetY = 2
        this._roundRect(ctx, cx, cardY, cardW, cardH, 16)
        ctx.fill()
        ctx.restore()

        ctx.textAlign = 'center'
        ctx.fillStyle = '#1F2937'
        ctx.font = 'bold ' + (statCount >= 3 ? 36 : 44) + 'px sans-serif'
        ctx.fillText(s.value, cx + cardW / 2, cardY + 55)

        ctx.fillStyle = '#6B7280'
        ctx.font = '20px sans-serif'
        ctx.fillText(s.desc, cx + cardW / 2, cardY + 115)
      })

      const sepY = cardY + cardH + 40
      ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(80, sepY); ctx.lineTo(w - 80, sepY); ctx.stroke()

      ctx.fillStyle = '#6366F1'
      ctx.font = 'bold 28px sans-serif'
      ctx.fillText('每一次坚持，都在让未来更清晰', w / 2, sepY + 60)

      ctx.fillStyle = '#9CA3AF'
      ctx.font = 'italic 22px sans-serif'
      ctx.fillText('不积跬步，无以至千里', w / 2, sepY + 100)

      const brandY = sepY + 135
      ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(80, brandY); ctx.lineTo(w - 80, brandY); ctx.stroke()
      ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'; ctx.fillText('七遍词 · 艾宾浩斯遗忘曲线记忆法', w / 2, brandY + 35)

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

      console.log('[poster-sheet] _renderProfile 完成 → _exportImage')
      this._exportImage()
    },

    /* ===== AI 短文海报 ===== */
    _renderAiArticle(ctx) {
      const w = W, h = H_AI_ARTICLE
      const color = '#6366F1'
      const title = this._articleTitle || 'AI 专属短文'
      const golden = this._goldenLine || ''
      const genre = this._genreLabel || ''
      const studyDays = this._totalStudyDays || 0
      const date = this._date

      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, w, h)

      const grad = ctx.createLinearGradient(0, 0, w, 0)
      grad.addColorStop(0, color)
      grad.addColorStop(1, this._lightenColor(color, 0.3))
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, 220)
      ctx.quadraticCurveTo(w / 2, 300, 0, 220)
      ctx.closePath(); ctx.fill()

      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText('✨ AI 语境短文', w / 2, 100)
      ctx.font = 'bold 28px sans-serif'
      ctx.fillText('七遍词 · 用你的单词写故事', w / 2, 145)
      ctx.font = '22px sans-serif'
      ctx.fillText(genre ? '文体：' + genre : '', w / 2, 185)

      ctx.fillStyle = '#9CA3AF'; ctx.font = '24px sans-serif'; ctx.fillText(date, w / 2, 255)

      ctx.fillStyle = '#1F2937'; ctx.font = 'bold 40px sans-serif'
      let displayTitle = title
      if (ctx.measureText(displayTitle).width > w - 120) {
        while (ctx.measureText(displayTitle + '...').width > w - 120 && displayTitle.length > 0) {
          displayTitle = displayTitle.slice(0, -1)
        }
        displayTitle += '...'
      }
      ctx.fillText(displayTitle, w / 2, 340)

      ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(80, 390); ctx.lineTo(w - 80, 390); ctx.stroke()

      if (golden) {
        ctx.fillStyle = '#FFF8EC'
        this._roundRect(ctx, 80, 420, w - 160, 180, 16)
        ctx.fill()

        ctx.fillStyle = '#F59E0B'
        ctx.fillRect(80, 420, 6, 180)

        ctx.fillStyle = '#F59E0B'; ctx.font = 'bold 48px serif'; ctx.textAlign = 'left'
        ctx.fillText('"', 100, 470)

        ctx.fillStyle = '#92400E'; ctx.font = 'italic 26px sans-serif'
        this._drawWrappedText(ctx, golden, 130, 480, w - 220, 40)

        ctx.textAlign = 'center'
      }

      const statsY = golden ? 650 : 440
      ctx.fillStyle = '#6366F1'; ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center'
      ctx.fillText(studyDays + ' 天', w / 2, statsY)
      ctx.fillStyle = '#6B7280'; ctx.font = '24px sans-serif'
      ctx.fillText('坚持学习', w / 2, statsY + 35)

      ctx.fillStyle = '#9CA3AF'; ctx.font = 'italic 24px sans-serif'
      ctx.fillText('每一个单词，都是通往世界的钥匙', w / 2, statsY + 100)

      const brandY = statsY + 140
      ctx.strokeStyle = '#E5E7EB'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.moveTo(80, brandY); ctx.lineTo(w - 80, brandY); ctx.stroke()
      ctx.fillStyle = '#6B7280'; ctx.font = '22px sans-serif'
      ctx.fillText('七遍词 · AI 语境短文', w / 2, brandY + 35)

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

    /* ===== 每日打卡海报 ===== */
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

      // 1. 背景：AI 背景图 + 淡遮罩
      if (this._bgImage) {
        ctx.drawImage(this._bgImage, 0, 0, w, h)
        var bgMask = ctx.createLinearGradient(0, 0, 0, h)
        bgMask.addColorStop(0, 'rgba(255,255,255,0.45)')
        bgMask.addColorStop(0.35, 'rgba(255,255,255,0.75)')
        bgMask.addColorStop(0.7, 'rgba(255,255,255,0.6)')
        bgMask.addColorStop(1, 'rgba(255,255,255,0.45)')
        ctx.fillStyle = bgMask
        ctx.fillRect(0, 0, w, h)
      } else {
        var fallback = ctx.createLinearGradient(0, 0, w, h)
        fallback.addColorStop(0, this._lightenColor(color, 0.6))
        fallback.addColorStop(1, '#FFFFFF')
        ctx.fillStyle = fallback
        ctx.fillRect(0, 0, w, h)
      }

      // 2. 顶部：品牌区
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

      // 日期
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.2)'
      ctx.shadowBlur = 6
      ctx.fillStyle = '#FFFFFF'
      ctx.font = '24px sans-serif'
      ctx.fillText(date, w / 2, 225)
      ctx.restore()

      // 3. 中部：白色半透明圆角卡片
      var cardX = 60, cardY = 270, cardW = w - 120, cardH = 400
      ctx.save()
      ctx.shadowColor = 'rgba(0,0,0,0.12)'
      ctx.shadowBlur = 20
      ctx.shadowOffsetY = 4
      ctx.fillStyle = 'rgba(255,255,255,0.92)'
      this._roundRect(ctx, cardX, cardY, cardW, cardH, 24)
      ctx.fill()
      ctx.restore()

      ctx.fillStyle = color
      ctx.font = 'bold 88px sans-serif'
      ctx.fillText(String(words), w / 2, cardY + 100)
      ctx.fillStyle = '#6B7280'
      ctx.font = '26px sans-serif'
      ctx.fillText('今日学习词汇', w / 2, cardY + 135)

      ctx.strokeStyle = '#E5E7EB'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(cardX + 40, cardY + 170)
      ctx.lineTo(cardX + cardW - 40, cardY + 170)
      ctx.stroke()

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

      ctx.strokeStyle = '#E5E7EB'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(w / 2, cardY + 200)
      ctx.lineTo(w / 2, cardY + 275)
      ctx.stroke()

      // 进度条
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

      ctx.fillStyle = '#1F2937'
      ctx.font = 'bold 36px sans-serif'
      ctx.fillText(percent + '%', w / 2, cardY + 365)
      ctx.fillStyle = '#9CA3AF'
      ctx.font = '20px sans-serif'
      ctx.fillText('整体进度', w / 2, cardY + 388)

      // 4. 底部：激励语
      ctx.fillStyle = '#6B7280'
      ctx.font = 'italic 24px sans-serif'
      ctx.fillText('每一次坚持，都在让未来更清晰', w / 2, 720)

      // 5. 二维码区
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
    }
  }
})
