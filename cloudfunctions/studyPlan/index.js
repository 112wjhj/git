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
      case 'getStatus':
        return await getStatus(openid)
      case 'initPlan':
        return await initPlan(openid, event)
      case 'getTodayTasks':
        return await getTodayTasks(openid)
      case 'getPartWords':
        return await getPartWords(openid, event.partIndex)
      case 'getReviewWords':
        return await getReviewWords(openid, event)
      case 'completeSession':
        return await completeSession(openid, event)
      case 'recordReview':
        return await recordReview(openid, event)
      case 'getStats':
        return await getStats(openid)
      default:
        return { code: -1, message: `未知类型: ${type}` }
    }
  } catch (err) {
    console.error('studyPlan error:', err)
    return { code: -1, message: err.message }
  }
}

// ===== 获取学习状态 =====
async function getStatus(openid) {
  const res = await db.collection('user_study')
    .where({ _openid: openid })
    .get()
  return { code: 0, data: res.data[0] || null }
}

// ===== 初始化学习计划 =====
async function initPlan(openid, event) {
  const { bankId, bankName, totalWords, knownIds, unknownIds } = event

  // 删除旧计划
  await db.collection('user_study').where({ _openid: openid }).remove()
  await db.collection('word_progress').where({ _openid: openid }).remove()
  await db.collection('study_sessions').where({ _openid: openid }).remove()

  // 将未知词分成 10 份
  const partsCount = 10
  const wordsPerPart = Math.ceil(unknownIds.length / partsCount)
  const parts = []

  for (let i = 0; i < partsCount; i++) {
    const start = i * wordsPerPart
    const end = start + wordsPerPart
    const partWordIds = unknownIds.slice(start, end)
    if (partWordIds.length > 0) {
      parts.push({
        index: i + 1,
        wordIds: partWordIds,
        status: 'pending'
      })
    }
  }

  // 创建用户学习计划
  const studyData = {
    _openid: openid,
    bankId,
    bankName,
    totalWords,
    knownWords: knownIds.length,
    remainingWords: unknownIds.length,
    parts,
    currentPart: 0,
    partCount: parts.length,
    startDate: db.serverDate(),
    createdAt: db.serverDate(),
    updatedAt: db.serverDate()
  }

  const studyRes = await db.collection('user_study').add({ data: studyData })
  const studyId = studyRes._id

  // 为每个未知词创建进度记录（stage=0，待学习）
  const progressTasks = []
  unknownIds.forEach(wordId => {
    progressTasks.push(
      db.collection('word_progress').add({
        data: {
          _openid: openid,
          studyId,
          wordId,
          stage: 0,
          partIndex: -1, // 稍后更新
          learnedAt: null,
          nextReviewAt: null,
          createdAt: db.serverDate(),
          updatedAt: db.serverDate()
        }
      })
    )
  })

  // 分批写入（云数据库单次写入有限制）
  const batchSize = 100
  for (let i = 0; i < progressTasks.length; i += batchSize) {
    await Promise.all(progressTasks.slice(i, i + batchSize))
  }

  // 更新 partIndex
  for (const part of parts) {
    for (const wordId of part.wordIds) {
      await db.collection('word_progress').where({
        _openid: openid,
        wordId
      }).update({
        data: { partIndex: part.index }
      })
    }
  }

  return { code: 0, message: '学习计划初始化成功', studyId }
}

