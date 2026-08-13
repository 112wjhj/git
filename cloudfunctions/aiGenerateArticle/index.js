/**
 * 云函数：AI 语境短文生成
 * ─────────────────────────────
 * ★ 流程：生成 → 内部审核 → 不达标带反馈重试（最多 2 次）
 * ★ 审核纯内部机制，前端不展示分数
 * ★ 重试耗尽 → 返回错误"生成遇到瓶颈"
 * ★ 配置：timeout=90s, memory=1024MB
 * ★ API Key：环境变量 AI_API_KEY
 */
const cloud = require('wx-server-sdk')
const { callAI } = require('./aiProvider')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, timeout: 60000 })

const db = cloud.database()
const tasks = db.collection('ai_article_tasks')

// ====== 风格列表（13 种，含文心新增 3 种）======
var GENRES = [
  { key: 'scifi', label: '科幻设定', desc: '未来世界与星际冒险', guide: '设定在未来或科技场景，包含科技元素或未来概念，如AI、太空、虚拟现实' },
  { key: 'mystery', label: '悬疑推理', desc: '充满悬念与反转的侦探推理', guide: '有悬念、反转或推理元素，氛围紧张，可包含调查、线索、意外真相' },
  { key: 'travel', label: '旅行见闻', desc: '异国他乡的奇遇与发现', guide: '旅途中的风景、文化和意外，有探索感和新鲜感' },
  { key: 'comedy', label: '生活喜剧', desc: '日常生活中的幽默故事', guide: '生活化场景，对话自然，情节轻松幽默，有意外和巧合' },
  { key: 'campus', label: '校园故事', desc: '校园里的青春与成长', guide: '校园背景，学生生活，友情与成长，考试与社团' },
  { key: 'workplace', label: '职场故事', desc: '职场中的挑战与收获', guide: '办公室场景，职业挑战，团队合作，晋升与竞争' },
  { key: 'history', label: '历史奇遇', desc: '穿越时空的历史回响', guide: '基于历史背景或事件，语言庄重，有时代感' },
  { key: 'fairy', label: '童话新编', desc: '奇幻纯真的童话世界', guide: '适合儿童或隐喻风格，有寓意或教训，魔法与奇幻元素' },
  { key: 'friendship', label: '友情故事', desc: '真挚动人的友情故事', guide: '朋友之间的信任、支持与成长，有情感深度' },
  { key: 'family', label: '家庭温情', desc: '温暖感人的家庭故事', guide: '家庭成员之间的爱与理解，日常生活细节，温暖结尾' },
  { key: 'academic', label: '学术议论', desc: '严谨的学术论述与思辨', guide: '使用正式用语、逻辑严谨、可包含数据或研究引用，论述观点' },
  { key: 'lyrical', label: '抒情散文', desc: '细腻深情的散文诗篇', guide: '第一人称或第三人称，情感充沛，语言优美，注重内心感受' },
  { key: 'business', label: '商业报道', desc: '商业分析与财经报道', guide: '类似新闻或报告风格，客观、简洁，涉及市场、投资、策略' },
  // ★ 会员专属风格（与前端 aiArticleService 同步）
  { key: 'kaoyan', label: '考研真题风', desc: '贴近考研英语真题的学术长难句风格', guide: '句式贴近考研阅读真题，多用长难句、学术词汇，风格严谨正式' },
  { key: 'ielts', label: '雅思考试风', desc: '贴近雅思阅读/写作的学术语篇风格', guide: '贴近雅思阅读和写作 Task 2 的学术语篇，逻辑严密，衔接词丰富，正式书面语' },
  // ★ 《去你的岛》热门主题（蹭热度活动）：内核是"两种性格的错位" + 独特叙事结构
  { key: 'qunidao', label: '去你的岛', desc: '关于"说不出口的爱"的凄美爱情故事', guide: '【内核】两个人明明相爱，却因性格错位走向遗憾：一方"乐于表达型"——热烈直白、渴望回应和明确承诺，付出情绪价值也渴望情绪价值；另一方"沉默付出型"——把爱藏在行动里（拼命工作、记住喜好、默默守护），从不把喜欢说出口，给得出物质付出却给不出情绪回应。一个要"一句笃定的我爱你"，一个以为"做了就是爱"。直到再也无法开口，才明白那句没来得及说出口的话。【人物命名】女方用明确的女性英文名（如 Mia、Lily、Emma、Sophie、Nora），男方用明确的男性英文名（如 Jack、Noah、Ethan、Owen、Adam），禁止两个同性名或性别模糊的名字。【★ 叙事结构（必须遵守，防止流水账）】1. 【悬念开场】第一段必须用一个具体场景/细节钩住读者（如"她走后的第182天，他还在楼下等她""那封信在抽屉里躺了三年"），制造"为什么？后来呢？"的悬念，禁止用抽象抒情开头；2. 【记忆锚点】全文反复出现一个具象物件（一封未寄出的信、一把备用钥匙、一杯凉掉的咖啡、一本翻旧的书），至少出现3次且每次含义递进，让读者记住它；3. 【转折揭示】中间必须有至少一次反转/揭示（如：读者以为是他冷漠，其实他一直在默默做某件事；或她从未真正怪过他，只是太累了），让前文细节突然有意义；4. 【独特升华】不要复述电影桥段，结局要有自己的视角和升华（如：遗憾不是终点，而是教会人珍惜当下的起点；或"爱不是不说，是说得太晚，但晚说总比不说好"）；5. 【细节质感】用感官细节（颜色、声音、气味、触感）写场景，对话要像真人会说的，有停顿和潜台词；6. 【情绪曲线】情绪要有起伏转折，不能平铺；结尾温柔释然，让读者从中看到自己——那些没说出口的话，趁还来得及，去说吧【★ 金句原创约束】goldenLine 必须是本篇文章原创的、贴合本故事语境的一句话，严禁引用或复述网络流传语录、影视/视频台词、名人名言（例如"世上并没有希望"这类流传句子），禁止任何在网络上能搜到原文的句子' },
  // ★ 蜘蛛侠主题（蹭热度活动）：悲情英雄内核 + 第二人称代入 + 牺牲精神
  { key: 'spiderman', label: '蜘蛛侠', desc: '"如果你是蜘蛛侠"：得到超能力，也背负了责任与牺牲', guide: '【内核】蜘蛛侠是悲情英雄，不是搞笑英雄。核心精神：每一个蜘蛛侠都曾失去过至亲，因此明白了"能力越大，责任越大"（With great power comes great responsibility）；甚至有蜘蛛侠为了拯救世界，让全世界所有人都把他忘掉——伟大的、无私的奉献与牺牲精神。三代蜘蛛侠都失去了自己的至亲至爱。请把这种【牺牲、无私、负重前行】体现出来：一个普通的有血有肉的人（会累、会怕、也会难过），因为获得了超越常人的能力，选择去背负那些沉重的责任，做了很多即使会让自己心碎的事。【★ 创作要求】1. 全程第二人称"你"代入——你是那个得到能力的普通人，你可以爬墙、荡过城市、感知危险，但你也因此错过了朋友的生日、让亲人担心、独自在天台上吃冷掉的三明治；2. 【★ 固定句型】使用"You are Spider-Man. With great power comes great responsibility."（你是蜘蛛侠。能力越大，责任越大）和"When you see ___, you ___."句式；3. 赞美词汇（brave、courageous、selfless、heroic、devoted、remarkable）要用来赞美"选择"和"牺牲"，不是轻飘飘的夸奖；4. 情感基调：温暖但带着淡淡的悲伤——你帮助了所有人，却没人真正认识你；你守护了这座城市，城市却不知道你的名字；5. 【★ 力量展示（必须 1-2 段，放在中段）】要有一两段专门描写"你"拥有多么强大的力量，让读者直观感受这份能力的分量：如抓住正在坠落的公交车的瞬间、从楼顶一跃而下穿过城市、徒手接住砸向人群的广告牌、在千钧一发之际荡过百米高楼救下一个孩子——用具体的、有冲击力的动作细节写，让读者惊叹"这力量太强了"；【★ 力量与责任的对比】力量展示段之后立刻接责任与代价：正因为你拥有这份强大的力量，你才没有选择逃避——别人可以走开，你不可以；力量越大，你能看见的苦难越多，你能承担的也就越多。让"强大的力量"和"沉重的牺牲"形成反差，读者才更能理解"能力越大，责任越大"的重量；6. 【★ 逻辑严谨】人物关系和年龄必须合理：蜘蛛侠是 20 多岁的青年，可以有小孩仰慕他、叫他"蜘蛛侠哥哥"，但绝不能出现小孩称他为"弟弟"或任何年龄错乱的对话；7. 结尾升华：不是"当英雄多威风"，而是"即使没人记得你的名字，你依然选择做对的事——因为责任，也因为善良"；金句原创（如"The city may not know my name, but it is safe because of me"），禁止复述电影台词' },
]

