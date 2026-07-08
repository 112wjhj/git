/**
 * 词库温和推荐
 * 用户完成一套词库后，推荐下一套，话术偏向鼓励、不制造压力
 */
const wordBanks = require('../services/wordBanks')
const dataManager = require('../services/dataManager')

/** 关联词库推荐映射 */
const RELATED_MAP = {
  cet4: 'cet6',
  cet6: 'ky',
  ky: 'ielts',
  gaokao: 'cet4',
  zhongkao: 'gaokao',
  b1: 'b2',
  b2: 'c1',
  c1: 'c2',
  zhuansi: 'zhuanba',
  ielts: 'toefl',
  xiaoxue: 'zhongkao',
  gaozhikao: 'zhuanshengben'
}

/** 温和鼓励文案池 */
const ENCOURAGEMENTS = [
  '连续 17 天，你做到了。这份坚持本身，已经比任何一个单词都珍贵。',
  '语言是慢慢长在身体里的东西，你已经给了它最好的土壤。',
  '停下来喘口气，大脑需要时间把知识从「记住」变成「本能」。',
  '不需要立刻开始下一本。先感受一下完成一本词库的成就感吧。',
  '十七天，七遍词，你已经走完了最难的那一段路。慢慢来，反而比较快。',
  '背完一整本词库的人，已经比 99% 的人厉害了。先为自己骄傲一会儿。',
  '休息不是偷懒，是让记忆扎根的过程。等你准备好了，再出发也不迟。'
]

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

/**
 * 获取推荐数据
 * @returns {Object|null} 推荐对象，含 completedBank、suggestedBank、message，无推荐时返回 null
 */
function getRecommendation() {
  const allPlans = dataManager.getAllStudyPlans()
  const studiedIds = new Set(allPlans.map(p => p.bankId))
  const allBanks = wordBanks.getBankList()

  // 找到已完成的词库
  const completed = allPlans.filter(p => p.plan.currentPart > p.plan.partCount)
  if (completed.length === 0) return null

  // 找到未开始的词库
  const unstudied = allBanks.filter(b => !studiedIds.has(b.id))
  if (unstudied.length === 0) return null

  // 优先推荐关联词库
  let suggested = null
  for (const cb of completed) {
    const related = RELATED_MAP[cb.bankId]
    if (related) {
      const match = unstudied.find(b => b.id === related)
      if (match) { suggested = match; break }
    }
  }
  if (!suggested) {
    suggested = unstudied[0]
  }

  const lastCompleted = completed[completed.length - 1]

  return {
    completedBankId: lastCompleted.bankId,
    completedBankName: lastCompleted.plan.bankName,
    suggestedBankId: suggested.id,
    suggestedBankName: suggested.name,
    suggestedCount: suggested.count,
    message: pick(ENCOURAGEMENTS)
  }
}

module.exports = { getRecommendation }
