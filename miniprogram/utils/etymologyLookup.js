/**
 * 词根词缀查找工具 — 三层优先级
 *   1. 静态 etymologyMap（app.globalData 中，启动时加载）
 *   2. AI 缓存（本地 Storage key: etymology_ai_cache）
 *   3. AI 实时生成（云函数 etymologyGenerate）
 *
 * 用法：
 *   const info = await etymologyLookup.lookup('concept')
 *   if (info) { 显示 info.root + info.meaning }
 */
const CACHE_KEY = 'etymology_ai_cache'

/** 获取 AI 缓存 */
function getAICache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch (e) { return {} }
}

/** 写入 AI 缓存 */
function _setAICache(cache) {
  try { wx.setStorageSync(CACHE_KEY, JSON.stringify(cache)) } catch (e) {}
}

/**
 * 三层查找词根词缀
 * @param {string} word 单词
 * @returns {Promise<{root:string, meaning:string}|null>}
 */
async function lookup(word) {
  if (!word) return null
  const key = word.toLowerCase().trim()

  // 第一层：静态数据
  const app = getApp()
  if (app && app.globalData && app.globalData.etymologyMap) {
    const hit = app.globalData.etymologyMap[key]
    if (hit) return hit
  }

  // 第二层：AI 缓存
  const cache = getAICache()
  if (cache[key]) return cache[key]

  // 第三层：本地规则引擎（与云端 etymologyGenerate 完全同源，已移植到前端）
  // ★ 云成本审计：原来直接调 etiologyGenerate 云函数，但该函数是**纯规则引擎**
  //   （只有前后缀/词根表，不调 AI、不查库、不联网），本地一份逻辑完全等价 ——
  //   直接本地算，省掉一次云函数调用 + 一次 Storage 写。云端函数仅作历史兼容保留。
  try {
    const local = parseWord(key)
    if (local) {
      cache[key] = local
      _setAICache(cache)
      return local
    }
  } catch (e) {}

  // 第四层：云端兜底（本地规则未命中时才会走到，正常情况下不会发生）
  try {
    const res = await wx.cloud.callFunction({
      name: 'etymologyGenerate',
      data: { word: key }
    })
    const result = res.result
    if (result && result.ok && result.data) {
      // 写入缓存
      cache[key] = result.data
      _setAICache(cache)
      return result.data
    }
  } catch (e) {
    // 静默降级：调用失败不抛异常
    console.warn('[etymologyLookup] 云端兜底失败:', e.errMsg || e.message)
  }

  return null
}

/**
 * 同步查找（仅查静态数据，不调用 AI）
 * 用于不需要等待的场景
 */
function lookupSync(word) {
  if (!word) return null
  const key = word.toLowerCase().trim()
  const app = getApp()
  if (app && app.globalData && app.globalData.etymologyMap) {
    return app.globalData.etymologyMap[key] || null
  }
  return null
}

/** 预热加载：对当前页的单词批量查询 AI，展示更流畅 */
async function preload(words) {
  if (!words || words.length === 0) return
  const cache = getAICache()
  const toFetch = []
  const app = getApp()
  const staticMap = (app && app.globalData && app.globalData.etymologyMap) ? app.globalData.etymologyMap : {}

  for (const w of words) {
    const key = (w.word || w).toLowerCase().trim()
    if (!key) continue
    if (staticMap[key]) continue
    if (cache[key]) continue
    toFetch.push(key)
  }

  // 每次只取 5 个，防止并发过多
  const batch = toFetch.slice(0, 5)
  // ★ 云成本审计：与 lookup() 同理，本地规则引擎等价，不再逐个调云函数
  for (const key of batch) {
    try {
      const local = parseWord(key)
      if (local) cache[key] = local
    } catch (e) { /* 静默降级 */ }
  }
  _setAICache(cache)
}

/** 清除 AI 缓存（调试用） */
function clearCache() {
  try { wx.removeStorageSync(CACHE_KEY) } catch (e) {}
}

// ===== 前端规则引擎（从 etymologyGenerate 云函数移植，免网络请求）=====