function trimWordList(words, max) {
  var limit = Math.min(max || 40, 40)
  if (!words || words.length <= limit) return words
  var shuffled = words.slice()
  for (var i = shuffled.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1))
    var t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t
  }
  return shuffled.slice(0, limit)
}

// ====== 课文生成 Prompt（★ 全面提升质量）======
function buildPrompt(words, genre, count, retryFeedback, grammar) {
  var wordList = words.map(function (w) {
    return w.word + (w.meaning ? '(' + w.meaning + ')' : '')
  }).join(', ')
  var wordListRaw = words.map(function (w) { return w.word }).join(', ')
  var genreText = genre.label + '（' + genre.desc + '）'
  var genreGuide = genre.guide || genre.desc

  // ★ 语法名称映射
  var GRAMMAR_MAP = {
    'relative': '定语从句',
    'adverbial': '状语从句',
    'passive': '被动语态',
    'subjunctive': '虚拟语气',
    'inversion': '倒装句',
    'emphatic': '强调句',
    'nonfinite': '非谓语动词',
    'noun_clause': '名词性从句',
    'parallel': '并列结构',
    'rhetorical': '修辞问句',
    'present_simple': '一般现在时',
    'past_simple': '一般过去时',
    'present_perfect': '现在完成时',
    'past_perfect': '过去完成时',
    'present_continuous': '现在进行时',
    'future_simple': '一般将来时',
    'active_voice': '主动语态为主',
    'passive_voice': '被动语态为主'
  }
  // 区分句型和时态
  var TENSE_KEYS = ['present_simple', 'past_simple', 'present_perfect', 'past_perfect', 'present_continuous', 'future_simple', 'active_voice', 'passive_voice']

  var grammarNames = []
  var tenseNames = []
  if (grammar && grammar.length > 0) {
    for (var gi = 0; gi < grammar.length; gi++) {
      var name = GRAMMAR_MAP[grammar[gi]] || grammar[gi]
      if (TENSE_KEYS.indexOf(grammar[gi]) >= 0) {
        tenseNames.push(name)
      } else {
        grammarNames.push(name)
      }
    }
  }

  var system = '你是一位才华横溢的英语作家，擅长为读者写出有深度、有结构、让人沉浸的微型短文。你的作品要让读者感受到故事张力、人物真实情绪和主题的回响。你的输出必须是严格的 JSON，不要任何 Markdown 包裹。'

  var userLines = [
    '请用以下单词为读者创作一篇英文短文（读者只读不写，所以你的文字本身要承担全部表达力）。',
    '',
    '【硬性要求】',
    '1. 单词融入规则（★ 故事优先，单词次之）：',
    '   - 从以下候选单词中，自主挑选【最多 20 个】最能自然融入故事的单词使用：',
    '     ' + wordList,
    '   - 不要试图用尽所有单词！如果某个词塞进去会破坏故事或让句子别扭，宁可不用',
    '   - ★ 铁律：故事完整性和文笔优美 > 单词覆盖率。为了塞词而破坏剧情是绝对禁止的',
    '   - 实际使用的单词数量不是越多越好，8-15 个自然融入就是理想状态',
    '   - 未使用的单词全部诚实列入 unusedWords，说明原因（如：无法自然融入情节）',
    '   - 绝对不允许为了塞单词而写出僵硬、出戏或破坏情节逻辑的句子',
    '',
    '2. 词汇控制：',
    '   - 非目标单词优先使用英语最常用 2000 词',
    '   - 若必须使用稍难的非目标单词，在第一次出现时用括号标注中文释义，格式如：dragonfruit (火龙果)',
    '   - 目标单词绝对不标注释义',
    '',
    '3. 文章质量（★ 最重要，全面提升深度与结构）：',
    '   - 【人物深度】主角要有真实的内心活动、矛盾和成长。不能只是行动的符号',
    '   - 【情节结构】完整的三幕弧线：建立（场景与人物）→ 冲突（张力升级）→ 解决（转折与回响）',
    '   - 【动笔顺序】先想清楚这个故事的三幕和转折点在哪，再动笔写。禁止平铺直叙的流水账',
    '   - 【象征元素】至少埋一个反复出现的物或意象（如一封信、一束光、一声回响），深化主题',
    '   - 【主题层次】表层是好故事，深层要有一点思考空间（不是道德训诫，而是留白让读者回味）',
    '   - 【细节质感】用具象的感官细节（颜色、声音、气味、触感）替代抽象描述',
    '   - 【情绪曲线】情绪不能是平的。要有起落、转折、对比',
    '   - 【节奏控制】句子长短交错：短句（6-10词）制造张力和转折，长句（20-28词）展开描写和内心活动。禁止超过 30 词的句子',
    '   - 【对话质感】对话要像真人会说的话，有停顿、有潜台词，不机械',
    '   - 【结尾留白】结尾要有记忆点和回响感，不要把话说尽，给读者留下回味',
    '',
    '4. 风格控制：',
    '   - 用户选择风格：' + genreText,
    '   - 风格写作指导：' + genreGuide,
    '   - 若为"随机"，从以下列表随机选一个：科幻设定、悬疑推理、旅行见闻、生活喜剧、校园故事、职场故事、历史奇遇、童话新编、友情故事、家庭温情、学术议论、抒情散文、商业报道',
    '   - 默认随机不含浪漫言情',
    '',
    '5. 逐句翻译（★ 翻译质量至关重要）：',
    '   - 将文章按句号、问号、感叹号为分隔符拆分到 sentences 数组',
    '   - 每项包含 en（英文原句，纯文本无释义）和 zh（流畅的中文翻译）',
    '   - zh 必须用流畅的中文重述句意，而非逐字转换',
    '   - 翻译要符合中文表达习惯，自然准确',
    '   - sentences 数组必须返回，不能省略',
    '   - sentences 中的 en 必须与文章中的句子完全一致（用于后续语法高亮匹配）',
    '',
    '6. content 字段为纯文本（不需要 HTML 标记），含括号释义（非目标难词后标注）',
    ''
  ]

  // ★ 重试时加入上次的审核反馈
  if (retryFeedback) {
    userLines.push('6. 上次生成的问题反馈：' + retryFeedback)
    userLines.push('   请在本次创作中特别注意改进上述问题。')
    userLines.push('')
  }

  userLines.push('7. goldenLine 是文中一句最值得回味的话（英文），goldenLineZh 是它的中文翻译。')

  // ★ 语法句型指令 — AI 直接在 content 中用 HTML 标签标记
  if (grammarNames.length > 0 || tenseNames.length > 0) {
    userLines.push('')
    userLines.push('8. 语法句型要求：')
    if (grammarNames.length > 0) {
      userLines.push('   - 请尝试在文章中自然地融入以下语法结构：' + grammarNames.join('、'))
      userLines.push('   - 只需要 1-2 个句子使用这些语法即可，不必每句都使用')
    }
    if (tenseNames.length > 0) {
      userLines.push('   - 文章的主要时态请使用：' + tenseNames.join('、'))
      userLines.push('   - 不需要每句话都严格使用，但整体以此时态为主')
    }
    userLines.push('   - 流畅度始终是最高优先级，不要为了使用语法而写出不自然的句子')
    userLines.push('')
    userLines.push('   ★★★ 语法/时态标注要求（非常重要）：')
    userLines.push('   - 在 grammarHighlights 数组中标注使用了指定语法句型的句子和名称')
    userLines.push('   - grammarHighlights 格式：[{"sentence":"完整的英文句子（纯文本）","grammar":"语法名称"}]')
    userLines.push('   - 在 tenseHighlights 数组中标注使用了指定时态的句子和名称')
    userLines.push('   - tenseHighlights 格式：[{"sentence":"完整的英文句子（纯文本）","tense":"时态名称"}]')
    userLines.push('   - 如果某个句子同时使用了语法和时态，在两个数组中都标注')
    userLines.push('   - 未使用的语法/时态不需要列出')
  }

  userLines.push('')
  userLines.push('【输出格式】严格 JSON：')
  var outputFormat = '{"title":"文章标题","content":"文章正文纯文本（含括号释义）","sentences":[{"en":"英文句子（纯文本）","zh":"流畅的中文翻译"}],"usedWords":["实际使用的目标单词"],"unusedWords":[{"word":"未使用词","reason":"原因"}],"goldenLine":"英文金句","goldenLineZh":"金句的中文翻译","style":"实际使用的风格","wordCount":100,"grammarHighlights":[{"sentence":"英文句子","grammar":"语法名称"}],"tenseHighlights":[{"sentence":"英文句子","tense":"时态名称"}]}'
  userLines.push(outputFormat)

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userLines.join('\n') }
    ]
  }
}