// ===== 获取今日任务 =====
async function getTodayTasks(openid) {
  const studyRes = await db.collection('user_study')
    .where({ _openid: openid })
    .get()
  const study = studyRes.data[0]
  if (!study) return { code: 0, data: [] }

  const tasks = []
  const now = new Date()

  // 1. 新学任务：当前未完成的份
  const currentPart = study.currentPart || 0
  if (currentPart < study.partCount) {
    const nextPart = study.parts[currentPart]
    if (nextPart && nextPart.status !== 'completed') {
      tasks.push({
        type: 'learn',
        part: nextPart.index,
        title: `学习第 ${nextPart.index} 份`,
        wordCount: nextPart.wordIds.length,
        icon: '📖',
        iconClass: 'learn',
        completed: false
      })
    }
  }

  // 2. 复习任务：检查每份的到期复习
  const progressRes = await db.collection('word_progress')
    .where({ _openid: openid })
    .get()
  const progresses = progressRes.data

  // 按 reviewType 聚合到期复习
  const reviewMap = {
    '12h': { title: '12小时复习', count: 0, parts: new Set() },
    '48h': { title: '48小时复习', count: 0, parts: new Set() },
    '96h': { title: '96小时复习', count: 0, parts: new Set() },
    '192h': { title: '192小时复习', count: 0, parts: new Set() }
  }

  // 3. 检查未来复习（未到时间但已排期）
  let upcomingReviewAt = null
  let upcomingCount = 0

  progresses.forEach(p => {
    // 到期复习（stage 2-5，nextReviewAt <= now）
    if (p.stage >= 2 && p.stage < 6 && p.nextReviewAt) {
      const reviewTime = new Date(p.nextReviewAt)
      if (reviewTime <= now) {
        let type
        if (p.stage === 2) type = '12h'
        else if (p.stage === 3) type = '48h'
        else if (p.stage === 4) type = '96h'
        else if (p.stage === 5) type = '192h'

        if (type && reviewMap[type]) {
          reviewMap[type].count++
          reviewMap[type].parts.add(p.partIndex)
        }
      }
    }

    // 将来复习（stage 1，nextReviewAt > now）
    if (p.stage === 1 && p.nextReviewAt && new Date(p.nextReviewAt) > now) {
      if (!upcomingReviewAt || new Date(p.nextReviewAt) < new Date(upcomingReviewAt)) {
        upcomingReviewAt = p.nextReviewAt
      }
      upcomingCount++
    }
  })

  Object.entries(reviewMap).forEach(([type, info]) => {
    if (info.count > 0) {
      tasks.push({
        type: 'review',
        reviewType: type,
        part: Array.from(info.parts)[0],
        title: info.title,
        wordCount: info.count,
        icon: '🔄',
        iconClass: 'review',
        completed: false
      })
    }
  })

  // 4. 即将到来的复习（未到时间，作为提醒展示）
  if (upcomingCount > 0) {
    const hoursFromNow = Math.round((new Date(upcomingReviewAt) - now) / 3600000)
    tasks.push({
      type: 'upcoming',
      title: `${hoursFromNow} 小时后复习`,
      wordCount: upcomingCount,
      icon: '⏰',
      iconClass: 'upcoming',
      completed: false,
      reviewAt: upcomingReviewAt
    })
  }

  return { code: 0, data: tasks }
}

// ===== 获取某份单词 =====
async function getPartWords(openid, partIndex) {
  const progressRes = await db.collection('word_progress')
    .where({
      _openid: openid,
      partIndex
    })
    .get()

  const wordIds = progressRes.data.map(p => p.wordId)
  if (wordIds.length === 0) return { code: 0, data: [] }

  // 从 words 集合获取单词详情
  const wordsRes = await db.collection('words')
    .where({ _id: _.in(wordIds) })
    .get()

  return { code: 0, data: wordsRes.data }
}

// ===== 获取复习单词 =====
async function getReviewWords(openid, event) {
  const { reviewType, partIndex } = event

  // 计算对应 stage
  const stageMap = { '12h': 2, '48h': 3, '96h': 4, '192h': 5 }
  const stage = stageMap[reviewType]
  if (stage === undefined) return { code: 0, data: [] }

  const now = new Date()
  const query = {
    _openid: openid,
    stage
  }
  if (partIndex) query.partIndex = partIndex

  const progressRes = await db.collection('word_progress')
    .where(query)
    .get()

  // 过滤出已到期的
  const dueWords = progressRes.data.filter(p => {
    return p.nextReviewAt && new Date(p.nextReviewAt) <= now
  })

  const wordIds = dueWords.map(p => p.wordId)
  if (wordIds.length === 0) return { code: 0, data: [] }

  const wordsRes = await db.collection('words')
    .where({ _id: _.in(wordIds) })
    .get()

  return { code: 0, data: wordsRes.data }
}

// ===== 完成学习会话 =====
async function completeSession(openid, event) {
  const { part, type, words, completed } = event

  const sessionData = {
    _openid: openid,
    partIndex: part,
    sessionType: type,
    wordsStudied: words ? words.length : 0,
    completed: completed || false,
    createdAt: db.serverDate()
  }

  const res = await db.collection('study_sessions').add({ data: sessionData })

  // 更新单词进度
  if (words && words.length > 0) {
    for (const word of words) {
      const progressRes = await db.collection('word_progress')
        .where({ _openid: openid, wordId: word._id })
        .get()
      const prog = progressRes.data[0]
      if (prog) {
        const newStage = Math.min(prog.stage + 1, 6)
        const now = new Date()
        const learnedAt = prog.learnedAt || now

        // 计算下次复习时间
        let nextReviewAt = null
        // 初始学习完成后，立即排期 12 小时后复习
        if (newStage === 1 && type === 'initial') {
          nextReviewAt = new Date(now.getTime() + 12 * 3600 * 1000)
        } else {
          const intervals = {
            2: 12 * 3600 * 1000,
            3: 48 * 3600 * 1000,
            4: 96 * 3600 * 1000,
            5: 192 * 3600 * 1000
          }
          if (newStage >= 2 && newStage < 6) {
            nextReviewAt = new Date(learnedAt.getTime() + (intervals[newStage] || 0))
          }
        }

        await db.collection('word_progress').doc(prog._id).update({
          data: {
            stage: newStage,
            learnedAt: prog.learnedAt || learnedAt,
            nextReviewAt,
            updatedAt: db.serverDate()
          }
        })
      }
    }
  }

  // 如果是初始学习完成，更新 user_study 的 currentPart
  if (completed && type === 'initial') {
    await db.collection('user_study')
      .where({ _openid: openid })
      .update({
        data: {
          currentPart: part,
          updatedAt: db.serverDate()
        }
      })
  }

  return { code: 0, sessionId: res._id }
}

