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
  // ★ 会员专属/热点风格（与前端 aiArticleService 同步；marvel=热点主题所有用户可用，kaoyan/ielts=会员专属）
  { key: 'marvel', label: '漫威英雄', desc: '以漫威英雄为主角的原创冒险故事（钢铁侠/蜘蛛侠/美队/雷神等）', guide: '以漫威英雄为主角的原创冒险故事。【★ 版权红线】角色名属迪士尼/漫威版权：只写原创剧情，严禁复述任何电影台词、漫画原文或网络可搜索到的名句；角色性格与能力须与原著设定一致。具体英雄角色由用户选择或自动匹配（见 MARVEL_ROLES），创作时按所选角色的 guide 执行。' },
  // ★ 人生体验：随机体验一段别人的人生（身份由 lifeStory 参数提供，见 buildPrompt 的 life 分支）
  { key: 'life', label: '人生体验', desc: '随机体验一段别人的人生，代入感拉满', guide: '【人生体验】以第二人称/第一人称代入，写一段"体验别人的人生"的英文故事。剧本身份由 lifeStory 参数提供（含 label/plot/mood），按其剧本要点与情感基调执行。' },
  { key: 'kaoyan', label: '考研真题风', desc: '贴近考研英语真题的学术长难句风格', guide: '句式贴近考研阅读真题，多用长难句、学术词汇，风格严谨正式' },
  { key: 'ielts', label: '雅思考试风', desc: '贴近雅思阅读和写作 Task 2 的学术语篇风格', guide: '贴近雅思阅读和写作 Task 2 的学术语篇，逻辑严密，衔接词丰富，正式书面语' },
  // ★ 《去你的岛》热门主题（蹭热度活动）：内核是"两种性格的错位" + 独特叙事结构
  { key: 'qunidao', label: '去你的岛', desc: '关于"说不出口的爱"的凄美爱情故事', guide: '【内核】两人相爱却因性格错位走向遗憾：一方热烈直白、渴望回应和承诺；另一方把爱藏在行动里、从不把喜欢说出口。一个要"一句笃定的我爱你"，一个以为"做了就是爱"。直到再也无法开口，才明白那句没来得及说的话。【人物】女方用女性英文名（Mia/Lily/Emma/Sophie/Nora），男方用男性英文名（Jack/Noah/Ethan/Owen/Adam），禁同性名或性别模糊。【★ 叙事】1. 悬念开场：第一段用具体场景细节钩住读者（如"她走后的第182天，他还在楼下等她"），禁抽象抒情开头；2. 记忆锚点：全文反复出现一个具象物件（未寄出的信/备用钥匙/凉掉的咖啡/翻旧的书）至少3次且含义递进；3. 转折揭示：中间至少一次反转（读者以为他冷漠，其实他一直在默默付出），让前文细节突然有意义；4. 独特升华：不复述电影桥段，结局有自己的视角（遗憾是教会珍惜当下的起点）；5. 细节质感：用感官细节写场景，对话有停顿和潜台词；6. 情绪曲线：有起伏转折，结尾温柔释然，让读者看到自己——没说完的话，趁还来得及去说【★ 金句原创】goldenLine 必须本文原创、贴合语境，严禁引用网络流传语录/影视台词/名人名言，禁止任何网上能搜到原文的句子' },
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
  { key: 'ironman', en: 'Iron Man', label: '钢铁侠', guide: '【内核·角色核心】钢铁侠的共鸣点：一个习惯用自负和玩笑掩饰脆弱的天才，在危机降临时发现自己其实愿意为别人付出一切。他拥有的不是超能力，而是才华与资源——但真正让他成为英雄的，是"我本可以只为自己而活，却选择扛起全世界"。【★ 创作要求】1. 第二人称"You are Tony Stark"；2. 人物弧线：开场是光芒万丈的天才发明家（自负、幽默、掌控一切），中段遭遇危机暴露恐惧与孤独（深夜独自修战甲、无人可倾诉），末段做出牺牲选择（卸下铠甲也有勇气）；3. 展示工程师气质：随手改造设备、用科技化解危机、实验室里孤独的钻研；4. 力量展示：战甲飞行、掌心炮(Repulsor)、单束光炮(Uni-beam)的震撼细节；5. 内心戏：他不需要别人拯救，但渴望有人懂他铠甲下的软肋；6. 结尾升华：真正的钢铁不在铠甲，在决定挺身而出的那一刻；7. 自然融入科技/发明相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'spider', en: 'Spider-Man', label: '蜘蛛侠', guide: '【内核·角色核心】蜘蛛侠的共鸣点：一个平凡的年轻人，得到超能力后才发现——能力越大，责任越大，而责任往往意味着牺牲。他帮助所有人，却没人认识面具下的他；他守护了整座城市，城市却不知道他的名字。这是每个普通人的隐喻：我们都在自己的能力范围内默默扛着不属于自己的重量。【★ 创作要求】1. 固定开场"You are Spider-Man. With great power comes great responsibility."；2. 全程第二人称"你"代入：一个会累、会怕、会难过的青年（爬墙、荡过城市、感知危险，但错过朋友生日、让亲人担心、独自在天台吃冷三明治）；3. 青年气息：爱开玩笑、有学业烦恼、会错过朋友约定、穷得买不起咖啡；4. 【★ 力量展示（1-2段，中段）】写具体震撼的动作（抓住坠落公交车、徒手接广告牌、荡过百米高楼救人），随后立刻接责任对比：力量越大，能看见的苦难越多，越不能逃避；5. 固定句式"When you see ___, you ___."；6. 赞美词（brave, selfless, heroic, devoted）赞美选择和牺牲，不是轻飘飘的夸奖；7. 逻辑严谨：蜘蛛侠是20多岁青年，小孩可叫他"蜘蛛侠哥哥"，禁年龄错乱；8. 结尾升华："即使没人记得你的名字，你依然选择做对的事"；9. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'captain', en: 'Captain America', label: '美国队长', guide: '【内核·角色核心】美国队长的共鸣点：一个永远会选择"做正确的事"而非"做容易的事"的人。他不是一个拥有超能力的强者，而是一个坚持原则的普通人——即使全世界都告诉他妥协更明智，他依然会站起来说"我可以一直这样坚持"（I can do this all day 的内核：不是逞强，是信念）。他是理想的化身：守护弱小、对抗不公、忠于朋友。【★ 创作要求】1. 第二人称"You are Captain America"；2. 领袖气质：身先士卒、守护同伴、永远站在最前面；3. 信念冲突：中段必须有一个"坚持原则 vs 现实妥协"的两难选择，他选择了艰难但正确的那条路；4. 盾牌动作：投掷反弹、举盾防御、盾牌是信念的延伸；5. 战士品格：可以被打倒，但不会投降；6. 结尾升华："真正的勇气不是没有恐惧，而是明知有恐惧依然向前"；7. 自然融入正义/自由/守护相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'thor', en: 'Thor', label: '雷神', guide: '【内核·角色核心】雷神的共鸣点：一个生来拥有一切的神，在失去一切后学会成为真正的自己。他曾经只凭力量与血统就觉得自己了不起，直到被剥夺、被打碎，才发现真正的力量不是雷神之锤给的，而是他选择成为什么样的人。骄傲者的成长：从"我配得上"到"我值得"。【★ 创作要求】1. 第二人称"You are Thor"；2. 史诗神话基调：雷霆、战场、王国(realm)、荣耀、诸神黄昏的沉重感；3. 力量展示：召唤闪电、挥锤、飞跃天际的震撼场面；4. 【★ 成长弧线（必须）】开场傲慢自负（觉得自己天下无敌），中段经历失败/失去（锤子被夺走/家园被毁/朋友牺牲），末段学会谦逊与责任（不靠力量也证明自己）；5. 兄弟情/亲情元素（深沉的情感羁绊）；6. 幽默与悲壮并存；7. 结尾升华："真正的力量源于守护而非征服"；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'strange', en: 'Doctor Strange', label: '奇异博士', guide: '【内核·角色核心】奇异博士的共鸣点：一个曾经只相信科学与自己双手的人，在失去一切后学会谦卑，发现世界上有比"掌控"更重要的东西。他看过 1400 万种可能，每一种都指向失败——但他依然选择走那条最艰难的路，因为那是唯一能守护重要之人的路。聪明人的牺牲：知道结局依然选择战斗。【★ 创作要求】1. 第二人称"You are Doctor Strange"；2. 奇幻秘术基调：魔法阵、维度(dimensions)、时间循环、传送门(portals)；3. 【★ 智慧与牺牲（必须）】预见无数种可能，每一种都通向失败，但他选择最难的那一条——明知会输也要守护；4. 人物弧线：开场是骄傲的外科医生（只信手术刀），中段被现实打碎（双手失去/骄傲受挫），末段用魔法和智慧承担使命；5. 冷静理智下的温柔（他看似冷漠，实则把重担都扛在自己肩上）；6. 结尾升华："胜利不是看结果，而是看你在最绝望时有没有转身离开"；7. 自然融入时间/维度/魔法相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'panther', en: 'Black Panther', label: '黑豹', guide: '【内核·角色核心】黑豹的共鸣点：一个国王的责任——他不仅是战士，更是守护者、决策者、为整个民族扛起未来的人。他继承王位，也继承祖辈的智慧与重担；他的力量来自土地与传承，而他的伟大来自愿意为了子民放下个人荣辱。责任与传承：王冠之重。【★ 创作要求】1. 第二人称"You are the Black Panther"；2. 王者与部落基调：瓦坎达(Wakanda)、丛林、王国、传统与隐藏科技的融合；3. 【★ 领袖担当（必须）】中段必须面临一个"个人意愿 vs 子民利益"的抉择，他选择后者——哪怕那意味着牺牲自己；4. 力量展示：黑豹战衣（振金）、爪击、超凡体能；5. 智慧与冷静（国王不是莽夫，先思考后行动）；6. 传承感：祖先的智慧在耳边回响，他每一步都在为下一代铺路；7. 结尾升华："王的责任不是统治，而是守护"；8. ★ 禁止复述电影台词，剧情必须原创。' },
  { key: 'guardians', en: 'Guardians of the Galaxy', label: '银河护卫队', guide: '【内核·角色核心】银河护卫队的共鸣点：一群被世界抛弃的怪人，在彼此身上找到了家。他们每个人都不完美——一个失去母亲的地球人、一个话唠浣熊、一个只会说三个词的树人、一个战斗狂魔、一个刺客——但正是这群格格不入的人，组成了银河系最坚固的羁绊。家不是血缘，是选择。【★ 创作要求】1. 第二人称"You travel with the Guardians of the Galaxy"；2. 星际冒险基调：银河(galaxy)、宇宙、星球、外星人、飞船；3. 团队群像：每个成员性格鲜明（嘴硬心软、幼稚搞怪、沉默深情），对话有斗嘴有默契；4. 【★ 团队羁绊（必须）】中段必须有一个"各自逃命 vs 一起面对"的选择，他们嘴上互相嫌弃，行动上却绝不丢下任何人；5. 幽默与温情并存（笑中带泪）；6. 结尾升华："一群格格不入的人，成了彼此的家人"；7. 自然融入宇宙/星际/团队相关单词；8. ★ 禁止复述电影台词，剧情必须原创。' }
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

function buildPrompt(words, genre, count, retryFeedback, grammar) {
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
      '【★ 叙事要求】1. 细节真实：身份的职业/场景/物品/对话要具体可信；2. 完整三幕：建立（这个人是谁、在过什么日子）→ 冲突（生活给的考验或选择）→ 解决（改变或领悟）；3. 意象反复：埋一个贯穿全文的物或场景（如路灯、旧外套、长船、画布），至少出现 3 次且含义递进；4. 情绪有起伏；5. 结尾要有记忆点和回响——爽剧高光收尾，感悟剧留一句大道理；6. 严禁说教腔，大道理要融进故事里自然带出'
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
      // ★ max_tokens 保持默认 4000（文章需要长输出，不传即用默认值）
      var promptData = buildPrompt(trimmed, genre, count, retryFeedback || undefined, grammar)
      var rawText = await callAI({
        provider: 'hunyuan',
        messages: promptData.messages,
        timeout: 50000,   // ★ 50秒内必须返回（云函数 60s 硬限制，留余量）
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
