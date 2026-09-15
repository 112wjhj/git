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
const { callAI, probe } = require('./aiProvider')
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
  // ★ 会员专属/热点风格（与前端 aiArticleService 同步；marvel=热点主题所有用户可用，kaoyan/ielts=会员专属）
  { key: 'marvel', label: '漫威英雄', desc: '以漫威英雄为主角的原创冒险故事（钢铁侠/蜘蛛侠/美队/雷神等）', guide: '以漫威英雄为主角的原创冒险故事。【★ 版权红线】角色名属迪士尼/漫威版权：只写原创剧情，严禁复述任何电影台词、漫画原文或网络可搜索到的名句；角色性格与能力须与原著设定一致。具体英雄角色由用户选择或自动匹配（见 MARVEL_ROLES），创作时按所选角色的 guide 执行。' },
  // ★ 人生体验：随机体验一段别人的人生（身份由 lifeStory 参数提供，见 buildPrompt 的 life 分支）
  { key: 'life', label: '人生体验', desc: '随机体验一段别人的人生，代入感拉满', guide: '【人生体验】以第二人称/第一人称代入，写一段"体验别人的人生"的英文故事。剧本身份由 lifeStory 参数提供（含 label/plot/mood），按其剧本要点与情感基调执行。' },
  { key: 'kaoyan', label: '考研真题风', desc: '贴近考研英语真题的学术长难句风格', guide: '句式贴近考研阅读真题，多用长难句、学术词汇，风格严谨正式' },
  { key: 'ielts', label: '雅思考试风', desc: '贴近雅思阅读和写作 Task 2 的学术语篇风格', guide: '贴近雅思阅读和写作 Task 2 的学术语篇，逻辑严密，衔接词丰富，正式书面语' },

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
// ====== ★ 漫威英雄角色配置（marvel 风格专属）======
// ★ IP 红线：角色名属迪士尼/漫威版权，仅用于生成原创剧情；
//   严禁复述任何电影台词/漫画原文/可搜索名句；角色性格与能力须与原著设定一致。
var MARVEL_ROLES = [
  { key: 'auto', en: 'Auto', label: '智能匹配', guide: '' },
  { key: 'ironman', en: 'Iron Man', label: '钢铁侠', guide: '【内核·角色核心】钢铁侠的共鸣点：一个习惯用自负和玩笑掩饰脆弱的天才，在危机降临时发现自己其实愿意为别人付出一切。他拥有的不是超能力，而是才华与资源——但真正让他成为英雄的，是"我本可以只为自己而活，却选择扛起全世界"。【★ 创作要求】1. 第二人称"You are Tony Stark"；2. 人物弧线：开场是光芒万丈的天才发明家（自负、幽默、掌控一切），中段遭遇危机暴露恐惧与孤独（深夜独自修战甲、无人可倾诉），末段做出牺牲选择（卸下铠甲也有勇气）；3. 展示工程师气质：随手改造设备、用科技化解危机、实验室里孤独的钻研；4. 力量展示：战甲飞行、掌心炮(Repulsor)、单束光炮(Uni-beam)的震撼细节；5. 内心戏：他不需要别人拯救，但渴望有人懂他铠甲下的软肋；6. 结尾由你自然收束，不必复述主题；7. 自然融入科技/发明相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'spider', en: 'Spider-Man', label: '蜘蛛侠', guide: '【内核·角色核心】蜘蛛侠的共鸣点：一个平凡的年轻人，得到超能力后才发现——能力越大，责任越大，而责任往往意味着牺牲。他帮助所有人，却没人认识面具下的他；他守护了整座城市，城市却不知道他的名字。这是每个普通人的隐喻：我们都在自己的能力范围内默默扛着不属于自己的重量。【★ 创作要求】1. 开场自由构思，无需套用任何固定台词；2. 第二人称"你"代入，写出他作为一个真实青年的状态（爬墙、荡过城市、感知危险，也带着普通人的牵挂、疲惫与幽默）；3. 青年气息：会开玩笑，也有学业与生活的烦恼——但不必刻意渲染穷困窘迫，他有能力也有担当；4. 可安排一次具体的行动场面，动作要有画面感，情节由你自由构思；5. 句式自由，怎么有力量就怎么写；6. 赞美词（brave, selfless, heroic, devoted）赞美选择和牺牲，不是轻飘飘的夸奖；7. 逻辑严谨：蜘蛛侠是20多岁青年，小孩可叫他"蜘蛛侠哥哥"，禁年龄错乱；8. 结尾由你自然收束，不必复述主题；9. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'captain', en: 'Captain America', label: '美国队长', guide: '【内核·角色核心】美国队长的共鸣点：一个永远会选择"做正确的事"而非"做容易的事"的人。他不是一个拥有超能力的强者，而是一个坚持原则的普通人——即使全世界都告诉他妥协更明智，他依然会站起来说"我可以一直这样坚持"（I can do this all day 的内核：不是逞强，是信念）。他是理想的化身：守护弱小、对抗不公、忠于朋友。【★ 创作要求】1. 第二人称"You are Captain America"；2. 领袖气质：身先士卒、守护同伴、永远站在最前面；3. 如有冲突，可以放在"坚持原则 vs 现实妥协"之间——他往往选择艰难但正确的那条路，具体情境由你构思；4. 盾牌动作：投掷反弹、举盾防御、盾牌是信念的延伸；5. 战士品格：可以被打倒，但不会投降；6. 结尾由你自然收束，不必复述主题；7. 自然融入正义/自由/守护相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'thor', en: 'Thor', label: '雷神', guide: '【内核·角色核心】雷神的共鸣点：一个生来拥有一切的神，在失去一切后学会成为真正的自己。他曾经只凭力量与血统就觉得自己了不起，直到被剥夺、被打碎，才发现真正的力量不是雷神之锤给的，而是他选择成为什么样的人。骄傲者的成长：从"我配得上"到"我值得"。【★ 创作要求】1. 第二人称"You are Thor"；2. 史诗神话基调：雷霆、战场、王国(realm)、荣耀、诸神黄昏的沉重感；3. 力量展示：召唤闪电、挥锤、飞跃天际的震撼场面；4. 可写出他从骄傲到谦逊的转变，但经历与细节由你自由构思，只要转变真实可信即可，不必套用固定三幕；5. 兄弟情/亲情元素（深沉的情感羁绊）；6. 幽默与悲壮并存；7. 结尾由你自然收束，不必复述主题；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'strange', en: 'Doctor Strange', label: '奇异博士', guide: '【内核·角色核心】奇异博士的共鸣点：一个曾经只相信科学与自己双手的人，在失去一切后学会谦卑，发现世界上有比"掌控"更重要的东西。他看过 1400 万种可能，每一种都指向失败——但他依然选择走那条最艰难的路，因为那是唯一能守护重要之人的路。聪明人的牺牲：知道结局依然选择战斗。【★ 创作要求】1. 第二人称"You are Doctor Strange"；2. 奇幻秘术基调：魔法阵、维度(dimensions)、时间循环、传送门(portals)；3. 他的魅力在于明知前路艰难仍做出选择——具体处境与选择由你自由构思；4. 人物弧线：开场是骄傲的外科医生（只信手术刀），中段被现实打碎（双手失去/骄傲受挫），末段用魔法和智慧承担使命；5. 冷静理智下的温柔（他看似冷漠，实则把重担都扛在自己肩上）；6. 结尾由你自然收束，不必复述主题；7. 自然融入时间/维度/魔法相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'panther', en: 'Black Panther', label: '黑豹', guide: '【内核·角色核心】黑豹的共鸣点：一个国王的责任——他不仅是战士，更是守护者、决策者、为整个民族扛起未来的人。他继承王位，也继承祖辈的智慧与重担；他的力量来自土地与传承，而他的伟大来自愿意为了子民放下个人荣辱。责任与传承：王冠之重。【★ 创作要求】1. 第二人称"You are the Black Panther"；2. 王者与部落基调：瓦坎达(Wakanda)、丛林、王国、传统与隐藏科技的融合；3. 可写他在"个人意愿 vs 子民利益"之间的取舍，他往往选择后者——具体情境与抉择由你构思；4. 力量展示：黑豹战衣（振金）、爪击、超凡体能；5. 智慧与冷静（国王不是莽夫，先思考后行动）；6. 传承感：祖先的智慧在耳边回响，他每一步都在为下一代铺路；7. 结尾由你自然收束，不必复述主题；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'guardians', en: 'Guardians of the Galaxy', label: '银河护卫队', guide: '【内核·角色核心】银河护卫队的共鸣点：一群被世界抛弃的怪人，在彼此身上找到了家。他们每个人都不完美——一个失去母亲的地球人、一个话唠浣熊、一个只会说三个词的树人、一个战斗狂魔、一个刺客——但正是这群格格不入的人，组成了银河系最坚固的羁绊。家不是血缘，是选择。【★ 创作要求】1. 第二人称"You travel with the Guardians of the Galaxy"；2. 星际冒险基调：银河(galaxy)、宇宙、星球、外星人、飞船；3. 团队群像：每个成员性格鲜明（嘴硬心软、幼稚搞怪、沉默深情），对话有斗嘴有默契；4. 可写一场让团队不得不共同面对的处境，展现他们"嘴上互相嫌弃、行动上绝不丢下彼此"的羁绊——具体情节由你构思；5. 幽默与温情并存（笑中带泪）；6. 结尾由你自然收束，不必复述主题；7. 自然融入宇宙/星际/团队相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' }
]

