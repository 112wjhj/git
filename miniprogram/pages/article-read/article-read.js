/**
 * ★ 纸质阅读页（concept v4 ③ 铸页）
 *
 * 入口：AI 短文页 → 文章区「纸质阅读」按钮 / 点文章标题
 * 数据：文章对象通过 storage 传递（qb_reading_article），避免 URL 长度限制
 * 朗读：与 AI 短文页同一条链路 —— ttsArticleAudio 分批合成 + 队列连播 + 段落高亮/滚动跟随
 *
 * 注意：本页只做"读"，不做生成。主题化皮肤（漫威/蜘蛛侠）仍留在 AI 短文页全屏阅读器里。
 */
const READ_KEY = 'qb_reading_article'
const CHUNK = 4   // 每次合成的句数（规避单次云函数调用超时）

Page({
  data: {
    article: null,
    genreLabel: '',
    golden: '',
    goldenZh: '',
    // 朗读状态
    reading: false,
    readIdx: 0,
    readTotal: 0,
    readPara: -1,
    // ★ 标亮（与 AI 短文页共用 article_hl_<标题>）
    highlightMode: false,
    highlightedWords: {},
    // ★ 收藏（与 AI 短文页共用 favorite_articles）
    isFavorited: false
  },

  onLoad() {
    var pack = null
    try { pack = wx.getStorageSync(READ_KEY) } catch (e) {}
    if (!pack || !pack.article) {
      wx.showToast({ title: '文章数据已失效', icon: 'none' })
      setTimeout(function () { wx.navigateBack() }, 1200)
      return
    }
    // 每段默认收起译文
    var article = pack.article
    ;(article.paragraphs || []).forEach(function (p) { p.showZh = false })
    // ★ 收藏要写"原始文章"，故把它和文体一起留在页面私有变量里
    this._rawArticle = pack.rawArticle || article
    this._genre = pack.genre || null
    this.setData({
      article: article,
      genreLabel: (pack.genre && pack.genre.label) || '',
      golden: article.goldenLine || '',
      goldenZh: article.goldenLineZh || '',
      canCopy: !!pack.canCopy,           // 复制全文（仅开发版）
      isFavorited: !!pack.isFavorited
    })
    this._loadHighlights(article.title)
    wx.setNavigationBarTitle({ title: article.title || '阅读' })
  },

  onUnload() { this._stopRead() },
  onHide() { this._stopRead() },

  /** ★ 复制全文（仅开发版：由 AI 短文页的 canCopyArticle 开关带入） */
  onCopy() {
    var a = this.data.article
    if (!a) return
    var text = (a.title || '') + '\n\n' + (a.paragraphs || []).map(function (p) {
      return (p.words || []).map(function (w) { return (w.text || '') + (w.space || '') }).join('').replace(/\s+/g, ' ').trim()
    }).filter(Boolean).join('\n\n')
    if (this.data.golden) text += '\n\n' + this.data.golden
    wx.setClipboardData({
      data: text,
      success: function () { /* 系统自带"内容已复制"提示 */ }
    })
  },

  /** 点段落：显示 / 隐藏这一段译文 */
  onTapPara(e) {
    var i = e.currentTarget.dataset.idx
    var paras = this.data.article.paragraphs || []
    if (!paras[i]) return
    var patch = {}
    patch['article.paragraphs[' + i + '].showZh'] = !paras[i].showZh
    this.setData(patch)
  },

  // ===== ★ 标亮（与 AI 短文页共用同一份存储：article_hl_<标题>） =====

  /** 标亮模式开关 */
  onToggleHighlight() {
    var on = !this.data.highlightMode
    this.setData({ highlightMode: on })
    wx.showToast({ title: on ? '标亮模式：点单词标亮' : '标亮模式已关闭', icon: 'none' })
  },

  /** 从本地加载这篇文章的标亮词 */
  _loadHighlights(title) {
    var map = {}
    if (title) {
      try {
        var list = wx.getStorageSync('article_hl_' + title) || []
        if (Array.isArray(list)) {
          list.forEach(function (w) { map[String(w).toLowerCase()] = true })
        }
      } catch (e) {}
    }
    this.setData({ highlightedWords: map })
  },

  /** 落盘标亮词（与 AI 短文页同一个 key，两页互通） */
  _saveHighlights() {
    var title = this.data.article ? this.data.article.title : ''
    if (!title) return
    try { wx.setStorageSync('article_hl_' + title, Object.keys(this.data.highlightedWords)) } catch (e) {}
  },

  /** 点单词：标亮模式 → 标亮/取消；普通模式 → 当作点了这一段（切换译文） */
  onWordTap(e) {
    var ds = (e.currentTarget && e.currentTarget.dataset) || {}
    if (!this.data.highlightMode) {
      this.onTapPara({ currentTarget: { dataset: { idx: ds.idx } } })
      return
    }
    var word = ds.word
    if (!word) return
    var key = String(word).toLowerCase()
    var map = Object.assign({}, this.data.highlightedWords)
    if (map[key]) delete map[key]
    else map[key] = true
    this.setData({ highlightedWords: map })
    this._saveHighlights()
  },

  // ===== ★ 收藏（与 AI 短文页共用 favorite_articles） =====

  onToggleFav() {
    var a = this.data.article
    if (!a) return
    var KEY = 'favorite_articles'
    var list = []
    try { list = wx.getStorageSync(KEY) || [] } catch (e) {}
    if (!Array.isArray(list)) list = []

    if (this.data.isFavorited) {
      list = list.filter(function (it) { return it.title !== a.title })
      try { wx.setStorageSync(KEY, list) } catch (e) {}
      this.setData({ isFavorited: false })
      wx.showToast({ title: '已取消收藏', icon: 'none' })
      return
    }
    // ★ 用原始文章序列化（prepared 里没有 content/sentences，直接存会变 undefined）
    var raw = this._rawArticle || {}
    list.push({
      title: raw.title || a.title || '',
      genre: (this._genre && this._genre.label) || this.data.genreLabel || '',
      date: Date.now(),
      article: {
        content: raw.content || '',
        sentences: raw.sentences || [],
        grammarHighlights: raw.grammarHighlights || [],
        tenseHighlights: raw.tenseHighlights || [],
        usedWords: raw.usedWords || raw.usedWordsInArticle || [],
        goldenLine: raw.goldenLine || ''
      },
      genreData: this._genre || null
    })
    try { wx.setStorageSync(KEY, list) } catch (e) {}
    this.setData({ isFavorited: true })
    wx.showToast({ title: '已收藏', icon: 'success' })
  },

  /** 朗读全文 / 停止朗读 */
  async onToggleRead() {
    if (this.data.reading) { this._stopRead(); return }
    var build = this._buildSentences()
    if (!build.sentences.length) { wx.showToast({ title: '暂无可朗读的正文', icon: 'none' }); return }
    this.setData({ reading: true, readIdx: 0, readTotal: build.sentences.length })

    var playable = []
    var failed = 0
    for (var start = 0; start < build.sentences.length; start += CHUNK) {
      var chunk = build.sentences.slice(start, start + CHUNK)
      this.setData({ readIdx: Math.min(start + chunk.length, build.sentences.length) })
      try {
        var res = await wx.cloud.callFunction({
          name: 'ttsArticleAudio',
          data: { sentences: chunk },
          config: { timeout: 60000 }
        })
        var r = (res.result || {})
        var okList = (r.audio || []).filter(function (a) { return a.url })
        okList.forEach(function (a) { playable.push({ url: a.url, para: build.paraMap[start + a.i] }) })
        failed += chunk.length - okList.length
      } catch (e) {
        failed += chunk.length
      }
    }

    if (!playable.length) {
      wx.showModal({
        title: '无法朗读',
        content: failed > 0 ? '有 ' + failed + ' 句合成失败，请稍后再试' : '暂无可朗读的内容',
        showCancel: false
      })
      this.setData({ reading: false, readIdx: 0 })
      return
    }
    if (failed > 0) wx.showToast({ title: failed + ' 句合成失败已跳过', icon: 'none' })

    this._queue = playable
    this._token = (this._token || 0) + 1
    this._i = 0
    this.setData({ readIdx: 0 })
    this._playNext(this._token)
  },

  /** 队列播放：回调只注册一次；任何异常自动跳下一句，绝不卡死 */
  _playNext(token) {
    if (token !== (this._token || 0)) return
    var q = this._queue || []
    if (this._i >= q.length) { this._stopRead(); return }
    var item = q[this._i]
    if (!item || !item.url) { this._i++; return this._playNext(token) }

    this.setData({ readIdx: this._i + 1, readPara: item.para })
    try { wx.pageScrollTo({ selector: '#apara-' + item.para, offsetTop: -120, duration: 300 }) } catch (e) {}

    var self = this
    if (!this._ctx) {
      var ctx = wx.createInnerAudioContext()
      ctx.obeyMuteSwitch = false
      ctx.onEnded(function () { self._i++; setTimeout(function () { self._playNext(self._token || 0) }, 60) })
      ctx.onError(function (err) {
        console.warn('[阅读页朗读] 播放异常，跳下一句:', err && err.errMsg || err)
        self._i++
        setTimeout(function () { self._playNext(self._token || 0) }, 60)
      })
      this._ctx = ctx
    }
    try {
      this._ctx.src = item.url
      this._ctx.play()
    } catch (e) {
      this._i++
      setTimeout(function () { self._playNext(token) }, 60)
    }
  },

  _stopRead() {
    this._token = (this._token || 0) + 1
    if (this._ctx) { try { this._ctx.stop() } catch (e) {} }
    if (this.data.reading || this.data.readPara >= 0) {
      this.setData({ reading: false, readPara: -1, readIdx: 0 })
    }
  },

  /** 收集朗读句子：按段落顺序，段内按句末标点切分；返回句子与所在段落映射 */
  _buildSentences() {
    var sentences = []
    var paraMap = []
    var paras = (this.data.article && this.data.article.paragraphs) || []
    paras.forEach(function (p, pi) {
      var text = (p.words || []).map(function (w) { return (w.text || '') + (w.space || '') }).join('').replace(/\s+/g, ' ').trim()
      if (!text) return
      var parts = text.match(/[^.!?]+[.!?]+["']?\s*/g) || []
      var rest = text.replace(/[^.!?]+[.!?]+["']?\s*/g, '').trim()
      if (rest) parts.push(rest)
      if (!parts.length) parts = [text]
      parts.forEach(function (s) {
        var t = s.trim()
        if (t) { sentences.push(t); paraMap.push(pi) }
      })
    })
    return { sentences: sentences, paraMap: paraMap }
  }
})
