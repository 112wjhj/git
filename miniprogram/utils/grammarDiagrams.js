/**
 * 语法结构图库（Grammar Diagrams）
 * ─────────────────────────────
 * grammarKey / 中文名 → 结构图（L1 结构化制图，纯前端 WXML 组件渲染，无 SVG、无 AI 生图）。
 *
 * 设计：
 *   - 每张图一个 type，对应 components/grammar-diagram 内的一个 WXML 模板；
 *   - tags 同时收录英文 key（与专项训练 GRAMMAR_LABEL_MAP 对齐）和中文名，供容错匹配；
 *   - matchGrammarDiagram() 输入可以是英文 key（relative）、英文全称（relative clause）、
 *     中文名（定语从句），归一化后匹配；匹配不到返回 null（上层优雅降级，不显示图）。
 *
 * 图库原则：图当"提取线索（cue）"，不替代语境产出练习（完形/语境练习场已具备）。
 */

var DIAGRAMS = [
  {
    key: 'tense',
    name: '时态时间轴',
    type: 'tense',
    desc: '把时间看成一条线，动作/状态落在线上不同区间',
    tags: ['tense', '时态', 'present_simple', 'past_simple', 'present_perfect', 'past_perfect',
      'present_continuous', 'past_continuous', 'present_perfect_continuous', 'future_simple',
      '一般现在时', '一般过去时', '现在完成时', '过去完成时', '现在进行时', '过去进行时',
      '现在完成进行时', '一般将来时']
  },
  {
    key: 'relative',
    name: '定语从句',
    type: 'relative',
    desc: '关系代词把一个小句"挂"到名词后面，当定语修饰它',
    tags: ['relative', 'relative clause', '定语从句', '关系代词', 'as_relative', 'as引导定语从句',
      'prep_relative', '介词+关系代词']
  },
  {
    key: 'passive',
    name: '被动语态',
    type: 'passive',
    desc: '动作的"受体"提到主语位置，动作本身用 be + 过去分词',
    tags: ['passive', 'passive voice', '被动语态', 'passive_voice', '被动语态为主']
  },
  {
    key: 'noun_clause',
    name: '名词性从句',
    type: 'noun_clause',
    desc: '整句小句充当主句里的"一个名词"（主语/宾语/表语/同位语）',
    tags: ['noun_clause', 'noun clause', '名词性从句', '宾语从句', '主语从句', '表语从句', '同位语',
      'appositive', '同位语从句']
  },
  {
    key: 'nonfinite',
    name: '非谓语动词',
    type: 'nonfinite',
    desc: '动词不再做谓语，变形为 to do / doing / done 修饰名词或作状语',
    tags: ['nonfinite', 'non-finite verbs', '非谓语动词', '不定式', '动名词', '分词',
      'perfect_participle', '分词完成式']
  },
  {
    key: 'emphatic',
    name: '强调句',
    type: 'emphatic',
    desc: 'It is / was + 被强调部分 + that + 其余，把想强调的提出来',
    tags: ['emphatic', 'emphatic sentence', '强调句', 'cleft sentence', '分裂句']
  }
]

