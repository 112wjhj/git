/**
 * 学习画像聚合（学习伙伴）
 * ─────────────────────────────
 * 把分散在各处的数据聚合成一份结构化 JSON，喂给教练云函数。
 * 数据来源：
 *   - dataManager：当前词库进度 / 打卡 / 计划 / 生词 / 标记词
 *   - coachProfile：身份画像(userProfile) + 长期档案(recentResults/facts)
 *
 * 纯本地聚合，不写存储；空数据（未 onboarding / 无记录）一律给默认空值，
 * 保证云函数侧可优雅降级。
 */

var dataManager = require('./dataManager')
var coachProfile = require('./coachProfile')
var wordBanks = require('./wordBanks')

// 统计七遍 stage 分布：已学(stage>0) / 已掌握(stage>=7)
function _countStages(progress) {
  var counts = {}
  var learned = 0
  var mastered = 0
  for (var wid in progress) {
    var st = (progress[wid] && progress[wid].stage) || 0
    counts[st] = (counts[st] || 0) + 1
    if (st > 0) learned++
    if (st >= 7) mastered++
  }
  return { counts: counts, learned: learned, mastered: mastered }
}

// 从 recentResults（cloze 回灌）估算语法正确率，低于阈值则列入弱项提示
function _estimateGrammarHints(recentResults) {
  var hints = []
  var stat = {}
  for (var i = 0; i < recentResults.length; i++) {
    var r = recentResults[i]
    if (!r || !r.grammar) continue
    if (!stat[r.grammar]) stat[r.grammar] = { n: 0, sum: 0 }
    stat[r.grammar].n++
    stat[r.grammar].sum += (r.rate || 0)
  }
  for (var g in stat) {
    var avg = stat[g].n ? stat[g].sum / stat[g].n : 0
    if (avg < 0.7) {
      hints.push({ grammar: g, rate: Math.round(avg * 100), sample: stat[g].n })
    }
  }
  return hints
}

/**
 * 聚合当前完整画像（供云函数）。
 * @returns {object} 结构化画像
 */
function buildProfile() {
  var bankId = dataManager.getCurrentBankId() || ''

  // ★ 跨词库聚合：遍历所有词库（内置 + 自定义），避免只看当前词库导致画像片面
  var learned = 0
  var mastered = 0
  var unknownCount = 0
  var markedCount = 0
  var stageCounts = {}
  var banks = []
  try { banks = wordBanks.getBankList() || [] } catch (e) { banks = [] }
  var bankIds = {}
  banks.forEach(function (b) { if (b && b.id) bankIds[b.id] = true })
  // 兜底：当前词库一定参与聚合
  if (bankId && !bankIds[bankId]) banks.push({ id: bankId })

  banks.forEach(function (b) {
    if (!b || !b.id) return
    var p = dataManager.getProgress(b.id) || {}
    var st = _countStages(p)
    learned += st.learned
    mastered += st.mastered
    for (var s in st.counts) stageCounts[s] = (stageCounts[s] || 0) + st.counts[s]
    try { unknownCount += (dataManager.getUnknownWords(b.id) || []).length } catch (e) {}
    try { markedCount += (dataManager.getMarkedWords(b.id) || []).length } catch (e) {}
  })

  var streak = dataManager.getStreakInfo(bankId)
  var plan = bankId ? dataManager.getStudyPlan(bankId) : null

  var recentResults = coachProfile.getRecentResults()
  var facts = coachProfile.getFacts()
  var userProfile = coachProfile.getUserProfile() || {}

  var grammarHints = _estimateGrammarHints(recentResults)

  // 注：语法课程体系深度（GRAMMAR_MAP.depth）可在此扩展，目前先以回灌数据估算
  return {
    identity: {
      stage: userProfile.stage || '',
      purpose: userProfile.purpose || '',
      painPoints: userProfile.painPoints || '',
      goal: userProfile.goal || ''
    },
    metrics: {
      bankId: bankId,
      bankCount: banks.length,
      learned: learned,
      mastered: mastered,
      stageCounts: stageCounts,
      streakDays: streak.streakDays || 0,
      dailyGoal: plan ? (plan.dailyGoal || 0) : 0,
      unknownCount: unknownCount,
      markedCount: markedCount
    },
    recentResults: recentResults,
    facts: facts,
    grammarHints: grammarHints
  }
}

module.exports = {
  buildProfile: buildProfile
}