var PREFIXES = {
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

var SUFFIXES = {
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

var COMMON_ROOTS = {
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

/** 规则引擎：用前缀/词根/后缀拆分单词 */
function parseWord(word) {
  var w = word.toLowerCase().trim()
  if (w.length <= 3) return null

  var prefix = null, suffix = null
  var prefixKeys = Object.keys(PREFIXES).sort(function (a, b) { return b.length - a.length })
  for (var i = 0; i < prefixKeys.length; i++) {
    var p = prefixKeys[i]
    if (w.startsWith(p) && w.length - p.length >= 3) { prefix = PREFIXES[p]; break }
  }
  var suffixKeys = Object.keys(SUFFIXES).sort(function (a, b) { return b.length - a.length })
  for (var j = 0; j < suffixKeys.length; j++) {
    var s = suffixKeys[j]
    if (w.endsWith(s) && w.length - s.length >= 2) { suffix = SUFFIXES[s]; break }
  }

  var stemStart = prefix ? w.indexOf(prefix.match(/^\w+/)[0]) + prefix.match(/^\w+/)[0].length : 0
  var stemEnd = suffix ? w.lastIndexOf(suffix.match(/^\w+/)[0]) : w.length
  if (stemStart >= stemEnd) stemStart = 0
  var stem = w.substring(stemStart, stemEnd)

  var root = null
  if (stem.length >= 2) {
    for (var rk of Object.keys(COMMON_ROOTS)) {
      if (stem.includes(rk) && rk.length >= stem.length / 2) { root = COMMON_ROOTS[rk]; break }
    }
    if (!root) {
      var best = ''
      for (var rk2 of Object.keys(COMMON_ROOTS)) {
        if (stem.includes(rk2) && rk2.length > best.length) best = rk2
      }
      if (best) root = COMMON_ROOTS[best]
    }
  }

  var parts = []
  if (prefix) parts.push(prefix)
  if (root) parts.push(root)
  if (suffix) parts.push(suffix)
  if (parts.length === 0) return null

  return { root: parts.join(' + '), meaning: '' }
}

/**
 * ★ 批量补充词根词缀（三层优先级，同步）
 *   1. 静态 etymologyMap（app.globalData，手工编写高质量数据）
 *   2. AI 缓存（etymology_ai_cache，格式适配 {root,meaning}→{r,m}）
 *   3. 前端规则引擎（PREFIXES+SUFFIXES+COMMON_ROOTS 即时拆分）
 *
 * @param {Array} words — 单词数组（直接修改 w.etymology 字段）
 */
function enrichWords(words) {
  if (!words || !words.length) return
  var app = getApp()
  var staticMap = (app && app.globalData && app.globalData.etymologyMap) ? app.globalData.etymologyMap : {}
  var aiCache = {}
  try { aiCache = JSON.parse(wx.getStorageSync(CACHE_KEY) || '{}') } catch (e) {}

  for (var i = 0; i < words.length; i++) {
    var w = words[i]
    if (!w || w.etymology) continue
    var key = (w.word || '').toLowerCase().trim()
    if (!key || key.length <= 3) continue

    // 1. 静态库
    if (staticMap[key]) { w.etymology = staticMap[key]; continue }
    // 2. AI 缓存（格式适配）
    if (aiCache[key]) {
      var ai = aiCache[key]
      w.etymology = { r: ai.r || ai.root || '', m: ai.m || ai.meaning || '' }
      continue
    }
    // 3. 规则引擎
    var parsed = parseWord(key)
    if (parsed) w.etymology = { r: parsed.root, m: parsed.meaning }
  }

  // ★ 后台异步预热 AI 缓存（不阻塞渲染，供下次使用）
  var needPreload = []
  for (var k = 0; k < words.length; k++) {
    if (!words[k].etymology && needPreload.length < 20) needPreload.push(words[k])
  }
  if (needPreload.length > 0) {
    try { preload(needPreload) } catch (e) {}
  }
}

module.exports = { lookup, lookupSync, preload, clearCache, enrichWords, parseWord }