// 时态区间信息：zone 决定时间轴上高亮哪一段
//   before_past: 更早(过去的过去) | past: 过去 | present: 现在 | future: 将来 | span: 过去→现在 跨区间
// formula: 句型构成（主语 + 助动词 + 动词形态），图上直接展示，用户一眼看到"这个时态长什么样"
// markers: 常见标志词（chips 展示）；points: 用法要点（每条一句，含微型例句）
// aliases 覆盖：专项训练 key（past_simple）+ tenseMap 英文变体（simple past / past simple）+ 中文名
var TENSE_INFO = [
  {
    key: 'present_simple', zone: 'present',
    cn: '一般现在时', struc: 'do / does + 动词原形（三单加 s）',
    tip: '习惯 / 常态 / 真理',
    example: 'I study every day.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'do / does', s: '动词原形 / 三单' },
      { m: '…', s: '其余部分' }
    ],
    markers: ['always', 'usually', 'every day', 'often', 'sometimes'],
    points: [
      '表习惯：I get up at 7 every day.',
      '表事实/真理：Water boils at 100°C.',
      '主语三单，动词加 s：She studies hard.'
    ],
    aliases: ['present_simple', 'simple present', 'present simple', '一般现在时']
  },
  {
    key: 'past_simple', zone: 'past',
    cn: '一般过去时', struc: 'did + 动词过去式',
    tip: '动作在过去发生、已结束',
    example: 'I studied yesterday.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'did', s: '动词过去式' },
      { m: '…', s: '其余部分' }
    ],
    markers: ['yesterday', 'last week', 'in 2020', 'two days ago', 'just now'],
    points: [
      '动作在过去完成：She left at 9 o\'clock.',
      '过去式变化：study→studied，go→went',
      '常与明确的过去时间词连用'
    ],
    aliases: ['past_simple', 'simple past', 'past simple', '一般过去时']
  },
  {
    key: 'past_continuous', zone: 'past',
    cn: '过去进行时', struc: 'was / were + 动词 -ing（be doing）',
    tip: '过去某一时刻正在发生',
    example: 'I was studying at 8 pm.',
    formula: [
      { m: '主语', s: 'I / he / she' },
      { m: 'was / were', s: 'be 过去式' },
      { m: 'doing', s: '动词 -ing' }
    ],
    markers: ['at 8 pm', 'when you called', 'while', 'at that time'],
    points: [
      '过去某刻正在发生：I was cooking dinner.',
      '常与 when/while 从句连用（打断/背景）',
      'was 用于 I/he/she；were 用于 you/we/they'
    ],
    aliases: ['past_continuous', 'past continuous', 'past progressive', '过去进行时']
  },
  {
    key: 'past_perfect', zone: 'before_past',
    cn: '过去完成时', struc: 'had + 过去分词（had done）',
    tip: '过去的过去：先于另一过去动作',
    example: 'I had studied before dinner.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'had', s: '助动词（不分人称）' },
      { m: 'done', s: '过去分词' }
    ],
    markers: ['by the time', 'before', 'after', 'had already', 'by 2020'],
    points: [
      '过去的过去：I had finished before 6 pm.',
      '两件过去事，先发生的用过去完成时',
      'had + 过去分词，所有人称都一样'
    ],
    aliases: ['past_perfect', 'past perfect', '过去完成时']
  },
  {
    key: 'present_continuous', zone: 'present',
    cn: '现在进行时', struc: 'am / is / are + 动词 -ing（be doing）',
    tip: '此刻正在发生',
    example: 'I am studying now.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'am / is / are', s: 'be 现在式' },
      { m: 'doing', s: '动词 -ing' }
    ],
    markers: ['now', 'at the moment', 'Look!', 'Listen!', 'right now'],
    points: [
      '此刻正在发生：I am reading a book.',
      '临时状态：She is staying here this week.',
      'be 随主语变化：I am / he is / you are'
    ],
    aliases: ['present_continuous', 'present continuous', 'present progressive', '现在进行时']
  },
  {
    key: 'present_perfect', zone: 'span',
    cn: '现在完成时', struc: 'have / has + 过去分词（have / has done）',
    tip: '从过去延续到现在（动作已发生、影响现在）',
    example: 'I have studied for 2 hours.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'have / has', s: '助动词' },
      { m: 'done', s: '过去分词' }
    ],
    markers: ['already', 'just', 'yet', 'ever', 'since', 'for', 'so far'],
    points: [
      '已发生且影响现在：I have lost my key.',
      'since + 起点时间 / for + 时间段',
      '强调"到现在为止"的经历：Have you ever...?'
    ],
    aliases: ['present_perfect', 'present perfect', '现在完成时']
  },
  {
    key: 'present_perfect_continuous', zone: 'span',
    cn: '现在完成进行时', struc: 'have / has + been + 动词 -ing',
    tip: '从过去一直持续到现在',
    example: 'I have been studying all day.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'have / has', s: '助动词' },
      { m: 'been', s: 'be 过去分词' },
      { m: 'doing', s: '动词 -ing' }
    ],
    markers: ['all day', 'since morning', 'for hours', 'lately'],
    points: [
      '从过去持续到现在：I have been waiting.',
      '强调"一直在做"的过程',
      'have/has + been + doing（比完成时多一层 been）'
    ],
    aliases: ['present_perfect_continuous', 'present perfect continuous', '现在完成进行时']
  },
  {
    key: 'future_simple', zone: 'future',
    cn: '一般将来时', struc: 'will + 动词原形',
    tip: '将来会发生',
    example: 'I will study tomorrow.',
    formula: [
      { m: '主语', s: 'I / you / she' },
      { m: 'will', s: '助动词' },
      { m: 'do', s: '动词原形' }
    ],
    markers: ['tomorrow', 'next week', 'soon', 'in the future', 'later'],
    points: [
      '将来会发生：I will call you tomorrow.',
      'will + 动词原形，所有人称不变',
      '口语也常说 be going to do'
    ],
    aliases: ['future_simple', 'simple future', 'future simple', '一般将来时']
  }
]