// ====== 内部审核 Prompt（★ 纯 pass/fail，不返回分数）======
function buildReviewPrompt(article) {
  var system = '你是一位资深英语文学编辑。请审核以下英语短文是否达到发布标准。你的输出必须是严格的 JSON。'

  var contentText = typeof article.content === 'string'
    ? article.content
    : (Array.isArray(article.content) ? article.content.join(' ') : '')

  var user = [
    '【审核标准】',
    '1. 故事是否自然流畅',
    '2. 情节是否合理',
    '3. 单词融入是否生硬',
    '4. 语言是否地道',
    '',
    '如果以上4点都基本达标，passed = true。',
    '如果有明显问题，passed = false，并在 feedback 中用一句话说明具体问题。',
    '',
    '【待审核文章】',
    '标题：' + (article.title || ''),
    '正文：' + contentText,
    '',
    '【输出格式】严格 JSON：',
    '{"passed":true,"feedback":"一句话评价"}'
  ].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  }
}

// ====== JSON 修复 ======
function repairTruncatedJSON(str) {
  var repaired = str.replace(/,\s*$/, '')
  var openBraces = 0, openBrackets = 0, inString = false, escape = false
  for (var i = 0; i < repaired.length; i++) {
    var ch = repaired[i]
    if (escape) { escape = false; continue }
    if (ch === '\\') { escape = true; continue }
    if (ch === '"') { inString = !inString; continue }
    if (inString) continue
    if (ch === '{') openBraces++
    else if (ch === '}') openBraces--
    else if (ch === '[') openBrackets++
    else if (ch === ']') openBrackets--
  }
  if (inString) repaired += '"'
  for (var b = 0; b < openBrackets; b++) repaired += ']'
  for (var c = 0; c < openBraces; c++) repaired += '}'
  return JSON.parse(repaired)
}

