/**
 * 开发者调试工具 — 用于测试"AI 单词详解"功能
 *
 * ★ 上线前将 app.globalData.DEBUG_MODE 改为 false 即可完全禁用
 */

/** 从当前词库随机取 N 个单词 */
function _pickRandomWords(count) {
  try {
    const dataManager = require('../services/dataManager')
    const bankId = dataManager.getCurrentBankId()
    // 从缓存词库读取（★ 大词库分块存储，走 bankStorage）
    const bank = require('./bankStorage').readBank(bankId)
    if (bank) {
      if (bank && bank.words) {
        const pool = bank.words.slice()
        // Fisher-Yates 洗牌
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]]
        }
        return pool.slice(0, count).map(function (w) {
          return { word: w.word, meaning: w.meaning || '', _debug: true }
        })
      }
    }
  } catch (e) { }
  return []
}

/** ★ 从标记难词池抽取（优先 qb_ai_pending_words，不足补词库随机），支持排除已展示词 */
function _pickMarkedWords(count, exclude) {
  var excludeSet = {}
  ;(exclude || []).forEach(function (w) { if (w) excludeSet[w.toLowerCase()] = true })
  var pool = []
  try {
    var pending = wx.getStorageSync('qb_ai_pending_words')
    if (pending && Array.isArray(pending)) {
      pending.forEach(function (w) {
        if (w && w.word && !excludeSet[w.word.toLowerCase()]) {
          pool.push({ word: w.word, meaning: w.meaning || '' })
        }
      })
    }
  } catch (e) {}
  // 不足则从词库随机补
  if (pool.length < count) {
    var random = _pickRandomWords(count * 2)
    random.forEach(function (w) {
      if (w && w.word && !excludeSet[w.word.toLowerCase()] && !pool.find(function (p) { return p.word === w.word })) {
        pool.push(w)
      }
    })
  }
  // 洗牌取 count 个
  for (var i = pool.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1))
    var t = pool[i]; pool[i] = pool[j]; pool[j] = t
  }
  return pool.slice(0, count)
}

/** 模拟少量标记（5 个） */
function simulateFewMarks() {
  const words = _pickRandomWords(5)
  const marked = words.map(function (w, i) {
    return { word: w.word, meaning: w.meaning, markCount: Math.floor(Math.random() * 5) + 1, _debug: true }
  })
  try { wx.setStorageSync('qb_ai_pending_words', marked) } catch (e) { }
  wx.showToast({ title: '已写入 5 个测试标记词', icon: 'success' })
  return marked
}

/** 模拟大量标记（25 个，前 8 个高标记次数） */
function simulateManyMarks() {
  const words = _pickRandomWords(25)
  const marked = words.map(function (w, i) {
    return {
      word: w.word, meaning: w.meaning,
      markCount: i < 8 ? Math.floor(Math.random() * 5) + 4 : Math.floor(Math.random() * 3) + 1,
      _debug: true
    }
  })
  try { wx.setStorageSync('qb_ai_pending_words', marked) } catch (e) { }
  wx.showToast({ title: '已写入 25 个测试标记词', icon: 'success' })
  return marked
}

/** 模拟无标记（清空 pending） */
function simulateNone() {
  try { wx.removeStorageSync('qb_ai_pending_words') } catch (e) { }
  wx.showToast({ title: '已清空标记词（模拟无标记）', icon: 'success' })
}

