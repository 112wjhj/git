/**
 * 学习伙伴数据层（身份画像 + 长期档案）
 * ─────────────────────────────
 * 本地存储，绝不写入原始学习词 / 不上云（与"词池本地"承诺一致）。
 * 两份数据：
 *   qb_user_profile    ：身份画像（onboarding 采集，全局一份）
 *   qb_coach_profile_  ：长期记忆档案（进化机制核心，全局一份）
 *
 * 设计约束（来自教练规格 v2）：
 *   - recentResults 环形缓冲（留最近 ~20 条），避免整份喂大模型造成 token 膨胀
 *   - facts 按主题聚合去重，避免无限增长
 */

var USER_PROFILE_KEY = 'qb_user_profile'
var COACH_PROFILE_KEY = 'qb_coach_profile_'

var RECENT_RESULTS_CAP = 20   // 环形缓冲上限

// ===== 身份画像（qb_user_profile）=====
function getUserProfile() {
  try {
    return wx.getStorageSync(USER_PROFILE_KEY) || null
  } catch (e) { return null }
}
function saveUserProfile(p) {
  if (!p) return
  try { wx.setStorageSync(USER_PROFILE_KEY, p) } catch (e) {}
}
/** 是否已走过 onboarding（有阶段 + 有目的即视为已采集） */
function isOnboarded() {
  var p = getUserProfile()
  return !!(p && p.stage && p.purpose)
}

// ===== 长期档案（qb_coach_profile_）=====
function getCoachProfile() {
  try {
    return wx.getStorageSync(COACH_PROFILE_KEY) || {}
  } catch (e) { return {} }
}
function saveCoachProfile(p) {
  if (!p) return
  try { wx.setStorageSync(COACH_PROFILE_KEY, p) } catch (e) {}
}
function getRecentResults() {
  var p = getCoachProfile()
  return p.recentResults || []
}
function getFacts() {
  var p = getCoachProfile()
  return p.facts || []
}

/** 一次性回填：把老用户的 qb_user_profile 画像沉淀进结构化 facts（身份/偏好/目标/薄弱点）。
 *  仅当 facts 里缺少 identity 事实时才执行，幂等，可反复调用。 */
function seedProfileFromOnboarding() {
  var profile = getUserProfile()
  if (!profile) return false
  var facts = getFacts()
  var hasIdentity = facts.some(function (f) { return f.kind === 'identity' })
  if (hasIdentity) return false   // 已回填过，跳过

  // ★ key 与 coach-onboarding 的 STAGES/PURPOSES/PAINPOINTS 英文 key 一一对应（旧版误用中文 key，永远匹配不上）
  var stageMap = { primary: '小学阶段', junior: '初中阶段', senior: '高中阶段', college: '大学阶段', kaoyan: '考研冲刺', worknew: '职场应用', abroad: '留学备考', adult: '兴趣自学', other: '其他' }
  var purposeMap = { exam: '考试提分', daily: '日常交流', reading: '读原版书', movie: '看剧无字幕', writing: '写作表达', other: '其他' }
  var painMap = { tense: '时态', relative: '定语从句', passive: '被动语态', nonfinite: '非谓语动词', subjunctive: '虚拟语气', agreement: '主谓一致', clause: '从句', prep: '介词', other: '其他' }

  var seed = []
  var stage = profile.stage
  if (stage) {
    var sText = stageMap[stage] || stage
    seed.push({ kind: 'identity', theme: '学习阶段', text: '当前处于' + sText })
  }
  var purpose = profile.purpose
  if (Array.isArray(purpose) && purpose.length) {
    var pList = purpose.map(function (p) { return purposeMap[p] || p })
    seed.push({ kind: 'preference', theme: '学习目的', text: '学英语主要是为了' + pList.join('、') })
  }
  if (profile.goal) {
    seed.push({ kind: 'goal', theme: '学习目标', text: String(profile.goal).slice(0, 60) })
  }
  var pain = profile.painPoints
  if (Array.isArray(pain) && pain.length) {
    var wList = pain.map(function (p) { return painMap[p] || p })
    seed.push({ kind: 'weakness', theme: '自述薄弱点', text: '自述薄弱环节：' + wList.join('、') })
  }
  if (seed.length) {
    addFacts(seed)
    return true
  }
  return false
}

// ===== recentResults 环形缓冲 =====
// result: { grammar, score, total, rate, wrongWords[], usedWords[], time }
function addRecentResult(result) {
  if (!result) return getRecentResults()
  var p = getCoachProfile()
  if (!p.recentResults) p.recentResults = []
  p.recentResults.unshift(result)   // 新结果放最前
  if (p.recentResults.length > RECENT_RESULTS_CAP) {
    p.recentResults.length = RECENT_RESULTS_CAP
  }
  saveCoachProfile(p)
  return p.recentResults
}

// ===== facts 按 kind+主题 结构化聚合去重 =====
// ★ 结构化长期档案：每条事实带 kind 分类（身份/目标/偏好/已掌握/薄弱点）
// newFacts: [{ kind, theme, text, at }]
//   kind ∈ identity | goal | preference | mastered | weakness | general（缺失/非法 → general）
// 去重规则：
//   1) 同 text 已存在 → 只刷新 at，并把 kind 从 general 升级为明确分类
//   2) 同 kind+theme 已存在 → 更新 text（同主题新信息覆盖旧信息）
//   3) 都不存在 → 新增条目
// 4) 新增 mastered 时，删除同 theme 的 weakness（已掌握即不再是薄弱点）
var FACT_KINDS = { identity: 1, goal: 1, preference: 1, mastered: 1, weakness: 1, general: 1 }