// 归一化：小写、去空格、去"-"（relative clause → relativeclause）
function _norm(s) {
  return String(s || '').toLowerCase().replace(/[\s\-]+/g, '')
}

/**
 * 混元生图 prompt（按图 key 索引），用于云存储管线按需生成。
 * 风格统一：极简扁平知识卡，靛蓝#6366F1 + 紫#8B5CF6，白底淡薰衣草紫，细圆角大留白；
 * 卡片含标题(中文+English) + 结构示意 + 句型公式 + 例句 + 标志词，文字清晰无错别字。
 */
var GEN_PROMPTS = {
  // ── 时态篇（8）──
  present_simple: "极简扁平知识卡：一般现在时 Simple Present。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白，现代学习App风。卡片含清晰中英文：标题「一般现在时 Simple Present」；横向时间轴 PAST—PRESENT(高亮)—FUTURE；句型框 do/does+动词原形；例句 I study every day.；标志词 always,usually,every day。文字清晰无错别字。",
  past_simple: "极简扁平知识卡：一般过去时 Simple Past。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「一般过去时 Simple Past」；横向时间轴 PAST(高亮)—PRESENT—FUTURE；句型框 did+动词过去式；例句 I studied yesterday.；标志词 yesterday,last week,ago。文字清晰无错别字。",
  past_continuous: "极简扁平知识卡：过去进行时 Past Continuous。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「过去进行时 Past Continuous」；横向时间轴 PAST(高亮)—PRESENT—FUTURE；句型框 was/were+doing；例句 I was studying at 8 pm.；标志词 at 8 pm,when,while。文字清晰无错别字。",
  past_perfect: "极简扁平知识卡：过去完成时 Past Perfect。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「过去完成时 Past Perfect」；横向时间轴 EARLIER PAST(高亮,在普通过去之前)—PAST—PRESENT—FUTURE；句型框 had+done；例句 I had studied before dinner.；标志词 by the time,before,after。文字清晰无错别字。",
  present_continuous: "极简扁平知识卡：现在进行时 Present Continuous。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「现在进行时 Present Continuous」；横向时间轴 PAST—PRESENT(高亮)—FUTURE；句型框 am/is/are+doing；例句 I am studying now.；标志词 now,Look!,Listen!。文字清晰无错别字。",
  present_perfect: "极简扁平知识卡：现在完成时 Present Perfect。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「现在完成时 Present Perfect」；横向时间轴 PAST到PRESENT有发光渐变桥接(高亮)—FUTURE；句型框 have/has+done；例句 I have studied for 2 hours.；标志词 already,just,since,for。文字清晰无错别字。",
  present_perfect_continuous: "极简扁平知识卡：现在完成进行时 Present Perfect Continuous。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「现在完成进行时 Present Perfect Continuous」；横向时间轴 PAST到PRESENT有发光渐变桥接并带持续运动箭头(高亮)—FUTURE；句型框 have/has+been+doing；例句 I have been studying all day.；标志词 all day,since,for hours。文字清晰无错别字。",
  future_simple: "极简扁平知识卡：一般将来时 Simple Future。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「一般将来时 Simple Future」；横向时间轴 PAST—PRESENT—FUTURE(高亮)；句型框 will+动词原形；例句 I will study tomorrow.；标志词 tomorrow,next week,soon。文字清晰无错别字。",

  // ── 句式篇（10）──
  relative: "极简扁平知识卡：定语从句 Relative Clause。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「定语从句 Relative Clause」；结构示意 先行词(名词)→关系代词(who/which/that)→从句修饰；句型框 名词+关系代词+从句；例句 the book that I bought is good；标志词 who,which,that,whom,whose。文字清晰无错别字。",
  adverbial: "极简扁平知识卡：状语从句 Adverbial Clause。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「状语从句 Adverbial Clause」；结构 主句+从属连词(when/because/if/although)引导从句；句型框 连词+主语+谓语；例句 I left because it rained.；标志词 when,because,if,although,after。文字清晰无错别字。",
  noun_clause: "极简扁平知识卡：名词性从句 Noun Clause。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「名词性从句 Noun Clause」；结构 主句+从句作主语/宾语/表语/同位语；句型框 主句+that/what/whether+陈述语序；例句 I know that she left.；标志词 that,what,whether,how。文字清晰无错别字。",
  passive: "极简扁平知识卡：被动语态 Passive Voice。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「被动语态 Passive Voice」；结构 主语(受体)=be+过去分词(+by+施事)；句型框 be+过去分词(done)；例句 The cake was eaten.；标志词 by,be+done。文字清晰无错别字。",
  subjunctive: "极简扁平知识卡：虚拟语气 Subjunctive Mood。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「虚拟语气 Subjunctive Mood」；结构 if+过去式(be用were)→would+do；句型框 If+过去式,would/could/might+do；例句 If I were you, I would go.；标志词 if only,wish,as if。文字清晰无错别字。",
  nonfinite: "极简扁平知识卡：非谓语动词 Non-finite Verbs。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「非谓语动词 Non-finite Verbs」；结构 动词→to do(目的/将来)/doing(主动/进行)/done(被动/完成)；句型框 to do / doing / done；例句 a book to read；标志词 to do,doing,done。文字清晰无错别字。",
  inversion: "极简扁平知识卡：倒装句 Inversion。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「倒装句 Inversion」；结构 否定/only/not only置于句首→助动词+主语+谓语；句型框 否定词+助动词+主语+谓语；例句 Never have I seen such a thing.；标志词 never,only,not only,seldom。文字清晰无错别字。",
  emphatic: "极简扁平知识卡：强调句 Emphatic Sentence。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「强调句 Emphatic Sentence」；结构 It is/was+被强调部分+that+其余；句型框 It is/was+强调部分+that...；例句 It was Tom that broke it.；标志词 it is,it was。文字清晰无错别字。",
  parallel: "极简扁平知识卡：并列结构 Parallel Structure。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「并列结构 Parallel Structure」；结构 A+并列连词+B(同结构)；句型框 not only A but also B；例句 She likes singing and dancing.；标志词 and,or,but,not only...but also。文字清晰无错别字。",
  rhetorical: "极简扁平知识卡：修辞问句 Rhetorical Question。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「修辞问句 Rhetorical Question」；结构 疑问形式+无疑问答案(表强调)；句型框 反问句(不需回答)；例句 Isn't it beautiful?；标志词 why not,don't you,isn't it。文字清晰无错别字。",

  // ── 高级篇（10）──
  modal_perfect: "极简扁平知识卡：情态动词+完成式 Modal Perfect。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「情态动词+完成式 Modal Perfect」；结构 情态动词+have+过去分词；句型框 must/could/should+have done；例句 He must have gone.；标志词 must,could,should,can't。文字清晰无错别字。",
  absolute: "极简扁平知识卡：独立主格 Absolute Structure。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「独立主格 Absolute Structure」；结构 名词+分词/形容词/介词短语(独立状语)；句型框 名词+doing/done/adj.；例句 The exam approaching, he studied hard.；标志词 with,名词+分词。文字清晰无错别字。",
  mixed_conditional: "极简扁平知识卡：混合条件句 Mixed Conditional。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「混合条件句 Mixed Conditional」；结构 从句与主句时态不一致(过去假设→现在结果)；句型框 If+had done,would be...；例句 If I had studied, I would be successful.；标志词 if,would be,had done。文字清晰无错别字。",
  prep_relative: "极简扁平知识卡：介词+关系代词 Prep Relative。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「介词+关系代词 Prep+Relative」；结构 介词+which/whom(指代先行词)；句型框 介词+which/whom；例句 the city in which I live；标志词 in which,by which,for which。文字清晰无错别字。",
  as_relative: "极简扁平知识卡：as引导定语从句 As Relative。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「as引导定语从句 As Relative」；结构 as+从句(指代整个主句/固定搭配)；句型框 as we know / as is shown；例句 As we know, he is honest.；标志词 as,we know,as is。文字清晰无错别字。",
  appositive: "极简扁平知识卡：同位语从句 Appositive Clause。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「同位语从句 Appositive Clause」；结构 抽象名词(fact/news)+that+解释性从句；句型框 名词+that+陈述句；例句 The news that he won surprised us.；标志词 fact,news,idea,that。文字清晰无错别字。",
  ellipsis: "极简扁平知识卡：省略句 Ellipsis。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「省略句 Ellipsis」；结构 上下文可推知成分省略(主语/谓语/连词)；句型框 (省略成分)+保留部分；例句 When (he was) young, he was poor.；标志词 when,you know,if possible。文字清晰无错别字。",
  parenthesis: "极简扁平知识卡：插入语 Parenthesis。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「插入语 Parenthesis」；结构 句中插入独立评注(逗号隔开)；句型框 主语,插入语,谓语；例句 He is, I think, right.；标志词 I think,I believe,you know。文字清晰无错别字。",
  not_until: "极简扁平知识卡：not until 结构 Not Until。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「not until 结构 Not Until」；结构 Not until+时间→主句部分倒装 / It was not until...that；句型框 Not until...did+主语+谓语；例句 Not until midnight did he leave.；标志词 not until,it was...that。文字清晰无错别字。",
  perfect_participle: "极简扁平知识卡：分词完成式 Perfect Participle。靛蓝#6366F1与紫#8B5CF6配色，白底极淡薰衣草紫，细圆角线条，大留白。卡片含：标题「分词完成式 Perfect Participle」；结构 Having+过去分词(动作先于谓语)；句型框 Having done,主语+谓语；例句 Having finished homework, he left.；标志词 having done,having been。文字清晰无错别字。"
}

