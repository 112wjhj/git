/**
 * 性能监控 + 低端机型检测 + 自动降级
 * ─────────────────────────────
 * ★ app.onLaunch 时调用 init()，全局可用 getDeviceLevel() / shouldDowngrade() / log()
 * ★ 关键页面用 mark() / measure() 打点，数据存本地供调试
 * ★ 生产环境自动关闭 console.log（DEBUG_MODE=false 时）
 */

var _deviceLevel = 'high'   // 'high' | 'mid' | 'low'
var _deviceInfo = null
var _perfData = {}
var _debugMode = false

/** 初始化：设备检测 + 日志控制 */
function init() {
  try {
    var info = wx.getSystemInfoSync()
    _deviceInfo = info

    // ★ 设备分级
    var memoryMB = info.memoryMB || 0
    var coreCount = 0
    try { coreCount = (info.cpuType || '').split(',').length || 0 } catch (e) {}
    var benchmark = info.benchmarkLevel || 0

    if (memoryMB > 0 && memoryMB < 2048) {
      _deviceLevel = 'low'
    } else if (benchmark > 0 && benchmark < 5) {
      _deviceLevel = 'low'
    } else if (memoryMB > 0 && memoryMB < 4096) {
      _deviceLevel = 'mid'
    } else if (benchmark > 0 && benchmark < 10) {
      _deviceLevel = 'mid'
    } else {
      _deviceLevel = 'high'
    }

    // ★ 读取 DEBUG_MODE
    try { _debugMode = wx.getStorageSync('DEBUG_MODE') === true } catch (e) {}

    console.log('[perf] 设备:', info.brand, info.model, '| 内存:', memoryMB + 'MB', '| benchmark:', benchmark, '| 级别:', _deviceLevel)
  } catch (e) {
    console.warn('[perf] 设备检测失败:', e.message)
  }
}

/** 获取设备级别 */
function getDeviceLevel() { return _deviceLevel }

/** 是否需要降级（低端机型） */
function shouldDowngrade() { return _deviceLevel === 'low' }

/** 是否中端机型 */
function isMidRange() { return _deviceLevel === 'mid' }

/**
 * 获取降级配置
 * 低端机型：缩短文章、关闭动画、减少列表数量
 */
function getDowngradeConfig() {
  if (_deviceLevel === 'low') {
    return {
      maxListItems: 30,        // 列表最大渲染数
      articleMaxWords: 200,     // AI短文最大词数
      disableAnimation: true,   // 关闭动画
      disableCardExpand: false, // 知识卡片仍可用（核心功能）
      pageSize: 30              // 分页大小
    }
  } else if (_deviceLevel === 'mid') {
    return {
      maxListItems: 50,
      articleMaxWords: 300,
      disableAnimation: false,
      disableCardExpand: false,
      pageSize: 50
    }
  }
  return {
    maxListItems: 999,
    articleMaxWords: 500,
    disableAnimation: false,
    disableCardExpand: false,
    pageSize: 50
  }
}

/**
 * 性能打点：标记开始
 */
function mark(label) {
  _perfData[label] = { start: Date.now() }
}

/**
 * 性能打点：标记结束，输出耗时
 */
function measure(label) {
  var item = _perfData[label]
  if (!item || !item.start) return 0
  var elapsed = Date.now() - item.start
  item.elapsed = elapsed
  if (elapsed > 100) {
    console.warn('[perf] ⚠️ ' + label + ': ' + elapsed + 'ms')
  } else {
    console.log('[perf] ' + label + ': ' + elapsed + 'ms')
  }
  // 上报到 We 分析（异步，不阻塞）
  try {
    if (typeof wx !== 'undefined' && wx.reportPerformance) {
      wx.reportPerformance(1001, elapsed, label)
    }
  } catch (e) {}
  return elapsed
}

/**
 * 受控日志：生产环境关闭非必要日志
 */
function log() {
  if (!_debugMode) return
  var args = Array.prototype.slice.call(arguments)
  console.log.apply(console, args)
}

/**
 * 受控警告：始终输出
 */
function warn() {
  var args = Array.prototype.slice.call(arguments)
  console.warn.apply(console, args)
}

/**
 * ★ setData 优化器
 * 合并多次 setData 为一次，减少渲染线程通信
 * 用法：
 *   var batch = createBatcher(this)
 *   batch.set('a', 1)
 *   batch.set('b', 2)
 *   batch.flush()  // 一次性 setData({a:1, b:2})
 */
function createBatcher(pageInstance) {
  var pending = {}
  var hasPending = false
  var flushTimer = null

  return {
    set: function (key, value) {
      pending[key] = value
      hasPending = true
    },
    flush: function () {
      if (!hasPending) return
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null }
      pageInstance.setData(pending)
      pending = {}
      hasPending = false
    },
    /** 延迟 flush（合并一帧内的多次 set） */
    flushDelayed: function (ms) {
      if (!hasPending) return
      if (flushTimer) clearTimeout(flushTimer)
      flushTimer = setTimeout(function () {
        pageInstance.setData(pending)
        pending = {}
        hasPending = false
        flushTimer = null
      }, ms || 16)
    }
  }
}

module.exports = {
  init: init,
  getDeviceLevel: getDeviceLevel,
  shouldDowngrade: shouldDowngrade,
  isMidRange: isMidRange,
  getDowngradeConfig: getDowngradeConfig,
  mark: mark,
  measure: measure,
  log: log,
  warn: warn,
  createBatcher: createBatcher
}
