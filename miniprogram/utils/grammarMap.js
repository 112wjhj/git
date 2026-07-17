/**
 * 语法中英文对照映射表
 * ─────────────────────────────
 * 云函数返回的语法名称可能是英文，前端展示时自动转换为中文
 */

var GRAMMAR_MAP = {
  'relative clause': '定语从句',
  'adverbial clause': '状语从句',
  'passive voice': '被动语态',
  'subjunctive mood': '虚拟语气',
  'inversion': '倒装句',
  'emphatic sentence': '强调句',
  'cleft sentence': '分裂句',
  'non-finite verbs': '非谓语动词',
  'noun clause': '名词性从句',
  'parallel structure': '并列结构',
  'rhetorical question': '修辞问句',
  // 常见变体
  'relative': '定语从句',
  'adverbial': '状语从句',
  'passive': '被动语态',
  'subjunctive': '虚拟语气',
  'emphatic': '强调句',
  'nonfinite': '非谓语动词',
  'parallel': '并列结构'
}

/**
 * 将语法名称转为中文（如果已是中文则原样返回）
 */
function toChinese(grammar) {
  if (!grammar) return ''
  var lower = grammar.toLowerCase().trim()
  return GRAMMAR_MAP[lower] || grammar
}

module.exports = { GRAMMAR_MAP: GRAMMAR_MAP, toChinese: toChinese }
