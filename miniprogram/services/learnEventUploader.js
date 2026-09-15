/**
 * 学习事件上行（智能调度数据采集 · 跨用户汇总）
 * ─────────────────────────────────────────────
 * 背景：复习自评流水（qb_review_events）只存在用户各自手机里，云端只在他自己的备份文件中，
 *   开发者读不到 → 做记忆模型（FSRS）/排期评估永远只有 n=1 的样本。
 *   本模块把本地流水按批写进云数据库集合 learn_events，形成**跨用户可汇总**的样本池。
 *
 * 设计要点：
 *  · 客户端直写数据库（wx.cloud.database().add），不走云函数 → 不消耗云函数调用额度。
 *  · 每个用户每次启动最多传几批，节流 6 小时；攒够 MIN_BATCH 条也会提前传。
 *  · 只传 ID 与数值，**不传单词文本**（隐私 + 体积）；单词文本在本地流水里保留，供本机排查。
 *  · 游标 qb_learn_events_cursor 单调前进，绝不重复上传；任何异常静默吞掉，绝不影响学习流程。
 *
 * 需要你在云开发控制台做一次：
 *   数据库 → 新建集合 `learn_events`，权限选「仅创建者可读写」（用户只能写自己的记录）。
 *
 * 调试（开发者工具控制台）：
 *   require('./services/learnEventUploader').getStats()        // 看待传条数与游标
 *   require('./services/learnEventUploader').flush(true)       // 强制立刻上传一批
 */

var reviewEventLog = require('./reviewEventLog')

var COLLECTION = 'learn_events'
var CURSOR_KEY = 'qb_learn_events_cursor'   // 已上传到的事件时间戳
var LAST_UP_KEY = 'qb_learn_events_lastup'  // 上次上传时间
var MIN_INTERVAL = 24 * 3600 * 1000          // 两次上传最小间隔：硬节流，每人每天最多 1 次
var MIN_BATCH = 30                          // （仅调试参考）低于这个条数也不会提前传，避免频繁写库
var MAX_PER_BATCH = 800                     // 单条文档最多装多少事件
var MAX_BATCHES_PER_FLUSH = 3

var _running = false
var _colMissing = false   // 集合不存在时不再反复尝试（省得日志刷屏）

function _getNum(key) {
  try { return Number(wx.getStorageSync(key)) || 0 } catch (e) { return 0 }
}
function _setNum(key, v) {
  try { wx.setStorageSync(key, v) } catch (e) {}
}

/** 待上传事件（按时间升序，游标之后的部分） */
function getPending() {
  var cursor = _getNum(CURSOR_KEY)
  return reviewEventLog.getAll().filter(function (e) { return e && e.t && e.t > cursor })
}

/** 压缩成数组形式（省体积）：[wordId, bankId, t, rating, stage, due, ms, src] */
function _pack(ev) {
  return [ev.w || '', ev.b || '', ev.t || 0, ev.r ? 1 : 0,
    (typeof ev.s === 'number') ? ev.s : -1, ev.d || 0, ev.ms || 0, ev.src || 'review']
}

function _uploadBatch(batch) {
  return new Promise(function (resolve) {
    try {
      var db = wx.cloud.database()
      db.collection(COLLECTION).add({
        data: {
          v: 1,
          n: batch.length,
          from: batch[0].t,
          to: batch[batch.length - 1].t,
          ev: batch.map(_pack)
        }
      }).then(function () { resolve(true) })
        .catch(function (e) {
          var msg = (e && (e.errMsg || e.message)) || ''
          if (/collection not exists|not exist|-502005/i.test(msg)) {
            _colMissing = true
            console.warn('[learnEventUploader] 集合 ' + COLLECTION + ' 不存在，请在云控制台新建（权限：仅创建者可读写）')
          } else {
            console.warn('[learnEventUploader] 上传失败（下次再试）:', msg)
          }
          resolve(false)
        })
    } catch (e) {
      console.warn('[learnEventUploader] 上传异常:', e && e.message)
      resolve(false)
    }
  })
}

/**
 * 上传待传事件
 * @param {boolean} [force] 忽略节流，立刻传一批（调试/手动用）
 * @returns {Promise<{uploaded:number, pending:number, skipped:boolean}>}
 */
async function flush(force) {
  var result = { uploaded: 0, pending: 0, skipped: false }
  try {
    if (!wx.cloud || !wx.cloud.database) return result
    if (_colMissing && !force) return result
    if (_running) { result.skipped = true; return result }

    var pending = getPending()
    result.pending = pending.length
    if (!pending.length) return result

    var lastUp = _getNum(LAST_UP_KEY)
    // ★ 成本控制：硬节流 —— 每个用户每 24 小时最多上传一次（正常就是"每天一条文档"）。
    //   一次最多 3 批（≤2400 条事件），足够覆盖重用户的日积压；超出的部分留到第二天。
    if (!force && (Date.now() - lastUp) < MIN_INTERVAL) { result.skipped = true; return result }

    _running = true
    var batches = Math.min(MAX_BATCHES_PER_FLUSH, Math.ceil(pending.length / MAX_PER_BATCH))
    for (var i = 0; i < batches; i++) {
      var batch = pending.slice(i * MAX_PER_BATCH, (i + 1) * MAX_PER_BATCH)
      if (!batch.length) break
      var ok = await _uploadBatch(batch)
      if (!ok) break
      // 游标推进到最后一条已上传事件的时间
      _setNum(CURSOR_KEY, batch[batch.length - 1].t)
      _setNum(LAST_UP_KEY, Date.now())
      result.uploaded += batch.length
    }
    _running = false
    if (result.uploaded) {
      console.log('[learnEventUploader] ✅ 已上传事件', result.uploaded, '条 | 剩余待传', Math.max(0, pending.length - result.uploaded))
    }
    return result
  } catch (e) {
    _running = false
    return result
  }
}

/** 调试用：当前状态 */
function getStats() {
  try {
    var pending = getPending()
    var all = reviewEventLog.getAll()
    return {
      localTotal: all.length,
      pending: pending.length,
      cursor: _getNum(CURSOR_KEY),
      lastUploadAt: _getNum(LAST_UP_KEY),
      collectionMissing: _colMissing,
      bySource: all.reduce(function (acc, e) { var k = e.src || 'review'; acc[k] = (acc[k] || 0) + 1; return acc }, {})
    }
  } catch (e) {
    return { error: e && e.message }
  }
}

module.exports = { flush: flush, getStats: getStats, getPending: getPending }