/** 清空所有 _debug 测试数据 */
function clearDebugData() {
  let cleared = 0
  // 清空 pending
  try {
    const pending = wx.getStorageSync('qb_ai_pending_words')
    if (pending && Array.isArray(pending)) {
      const filtered = pending.filter(function (w) { return !w._debug })
      if (filtered.length !== pending.length) {
        cleared += pending.length - filtered.length
        wx.setStorageSync('qb_ai_pending_words', filtered)
      }
    }
  } catch (e) { }

  // 清空进度中的 debug 标记
  try {
    const info = wx.getStorageInfoSync()
    const keys = info.keys || []
    const bankStorage = require('./bankStorage')
    for (const k of keys) {
      if (k.startsWith('qb_progress_') && !/__\d+$/.test(k)) {
        // ★ P1-5：进度可能分块存储，统一走 readChunked/writeChunked
        const progress = bankStorage.readChunked(k)
        if (progress && typeof progress === 'object') {
          let modified = false
          Object.keys(progress).forEach(function (wid) {
            if (progress[wid]._debug) {
              delete progress[wid]
              modified = true
              cleared++
            }
          })
          if (modified) bankStorage.writeChunked(k, progress)
        }
      }
    }
  } catch (e) { }

  wx.showToast({ title: '测试数据已清空（' + cleared + ' 条）', icon: 'success' })
}

/** 查看今日标记单词（控制台打印） */
function showMarkedWords() {
  const result = { debug: [], real: [] }
  try {
    const pending = wx.getStorageSync('qb_ai_pending_words')
    if (pending && Array.isArray(pending)) {
      pending.forEach(function (w) {
        const item = { word: w.word, meaning: w.meaning || '', markCount: w.markCount || 1 }
        if (w._debug) result.debug.push(item)
        else result.real.push(item)
      })
    }
  } catch (e) { }
  console.log('========== 今日标记单词 ==========')
  console.log('测试数据 (' + result.debug.length + ' 条):', JSON.stringify(result.debug, null, 2))
  console.log('真实数据 (' + result.real.length + ' 条):', JSON.stringify(result.real, null, 2))
  console.log('===================================')
  wx.showToast({ title: '已打印到控制台（' + (result.debug.length + result.real.length) + ' 条）', icon: 'none' })
}

/** 强制生成详解（跳过所有限制） */
function forceGenerate() {
  try {
    const pending = wx.getStorageSync('qb_ai_pending_words')
    const words = (pending && Array.isArray(pending)) ? pending : []
    if (words.length === 0) {
      wx.showToast({ title: '没有标记单词，先生成测试数据', icon: 'none' })
      return
    }
    // 重新写入（触发生成）
    wx.setStorageSync('qb_ai_pending_words', words)
    wx.showToast({ title: '已触发强制生成（' + words.length + ' 词）', icon: 'success' })
    // 导航到学习页面让它检测到 pending
    wx.switchTab({ url: '/pages/index/index' })
  } catch (e) {
    wx.showToast({ title: '操作失败', icon: 'error' })
  }
}

