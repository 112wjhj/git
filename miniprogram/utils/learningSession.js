/**
 * 学习流管理 — 创建/读取/更新/保存
 * ─────────────────────────────
 * ★ 一个学习流 = 5步：AI短文→精读→完形填空→造句→对话
 * ★ 存储 key：learning_sessions_{bankId}
 * ★ 数据结构：数组，每个元素是一个学习流
 */

var STORAGE_PREFIX = 'learning_sessions_'

function getKey(bankId) {
  return STORAGE_PREFIX + bankId
}

/** 获取所有学习流 */
function getSessions(bankId) {
  try {
    var list = wx.getStorageSync(getKey(bankId)) || []
    // 按创建时间倒序（最新在前）
    list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
    return list
  } catch (e) {
    return []
  }
}

/** 获取当前未完成的学习流（取第一个 in_progress） */
function getCurrentSession(bankId) {
  var list = getSessions(bankId)
  for (var i = 0; i < list.length; i++) {
    if (list[i].status === 'in_progress') return list[i]
  }
  return null
}

/** 创建新学习流 */
function createSession(bankId) {
  var session = {
    sessionId: 'ls_' + Date.now(),
    bankId: bankId,
    status: 'in_progress',
    currentStep: 1,
    article: null,
    notes: {},
    cloze: { completed: false, sets: [] },
    sentence: { completed: false, challenges: [] },
    dialogue: { completed: false, history: [] },
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
  _saveSession(bankId, session)
  console.log('[learningSession] 创建学习流:', session.sessionId)
  return session
}

/** 更新学习流（合并字段并保存） */
function updateSession(bankId, sessionId, updates) {
  var list = getSessions(bankId)
  for (var i = 0; i < list.length; i++) {
    if (list[i].sessionId === sessionId) {
      Object.assign(list[i], updates)
      list[i].updatedAt = Date.now()
      break
    }
  }
  try { wx.setStorageSync(getKey(bankId), list) } catch (e) {}
  console.log('[learningSession] 更新学习流:', sessionId, '| 步骤:', updates.currentStep || '?')
}

/** 保存文章到学习流（第1步完成） */
function saveArticle(bankId, sessionId, article) {
  updateSession(bankId, sessionId, {
    article: {
      title: article.title || '',
      content: article.content || '',
      sentences: article.sentences || [],
      coreWords: article.coreWords || [],
      usedWords: article.usedWords || [],
      grammarHighlights: article.grammarHighlights || [],
      tenseHighlights: article.tenseHighlights || [],
      sentencePatterns: article.sentencePatterns || []
    },
    currentStep: 2
  })
}

/** 保存笔记到学习流（第2步完成） */
function saveNotes(bankId, sessionId, notes) {
  updateSession(bankId, sessionId, {
    notes: notes,
    currentStep: 3
  })
}

/** 保存完形填空结果（第3步完成） */
function saveCloze(bankId, sessionId, clozeData) {
  updateSession(bankId, sessionId, {
    cloze: { completed: true, sets: clozeData || [] },
    currentStep: 4
  })
}

/** 保存造句结果（第4步完成） */
function saveSentence(bankId, sessionId, sentenceData) {
  updateSession(bankId, sessionId, {
    sentence: { completed: true, challenges: sentenceData || [] },
    currentStep: 5
  })
}

/** 完成学习流（第5步完成） */
function completeSession(bankId, sessionId) {
  updateSession(bankId, sessionId, {
    dialogue: { completed: true },
    status: 'completed',
    currentStep: 5,
    completedAt: Date.now()
  })
  console.log('[learningSession] 学习流完成:', sessionId)
}

/** 获取步骤名称 */
function getStepName(step) {
  var names = ['', 'AI 短文', '精读', '完形填空', '造句挑战', '情景对话']
  return names[step] || ''
}

/** 获取步骤页面路径 */
function getStepPage(step) {
  var pages = ['', '/pages/practice-article/practice-article', '/pages/practice-article/practice-article', '/pages/practice-cloze/practice-cloze', '', '']
  return pages[step] || ''
}

/** 内部：保存单个 session（创建时用） */
function _saveSession(bankId, session) {
  var list = getSessions(bankId)
  list.unshift(session)
  try { wx.setStorageSync(getKey(bankId), list) } catch (e) {}
}

module.exports = {
  getSessions: getSessions,
  getCurrentSession: getCurrentSession,
  createSession: createSession,
  updateSession: updateSession,
  saveArticle: saveArticle,
  saveNotes: saveNotes,
  saveCloze: saveCloze,
  saveSentence: saveSentence,
  completeSession: completeSession,
  getStepName: getStepName,
  getStepPage: getStepPage
}
