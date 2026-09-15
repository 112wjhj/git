/**
 * 每日确定性洗牌 —— 供「乱序学习轨道」使用
 * ─────────────────────────────
 * 需求：同一份词库的第二条学习轨道，单词顺序**每天刷新**，用来破解
 *       "只记住单词出现在哪个位置、没真正记住单词本身" 的问题。
 *
 * 设计要点：
 * 1. **确定性**：同一天内多次读取得到完全相同的顺序 —— 中途退出、切页、
 *    复习、统计都一致，不会错位。
 * 2. **不落盘**：顺序只在读取时算出来，不写 storage。
 *    好处：零额外存储、零写入失败风险、跨天自然生效（无需定时任务）。
 * 3. **不打乱份划分**：只重排「每份内部」的先后顺序，`part` 字段保持不动，
 *    因此学习流程、20 小时冷却、复习时间轴、打卡全部原样复用。
 * 4. **未学的词优先**：每份内部先排「还没学过」(stage < 2) 的词，再排已学过的。
 *    这样跨天后顺序虽然变了，从第一个词开始学依然是没学过的词，不会重刷旧词。
 */

/** 本地时区的日期键 'YYYY-MM-DD'（跨天即换种子） */
function dayKey(ts) {
  var d = new Date(ts || Date.now())
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0')
}

/** 字符串 → 32 位无符号种子（FNV-1a） */
function hashSeed(str) {
  var h = 2166136261
  var s = String(str)
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0
  }
  return h >>> 0
}

/** mulberry32：小巧的确定性伪随机数发生器，返回 [0,1) */
function mulberry32(seed) {
  var a = seed >>> 0
  return function () {
    a = (a + 0x6D2B79F5) >>> 0
    var t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 确定性 Fisher-Yates 洗牌（不修改入参，返回新数组）
 * @param {Array} arr
 * @param {string} seedStr 种子字符串（这里用 日期 + 轨道 id，保证「同一天同轨同序」）
 */
function seededShuffle(arr, seedStr) {
  var out = (arr || []).slice()
  var rand = mulberry32(hashSeed(seedStr))
  for (var i = out.length - 1; i > 0; i--) {
    var j = Math.floor(rand() * (i + 1))
    var t = out[i]; out[i] = out[j]; out[j] = t
  }
  return out
}

/**
 * 按「份」分组后、份内按当日种子洗牌
 * @param {Array} words           带 part 字段的词表（保持原数组不被修改）
 * @param {string} seedStr        种子
 * @param {Function} [rank]       可选，返回排序组号（小的排前面）。用于「未学的词优先」
 * @returns {Array} 新数组：份号升序排列，份内已洗牌
 */
function shuffleWithinParts(words, seedStr, rank) {
  var list = words || []
  // 1) 按 part 归组（保持份的先后顺序）
  var parts = []
  var idxOf = {}
  for (var i = 0; i < list.length; i++) {
    var w = list[i]
    var p = w && w.part != null ? w.part : 1
    if (idxOf[p] === undefined) {
      idxOf[p] = parts.length
      parts.push({ part: p, items: [] })
    }
    parts[idxOf[p]].items.push(w)
  }

  // 2) 份内洗牌；rank 存在时先按组号分区，再各自洗牌（组号小的在前）
  var out = []
  for (var k = 0; k < parts.length; k++) {
    var items = parts[k].items
    var shuffled = (typeof rank === 'function')
      ? _shuffleByRank(items, seedStr + '#' + parts[k].part, rank)
      : seededShuffle(items, seedStr + '#' + parts[k].part)
    for (var m = 0; m < shuffled.length; m++) out.push(shuffled[m])
  }
  return out
}

/** 先按 rank 分组（保持组号升序），组内再确定性洗牌 */
function _shuffleByRank(items, seedStr, rank) {
  var groups = {}
  var order = []
  for (var i = 0; i < items.length; i++) {
    var g = rank(items[i])
    if (!groups[g]) { groups[g] = []; order.push(g) }
    groups[g].push(items[i])
  }
  order.sort(function (a, b) { return a - b })
  var out = []
  for (var j = 0; j < order.length; j++) {
    var arr = seededShuffle(groups[order[j]], seedStr + '|' + order[j])
    for (var m = 0; m < arr.length; m++) out.push(arr[m])
  }
  return out
}

module.exports = {
  dayKey: dayKey,
  hashSeed: hashSeed,
  mulberry32: mulberry32,
  seededShuffle: seededShuffle,
  shuffleWithinParts: shuffleWithinParts
}
