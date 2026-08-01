/**
 * 时态中英文对照映射表
 * ─────────────────────────────
 * 云函数返回的时态可能是英文，前端展示时自动转换为中文
 */

var TENSE_MAP = {
  'simple present': '一般现在时',
  'simple past': '一般过去时',
  'simple future': '一般将来时',
  'present continuous': '现在进行时',
  'past continuous': '过去进行时',
  'present perfect': '现在完成时',
  'past perfect': '过去完成时',
  'present perfect continuous': '现在完成进行时',
  'future continuous': '将来进行时',
  'future perfect': '将来完成时',
  'future perfect continuous': '将来完成进行时',
  'past perfect continuous': '过去完成进行时',
  // 常见变体
  'present simple': '一般现在时',
  'past simple': '一般过去时',
  'future simple': '一般将来时',
  'present progressive': '现在进行时',
  'past progressive': '过去进行时'
}

/**
 * 将时态名称转为中文（如果已是中文则原样返回）
 * @param {string} tense - 时态名称（英文或中文）
 * @returns {string} 中文时态名称
 */
function toChinese(tense) {
  if (!tense) return ''
  var lower = tense.toLowerCase().trim()
  return TENSE_MAP[lower] || tense
}

module.exports = { TENSE_MAP: TENSE_MAP, toChinese: toChinese }
