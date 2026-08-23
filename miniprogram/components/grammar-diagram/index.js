/**
 * 语法结构图组件（L1 结构化制图）
 * ─────────────────────────────
 * AI 图解卡 + WXML/CSS 结构化信息双轨：图片负责整体可视化（时态/时间轴/句型/例句），
 * 下方 WXML 负责精确文字/时间轴高亮/句型拆解。兼容所有基础库 + 暗色模式。
 *
 * 用法：
 *   <grammar-diagram grammar-key="relative" title="定语从句" />
 *   <grammar-diagram grammar-key="定语从句" />   ← 中文名也能匹配（容错）
 *   <grammar-diagram grammar-key="present_perfect" />  ← 时态类归一到时间轴图
 *
 * properties:
 *   grammarKey : string  英文 key / 中文名（内部用 grammarDiagrams 归一化匹配）
 *   title      : string  可选，覆盖图标题（不传则用图库默认名）
 *   compact    : boolean 可选，紧凑模式（精讲卡片内嵌用）
 */
const grammarDiagrams = require('../../utils/grammarDiagrams')
const grammarImageManager = require('../../utils/grammarImageManager')

Component({
  // ★ AI 图解卡与结构化信息并存：图片负责整体可视化，下方 WXML 负责精确文字/时间轴/拆解
  options: {
    styleIsolation: 'apply-shared'   // 让页面 theme 变量穿透（--color-*）
  },
  properties: {
    grammarKey: { type: String, value: '' },
    title: { type: String, value: '' },
    compact: { type: Boolean, value: false }
  },
  data: {
    type: '',        // tense / relative / passive / noun_clause / nonfinite / emphatic / ...
    imgSrc: '',      // 图片源：云 fileID 或本地路径（由 grammarImageManager 解析）
    imgLoading: false,
    imgError: false,
    name: '',
    desc: '',
    zone: '',        // 时态区间（tense 图用）：before_past / past / present / future / span
    tip: '',         // 时态说明（tense 图用）
    example: '',     // 时态例句（tense 图用）
    tenseName: '',   // 当前时态中文名（tense 图用）：如「现在完成时」
    struc: '',       // 句型口诀（tense 图用）：如 have/has + 过去分词(done)
    hlBefore: false, // 时间轴区间高亮：更早
    hlPast: false,   // 时间轴区间高亮：过去
    hlPresent: false,// 时间轴区间高亮：现在
    hlFuture: false, // 时间轴区间高亮：将来
    zoneLabel: '',   // 区间定位文案（tense 图用）：如「过去 → 现在」
    formula: [],     // 句型构成（tense 图用）：[{m, s}] 主语+助动词+动词形态
    markers: [],     // 常见标志词
    points: [],      // 用法要点：每条一句
    matched: false,
    collapsed: false // ★ 配图收起状态：点击图片可收起，只看下方文字
  },
  observers: {
    grammarKey: function (key) {
      this._apply(key)
    },
    title: function () {
      // ★ title 可能晚于 grammarKey 设置（父组件 setData 顺序），单独监听刷新显示名
      this._apply(this.data.grammarKey)
    }
  },
  lifetimes: {
    attached: function () {
      this._apply(this.data.grammarKey)
    }
  },
  methods: {
    _apply: function (key) {
      var m = grammarDiagrams.matchGrammarDiagram(key)
      if (!m) {
        this.setData({ matched: false, imgSrc: '', imgLoading: false, imgError: false, type: '', name: '', desc: '', zone: '', tip: '', example: '', tenseName: '', struc: '', hlBefore: false, hlPast: false, hlPresent: false, hlFuture: false, zoneLabel: '', formula: [], markers: [], points: [] })
        return
      }
      // ★ 时间轴区间高亮 + 定位文案：span 跨「过去→现在」两段
      var hlBefore = m.zone === 'before_past'
      var hlPast = m.zone === 'past' || m.zone === 'span'
      var hlPresent = m.zone === 'present' || m.zone === 'span'
      var hlFuture = m.zone === 'future'
      var zoneLabel = ''
      if (m.zone === 'before_past') zoneLabel = '更早（过去的过去）'
      else if (m.zone === 'past') zoneLabel = '过去'
      else if (m.zone === 'present') zoneLabel = '现在'
      else if (m.zone === 'future') zoneLabel = '将来'
      else if (m.zone === 'span') zoneLabel = '过去 → 现在'
      var self = this
      this.setData({
        matched: true,
        imgSrc: '',
        imgLoading: false,
        imgError: false,
        type: m.type,
        name: this.data.title || m.name,
        desc: m.desc,
        zone: m.zone || '',
        tip: m.tip || '',
        example: m.example || '',
        tenseName: m.tenseName || '',
        struc: m.struc || '',
        hlBefore: hlBefore,
        hlPast: hlPast,
        hlPresent: hlPresent,
        hlFuture: hlFuture,
        zoneLabel: zoneLabel,
        formula: m.formula || [],
        markers: m.markers || [],
        points: m.points || [],
        collapsed: false   // ★ 切换到新图时重置为展开
      })
      // ★ 解析图片源：云 fileID 优先（按需拉取），本地预览兜底，缺失时按需混元生成
      if (m.genKey) {
        this.setData({ imgLoading: true })
        grammarImageManager.resolveImage(m.genKey, m.genPrompt, m.localFallback, true)
          .then(function (r) {
            if (r && r.src) self.setData({ imgSrc: r.src, imgLoading: false })
            else self.setData({ imgLoading: false })
          })
          .catch(function () { self.setData({ imgLoading: false }) })
      }
    },
    onImageLoad: function () {
      this.setData({ imgLoading: false, imgError: false })
    },
    onImageError: function () {
      // 图片加载失败：隐藏配图，下方结构化信息仍是完整降级方案
      this.setData({ imgLoading: false, imgError: true })
    },
    onImageTap: function () {
      // ★ 点击配图收起/展开：看完图点一下即可收起，下方结构化文字仍保留，讲解不再冗长
      if (!this.data.imgSrc || this.data.imgError) return
      this.setData({ collapsed: !this.data.collapsed })
    }
  }
})
