/**
 * 激励文案池
 * ─────────────────────────────
 * studyTips: 学习/复习页面顶部极简文案（进入页面随机选一条，同会话不换）
 * markKnown/markFuzzy/markUnknown: 筛选单词时按标记类型展示的文案（每次标记随机选）
 *
 * ★ 所有文案 ≤20字，一行展示，温暖简洁不说教
 * ★ 随机选取时避免连续两次相同
 */

// 学习/复习顶部文案（20条）
var studyTips = [
  '别急，一个一个来',
  '认真看一遍，就会留下痕迹',
  '专注当下这个单词',
  '单词不认识很正常，多见面就熟了',
  '今天的难词，明天就是熟悉词',
  '一遍一遍，单词就刻进脑子里了',
  '不求一次记住，但求每次都有印象',
  '你在一点点变强，这个词就是证据',
  '慢就是快，少就是多',
  '每个单词都是你知识版图的一块拼图',
  '不用着急，时间站在你这边',
  '看一眼，念一遍，它就多了一点印象',
  '学习的本质就是重复',
  '这个词以后会经常见面的',
  '保持节奏，别停下',
  '你和单词，总有一个会先认输',
  '今天多记一个，明天就少一个生词',
  '单词不会自己进脑子，但你在让它进去',
  '每一个高手都是从生词开始的',
  '继续，别停'
]

// 标记"认识"文案（10条，肯定用户）
var markKnown = [
  '轻松拿下',
  '这个词已经是老朋友了',
  '毫不费力',
  '又一个熟面孔',
  '已经刻在脑子里了',
  '行云流水',
  '一眼认出',
  '你的词汇量正在悄然增长',
  '这个词被你拿捏了',
  '秒杀'
]

// 标记"模糊"文案（10条，鼓励用户）
var markFuzzy = [
  '有点印象，再来一遍就记住了',
  '差一点就掌握了，下次一定',
  '模糊是掌握的前奏',
  '大脑正在和它建立连接',
  '已经在脑子里发芽了',
  '半生不熟，再多见一次就好了',
  '它在路上了，别急',
  '每次模糊都是在变清晰',
  '下次见到它，一定认识',
  '正在从陌生走向熟悉'
]

// 标记"不认识"文案（10条，温暖用户）
var markUnknown = [
  '初次见面，以后会越来越熟的',
  '每个高手都是从零开始的',
  '新朋友，多见面就熟了',
  '遇见生词是好事，又有的学了',
  '没关系，这是你和它的第一次握手',
  '生词是路上的小石子，踢开继续走',
  '不认识很正常，认识了就不用学了',
  '今天不认识，明天就认识了',
  '它现在还是陌生人，但很快就会成为老朋友',
  '不要紧，学习就是不断遇见新面孔'
]

// 记录上次选取（避免连续重复）
var _lastStudyTip = ''
var _lastMark = { known: '', fuzzy: '', unknown: '' }

/** 随机选一条，避免和上次相同 */
function pick(arr, lastVal) {
  if (!arr || arr.length === 0) return ''
  if (arr.length === 1) return arr[0]
  var s
  do {
    s = arr[Math.floor(Math.random() * arr.length)]
  } while (s === lastVal)
  return s
}

/** 获取学习/复习顶部文案（同会话不换） */
function getStudyTip() {
  if (!_lastStudyTip) _lastStudyTip = pick(studyTips, '')
  return _lastStudyTip
}

/** 获取标记文案，type: 'known'|'fuzzy'|'unknown' */
function getMarkText(type) {
  var arr, key
  if (type === 'known') { arr = markKnown; key = 'known' }
  else if (type === 'fuzzy') { arr = markFuzzy; key = 'fuzzy' }
  else { arr = markUnknown; key = 'unknown' }
  _lastMark[key] = pick(arr, _lastMark[key])
  return _lastMark[key]
}

/** 重置学习文案（新会话时调用） */
function resetStudyTip() {
  _lastStudyTip = ''
}

module.exports = {
  studyTips: studyTips,
  markKnown: markKnown,
  markFuzzy: markFuzzy,
  markUnknown: markUnknown,
  getStudyTip: getStudyTip,
  getMarkText: getMarkText,
  resetStudyTip: resetStudyTip
}
