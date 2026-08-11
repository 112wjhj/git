/**
 * 专项训练 — 时态/句式沉浸式强化
 * ─────────────────────────────
 * ★ 选择时态或句型 → 跳转 practice-article（带 grammar 参数）
 * ★ 时态篇：全文统一该时态；句式篇：大量使用该句型
 * ★ 与云函数 GRAMMAR_LABEL_MAP 保持一致
 */
const app = getApp()

// ★ 专项训练分组（key 与云函数 GRAMMAR_LABEL_MAP 一致）
var TRAIN_GROUPS = [
  {
    name: '时态篇',
    desc: '全文统一使用该时态，读着读着就形成语感',
    icon: '/images/icons/clock.png',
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
    desc: '大量使用该句型，掌握结构举一反三',
    icon: '/images/icons/book.png',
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
    desc: '四六级/考研/雅思高频高阶语法，考试爱考',
    icon: '/images/icons/sparkle.png',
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

Page({
  data: {
    bankId: '',
    bankName: '',
    trainGroups: TRAIN_GROUPS,
    expandedGroups: {}   // ★ 分组折叠状态：{ '时态篇': true/false }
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

  /** ★ 选择时态/句型 → 跳转短文生成（专项训练模式） */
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

  onBack() { wx.navigateBack() }
})