function parseJSON(rawText) {
  var text = (rawText || '').trim()
  text = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '')
  try { return JSON.parse(text) } catch (e) {
    var m = text.match(/\{[\s\S]*\}/)
    if (m) {
      try { return JSON.parse(m[0]) } catch (e2) {
        try { return repairTruncatedJSON(m[0]) } catch (e3) {
          throw new Error('JSON 解析失败（长度:' + text.length + '）')
        }
      }
    }
    throw new Error('JSON 解析失败（未找到 JSON 块）')
  }
}

function parseArticle(rawText) {
  var obj = parseJSON(rawText)
  var article = {
    title: obj.title || 'AI 专属短文',
    content: Array.isArray(obj.content)
      ? obj.content.filter(function (p) { return p && String(p).trim() })
      : (typeof obj.content === 'string' ? [obj.content] : []),
    sentences: Array.isArray(obj.sentences)
      ? obj.sentences.filter(function (s) { return s && s.en && s.zh })
      : [],
    usedWords: Array.isArray(obj.usedWords) ? obj.usedWords : (Array.isArray(obj.targetWordsUsed) ? obj.targetWordsUsed : []),
    unusedWords: Array.isArray(obj.unusedWords) ? obj.unusedWords : [],
    goldenLine: obj.goldenLine || '',
    goldenLineZh: obj.goldenLineZh || '',
    style: obj.style || ''
  }
  if (article.content.length === 0) throw new Error('AI 文章内容为空')
  return article
}

