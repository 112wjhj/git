/**
 * 词根词缀 AI 生成云函数
 *
 * 输入：{ word: "abandon" }
 * 输出：{ ok: true, data: { root: "a-(away) + ban(proclaim) → 放弃", meaning: "走开宣告→放弃" } }
 *
 * 使用大模型补充静态词库中不存在的单词，结果缓存到小程序端 Storage。
 */
const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

// ===== 规则引擎：不调大模型，用常见词缀规则拆分 =====

const PREFIXES = {
  'ab': 'ab-(away)', 'ad': 'ad-(to)', 'anti': 'anti-(against)', 'auto': 'auto-(self)',
  'be': 'be-(make)', 'co': 'co-(together)', 'com': 'com-(together)', 'con': 'con-(together)',
  'contra': 'contra-(against)', 'counter': 'counter-(against)', 'de': 'de-(down/away)',
  'dis': 'dis-(apart/not)', 'en': 'en-(make)', 'ex': 'ex-(out)', 'fore': 'fore-(before)',
  'il': 'il-(not)', 'im': 'im-(not)', 'in': 'in-(not/in)', 'inter': 'inter-(between)',
  'ir': 'ir-(not)', 'mal': 'mal-(bad)', 'micro': 'micro-(small)', 'mid': 'mid-(middle)',
  'mis': 'mis-(wrong)', 'mono': 'mono-(one)', 'multi': 'multi-(many)', 'non': 'non-(not)',
  'ob': 'ob-(against)', 'over': 'over-(above)', 'per': 'per-(through)', 'poly': 'poly-(many)',
  'post': 'post-(after)', 'pre': 'pre-(before)', 'pro': 'pro-(forward)', 're': 're-(again/back)',
  'semi': 'semi-(half)', 'sub': 'sub-(under)', 'super': 'super-(above)', 'sur': 'sur-(over)',
  'tele': 'tele-(far)', 'trans': 'trans-(across)', 'tri': 'tri-(three)', 'un': 'un-(not)',
  'under': 'under-(below)', 'up': 'up-(up)', 'with': 'with-(against)',
  'a': 'a-(to/not)', 'an': 'an-(not)', 'circum': 'circum-(around)', 'dia': 'dia-(through)',
  'e': 'e-(out)', 'extra': 'extra-(beyond)', 'homo': 'homo-(same)', 'hyper': 'hyper-(over)',
  'hypo': 'hypo-(under)', 'intra': 'intra-(within)', 'macro': 'macro-(large)', 'neo': 'neo-(new)',
  'out': 'out-(beyond)', 'para': 'para-(beside)', 'proto': 'proto-(first)', 'pseudo': 'pseudo-(false)',
  'retro': 'retro-(backward)', 'se': 'se-(apart)', 'step': 'step-(related)',
  'ultra': 'ultra-(extreme)', 'uni': 'uni-(one)', 'vice': 'vice-(deputy)',
}

const SUFFIXES = {
  'able': 'able(能…的)', 'ible': 'ible(能…的)', 'al': 'al(…的)', 'ance': 'ance(状态)',
  'ant': 'ant(…的人/物)', 'ary': 'ary(…的)', 'ate': 'ate(使…)', 'ation': 'ation(动作/状态)',
  'cy': 'cy(状态)', 'dom': 'dom(领域)', 'ed': 'ed(…的)', 'en': 'en(使…)', 'ence': 'ence(状态)',
  'ent': 'ent(…的)', 'er': 'er(…的人)', 'ery': 'ery(场所)', 'ess': 'ess(女性)',
  'est': 'est(最…)', 'ful': 'ful(充满…)', 'hood': 'hood(状态)', 'ial': 'ial(…的)',
  'ian': 'ian(…的人)', 'ic': 'ic(…的)', 'ical': 'ical(…的)', 'ify': 'ify(使…)',
  'ing': 'ing(正在…)', 'ion': 'ion(动作)', 'ish': 'ish(…的)', 'ism': 'ism(主义)',
  'ist': 'ist(…的人)', 'ity': 'ity(性质)', 'ive': 'ive(…的)', 'ize': 'ize(使…)',
  'less': 'less(无…)', 'like': 'like(像…)', 'logy': 'logy(…学)', 'ly': 'ly(…地)',
  'ment': 'ment(动作/结果)', 'ness': 'ness(性质)', 'or': 'or(…的人)', 'ory': 'ory(…的)',
  'ous': 'ous(…的)', 'ship': 'ship(关系)', 'sion': 'sion(动作)', 'some': 'some(引起…)',
  'tion': 'tion(动作)', 'ture': 'ture(动作)', 'ty': 'ty(性质)', 'ward': 'ward(朝向)',
  'wise': 'wise(方式)', 'y': 'y(…的)', 'age': 'age(动作/结果)', 'ee': 'ee(被…的人)',
}