function _normFactKind(f) {
  var k = (f && f.kind) || 'general'
  return FACT_KINDS[k] ? k : 'general'
}

// 删除同 theme 的 weakness 事实（用于"已掌握"覆盖"薄弱点"）
function _dropWeaknessByTheme(p, theme) {
  if (!p || !p.facts || !p.facts.length || !theme) return
  p.facts = p.facts.filter(function (f) {
    return !(f.kind === 'weakness' && f.theme === theme)
  })
}

function addFacts(newFacts) {
  if (!Array.isArray(newFacts) || !newFacts.length) return getFacts()
  var p = getCoachProfile()
  if (!p.facts) p.facts = []
  var now = Date.now()
  for (var i = 0; i < newFacts.length; i++) {
    var f = newFacts[i]
    var kind = _normFactKind(f)
    var theme = f.theme || 'general'
    var text = f.text || ''
    if (!text) continue

    // 规则 1：同 text 已存在 → 刷新时间，kind 允许从 general 升级
    var sameText = null
    for (var j = 0; j < p.facts.length; j++) {
      if (p.facts[j].text === text) { sameText = p.facts[j]; break }
    }
    if (sameText) {
      sameText.at = f.at || now
      if (kind !== 'general' && sameText.kind === 'general') sameText.kind = kind
      // mastered 覆盖同 theme 的 weakness（已掌握即不再是薄弱点）
      if (kind === 'mastered') _dropWeaknessByTheme(p, theme)
      continue
    }

    // 规则 2：同 kind+theme 已存在 → 用新信息覆盖
    var sameSlot = null
    for (var k = 0; k < p.facts.length; k++) {
      if (p.facts[k].kind === kind && p.facts[k].theme === theme) { sameSlot = p.facts[k]; break }
    }
    if (sameSlot) {
      sameSlot.text = text
      sameSlot.at = f.at || now
      if (kind === 'mastered') _dropWeaknessByTheme(p, theme)
      continue
    }

    // 规则 3：新增
    p.facts.push({ kind: kind, theme: theme, text: text, at: f.at || now })
    if (kind === 'mastered') _dropWeaknessByTheme(p, theme)
  }
  // 控制规模：facts 也限长（保留最近 ~50 条）
  if (p.facts.length > 50) p.facts = p.facts.slice(p.facts.length - 50)
  saveCoachProfile(p)
  return p.facts
}

/** ★ 结构化档案上下文：把长期档案按 kind 分节整理成文本，供整份拼接喂给大模型（伪进化） */
function getProfileContext(facts, recentResults, grammarHints) {
  var list = facts || getFacts()
  var results = recentResults || getRecentResults()
  var hints = grammarHints || []
  var arr = []

  // 1) 身份 / 目标 / 偏好 / 已掌握 / 薄弱点 分节（每节最多 3 条，控制 token）
  var sections = {}
  for (var i = 0; i < list.length; i++) {
    var f = list[i]
    var k = _normFactKind(f)
    if (!sections[k]) sections[k] = []
    sections[k].push(f)
  }
  var labels = { identity: '身份/基本情况', goal: '目标', preference: '偏好', mastered: '已掌握项', weakness: '薄弱点', general: '其他' }
  var order = ['identity', 'goal', 'preference', 'mastered', 'weakness', 'general']
  for (var o = 0; o < order.length; o++) {
    var sec = sections[order[o]]
    if (!sec || !sec.length) continue
    arr.push('【' + (labels[order[o]] || order[o]) + '】')
    for (var s = 0; s < Math.min(sec.length, 3); s++) {
      arr.push('- [' + (sec[s].theme || '') + '] ' + sec[s].text)
    }
  }

  // 2) 近期练习结果（环形缓冲，展示最近 10 条）
  if (results.length) {
    arr.push('【近期练习结果】')
    for (var r = 0; r < Math.min(results.length, 10); r++) {
      var it = results[r]
      var wrong = Array.isArray(it.wrongWords) ? it.wrongWords.join(',') : ''
      arr.push((r + 1) + '. 语法点=' + (it.grammar || '未知') + ' 正确率=' + Math.round((it.rate || 0) * 100) + '% 错词=' + wrong)
    }
  }

  // 3) 语法弱项提示（练习正确率 <70%）
  for (var h = 0; h < hints.length; h++) {
    if (!hints[h]) continue
    arr.push('- 弱项提示 ' + (hints[h].grammar || '') + ' 正确率 ' + (hints[h].rate || 0) + '%')
  }

  return arr.join('\n')
}

module.exports = {
  USER_PROFILE_KEY: USER_PROFILE_KEY,
  COACH_PROFILE_KEY: COACH_PROFILE_KEY,
  RECENT_RESULTS_CAP: RECENT_RESULTS_CAP,
  getUserProfile: getUserProfile,
  saveUserProfile: saveUserProfile,
  isOnboarded: isOnboarded,
  getCoachProfile: getCoachProfile,
  saveCoachProfile: saveCoachProfile,
  getRecentResults: getRecentResults,
  getFacts: getFacts,
  addRecentResult: addRecentResult,
  addFacts: addFacts,
  getProfileContext: getProfileContext,
  seedProfileFromOnboarding: seedProfileFromOnboarding,
  FACT_KINDS: FACT_KINDS
}