/**
 * 句式篇/高级篇 中「无既有结构化模板」的语法点文案（组件无专属模板时用通用块兜底展示）。
 * 有专属模板的 5 类（relative/passive/noun_clause/nonfinite/emphatic）不在此列。
 */
var SPECIAL = [
  {
    key: 'adverbial', name: '状语从句', type: 'adverbial',
    desc: '从属连词(when/because/if/although)引导小句作状语，修饰主句，表时间/原因/条件/让步',
    struc: '连词 + 主语 + 谓语',
    example: 'I left because it rained.',
    markers: ['when', 'because', 'if', 'although', 'after'],
    points: ['表时间：When it rains, I stay.', '表原因：because 说明主句原因', '表条件：If it rains, we cancel.', '表让步：Although tired, he worked.']
  },
  {
    key: 'subjunctive', name: '虚拟语气', type: 'subjunctive',
    desc: '表达与事实相反的假设、愿望或建议，动词用特殊形式',
    struc: 'If + 过去式(were), would/could/might + do',
    example: "If I were you, I would go.",
    markers: ['if only', 'wish', 'as if', 'suggest', 'would rather'],
    points: ['与现在相反：If I were..., I would...', '与过去相反：If I had done..., I would have done...', 'wish / if only / as if 也用虚拟', '建议类：I suggest that he be...']
  },
  {
    key: 'inversion', name: '倒装句', type: 'inversion',
    desc: '否定词/Only/Not only 等置于句首时，主谓倒装(助动词提前)',
    struc: '否定词 + 助动词 + 主语 + 谓语',
    example: 'Never have I seen such a thing.',
    markers: ['never', 'only', 'not only', 'seldom', 'little'],
    points: ['否定副词开头：Never/Seldom/Hardly...', 'Only + 状语开头：Only then did he...', 'Not only...but also：Not only did he...', '否定词在句首才倒装']
  },
  {
    key: 'parallel', name: '并列结构', type: 'parallel',
    desc: '并列成分保持相同语法结构(词性/句型对称)',
    struc: 'A + 并列连词 + B（同结构）',
    example: 'She likes singing and dancing.',
    markers: ['and', 'or', 'but', 'not only...but also', 'both...and'],
    points: ['and/or/but 连接对称结构', 'not only A but also B 对称', '避免混杂不同时态/词性', '读起来节奏一致']
  },
  {
    key: 'rhetorical', name: '修辞问句', type: 'rhetorical',
    desc: '用疑问形式表达确定含义(反问/设问)，无需回答',
    struc: '反问句（形式问，实强调）',
    example: "Isn't it beautiful?",
    markers: ["why not", "don't you", "isn't it", "who doesn't"],
    points: ["反问表强调：Don't you know?", '设问自问自答', '增强语气、引发思考', '答案隐含在问句中']
  },
  {
    key: 'modal_perfect', name: '情态动词+完成式', type: 'modal_perfect',
    desc: '情态动词 + have done，对过去做推测或虚拟',
    struc: 'must/could/should + have + done',
    example: 'He must have gone.',
    markers: ['must', 'could', 'should', "can't", 'might'],
    points: ['must have：肯定推测过去', 'could have：可能/本可以', 'should have：本应该(遗憾)', "can't have：不可能"]
  },
  {
    key: 'absolute', name: '独立主格', type: 'absolute',
    desc: '名词 + 非谓语/形容词/介词短语，作独立状语，有自己主语',
    struc: '名词 + doing/done/adj./prep.',
    example: 'The exam approaching, he studied hard.',
    markers: ['with', '名词+doing', '名词+done', '名词+adj'],
    points: ['逻辑主语 + 分词，独立于主句', '表时间/原因/伴随', '常用 with 复合结构', '不是完整句子']
  },
  {
    key: 'mixed_conditional', name: '混合条件句', type: 'mixed_conditional',
    desc: '主句与 if 从句时态不一致(过去假设→现在结果)',
    struc: 'If + had done, would be / If + did, would have done',
    example: 'If I had studied, I would be successful.',
    markers: ['if', 'would be', 'had done', 'would have'],
    points: ['过去假设→现在结果：If had done, would be', '现在假设→过去结果：If did, would have done', '时态跨层混合', '强调不同时间点的虚拟']
  },
  {
    key: 'prep_relative', name: '介词+关系代词', type: 'prep_relative',
    desc: '介词 + which/whom 引导定语从句，介词由语境决定',
    struc: '介词 + which / whom',
    example: 'the city in which I live',
    markers: ['in which', 'by which', 'for which', 'with whom'],
    points: ['介词来自搭配：in the city→in which', 'whom 指人，which 指物', '也可拆为 which/whom...in', '正式语体常用']
  },
  {
    key: 'as_relative', name: 'as引导定语从句', type: 'as_relative',
    desc: 'as 引导定语从句，常指代整个主句或用于固定搭配',
    struc: 'as + 从句（as 作主/宾/表）',
    example: 'As we know, he is honest.',
    markers: ['as we know', 'as is', 'such as', 'the same as'],
    points: ['as we know / as is shown', 'as 指代前面整句', 'such...as / the same...as 后接', '与 which 非限定从句区别']
  },
  {
    key: 'appositive', name: '同位语从句', type: 'appositive',
    desc: '抽象名词(fact/news/idea)后接 that 从句解释其内容',
    struc: '名词 + that + 陈述句',
    example: 'The news that he won surprised us.',
    markers: ['fact', 'news', 'idea', 'truth', 'that'],
    points: ['that 不充当成分、不省略', '先行名词多为抽象词', '区别于定语从句(that 作成分)', '常用 fact/news/idea/truth']
  },
  {
    key: 'ellipsis', name: '省略句', type: 'ellipsis',
    desc: '上下文可推知的成分(主语/谓语/连词)省略，使表达简洁',
    struc: '(省略成分) + 保留部分',
    example: 'When (he was) young, he was poor.',
    markers: ['when', 'if possible', 'you know', 'why not'],
    points: ['状语从句主语同主句可省', '并列句相同成分可省', '对话中答句省略', '口语 if possible / you know']
  },
  {
    key: 'parenthesis', name: '插入语', type: 'parenthesis',
    desc: '句中插入独立评注成分，逗号/破折号隔开，不影响结构',
    struc: '主语, 插入语, 谓语',
    example: 'He is, I think, right.',
    markers: ['I think', 'I believe', 'you know', 'to be honest'],
    points: ['I think / I believe 等评注', '逗号或破折号隔开', '去掉后句子仍完整', '表说话者态度']
  },
  {
    key: 'not_until', name: 'not until 结构', type: 'not_until',
    desc: 'Not until 置于句首引发主句部分倒装；或 It was not until...that 强调',
    struc: 'Not until + 时间, did + 主语 + 谓语',
    example: 'Not until midnight did he leave.',
    markers: ['not until', 'it was...that', 'until', 'did'],
    points: ['Not until 句首→主句倒装', 'It was not until...that 强调结构', 'until 后接时间点/从句', "普通语序：He didn't leave until..."]
  },
  {
    key: 'perfect_participle', name: '分词完成式', type: 'perfect_participle',
    desc: 'Having + 过去分词作状语，动作先于谓语发生',
    struc: 'Having done, 主语 + 谓语',
    example: 'Having finished homework, he left.',
    markers: ['having done', 'having been', 'after', 'before'],
    points: ['having done 表动作先完成', 'having been done 被动先完成', '逻辑主语同主句', '等于 after 从句化简']
  }
]