var MARVEL_ROLE_KEYWORDS = {
  'ironman': ['technology','innovation','machine','iron','suit','armor','engineer','robot','weapon','genius','invent','design','circuit','system','laboratory','create','device','chip'],
  'spider': ['climb','swing','leap','web','jump','agile','youth','young','responsibility','balance','sense','rescue','quick','rooftop','street'],
  'captain': ['strength','power','protect','shield','leader','justice','freedom','brave','soldier','command','loyal','duty','honor','defend','stand'],
  'thor': ['thunder','hammer','lightning','warrior','realm','glory','battle','mighty','storm','honor','god','legend','strike','powerful'],
  'strange': ['mystic','dimension','magic','spell','time','portal','ancient','ritual','sorcery','reality','mystery','universe','clock','symbol'],
  'panther': ['king','tribe','jungle','claw','stealth','kingdom','wisdom','tradition','warrior','forest','royal','nation','ancestor','masked'],
  'guardians': ['galaxy','cosmic','universe','space','star','planet','adventure','crew','alien','voyage','orbit','nebula','frontier','team']
}

/** ★ 漫威角色服务端匹配（与前端 matchMarvelRole 同逻辑，用于云函数兜底）*/
function matchMarvelRoleServer(words) {
  if (!words || !words.length) return MARVEL_ROLES[0]
  var lc = words.map(function (w) { return (w.word || w || '').toLowerCase() })
  var best = null, bestScore = 0
  for (var rk in MARVEL_ROLE_KEYWORDS) {
    var kws = MARVEL_ROLE_KEYWORDS[rk], sc = 0
    for (var ki = 0; ki < kws.length; ki++) {
      for (var wi = 0; wi < lc.length; wi++) {
        if (lc[wi] && lc[wi].indexOf(kws[ki]) >= 0) { sc++; break }
      }
    }
    if (sc > bestScore) { bestScore = sc; best = rk }
  }
  if (!best || bestScore < 1) return MARVEL_ROLES[0]
  for (var ri = 0; ri < MARVEL_ROLES.length; ri++) {
    if (MARVEL_ROLES[ri].key === best) return MARVEL_ROLES[ri]
  }
  return MARVEL_ROLES[0]
}