// 常见词根映射（核心 ~100 个）
const COMMON_ROOTS = {
  'act': 'act(做)', 'agri': 'agri(田地)', 'ann': 'ann(年)', 'aqua': 'aqua(水)',
  'arch': 'arch(首领)', 'arm': 'arm(武器)', 'aud': 'aud(听)', 'bell': 'bell(战争)',
  'bio': 'bio(生命)', 'brev': 'brev(短)', 'cap': 'cap(头)', 'cede': 'cede(走)',
  'cent': 'cent(百)', 'cept': 'cept(拿)', 'cid': 'cid(切)', 'civi': 'civi(公民)',
  'clar': 'clar(清楚)', 'clud': 'clud(关)', 'cogn': 'cogn(知道)', 'cord': 'cord(心)',
  'corp': 'corp(身体)', 'cred': 'cred(相信)', 'cur': 'cur(跑)', 'cycl': 'cycl(圆)',
  'dem': 'dem(人民)', 'dent': 'dent(牙齿)', 'dict': 'dict(说)', 'dign': 'dign(价值)',
  'doc': 'doc(教)', 'dom': 'dom(房屋)', 'don': 'don(给)', 'dorm': 'dorm(睡眠)',
  'duc': 'duc(引导)', 'dur': 'dur(持续)', 'dyna': 'dyna(力量)', 'equi': 'equi(相等)',
  'fac': 'fac(做)', 'fact': 'fact(做)', 'fall': 'fall(错误)', 'fend': 'fend(打击)',
  'fer': 'fer(带)', 'fid': 'fid(信任)', 'fin': 'fin(结束)', 'flect': 'flect(弯曲)',
  'flu': 'flu(流)', 'form': 'form(形状)', 'fort': 'fort(强)', 'fract': 'fract(破)',
  'fus': 'fus(流)', 'gen': 'gen(生)', 'geo': 'geo(地)', 'grad': 'grad(步)',
  'graph': 'graph(写)', 'grat': 'grat(感谢)', 'grav': 'grav(重)', 'greg': 'greg(群)',
  'gress': 'gress(走)', 'her': 'her(继承)', 'hydr': 'hydr(水)', 'ject': 'ject(投)',
  'jud': 'jud(判断)', 'junct': 'junct(连接)', 'jur': 'jur(法律)', 'just': 'just(正义)',
  'labor': 'labor(劳动)', 'lect': 'lect(选)', 'leg': 'leg(法律)', 'lev': 'lev(升)',
  'liber': 'liber(自由)', 'lingu': 'lingu(语言)', 'liter': 'liter(字母)', 'loc': 'loc(地方)',
  'log': 'log(说话)', 'loqu': 'loqu(说话)', 'luc': 'luc(光)', 'magn': 'magn(大)',
  'man': 'man(手)', 'mand': 'mand(命令)', 'mar': 'mar(海)', 'medi': 'medi(中间)',
  'memor': 'memor(记忆)', 'migra': 'migra(迁移)', 'mit': 'mit(送)', 'mob': 'mob(动)',
  'mort': 'mort(死)', 'mov': 'mov(动)', 'mut': 'mut(变)', 'nat': 'nat(出生)',
  'nav': 'nav(船)', 'neg': 'neg(否定)', 'nomin': 'nomin(名字)', 'nov': 'nov(新)',
  'numer': 'numer(数)', 'onym': 'onym(名字)', 'oper': 'oper(工作)', 'opt': 'opt(选择)',
  'ord': 'ord(顺序)', 'orn': 'orn(装饰)', 'pand': 'pand(展开)', 'par': 'par(相等)',
  'pass': 'pass(通过)', 'patr': 'patr(父亲)', 'ped': 'ped(脚)', 'pend': 'pend(悬挂)',
  'pet': 'pet(追求)', 'phil': 'phil(爱)', 'phon': 'phon(声音)', 'pict': 'pict(画)',
  'plac': 'plac(使高兴)', 'plic': 'plic(折叠)', 'plor': 'plor(哭喊)', 'poli': 'poli(城市)',
  'port': 'port(带)', 'pos': 'pos(放)', 'pot': 'pot(力量)', 'press': 'press(压)',
  'prim': 'prim(最初)', 'priv': 'priv(私)', 'prob': 'prob(试验)', 'psych': 'psych(心理)',
  'publ': 'publ(公众)', 'punct': 'punct(点)', 'pur': 'pur(纯净)', 'pute': 'pute(思考)',
  'quest': 'quest(询问)', 'qui': 'qui(安静)', 'radi': 'radi(射线)', 'rap': 'rap(抢)',
  'rect': 'rect(直)', 'reg': 'reg(统治)', 'rid': 'rid(笑)', 'rog': 'rog(询问)',
  'rot': 'rot(旋转)', 'rupt': 'rupt(破)', 'sal': 'sal(盐)', 'san': 'san(健康)',
  'scend': 'scend(爬)', 'sci': 'sci(知道)', 'scrib': 'scrib(写)', 'sect': 'sect(切)',
  'sed': 'sed(坐)', 'sens': 'sens(感觉)', 'sent': 'sent(感觉)', 'sequ': 'sequ(跟随)',
  'serv': 'serv(服务)', 'sess': 'sess(坐)', 'sid': 'sid(坐)', 'sign': 'sign(标记)',
  'simil': 'simil(相似)', 'sist': 'sist(站立)', 'soci': 'soci(同伴)', 'sol': 'sol(太阳)',
  'son': 'son(声音)', 'speci': 'speci(种类)', 'spect': 'spect(看)', 'spir': 'spir(呼吸)',
  'stat': 'stat(站立)', 'strict': 'strict(拉紧)', 'stru': 'stru(建造)', 'summ': 'summ(总和)',
  'sume': 'sume(拿)', 'tact': 'tact(接触)', 'tail': 'tail(剪)', 'tain': 'tain(持)',
  'temper': 'temper(调节)', 'tend': 'tend(伸展)', 'ter': 'ter(土地)', 'test': 'test(证明)',
  'the': 'the(神)', 'therm': 'therm(热)', 'toler': 'toler(容忍)', 'tort': 'tort(扭)',
  'tract': 'tract(拉)', 'tribut': 'tribut(给)', 'turb': 'turb(搅拌)', 'umbr': 'umbr(阴影)',
  'urb': 'urb(城市)', 'ut': 'ut(用)', 'vac': 'vac(空)', 'vad': 'vad(走)',
  'val': 'val(价值)', 'vari': 'vari(变化)', 'velop': 'velop(包)', 'ven': 'ven(来)',
  'ver': 'ver(真实)', 'vert': 'vert(转)', 'vest': 'vest(衣服)', 'via': 'via(路)',
  'vict': 'vict(征服)', 'vid': 'vid(看)', 'vig': 'vig(活力)', 'viol': 'viol(暴力)',
  'vis': 'vis(看)', 'vit': 'vit(生命)', 'viv': 'viv(活)', 'voc': 'voc(声音)',
  'vol': 'vol(意愿)', 'volv': 'volv(卷)', 'vor': 'vor(吃)', 'vot': 'vot(发誓)',
}

