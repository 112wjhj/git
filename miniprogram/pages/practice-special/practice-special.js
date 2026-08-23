/**
 * 专项训练 — 时态/句式沉浸式强化
 * ─────────────────────────────
 * ★ 选择时态或句型 → 跳转 practice-article（带 grammar 参数）
 * ★ 时态篇：全文统一该时态；句式篇：大量使用该句型
 * ★ 与云函数 GRAMMAR_LABEL_MAP 保持一致
 */
const app = getApp()
const grammarDiagrams = require('../../utils/grammarDiagrams')  // ★ 语法结构图库

// ★ 专项训练分组（key 与云函数 GRAMMAR_LABEL_MAP 一致）
//   multi: false = 单选（时态篇，全文统一时态，多选无意义）；true = 支持多选（句式/高级篇，可在一篇短文穿插使用）
var TRAIN_GROUPS = [
  {
    name: '时态篇',
    desc: '全文统一使用该时态，读着读着就形成语感',
    icon: '/images/icons/clock.png',
    multi: false,
    items: [
      { key: 'present_simple',   name: '一般现在时', desc: '习惯/事实/真理（do/does）' },
      { key: 'past_simple',      name: '一般过去时', desc: '过去发生的事（did）' },
      { key: 'future_simple',    name: '一般将来时', desc: '将要发生（will do）' },
      { key: 'present_continuous', name: '现在进行时', desc: '正在发生（am/is/are doing）' },
      { key: 'past_continuous',  name: '过去进行时', desc: '过去某刻正在发生（was/were doing）' },
      { key: 'present_perfect',  name: '现在完成时', desc: '已发生且影响现在（have/has done）' },
      { key: 'past_perfect',     name: '过去完成时', desc: '过去的过去（had done）' },
      { key: 'present_perfect_continuous', name: '现在完成进行时', desc: '从过去持续到现在（have been doing）' }
    ]
  },
  {
    name: '句式篇',
    desc: '大量使用该句型，可多选在同一篇短文穿插',
    icon: '/images/icons/book.png',
    multi: true,
    items: [
      { key: 'relative',     name: '定语从句',   desc: 'which / who / that 修饰名词' },
      { key: 'adverbial',    name: '状语从句',   desc: 'when / because / although 表时间原因让步' },
      { key: 'noun_clause',  name: '名词性从句', desc: 'what / that 引导，作主宾表语' },
      { key: 'passive',      name: '被动语态',   desc: 'be + 过去分词，强调动作承受者' },
      { key: 'subjunctive',  name: '虚拟语气',   desc: 'if + 过去式，表假设和愿望' },
      { key: 'nonfinite',    name: '非谓语动词', desc: 'to do / doing / done 作状语或定语' },
      { key: 'inversion',    name: '倒装句',     desc: 'Never / Only / Not only 主谓倒装' },
      { key: 'emphatic',     name: '强调句',     desc: 'It is...that... 强调某个成分' },
      { key: 'parallel',     name: '并列结构',   desc: 'not only...but also... 平行对称' },
      { key: 'rhetorical',   name: '修辞问句',   desc: '反问句，无需回答，增强语气' }
    ]
  },
  {
    name: '高级篇',
    desc: '四六级/考研/雅思高频高阶语法，可多选穿插',
    icon: '/images/icons/sparkle.png',
    multi: true,
    items: [
      { key: 'modal_perfect',      name: '情态动词+完成式', desc: 'must/could/should have done 表推断与懊悔' },
      { key: 'absolute',           name: '独立主格',       desc: 'With the exam approaching... 长难句核心' },
      { key: 'mixed_conditional',  name: '混合条件句',     desc: 'If I had studied, I would be successful now' },
      { key: 'prep_relative',      name: '介词+关系代词',  desc: 'in which / by which / for which' },
      { key: 'as_relative',        name: 'as引导定语从句', desc: 'As we know, ... 非限制性' },
      { key: 'appositive',         name: '同位语从句',     desc: 'The news that... 解释说明' },
      { key: 'ellipsis',           name: '省略句',        desc: 'When young, he... 状语从句省略' },
      { key: 'parenthesis',        name: '插入语',        desc: 'He is, I believe, honest. 打断结构' },
      { key: 'not_until',          name: 'not until结构', desc: 'It was not until...that / Not until...did' },
      { key: 'perfect_participle', name: '分词完成式',     desc: 'Having done / Having been done' }
    ]
  }
]