// SPECIAL 归一化快查表
var SPECIAL_MAP = {}
for (var si = 0; si < SPECIAL.length; si++) {
  SPECIAL_MAP[_norm(SPECIAL[si].key)] = SPECIAL[si]
}

/**
 * 匹配结构图。
 * @param {string} input 英文 key / 英文全称 / 中文名
 * @returns {object|null} 含 genKey / genPrompt / localFallback / 文案字段
 */
function matchGrammarDiagram(input) {
  if (!input) return null
  var n = _norm(input)
  if (!n) return null

  // 1) 时态表（含 tenseMap 英文变体 simple past 等）
  for (var ti = 0; ti < TENSE_INFO.length; ti++) {
    var t = TENSE_INFO[ti]
    for (var ai = 0; ai < t.aliases.length; ai++) {
      if (_norm(t.aliases[ai]) === n) {
        var tenseDiag = getDiagramByKey('tense')
        return {
          key: 'tense',
          type: 'tense',
          name: t.cn || tenseDiag.name,
          genKey: t.key,
          genPrompt: GEN_PROMPTS[t.key] || '',
          localFallback: '/images/grammar/tense_' + t.key + '.png',
          desc: tenseDiag.desc,
          zone: t.zone,
          tip: t.tip,
          example: t.example,
          tenseName: t.cn || '',
          struc: t.struc || '',
          formula: t.formula || [],
          markers: t.markers || [],
          points: t.points || []
        }
      }
    }
  }

  // 2) 句式篇/高级篇 中无专属模板的语法点（优先于 DIAGRAMS 别名，避免被 relative 等吞掉）
  if (SPECIAL_MAP[n]) {
    var s = SPECIAL_MAP[n]
    return {
      key: s.key,
      type: s.type,
      name: s.name,
      genKey: s.key,
      genPrompt: GEN_PROMPTS[s.key] || '',
      localFallback: '/images/grammar/' + s.key + '.png',
      desc: s.desc,
      struc: s.struc || '',
      example: s.example || '',
      markers: s.markers || [],
      points: s.points || []
    }
  }

  // 3) 普通图（relative/passive/noun_clause/nonfinite/emphatic，含中文别名）
  for (var i = 0; i < DIAGRAMS.length; i++) {
    var d = DIAGRAMS[i]
    for (var j = 0; j < d.tags.length; j++) {
      if (_norm(d.tags[j]) === n) {
        return {
          key: d.key,
          type: d.type,
          name: d.name,
          genKey: d.key,
          genPrompt: GEN_PROMPTS[d.key] || '',
          localFallback: '/images/grammar/' + d.key + '.png',
          desc: d.desc
        }
      }
    }
  }
  return null
}

/** 按图 key 取图信息（供前导图/图鉴直接引用） */
function getDiagramByKey(key) {
  if (!key) return null
  for (var i = 0; i < DIAGRAMS.length; i++) {
    if (DIAGRAMS[i].key === key) return DIAGRAMS[i]
  }
  return null
}

module.exports = {
  DIAGRAMS: DIAGRAMS,
  GEN_PROMPTS: GEN_PROMPTS,
  matchGrammarDiagram: matchGrammarDiagram,
  getDiagramByKey: getDiagramByKey
}