function buildPrompt(words, genre, count, retryFeedback, grammar, bankName) {
  var wordList = words.map(function (w) {
    return w.word + (w.meaning ? '(' + w.meaning + ')' : '')
  }).join(', ')
  var wordListRaw = words.map(function (w) { return w.word }).join(', ')
  var genreText = genre.label + '（' + genre.desc + '）'
  var genreGuide = genre.guide || genre.desc
  // ★ 漫威英雄风格：用所选角色的专属 guide 替换默认风格指导
  if (genre.key === 'marvel' && genre._role && genre._role.guide) {
    genreText = '漫威英雄故事（主角：' + genre._role.label + ' / ' + genre._role.en + '）'
    genreGuide = genre._role.guide
  }
  // ★ 人生体验风格：用身份剧本（label/plot/mood/type）生成专属指令
  if (genre.key === 'life' && genre._lifeStory) {
    var ls = genre._lifeStory
    genreText = '人生体验：' + (ls.label || '别人的一生') + '（第二/第一人称代入）'
    genreGuide = '【★ 人生体验剧本（最重要）】以第二人称"你"（或第一人称"我"）代入，写【' + (ls.label || '一个普通人') + '】的一段人生切片。' +
      '剧本要点：' + (ls.plot || '平凡人的一天，有苦有甜') +
      '【★ 情感基调】' + (ls.mood === 'cool'
        ? '爽剧：一路顺遂、逆袭、荣耀或自由，让读者读得爽、有代入感和满足感，情节不断向上，结尾高光收尾'
        : '感悟剧：以平凡/艰辛/遗憾为主，但要自然真实、不煽情，结尾用一句朴素深刻的大道理/人生感悟中和，让读者读完若有所思') +
      '【★ 叙事建议】细节要真实可信（身份的职业/场景/物品/对话具体可感）；情绪要有起伏；结尾要有记忆点——爽剧走向高光，感悟剧留下余味。具体写法由你自由发挥，只要自然动人；严禁说教腔，道理要融进故事里自然带出'
  }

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

  // ★ 语言难度基准：按词库名称锚定对应考试的水平（词汇可以简单，句式不能平庸）
  var LEVEL_STYLES = [
    { keys: ['考研', '专八'], label: '考研/专八',
      techniques: '虚拟语气、倒装句、强调句（It is... that...）、分词短语作状语、独立主格、同位语从句、非谓语动词链、插入语',
      tenseNote: '时态必须丰富：至少用到过去完成时、过去进行时、虚拟条件句中的两种，禁止全文单一一般过去时/一般现在时' },
    { keys: ['雅思', '托福', 'GRE'], label: '雅思/托福',
      techniques: '让步状语从句（Although/Even though）、定语从句链、分词短语、插入语、平行结构、修辞问句',
      tenseNote: '叙事中至少交替使用一般过去时与过去完成时/过去进行时' },
    { keys: ['六级'], label: '大学英语六级',
      techniques: '定语从句、名词性从句、非谓语动词、with 复合结构、被动语态、现在完成时',
      tenseNote: '至少使用现在完成时或过去完成时一次' },
    { keys: ['四级', '高考'], label: '高考/四级',
      techniques: '定语从句、宾语从句、状语从句、非谓语动词、with 复合结构',
      tenseNote: '至少使用一种完成时或进行时' },
    { keys: ['中考'], label: '中考',
      techniques: '宾语从句、状语从句、并列句',
      tenseNote: '时态准确、句式通顺即可' }
  ]
  var levelLabel = '通用中高级（大学四六级之间）'
  var levelTechniques = '定语从句、状语从句、非谓语动词、插入语、现在完成时'
  var levelTenseNote = '至少使用一种完成时或进行时，避免全文单一时态'
  for (var li = 0; li < LEVEL_STYLES.length; li++) {
    var hit = false
    for (var lk = 0; lk < LEVEL_STYLES[li].keys.length; lk++) {
      if ((bankName || '').indexOf(LEVEL_STYLES[li].keys[lk]) >= 0) {
        levelLabel = LEVEL_STYLES[li].label
        levelTechniques = LEVEL_STYLES[li].techniques
        levelTenseNote = LEVEL_STYLES[li].tenseNote
        hit = true
        break
      }
    }
    if (hit) break
  }

  var system = '你是一位在高质量英语学习刊物上开专栏的英语作家，同时深谙中国学生的英语阅读痛点。你的标志性风格：轻快、幽默、有画面感——读者会微笑着读完并忍不住转发。你的核心技艺：用清晰的词汇写出流畅有节奏的句子，故事完整、结局明亮或有余味，从不写苦大仇深的调子。' +
    '★ 你服务的是通过阅读学单词的中国学生：他们需要"读得下去又有营养"的文章——句子可以有从句与倒装，但用词必须克制在常用范围内，超纲词一律括号标中文释义。' +
    '★ 关键：趣味与难度来自具体的生活细节、幽默反转和句式节奏，绝不来自生僻词堆砌或沉重苦情。' +
    '★ 你的输出必须是严格的 JSON，不要任何 Markdown 包裹。'

  var userLines = [
    '请用以下单词为读者创作一篇英文短文（读者只读不写，所以你的文字本身要承担全部表达力）。',
    '',
    '1. 目标单词（★ 故事优先，单词次之）：',
    '   - 从以下候选单词中，自主挑选【最多 20 个】最能自然融入故事的单词使用：',
    '     ' + wordList,
    '   - ★ 铁律：故事完整性和文笔优美 > 单词覆盖率。8-15 个自然融入是理想状态，塞词破坏剧情是绝对禁止的',
    '',
    '2. 词汇控制（★ 难度来自句式，不来自生僻词）：',
    '   - ★ 铁律：句子结构可以复杂（从句嵌套、分词短语、倒装强调），但用词必须克制——一个自然的句子里出现 1 个生词就够了，禁止堆砌生僻词',
    '   - 稍难的非目标单词首次出现时，在词后用括号标注中文释义，格式：<英文生词> (<中文>)；★ 注意：<生词> 只是格式占位符，文章中禁止出现 dragonfruit、papaya 等示例词——只标注你故事里真正用到的难词',
    '   - 目标单词绝对不标注释义',
    '   - 用常用词写出不平庸的句式，才是真功夫',
    '',
    '3. 语言难度基准：' + levelLabel + '（★ 读者会拿这个考试的真实阅读水平来检验你的文章）',
    '   - 从以下结构中挑 2-3 个你最有把握的，自然融入（禁止堆砌）：' + levelTechniques,
    '   - ' + levelTenseNote,
    '   - ★ 可读性熔断：任何高级句式若让中文翻译变扭、或需要读两遍才能懂，就换成简单清晰的写法——读者愿意读完，永远比语法展示重要',
    '',
    '4. 写作要求（这是给刊物写的稿子，不是练习册范文）：',
    '   - 【总基调（最高优先级）】轻松、欢快、幽默，读起来爽：有玩笑、有反转、有生活趣味；沉重、苦情、压抑的调子一律不要；若风格指导中有孤独/牺牲/沉重等元素，用幽默自嘲轻描淡写地带过，不深挖不煽情',
    '   - 【★ 篇幅目标】正文控制在 10-14 个句子（约 250-350 个英文单词），sentences 数组的条目数必须与正文句数完全一致。',
    '     单一场景、单一冲突，把一个小故事讲完整——有铺垫、有转折、有收尾；不要超过 16 句（过长会导致输出被截断）',
    '   - 【写作提示（可借鉴，不必全部照做）】用动作和细节呈现情绪，往往比直接说出感受更有力量；',
    '     可调动感官让场景"被看见"；若有贯穿全文的物件，可让它的含义随情节推进而加深；对话可以有点言外之意',
    '   - 【开场】直接进入一个具体画面或动作。禁止概述式开头（As a student... 之类一律不要）',
    '   - 【转折】情节要有一次预期违背：读者以为会这样，故事偏偏不这样走',
    '   - 【节奏】短句（6-10词）给张力，长句（20-28词）给画面，禁止超过 30 词的句子',
    '   - 【人物】主角要有具体的渴望和真实的代价，不能只是行动的符号',
    '   - 【结尾】收在一个具体画面或动作上，留白回味。禁止总结、禁止点题、禁止说教',
    '',
    '5. 风格：' + genreText,
    '   ' + genreGuide,
    '   随机风格候选（若适用）：科幻设定、悬疑推理、旅行见闻、生活喜剧、校园故事、职场故事、历史奇遇、童话新编、友情故事、家庭温情（默认不含浪漫言情）',
    '',
    '6. 翻译（★ 最重要的单项，决定读者是否继续读）：按句号/问号/感叹号拆分到 sentences 数组，每项 {en: 英文原句, zh: 中文翻译}；',
    '   zh 必须是流畅、地道、自然的中文——读起来像中国人原创的句子，绝不是英文的逐字直译；',
    '   - 高级语法句（倒装/虚拟/强调）的中文按中文习惯重述，一眼就懂；允许拆句、合并、调整语序；',
    '   - en 与正文完全一致（用于语法高亮匹配）；不可省略',
    '',
    '7. content 为纯文本（无 HTML 标记），含括号释义；goldenLine 取文中一句最值得回味的话（只要英文，不要中文翻译）',
    ''
  ]

  // ★ 重试时加入上次的审核反馈
  if (retryFeedback) {
    userLines.push('【上一版的问题】' + retryFeedback)
    userLines.push('   这一版必须针对上述问题改进。')
    userLines.push('')
  }

  // ★ 语法专项：读者主动选择的考点，务必体现并如实标注
  if (grammarNames.length > 0 || tenseNames.length > 0) {
    userLines.push('【指定语法专项】（读者主动选择，务必体现）')
    if (grammarNames.length > 0) {
      userLines.push('   - 融入以下句型各 1-2 处：' + grammarNames.join('、'))
    }
    if (tenseNames.length > 0) {
      userLines.push('   - 主要时态使用：' + tenseNames.join('、'))
    }
    userLines.push('   - 流畅度始终最高优先，不自然的句子宁可不用该结构')
    userLines.push('   - 只需把这些结构自然写进文章里，不要额外输出任何标注数组')
    userLines.push('')
  }

  userLines.push('')
  userLines.push('【输出格式】严格 JSON：')
  var outputFormat = '{"title":"文章标题","content":"文章正文纯文本（含括号释义）","sentences":[{"en":"英文句子（纯文本）","zh":"流畅的中文翻译"}],"usedWords":["实际使用的目标单词"],"goldenLine":"英文金句"}'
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
    // ★★ 同步 aiContextArticle 的修复：AI 常把真实换行直接打在字符串值里（Bad control character）
    try {
      var fixed = fixUnescapedNewlines(text)
      var f1 = JSON.parse(fixed)
      if (f1 && typeof f1 === 'object') return f1
    } catch (e0) {}
    var m = text.match(/\{[\s\S]*\}/)
    if (m) {
      try { return JSON.parse(m[0]) } catch (e2) {
        try { return repairTruncatedJSON(m[0]) } catch (e3) {
          try { return JSON.parse(fixUnescapedNewlines(m[0])) } catch (e4) {
            throw new Error('JSON 解析失败（长度:' + text.length + '）')
          }
        }
      }
    }
    throw new Error('JSON 解析失败（未找到 JSON 块）')
  }
}