/** 本地演示详解弹窗（不依赖云函数） */
function demoWordDetail() {
  var mockData = [
    { word: 'abandon', meaning: 'v. 放弃；遗弃', root: 'a（到）+ bandon（命令）= "交到别人命令之下" → 引申为"放弃、抛弃"', memoryTip: '🔊 谐音"啊板凳"——想象你扔掉板凳大喊一声，转身就走。这个画面让你永远记住abandon=放弃。', example: 'The sailors had to abandon the sinking ship before it was too late.', exampleZh: '水手们不得不弃船逃生，以免为时已晚。', synonymDiff: 'vs. desert：abandon强调"彻底放弃不再管"；desert强调"背弃职责"。vs. quit：quit更口语化，表示"停止做某事"。', collocations: '① abandon hope 放弃希望\n② abandon oneself to 沉溺于…' },
    { word: 'concept', meaning: 'n. 概念，观念', root: 'con（一起）+ cept（拿）= "把分散的认知拿到一起" → 形成"概念"', memoryTip: '📦 联想：concept就像把散落的积木拼成一个完整模型——大脑把零散信息"拿到一起"，形成清晰概念。', example: 'The concept of artificial intelligence has evolved significantly over the past decade.', exampleZh: '人工智能这一概念在过去十年间发生了巨大演变。', synonymDiff: 'vs. idea：concept更抽象、更理论化；idea更具体、更个人化。vs. notion：notion常指不太准确的理解，concept是经过系统整理的思想。', collocations: '① basic concept 基本概念\n② grasp a concept 理解一个概念' },
    { word: 'persist', meaning: 'v. 坚持；持续存在', root: 'per（贯穿）+ sist（站立）= "从头到尾一直站着" → 引申为"坚持不懈"', memoryTip: '🏃 画面：想象马拉松跑者从起点到终点never sit down，一直"站着"跑完全程——这就是persist的精神。', example: 'Despite numerous setbacks, she persisted in her research and eventually made a breakthrough.', exampleZh: '尽管遭遇无数次挫折，她依然坚持研究，最终取得了突破。', synonymDiff: 'vs. insist：观点上用insist（insist on innocence），行动上用persist（persist in learning）。记住：观点insist，行动persist。', collocations: '① persist in doing sth 坚持做某事\n② if symptoms persist 如果症状持续（医学高频）' },
    { word: 'reluctant', meaning: 'adj. 不情愿的，勉强的', root: 're（向后）+ luct（挣扎）+ ant（…的）= "往后挣扎的" → 不情愿的', memoryTip: '🐴 谐音"驴拉坦克"——你让驴去拉坦克，它拼命往后挣扎。每次看到reluctant就想起那只可怜的驴。', example: 'The company was reluctant to invest in new technology without seeing concrete evidence of its benefits.', exampleZh: '在没有看到具体效益证据前，这家公司不愿投资新技术。', synonymDiff: 'vs. hesitant：reluctant是不愿做、内心抵制；hesitant是想做但犹豫、拿不定主意。如：reluctant to lend money（不愿借钱）vs. hesitant to speak（犹豫要不要说）。', collocations: '① be reluctant to do sth 不情愿做某事\n② a reluctant smile 勉强的微笑' },
    { word: 'brilliant', meaning: 'adj. 明亮的；杰出的，才华横溢的', root: 'brilli（闪耀）+ ant（…的）= "闪闪发光的" → 才智像光一样耀眼', memoryTip: '🎨 谐音"不离颜料"——天才画家时刻不离颜料，每幅画都闪闪发光。brilliant=永远在发光。', example: 'Her brilliant analysis of the data revealed patterns that no one else had noticed.', exampleZh: '她对数据的精彩分析揭示出其他人从未注意到的规律。', synonymDiff: 'vs. excellent：excellent侧重"表现优秀"；brilliant强调"有创造力和智慧闪耀"。vs. outstanding：outstanding侧重"比别人出众"，brilliant更偏内在才智。', collocations: '① a brilliant idea 绝妙的主意\n② absolutely brilliant 极其出色（英式感叹）' },
  ]
  // 写回给调用方（页面）
  return mockData
}

/** 打开单词详解弹窗 */
function openWordDetailDemo(pageInstance) {
  var data = demoWordDetail()
  pageInstance.setData({
    wordDetailOpen: true,
    wordDetailData: data
  })
}