// ★ 审核解析：纯 pass/fail，审核失败时默认通过（不阻塞）
function parseReview(rawText) {
  try {
    var obj = parseJSON(rawText)
    return {
      passed: !!obj.passed,
      feedback: obj.feedback || ''
    }
  } catch (e) {
    // 审核解析失败 → 默认通过（不因审核错误阻塞文章）
    console.warn('[aiGenerateArticle] 审核解析失败，默认通过:', e.message)
    return { passed: true, feedback: '' }
  }
}

// ====== 主函数 ======
exports.main = async function (event, context) {
  var T0 = Date.now()
  console.log('[aiGenerateArticle] ===== 开始 =====')

  var taskId = event.taskId || ('ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8))
  var words = event.words
  var genreKey = event.genreKey
  var count = event.count || 30
  var grammar = event.grammar || []
  var useGateway = !!event.useGateway  // ★ 用户确认后走资源点

  if (useGateway) {
    require('./aiProvider').enableGateway()
  }

  if (!words || !Array.isArray(words) || words.length === 0) {
    return { ok: false, error: '缺少单词列表' }
  }
  if (words.length < 3) {
    return { ok: false, error: '至少需要 3 个单词' }
  }

  var openid = cloud.getWXContext().OPENID
  console.log('[aiGenerateArticle] taskId:', taskId, '| words:', words.length, '| genre:', genreKey, '| count:', count)

  // ====== 创建 DB 任务 ======
  var dbAvailable = true
  try {
    await tasks.add({
      data: { _id: taskId, _openid: openid, status: 'generating', createdAt: Date.now(), words: words, genreKey: genreKey, count: count }
    })
  } catch (e) {
    console.warn('[aiGenerateArticle] DB不可用:', e.message)
    dbAvailable = false
  }

  // ====== 生成 + 内部审核 + 重试 ======
  try {
    var trimmed = trimWordList(words, count)
    var genre
    if (genreKey) {
      for (var i = 0; i < GENRES.length; i++) {
        if (GENRES[i].key === genreKey) { genre = GENRES[i]; break }
      }
    }
    if (!genre) genre = GENRES[Math.floor(Math.random() * GENRES.length)]

    var maxAttempts = 2  // 最多 2 次尝试（1 次重试）
    var article = null
    var passed = false
    var retryFeedback = ''

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      var T1 = Date.now()
      console.log('[aiGenerateArticle] 第' + (attempt + 1) + '次生成 →')

      // ★ 生成（重试时带入反馈）
      // ★ max_tokens 保持默认 4000（文章需要长输出，不传即用默认值）
      var promptData = buildPrompt(trimmed, genre, count, retryFeedback || undefined, grammar)
      var rawText = await callAI({
        provider: 'hunyuan',
        messages: promptData.messages,
        timeout: 30000,
        maxRetries: 1
      })
      article = parseArticle(rawText)
      console.log('[aiGenerateArticle] ← 生成完成 | 耗时:', Date.now() - T1, 'ms | 标题:', article.title)

      // ★ 内部审核（纯 pass/fail，无分数）
      var T2 = Date.now()
      var reviewPrompt = buildReviewPrompt(article)
      var reviewRaw = await callAI({
        provider: 'hunyuan',
        messages: reviewPrompt.messages,
        timeout: 20000,
        maxRetries: 1,
        temperature: 0.3,
        max_tokens: 300  // ★ 审核只需一句话 JSON，限制输出上限提速
      })
      var review = parseReview(reviewRaw)
      console.log('[aiGenerateArticle] ← 审核完成 | 耗时:', Date.now() - T2, 'ms | 通过:', review.passed)

      if (review.passed) {
        passed = true
        console.log('[aiGenerateArticle] ✅ 审核通过')
        break
      }

      // 未通过 → 设置反馈用于下次重试
      retryFeedback = review.feedback || '质量未达标'
      console.warn('[aiGenerateArticle] ⚠️ 审核未通过，反馈:', retryFeedback)
    }

    // ★ 重试耗尽仍未通过 → 返回错误
    if (!passed) {
      console.warn('[aiGenerateArticle] ❌ 重试耗尽，未通过审核')
      if (dbAvailable) {
        try { await tasks.doc(taskId).update({ data: { status: 'failed', error: '生成遇到瓶颈，请尝试更换单词或风格' } }) } catch (e) {}
      }
      return { ok: false, error: '生成遇到瓶颈，请尝试更换单词或风格', taskId: taskId }
    }

    var result = {
      article: article,
      genre: { key: genre.key, label: genre.label },
      generatedAt: Date.now()
    }

    // 写入 DB
    if (dbAvailable) {
      try {
        await tasks.doc(taskId).update({
          data: {
            status: 'done',
            article: result.article,
            genre: result.genre,
            generatedAt: result.generatedAt
          }
        })
      } catch (e) { console.warn('[aiGenerateArticle] DB写入失败:', e.message) }
    }

    console.log('[aiGenerateArticle] ✅ 全部完成 | 总耗时:', Date.now() - T0, 'ms')
    return {
      ok: true, status: 'done', taskId: taskId,
      article: result.article, genre: result.genre,
      generatedAt: result.generatedAt
    }
  } catch (e) {
    console.error('[aiGenerateArticle] ❌ 失败 | 耗时:', Date.now() - T0, 'ms | 错误:', e.message, '| 堆栈:', e.stack)
    var errMsg = e.message || '生成失败'
    // 友好化常见错误
    if (errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('TimeoutError') >= 0) {
      errMsg = 'AI 响应超时，请稍后重试'
    } else if (errMsg.indexOf('connect') >= 0 || errMsg.indexOf('ETIMEDOUT') >= 0 || errMsg.indexOf('ECONNRESET') >= 0) {
      errMsg = '网络连接失败，请稍后重试'
    } else if (errMsg.indexOf('401') >= 0 || errMsg.indexOf('Unauthorized') >= 0) {
      errMsg = 'API Key 无效，请联系管理员'
    } else if (errMsg.indexOf('429') >= 0) {
      errMsg = 'AI 服务繁忙或额度不足，请稍后重试'
    } else if (errMsg.indexOf('JSON') >= 0 || errMsg.indexOf('parse') >= 0) {
      errMsg = 'AI 返回格式异常，请重试'
    }
    if (dbAvailable) {
      try { await tasks.doc(taskId).update({ data: { status: 'failed', error: errMsg } }) } catch (e2) {}
    }
    return { ok: false, error: errMsg, taskId: taskId }
  }
}