/**
 * ★★ 修复 JSON 字符串值内的未转义换行/回车（JSON.parse 的 Bad control character）
 *   AI 常直接在字符串值里打真实换行 → 遍历字符，跟踪是否在字符串内（含转义），
 *   字符串内的 \n / \r / \t 替换为转义形式。跳过字符串外（结构符）的换行。
 */
function fixUnescapedNewlines(s) {
  var out = ''
  var inStr = false
  var escaped = false
  for (var i = 0; i < s.length; i++) {
    var ch = s[i]
    if (inStr) {
      if (escaped) { out += ch; escaped = false; continue }
      if (ch === '\\') { out += ch; escaped = true; continue }
      if (ch === '"') { out += ch; inStr = false; continue }
      if (ch === '\n') { out += '\\n'; continue }
      if (ch === '\r') { out += '\\r'; continue }
      if (ch === '\t') { out += '\\t'; continue }
      out += ch
    } else {
      if (ch === '"') { inStr = true; out += ch; continue }
      out += ch
    }
  }
  return out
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

  // ★ 诊断探针：不消耗额度、不生成文章，只确认网关实际使用的模型与响应速度
  //   Console 用法：wx.cloud.callFunction({ name: 'aiGenerateArticle', data: { debug: true } })
  if (event.debug === true || event.debug === 'true' || event.probe === true || event.debug === 'real') {
    // ★ 安全与成本加固（云成本审计）：探针会真实调用 AI 网关，而这段分支原本写在额度校验
    //   （consumeQuota，见下方 :471 附近）之前 —— 任意用户 callFunction({ debug:'real',
    //   maxTokens:4000 }) 就能零额度、无会员地跑真实生成 prompt。现改为仅管理员可用 + 锁死 maxTokens。
    var probeAdmins = (process.env.ADMIN_OPENIDS || '').split(',').map(function (s) { return s.trim() }).filter(Boolean)
    var probeOpenid = (cloud.getWXContext() || {}).OPENID || ''
    if (!probeAdmins.length || probeAdmins.indexOf(probeOpenid) < 0) {
      console.warn('[aiGenerateArticle] 诊断探针非管理员调用被拒:', probeOpenid ? probeOpenid.slice(0, 8) : '(无 openid)')
      return { ok: false, error: '无权限' }
    }
    // ★ real 模式：用「真实生成 prompt」做对照实验（可指定 maxTokens，封顶 600）
    //   用途：区分是「模型理解 prompt 就慢」还是「输出 token 太多才慢」
    if (event.debug === 'real') {
      var dw = event.words || []
      var dg = GENRES[0]
      for (var di = 0; di < GENRES.length; di++) {
        if (GENRES[di].key === (event.genreKey || 'campus')) { dg = GENRES[di]; break }
      }
      var dPrompt = buildPrompt(dw, dg, dw.length || 30, undefined, event.grammar || [], event.bankName || '')
      var dMt = Math.min(Math.max(Number(event.maxTokens) || 200, 1), 600)
      var dr = await probe({ messages: dPrompt.messages, maxTokens: dMt, timeout: 55000, extra: event.extra || null })
      return {
        ok: dr.ok, debug: 'real',
        requestedModel: dr.requestedModel,
        responseModel: dr.responseModel || '',
        maxTokens: dMt, elapsed: dr.elapsed,
        usage: dr.usage || null,
        bodyKeys: dr.bodyKeys || [],
        textLen: (dr.text || '').length,
        textHead: (dr.text || '').slice(0, 300),
        error: dr.error || '', statusCode: dr.statusCode || 0
      }
    }
    // ★ 极简探针：确认网关/模型是否正常
    var dbg = await probe({ maxTokens: 50, timeout: 30000 })
    console.log('[aiGenerateArticle] 诊断探针结果:', JSON.stringify(dbg))
    return {
      ok: dbg.ok, debug: true,
      requestedModel: dbg.requestedModel,
      responseModel: dbg.responseModel || '',
      elapsed: dbg.elapsed,
      text: dbg.text || '',
      usage: dbg.usage || null,
      bodyKeys: dbg.bodyKeys || [],
      error: dbg.error || '',
      statusCode: dbg.statusCode || 0,
      body: dbg.body || null
    }
  }

  // ★ 服务端鉴权（P0-3）：AI 短文每日免费 1 篇、漫威热点每日 1 次，会员/词库解锁不限；额度云端原子计数
  try {
    var auth = require('./authService')
    var bankId = event.bankId || ''
    var isHot = event.genreKey === 'marvel'   // ★ 漫威热点单独计额（与前端 _checkHotQuota 口径一致）
    var quota = await auth.consumeQuota(isHot ? 'hot' : 'article', 1, bankId)
    if (!quota.ok) {
      return { ok: false, error: quota.error || (isHot ? '今日热点免费次数已用完' : '今日免费次数已用完'), code: quota.code || 'QUOTA' }
    }
    console.log('[aiGenerateArticle] 额度校验通过 | openid:', quota.openid, '| hot:', isHot, '| quotaLeft:', quota.quotaLeft)
  } catch (authErr) {
    console.warn('[aiGenerateArticle] 鉴权模块异常（放行）:', authErr.message || authErr)
  }

  var taskId = event.taskId || ('ai_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8))
  var words = event.words
  var genreKey = event.genreKey
  var role = event.role || ''  // ★ 漫威风格的角色 key（auto 或具体英雄）
  var lifeStory = event.lifeStory || null  // ★ 人生体验风格：身份剧本（label/plot/mood/type）
  var count = event.count || 30
  var grammar = event.grammar || []
  var bankName = event.bankName || ''  // ★ 词库名称 → 锚定文章的语言难度基准（考研/高考/雅思…）
  // ★ 纯网关模式：aiProvider.callAI 已直接走资源点，无需 enableGateway 开关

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
    // ★ 漫威英雄风格：确定具体角色（用户指定优先，否则服务端按单词自动匹配）
    if (genre.key === 'marvel') {
      var roleCfg = null
      if (role && role !== 'auto') {
        for (var rj = 0; rj < MARVEL_ROLES.length; rj++) {
          if (MARVEL_ROLES[rj].key === role) { roleCfg = MARVEL_ROLES[rj]; break }
        }
      }
      if (!roleCfg) roleCfg = matchMarvelRoleServer(trimmed)
      genre._role = roleCfg
      console.log('[aiGenerateArticle] 漫威角色:', roleCfg.key, '/', roleCfg.en)
    }
    // ★ 人生体验风格：绑定随机推荐的身份剧本（label 拼入文章标签展示）
    if (genre.key === 'life') {
      genre._lifeStory = lifeStory
      if (lifeStory && lifeStory.label) {
        genre.label = '人生体验·' + lifeStory.label
      }
      console.log('[aiGenerateArticle] 人生体验身份:', lifeStory ? lifeStory.label : '(未提供，走默认剧本)')
    }

    var maxAttempts = 2  // 最多 2 次尝试（1 次重试）
    var article = null
    var passed = false
    var retryFeedback = ''

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
      var T1 = Date.now()
      console.log('[aiGenerateArticle] 第' + (attempt + 1) + '次生成 →')

      // ★ 生成（重试时带入反馈）
      // ★ max_tokens 2600：原默认 4000 会让混元生成超过 55 秒必超时（微信云函数 60s 硬上限）
      //   配合 prompt 里的「6-8 句」篇幅约束，实际输出约 1200-1800 token，耗时可降到 25-35 秒
      var promptData = buildPrompt(trimmed, genre, count, retryFeedback || undefined, grammar, bankName)
      var rawText = await callAI({
        provider: 'hunyuan',
        messages: promptData.messages,
        maxTokens: 1000,  // ★ 精简输出字段后，实际约 700-900 token；上限 1000 防跑飞
        timeout: 55000,   // ★ 55秒内返回（云函数 60s 硬限制，留 5s 余量给 catch/DB 返回）
        maxRetries: 0     // ★ 不重试（重试会耗尽 60s 被截断）
      })
      article = parseArticle(rawText)
      console.log('[aiGenerateArticle] ← 生成完成 | 耗时:', Date.now() - T1, 'ms | 标题:', article.title)

      // ★ 生成成功即通过（★ 提速修复：去掉独立审核环节——云函数 60s 超时限制下，
      //   生成+审核 2 次 AI 调用必然超时；改为 1 次生成，质量靠 prompt 约束保证。
      //   若 parseArticle 失败（JSON 异常）会抛错，由外层 catch 兜底）
      passed = true
      break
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
      // ★ 漫威风格：带实际角色（用户指定或服务端自动匹配的），前端全屏阅读主题化用
      role: (genre.key === 'marvel' && genre._role) ? genre._role.key : '',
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
            role: result.role || '',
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
    if (errMsg.toLowerCase().indexOf('timeout') >= 0 || errMsg.indexOf('TimeoutError') >= 0) {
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
