const cloud = require('wx-server-sdk')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const _ = db.command

exports.main = async (event) => {
  const { type } = event
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID

  try {
    switch (type) {
      case 'overview':
        return await getOverview(openid)
      case 'timeline':
        return await getTimeline(openid, event.days)
      default:
        return { code: -1, message: `未知类型: ${type}` }
    }
  } catch (err) {
    return { code: -1, message: err.message }
  }
}

async function getOverview(openid) {
  // 获取学习计划
  const studyRes = await db.collection('user_study')
    .where({ _openid: openid })
    .get()
  const study = studyRes.data[0]

  if (!study) {
    return { code: 0, data: null }
  }

  // 获取进度统计
  const progressRes = await db.collection('word_progress')
    .where({ _openid: openid })
    .get()
  const progresses = progressRes.data

  const stageCounts = {}
  for (let i = 0; i <= 6; i++) stageCounts[i] = 0

  progresses.forEach(p => {
    stageCounts[p.stage] = (stageCounts[p.stage] || 0) + 1
  })

  const mastered = stageCounts[6] || 0
  const learning = (stageCounts[0] || 0) + (stageCounts[1] || 0) + (stageCounts[2] || 0) +
    (stageCounts[3] || 0) + (stageCounts[4] || 0) + (stageCounts[5] || 0)
  const total = study.totalWords || 0

  // 计算天数
  const startDate = study.startDate ? new Date(study.startDate) : new Date()
  const today = new Date()
  const diffDays = Math.floor((today - startDate) / (24 * 3600 * 1000)) + 1

  // 获取会话次数
  const sessionsRes = await db.collection('study_sessions')
    .where({ _openid: openid })
    .count()

  const stages = [
    { stage: 0, name: '初始学习', count: stageCounts[0] || 0 },
    { stage: 1, name: '微复习', count: stageCounts[1] || 0 },
    { stage: 2, name: '30分钟总复习', count: stageCounts[2] || 0 },
    { stage: 3, name: '12小时复习', count: stageCounts[3] || 0 },
    { stage: 4, name: '48小时复习', count: stageCounts[4] || 0 },
    { stage: 5, name: '96小时复习', count: stageCounts[5] || 0 },
    { stage: 6, name: '已掌握 ✓', count: mastered }
  ]

  const maxCount = Math.max(...stages.map(s => s.count), 1)
  stages.forEach(s => { s.percent = Math.round((s.count / maxCount) * 100) })

  return {
    code: 0,
    data: {
      totalDays: diffDays,
      masteredWords: mastered,
      learningWords: learning,
      totalReviews: sessionsRes.total,
      bankName: study.bankName || '',
      totalPercent: total > 0 ? Math.round((mastered / total) * 100) : 0,
      stages
    }
  }
}

async function getTimeline(openid, days = 7) {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  const res = await db.collection('study_sessions')
    .where({
      _openid: openid,
      createdAt: _.gte(startDate)
    })
    .orderBy('createdAt', 'asc')
    .get()

  // 按日期聚合
  const timeline = {}
  res.data.forEach(session => {
    const dateStr = session.createdAt.toISOString().slice(0, 10)
    if (!timeline[dateStr]) timeline[dateStr] = { date: dateStr, count: 0, words: 0 }
    timeline[dateStr].count++
    timeline[dateStr].words += session.wordsStudied || 0
  })

  return {
    code: 0,
    data: Object.values(timeline).sort((a, b) => a.date.localeCompare(b.date))
  }
}