/** 规则引擎：用前缀/词根/后缀拆分 */
function parseWord(word) {
  const w = word.toLowerCase().trim()
  if (w.length <= 3) return null

  let prefix = null, suffix = null

  // 匹配前缀（从长到短，避免 mis→mi）
  const prefixKeys = Object.keys(PREFIXES).sort((a, b) => b.length - a.length)
  for (const p of prefixKeys) {
    if (w.startsWith(p) && w.length - p.length >= 3) {
      prefix = PREFIXES[p]
      break
    }
  }

  // 匹配后缀
  const suffixKeys = Object.keys(SUFFIXES).sort((a, b) => b.length - a.length)
  for (const s of suffixKeys) {
    if (w.endsWith(s) && w.length - s.length >= 2) {
      suffix = SUFFIXES[s]
      break
    }
  }

  // 提取词根（去掉已知前后缀后的中间部分）
  let stemStart = prefix ? w.indexOf(prefix.match(/^\w+/)[0]) + prefix.match(/^\w+/)[0].length : 0
  let stemEnd = suffix ? w.lastIndexOf(suffix.match(/^\w+/)[0]) : w.length
  if (stemStart >= stemEnd) stemStart = 0

  const stem = w.substring(stemStart, stemEnd)
  let root = null
  if (stem.length >= 2) {
    for (const rKey of Object.keys(COMMON_ROOTS)) {
      if (stem.includes(rKey) && rKey.length >= stem.length / 2) {
        root = COMMON_ROOTS[rKey]
        break
      }
    }
    // 降级：取最大重叠的词根
    if (!root) {
      let best = ''
      for (const rKey of Object.keys(COMMON_ROOTS)) {
        if (stem.includes(rKey) && rKey.length > best.length) best = rKey
      }
      if (best) root = COMMON_ROOTS[best]
    }
  }

  const parts = []
  if (prefix) parts.push(prefix)
  if (root) parts.push(root)
  if (suffix) parts.push(suffix)

  if (parts.length === 0) return null

  return {
    root: parts.join(' + '),
    meaning: parts.join(' + ')
  }
}

exports.main = async (event) => {
  const { word } = event
  if (!word || typeof word !== 'string' || !word.trim()) {
    return { ok: false, error: '缺少 word 参数' }
  }

  const result = parseWord(word)
  if (!result) {
    return { ok: true, found: false }
  }

  return { ok: true, found: true, data: result }
}