// ===== 记录单个单词复习 =====
async function recordReview(openid, event) {
  const { wordId, reviewType, remembered } = event

  const progressRes = await db.collection('word_progress')
    .where({ _openid: openid, wordId })
    .get()
  const prog = progressRes.data[0]
  if (!prog) return { code: -1, message: '进度记录不存在' }

  if (remembered) {
    // 记对了 → 推进 stage
    const newStage = Math.min(prog.stage + 1, 6)
    const learnedAt = prog.learnedAt || new Date()
    let nextReviewAt = null

    const intervals = {
      2: 12 * 3600 * 1000,
      3: 48 * 3600 * 1000,
      4: 96 * 3600 * 1000,
      5: 192 * 3600 * 1000
    }
    if (newStage >= 2 && newStage < 6) {
      nextReviewAt = new Date(learnedAt.getTime() + (intervals[newStage] || 0))
    }

    await db.collection('word_progress').doc(prog._id).update({
      data: {
        stage: newStage,
        learnedAt,
        nextReviewAt,
        updatedAt: db.serverDate()
      }
    })
  } else {
    // 忘了 → 不推进 stage，但延长一点点下次复习时间（1小时后）
    const nextReviewAt = new Date(Date.now() + 3600 * 1000)
    await db.collection('word_progress').doc(prog._id).update({
      data: {
        nextReviewAt,
        updatedAt: db.serverDate()
      }
    })
  }

  return { code: 0 }
}

// ===== 统计数据 =====
async function getStats(openid) {
  const studyRes = await db.collection('user_study')
    .where({ _openid: openid })
    .get()
  const study = studyRes.data[0]
  if (!study) return { code: 0, data: null }

  const progressRes = await db.collection('word_progress')
    .where({ _openid: openid })
    .get()
  const progresses = progressRes.data

  const stageCounts = {}
  for (let i = 0; i <= 6; i++) stageCounts[i] = 0
  progresses.forEach(p => { stageCounts[p.stage] = (stageCounts[p.stage] || 0) + 1 })

  const mastered = stageCounts[6] || 0
  const pending = stageCounts[0] || 0  // stage 0 尚未开始学习
  const learning = (study.remainingWords || 0) - mastered - pending
  const total = study.remainingWords || 1

  const startDate = study.startDate ? new Date(study.startDate) : new Date()
  const today = new Date()
  const diffDays = Math.floor((today - startDate) / (24 * 3600 * 1000)) + 1

  const sessionsRes = await db.collection('study_sessions')
    .where({ _openid: openid })
    .count()

  const stages = [
    { stage: 0, name: '初始学习', count: pending },
    { stage: 1, name: '微复习', count: stageCounts[1] || 0 },
    { stage: 2, name: '30分钟总复习', count: stageCounts[2] || 0 },
    { stage: 3, name: '12小时复习', count: stageCounts[3] || 0 },
    { stage: 4, name: '48小时复习', count: stageCounts[4] || 0 },
    { stage: 5, name: '96小时复习', count: stageCounts[5] || 0 },
    { stage: 6, name: '已掌握 ✓', count: mastered }
  ]

  const maxCount = Math.max(...stages.map(s => s.count), 1)

  return {
    code: 0,
    data: {
      totalDays: diffDays,
      masteredWords: mastered,
      learningWords: learning > 0 ? learning : 0,
      pendingWords: pending,
      totalReviews: sessionsRes.total,
      bankName: study.bankName || '',
      totalPercent: Math.round((mastered / total) * 100),
      stages: stages.map(s => ({ ...s, percent: Math.round((s.count / maxCount) * 100) })),
      schedule: await getWeeklySchedule(study, openid)
    }
  }
}

async function getWeeklySchedule(study, openid) {
  const schedule = []
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (let i = 0; i < 7; i++) {
    const date = new Date(today)
    date.setDate(date.getDate() + i)
    const dateStr = `${date.getMonth() + 1}/${date.getDate()}`
    schedule.push({ date: dateStr, count: 0 })
  }

  try {
    const progressRes = await db.collection('word_progress')
      .where({ _openid: openid, stage: _.gte(2).lt(6) })
      .get()

    ;(progressRes.data || []).forEach(p => {
      if (p.nextReviewAt) {
        const reviewDate = new Date(p.nextReviewAt)
        reviewDate.setHours(0, 0, 0, 0)
        const diffDays = Math.floor((reviewDate - today) / (24 * 3600 * 1000))
        if (diffDays >= 0 && diffDays < 7) {
          schedule[diffDays].count++
        }
      }
    })
  } catch (e) {
    // 静默失败
  }

  return schedule
}
