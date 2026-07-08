/**
 * 字符串相似度工具函数
 * review.js 和 4 个 subpkg study.js 共用
 */

/** 编辑距离 */
function editDist(a, b) {
  const m = a.length, n = b.length
  if (m === 0) return n; if (n === 0) return m
  let prev = []; for (let j = 0; j <= n; j++) prev[j] = j
  let curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = i
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

/** 最长公共子序列长度 */
function lcsLen(a, b) {
  const m = a.length, n = b.length
  if (m === 0 || n === 0) return 0
  let prev = new Array(n + 1).fill(0)
  let curr = new Array(n + 1)
  for (let i = 1; i <= m; i++) {
    curr[0] = 0
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1])
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[n]
}

/** Jaccard 相似度 */
function jaccard(setA, setB) {
  if (setA.length === 0 && setB.length === 0) return 0
  const inter = setA.filter(x => setB.indexOf(x) >= 0).length
  const union = new Set([...setA, ...setB]).size
  return union === 0 ? 0 : inter / union
}

/** 规则拼音音节数估算 */
function guessSyllables(word) {
  if (!word) return 1
  const w = word.toLowerCase()
  // 数元音团
  let count = 0
  let inVowel = false
  for (let i = 0; i < w.length; i++) {
    if ('aeiouy'.indexOf(w[i]) >= 0) {
      if (!inVowel) { count++; inVowel = true }
    } else {
      inVowel = false
    }
  }
  // 末尾 e 不发音
  if (w.length > 2 && w.endsWith('e') && count > 1) count--
  return Math.max(1, count)
}

module.exports = { editDist, lcsLen, jaccard, guessSyllables }