var MAX_SELECT = 3   // ★ 多选上限（避免 AI 负担过重）

Page({
  data: {
    bankId: '',
    bankName: '',
    trainGroups: TRAIN_GROUPS,
    expandedGroups: {},   // ★ 分组折叠状态：{ '时态篇': true/false }
    selectedKeys: [],     // ★ 多选（句式篇/高级篇）已选语法 key
    maxSelect: MAX_SELECT,
    selectedNames: [],    // ★ 已选中文名（底部按钮展示用）
    previewDiagram: null  // ★ 语法结构图预览弹层 {key, name, desc}，null=不显示
  },

  onLoad(options) {
    this.setData({
      bankId: options.bankId || '',
      bankName: decodeURIComponent(options.bankName || '词库')
    })
    // ★ 默认展开第一组（时态篇），其余收起
    var expanded = {}
    expanded[TRAIN_GROUPS[0].name] = true
    this.setData({ expandedGroups: expanded })
  },

  /** ★ 分组展开/收起切换 */
  onToggleGroup(e) {
    var name = e.currentTarget.dataset.name
    var expanded = this.data.expandedGroups || {}
    expanded[name] = !expanded[name]
    this.setData({ expandedGroups: expanded })
  },

  /** ★ 时态篇：单选，点击直接跳转生成（全文统一时态） */
  onSelectGrammar(e) {
    var key = e.currentTarget.dataset.key
    var name = e.currentTarget.dataset.name || ''
    if (!key) return
    wx.navigateTo({
      url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId +
        '&bankName=' + encodeURIComponent(this.data.bankName) +
        '&grammar=' + key +
        '&grammarLabel=' + encodeURIComponent(name)
    })
  },

  /** ★ 句式篇/高级篇：多选（最多 MAX_SELECT 个），可在一篇短文穿插使用 */
  onToggleGrammar(e) {
    var key = e.currentTarget.dataset.key
    var name = e.currentTarget.dataset.name || ''
    if (!key) return
    var selected = this.data.selectedKeys.slice()
    var idx = selected.indexOf(key)
    if (idx >= 0) {
      selected.splice(idx, 1)
    } else {
      if (selected.length >= this.data.maxSelect) {
        wx.showToast({ title: '最多选 ' + this.data.maxSelect + ' 个语法点', icon: 'none' })
        return
      }
      selected.push(key)
    }
    // 计算已选中文名（按选择顺序）
    var names = []
    for (var i = 0; i < selected.length; i++) {
      var found = ''
      TRAIN_GROUPS.forEach(function (g) {
        if (found) return
        g.items.forEach(function (it) { if (it.key === selected[i]) found = it.name })
      })
      names.push(found)
    }
    this.setData({ selectedKeys: selected, selectedNames: names })
  },

  /** ★ 多选开始生成：跳转短文生成（grammar 逗号分隔传多个语法点） */
  onStartGenerate() {
    var selected = this.data.selectedKeys
    if (selected.length === 0) {
      wx.showToast({ title: '请先选择语法点', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: '/pages/practice-article/practice-article?bankId=' + this.data.bankId +
        '&bankName=' + encodeURIComponent(this.data.bankName) +
        '&grammar=' + selected.join(',') +
        '&grammarLabel=' + encodeURIComponent(this.data.selectedNames.join('、'))
    })
  },

  onBack() { wx.navigateBack() },

  /** ★ 语法结构图预览：点击"看图"弹出结构图（无图则提示，不影响勾选/跳转） */
  onPreviewDiagram(e) {
    var key = e.currentTarget.dataset.key
    var name = e.currentTarget.dataset.name || ''
    if (!key) return
    var m = grammarDiagrams.matchGrammarDiagram(key)
    if (!m) {
      wx.showToast({ title: '该语法暂无结构图', icon: 'none' })
      return
    }
    // ★ 用原始 key（如 present_simple）而非归一化后的 'tense'，
    // 否则 grammar-diagram 二次匹配会丢失 aiImage / 时间轴 / 句型 / 例句
    this.setData({ previewDiagram: { key: key, name: name || m.name, desc: m.desc } })
  },

  /** ★ 关闭结构图预览 */
  onClosePreview() {
    this.setData({ previewDiagram: null })
  },

})