/** ★ 端到端测试：基础三维度（免费）先展示 → 付费判断 → 动态两维度（融入难词组）异步加载 */
async function e2eTestWordDetail(pageInstance, excludeWords) {
  pageInstance._wdCancelled = false  // ★ 重置取消标记（每次生成前清除）
  var membershipService = require('../services/membershipService')
  wx.showLoading({ title: '获取基础详解...' })

  // ★ 从标记难词池抽取 8 个（排除已展示词）
  var words = _pickMarkedWords(8, excludeWords)
  if (words.length === 0) {
    wx.hideLoading()
    wx.showToast({ title: '没有可用的词库数据', icon: 'none' })
    return
  }
  var wordGroup = words.map(function (w) { return w.word })

  // ① 调 aiWordDetail 获取基础三维度（词根/近义词/搭配，免费）
  var baseData
  try {
    var res1 = await wx.cloud.callFunction({
      name: 'aiWordDetail',
      data: { words: words.map(function (w) { return { word: w.word, meaning: w.meaning } }) }
    })
    wx.hideLoading()
    var r1 = res1.result
    if (!r1 || !r1.ok || !r1.data) {
      wx.showToast({ title: '基础详解获取失败', icon: 'none' })
      return
    }
    baseData = r1.data.map(function (d) {
      return {
        word: d.word, meaning: d.meaning || '',
        root: d.root || '', synonymDiff: d.synonymDiff || '', collocations: d.collocations || '',
        memoryTip: '', example: '', exampleZh: '',
        dynamicLoaded: false, dynamicLocked: false
      }
    })
    // 基础先展示，动态区域显示"生成中..."
    pageInstance.setData({ wordDetailOpen: true, wordDetailData: baseData })
    // ★ 计算是否还能再生成一批（剩余难词 >= 3）
    var remaining = _pickMarkedWords(15, words.map(function (w) { return w.word }))
    pageInstance.setData({ canRegenerate: remaining.length >= 3 })
  } catch (e) {
    wx.hideLoading()
    wx.showToast({ title: '基础详解失败', icon: 'none' })
    return
  }

  // ② 付费判断（统一 canAccess，wordDetailAi 不消耗 share 额度）
  // ★ 传当前词库 bankId：否则词库解锁会员也会被误判为未付费（词库解锁仅对该词库生效）
  var debugBankId = ''
  try {
    var dataManager2 = require('../services/dataManager')
    debugBankId = dataManager2.getCurrentBankId() || ''
  } catch (e) {}
  var check = membershipService.canAccess('wordDetailAi', debugBankId)
  if (!check.ok) {
    // 未付费 → 动态区锁定
    baseData.forEach(function (d) { d.dynamicLocked = true })
    pageInstance.setData({ wordDetailData: baseData })
    wx.showToast({ title: '基础免费，例句+联想需付费', icon: 'none' })
    return
  }

  // ③ 调 aiGenerateWordDetail 获取动态两维度（联想记忆 + 融入难词组的联动例句）
  wx.showLoading({ title: '生成联动例句...', mask: true })
  try {
    var res2 = await wx.cloud.callFunction({
      name: 'aiGenerateWordDetail',
      data: {
        words: words.map(function (w) { return { word: w.word, meaning: w.meaning } }),
        wordGroup: wordGroup,
        bankId: debugBankId
      }
    })
    wx.hideLoading()
    // ★ 弹窗已关闭则忽略动态结果（避免更新已关闭的弹窗/覆盖新一批数据）
    if (pageInstance._wdCancelled) return
    var r2 = res2.result
    if (r2 && r2.success && r2.data) {
      var dynMap = {}
      r2.data.forEach(function (d) { dynMap[d.word.toLowerCase()] = d })
      baseData.forEach(function (d) {
        var dyn = dynMap[d.word.toLowerCase()]
        if (dyn) {
          d.memoryTip = dyn.memoryTip || ''
          d.example = dyn.example || ''
          d.exampleZh = dyn.exampleZh || ''
          d.dynamicLoaded = true
        }
      })
      pageInstance.setData({ wordDetailData: baseData })
      wx.showToast({ title: '联动例句已生成', icon: 'success' })
    } else {
      baseData.forEach(function (d) { d.dynamicLocked = true })
      pageInstance.setData({ wordDetailData: baseData })
      wx.showToast({ title: '动态生成失败', icon: 'none' })
    }
  } catch (e) {
    wx.hideLoading()
    baseData.forEach(function (d) { d.dynamicLocked = true })
    pageInstance.setData({ wordDetailData: baseData })
    wx.showToast({ title: '动态生成失败', icon: 'none' })
  }
}

/** ★ 再生成一批详解（从标记难词重新抽取，排除已展示词） */
async function regenerateWordDetail(pageInstance, excludeWords) {
  var available = _pickMarkedWords(15, excludeWords)
  if (available.length < 3) {
    pageInstance.setData({ canRegenerate: false })
    wx.showToast({ title: '已无更多难词', icon: 'none' })
    return
  }
  await e2eTestWordDetail(pageInstance, excludeWords)
}

module.exports = {
  simulateFewMarks,
  simulateManyMarks,
  simulateNone,
  clearDebugData,
  showMarkedWords,
  forceGenerate,
  demoWordDetail,
  openWordDetailDemo,
  e2eTestWordDetail,
  regenerateWordDetail
}
