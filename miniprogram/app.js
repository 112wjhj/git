const dataManager = require('./services/dataManager')
const changelog = require('./utils/changelog')
const perfMonitor = require('./utils/perfMonitor')
const membershipService = require('./services/membershipService')
// ★ 基础词表/词根词缀/音节表（合计 360KB+）已移到云存储，由 staticDataLoader 异步加载，
//   不再打进主包（主包体积优化）
const staticDataLoader = require('./utils/staticDataLoader')

const theme = require('./utils/theme')

/* Night mode: wrap global Page to inject theme refresh on every page onShow,
   so NO per-page js change is needed. Runs before any page registers. */
;(function () {
  const originalPage = Page
  Page = function (options) {
    const opts = options || {}
    const userOnShow = opts.onShow
    opts.onShow = function () {
      try { theme.applyTo(this) } catch (e) {}
      if (typeof userOnShow === 'function') return userOnShow.apply(this, arguments)
    }
    const userData = opts.data || (opts.data = {})
    if (userData.themeClass === undefined) userData.themeClass = theme.resolveClass(theme.getMode())
    originalPage(opts)
  }
})()

App({
  globalData: {
    /** ★ 正式版：调试模式已关闭（如需排查问题可临时改回 true） */
    DEBUG_MODE: false,

    /** ★ 自定义 TabBar 总高度（px），由 custom-tab-bar 组件计算并写入
     *   包含栏自身高度 + 底部安全区，平板/手机自动适配。
     *   tabBar 页面的 padding-bottom 应以此为基准。 */
    tabBarHeight: 50,
    // ★ 性能配置（低端机型自动降级）
    perfConfig: null,
    deviceLevel: 'high',

    /** ★ 全局单词-释义映射表
     *   格式: { "apple": "n. 苹果", "important": "adj. 重要的", ... }
     *   键为小写单词，值为释义文本
     *   由 buildGlobalWordMap() 构建，供任意页面通过 getWordMeaning() 查询 */
    fullWordMap: {},

    /** ★ 全局单词-音标映射表（与 fullWordMap 同步构建） */
    phoneticMap: {},

    /** 上次构建映射表的时间戳（用于 onShow 节流） */
    _lastBuildMapTime: 0,

    /** ★ 全局词根词缀映射表
     *   格式: { "concept": { r:"con- + cept", m:"把东西拿到一起→概念" }, ... }
     *   ★ 云端静态数据，由 staticDataLoader 启动后 Object.assign 原地填充（引用不失效），
     *     运行期通过 etymologyLookup 补充 AI 数据 */
    etymologyMap: {},

    /** ★ 全局音节映射表（分包 study/exam 共用，staticDataLoader 原地填充） */
    syllablesMap: {},

    /** ★ 云调用计数器（控制台输入 getApp().cloudStats() 查看） */
    cloudCallStats: {},
    dbCallStats: {},
    storageStats: { download: 0, upload: 0 },

    /** ★ 统一会员状态镜像（来源 vip_status，启动时加载） */
    vipStatus: { isVip: false, level: 'free', expireAt: 0, bankUnlocks: {} },

    themeMode: theme.getMode(),
  },

  /** ★ 版本更新：静默处理，不打扰用户
   *  微信默认在下载完成后于下次冷启动自动应用新版本；
   *  是否已更新由「更新日志」体现——出现更新日志=已更新，未出现=未更新。
   *  无需弹窗让用户点"立即更新"。 */
  _checkAppUpdate() {
    if (!wx.getUpdateManager) return
    var updateManager = wx.getUpdateManager()
    updateManager.onUpdateReady(function () {
      // 静默：新版本已下载，微信会在下次冷启动自动应用
    })
    updateManager.onUpdateFailed(function () {
      // 静默：下载失败，下次冷启动微信会自动重试
    })
  },

  onLaunch() {
    // ★ 启动性能优化：onLaunch 只做绝对必要的操作，其余延迟到首屏渲染后
    // 必须同步：云开发初始化 + 分享菜单
    wx.cloud.init({
      env: 'cloud1-d8gj73kil262dd09a',
      traceUser: true
    })
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })

    // ★ 版本更新管理：新版本下载完成后提示并立即应用
    //   不加这段的话，微信默认"静默更新"——用户可能连续好几天都停留在老版本
    this._checkAppUpdate()

    // ★ 云调用计数器：自动记录每次 callFunction 和 database 调用
    //   仅调试模式（DEBUG_MODE=true）时插桩；上线改 false 后零开销，不影响正常云调用
    var self = this
    if (this.globalData.DEBUG_MODE) {
      var origCallFunction = wx.cloud.callFunction
      wx.cloud.callFunction = function (opts) {
        var name = (opts && opts.name) || 'unknown'
        self.globalData.cloudCallStats[name] = (self.globalData.cloudCallStats[name] || 0) + 1
        return origCallFunction.call(wx.cloud, opts)
      }
      var origDatabase = wx.cloud.database
      wx.cloud.database = function () {
        self.globalData.dbCallStats._total = (self.globalData.dbCallStats._total || 0) + 1
        return origDatabase.call(wx.cloud)
      }
      // ★ 云存储操作计数
      var origDownload = wx.cloud.downloadFile
      wx.cloud.downloadFile = function (opts) {
        self.globalData.storageStats.download++
        return origDownload.call(wx.cloud, opts)
      }
      var origUpload = wx.cloud.uploadFile
      wx.cloud.uploadFile = function (opts) {
        self.globalData.storageStats.upload++
        return origUpload.call(wx.cloud, opts)
      }
    }

    // ★ 延迟执行：设备检测 + 数据清理 + 完整性检查 + 会员/映射表（不阻塞首屏）
    var self = this
    setTimeout(function () {
      // 设备检测 + 降级配置
      perfMonitor.init()
      self.globalData.perfConfig = perfMonitor.getDowngradeConfig()
      self.globalData.deviceLevel = perfMonitor.getDeviceLevel()

      // ★ 初始化会员状态：云端拉取 → 过期检查 → 同步 vip_status 到本地
      membershipService.init().then(function () {
        membershipService.checkExpiry()        // 月卡过期 → 降级 free
        self.globalData.vipStatus = membershipService.getVipStatus()
      }).catch(function (e) {
        console.warn('[app] 会员初始化失败:', e)
        self.globalData.vipStatus = membershipService.getVipStatus()
      })

      // ★ 构建全局单词映射表
      self.buildGlobalWordMap()

      // ★ 静态数据（基础词表/音节/词根）云端加载，完成后自动填充 globalData 并重建词表
      staticDataLoader.preloadAll(self)

      // 非关键启动任务（再延迟1秒，等首屏完全渲染后）
      setTimeout(function () {
        self.showChangelogIfNeeded()
        self._autoCleanStorage()
        self._checkDataIntegrity()
        self._checkStreakGift()
        self._checkCloudRestore()
        // ★ 学习事件上行（智能调度数据采集）：把本地复习流水按批汇总到云端 learn_events。
        //   客户端直写数据库、不走云函数、节流 6 小时、失败静默 —— 不影响任何学习流程。
        try { require('./services/learnEventUploader').flush() } catch (e) {}
      }, 1000)
    }, 0)
  },

  /** ★ 切后台回来时检查 TTS AudioContext + 重建映射表 */
  onShow() {
    try {
      require('./services/ttsService').checkAndRebuild()
    } catch (e) { console.warn('[app] TTS重建异常:', e && e.message || e) }
    // ★ 学习事件上行（智能调度数据采集）：小程序经常常驻后台不销毁，只靠 onLaunch 会漏传 ——
    //   这里补一个前台触发。上传器内部有 6 小时/30 条节流，不会造成频繁请求。
    try { require('./services/learnEventUploader').flush() } catch (e) {}
    // ★ 从后台切回前台时重建映射表（节流：5分钟内不重复构建）
    var now = Date.now()
    if (now - (this.globalData._lastBuildMapTime || 0) > 5 * 60 * 1000) {
      this.buildGlobalWordMap()
    }
    // ★ 刷新会员状态（从本地 vip_status 读取，过期由 canAccess 实时判断）
    this.globalData.vipStatus = membershipService.getVipStatus()

    // ★ 补偿同步：如果 onHide 中的同步未完成（被系统杀死），onShow 时再同步一次
    //   定时器引用与 onHide 一致存入 this._syncTimer，保证切后台 2 秒窗口内不会重复同步
    if (this._syncTimer) { clearTimeout(this._syncTimer); this._syncTimer = null }
    var self = this
    this._syncTimer = setTimeout(function () { self._syncDataToCloud() }, 2000)
    // ★ 数据安全：自动备份失败补偿重试
    try {
      var bs = require('./utils/backupService')
      if (bs.autoBackupCompensate) bs.autoBackupCompensate()
    } catch (e) { console.warn('[app] 备份补偿同步异常:', e.message) }
  },

  /**
   * ★ Storage 自动清理 — 统一收口到 storageCleaner
   *
   *   原 app.js 自己实现了一套清理逻辑（孤儿词库 + TTS + session 保存点），
   *   现在全部交给 storageCleaner.autoClean 处理（已包含 cleanOrphanBanks 等）。
   *   本方法仅作为 onLaunch 入口，触发清理 + 启动归档检查。
   */
  _autoCleanStorage() {
    try {
      var storageCleaner = require('./utils/storageCleaner')
      var beforeKB = (wx.getStorageInfoSync().currentSize) || 0

      // ★ 统一调用 storageCleaner.autoClean（force=false，按阈值判断）
      var res = storageCleaner.autoClean({ force: false })

      // ★ 启动时迁移旧格式数据 + 检查学习流数量
      try {
        // 清理旧版索引/临时缓存 key + 检查超限归档
        var ls = require('./utils/learningSession')
        ls.migrateAllOldSessions()  // 清理旧格式 key
        ls.checkAndArchiveOnLaunch()  // 检查超限归档
      } catch (e) { console.warn('[app] 学习流迁移异常:', e && e.message || e) }
      try {
        // AI 文章索引迁移：qb_ai_article_history → ai_articles_index_{bankId}
        require('./services/aiArticleService').migrateArticleIndex()
      } catch (e) { console.warn('[app] 文章索引迁移异常:', e && e.message || e) }

      var after = wx.getStorageInfoSync()
      if (res.cleaned) {
        console.log('[app] 🧹 Storage 清理完成 | 释放:', res.freedKB, 'KB |',
          '前:', beforeKB, 'KB → 后:', after.currentSize, 'KB',
          res.stillFull ? '| ⚠️ 仍接近上限' : '')
      }
      return res
    } catch (e) {
      console.warn('[app] _autoCleanStorage 异常:', e.message || e)
    }
  },

  /** ★ 数据完整性检查：检测当前词库学习数据是否异常丢失 */
  _checkDataIntegrity() {
    try {
      var cur = wx.getStorageSync('qb_current_bank')
      if (!cur) return
      var curObj = typeof cur === 'string' ? JSON.parse(cur) : cur
      var bankId = curObj && curObj.bankId
      if (!bankId) return
      var plan = wx.getStorageSync('qb_study_plan_' + bankId)
      // 当前词库有记录但学习计划缺失 → 数据异常，引导用户从备份恢复
      if (!plan) {
        console.error('[app] ⚠️ 数据完整性异常: 当前词库', bankId, '的学习计划缺失！')
        wx.showModal({
          title: '数据异常',
          content: '检测到当前词库的学习数据可能丢失。如果之前做过云端备份，可以在「成长足迹」页面点「恢复」找回数据。',
          confirmText: '去恢复',
          cancelText: '知道了',
          success: function (res) {
            if (res.confirm) {
              wx.switchTab({ url: '/pages/profile/profile' })
            }
          }
        })
      }
    } catch (e) { console.warn('[app] 数据完整性检查异常:', e && e.message || e) }

    // ★ 清理所有词库的重复单词（修复双倍单词 bug）
    try {
      var allPlans = dataManager.getAllStudyPlans() || []
      var totalFixed = 0
      for (var pi = 0; pi < allPlans.length; pi++) {
        var result = dataManager.dedupeUnknownWords(allPlans[pi].bankId)
        totalFixed += result.fixed
      }
      if (totalFixed > 0) {
        console.log('[app] ✅ 清理重复单词完成，共移除', totalFixed, '条')
      }
    } catch (e) { console.warn('[app] 去重异常:', e && e.message || e) }
  },

  /**
   * 【沉没成本促单】连续打卡 7/14 天 → 发放月卡 5 折券
   * 优惠券存入 qb_pending_streak_gift，AI 阅读器页弹出领取
   */
  _checkStreakGift() {
    try {
      var streakCalculator = require('./utils/streakCalculator')
      var membershipService = require('./services/membershipService')

      // ★ 老用户补发（只发一次）：历史最高连续天数 ≥7 → 按档位一次性补发
      //   章程：历史最高 N 天 → 补发 floor(N/7) 天会员；上线后不再追溯
      var maxStreak = streakCalculator.computeMaxStreakDays()
      if (maxStreak >= 7) {
        var legacy = membershipService.grantLegacyStreakReward(maxStreak)
        if (legacy.gift) {
          wx.setStorageSync('qb_pending_streak_gift', {
            type: 'vip_days',
            days: legacy.days,
            tier: maxStreak,
            expireAt: Date.now() + 30 * 24 * 3600 * 1000,
            title: '老用户专属补发 · 送 ' + legacy.days + ' 天会员',
            desc: '感谢你坚持打卡 ' + maxStreak + ' 天！补发 ' + legacy.days + ' 天全功能会员'
          })
          console.log('[app] 🎁 老用户补发：历史最高', maxStreak, '天 →', legacy.days, '天会员')
          return  // 补发后不再走当前连续检查（防同一天弹两次）
        }
      }

      // ★ 当前连续打卡奖励：≥7 天触发最近档位（连续 10 天 → 7 档；15 天 → 14 档）
      var streakDays = streakCalculator.computeStreakDays()
      if (streakDays < 7) return

      var result = membershipService.checkStreakGift(streakDays)
      if (result.gift) {
        wx.setStorageSync('qb_pending_streak_gift', result.coupon)
        console.log('[app] 🎁 连续打卡', streakDays, '天，发放', result.coupon.days, '天会员')
      }
      // ★ 全局弹窗领取：不依赖进 AI 短文页（否则用户不进该页永远领不到）
      self._promptStreakGift()
    } catch (e) {
      console.warn('[app] streak gift check failed:', e.message)
    }
  },

  /** ★ 全局打卡奖励领取弹窗（任何页面启动后都会检查） */
  _promptStreakGift() {
    try {
      // 检查待领取奖励（7/14/21... 档位 key + 旧单键格式）
      var pending = null
      for (var t = 7; t <= 56; t += 7) {
        var key = 'qb_pending_streak_gift_' + t
        var coupon = wx.getStorageSync(key)
        if (coupon) { pending = coupon; wx.removeStorageSync(key); break }
      }
      if (!pending) {
        var old = wx.getStorageSync('qb_pending_streak_gift')
        if (old) { pending = old; wx.removeStorageSync('qb_pending_streak_gift') }
      }
      if (!pending) return
      var self = this
      var days = pending.days || 1
      // ★ 领取：直接在现有会员上累加天数（云端无记录，走本地 grantVipDays）
      var membershipService = require('./services/membershipService')
      var r = membershipService.grantVipDays(days)
      // ★ 双按钮：立即领取 / 去语境练习场（引导第一次单词蜕变）
      wx.showModal({
        title: '🎉 连续打卡奖励',
        content: pending.title + '\n' + (pending.desc || '') + '\n\n用 AI 把你的单词变成文章，完形填空、情景对话完整走一遍，才能真正记住。点击下方开始你的第一次单词蜕变。',
        confirmText: '立即领取',
        cancelText: '去练习场',
        cancelColor: '#6366F1',
        success: function (res) {
          // 刷新会员态（无论走哪个按钮都已发放）
          if (self.globalData) self.globalData.vipStatus = membershipService.getVipStatus()
          if (res.confirm) {
            // 领取完自动检查下一个档位
            setTimeout(function () { self._promptStreakGift() }, 300)
          } else if (res.cancel) {
            // ★ 去语境练习场（学习流入口）
            try {
              wx.navigateTo({ url: '/pages/practice/practice' })
            } catch (e) {
              try { wx.switchTab({ url: '/pages/practice/practice' }) } catch (e2) {}
            }
          }
        }
      })
    } catch (e) { console.warn('[app] prompt streak gift failed:', e.message) }
  },

  /** 格式化会员到期时间 */
  _fmtExpire(ts) {
    if (!ts) return ''
    var d = new Date(ts)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  },

  showChangelogIfNeeded() {
    if (!changelog.checkChangelog()) return
    const log = changelog.getLatestChangelog()
    if (!log) return

    // 延迟弹出，避免干扰云初始化
    setTimeout(() => {
      const content = '📢 ' + log.items.join('\n• ') + (log.note ? '\n\n' + log.note : '')
      wx.showModal({
        title: '更新日志 v' + log.version,
        content: content,
        confirmText: '知道了',
        showCancel: false,
        success: () => changelog.markChangelogSeen()
      })
    }, 1500)
  },

  /**
   * ★★ 构建全局单词-释义映射表 ★★
   *
   * 从本地 Storage 读取所有已下载词库的单词数据，
   * 构建 { 小写单词: 释义 } 映射表，供任意页面快速查询。
   *
   * 数据来源（按优先级）：
   *   1. qb_unknown_words_{bankId} — 扁平单词数组（主要来源）
   *   2. qb_bank_{bankId} — 完整词库数据（兜底）
   *
   * 性能：5000 词以内 < 50ms，内存占用 < 500KB
   */
  buildGlobalWordMap() {
    try {
      var t0 = Date.now()
      var map = {}
      var phoneticMap = {}  // ★ 音标映射
      var info = wx.getStorageInfoSync()
      var keys = info.keys || []
      var bankIdsFromUnknown = {}

      // ★ 1. 从 qb_unknown_words_* 读取（主要来源）
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i]
        if (k.indexOf('qb_unknown_words_') !== 0) continue
        var bankId = k.substring('qb_unknown_words_'.length)
        // ★ 学习轨道：乱序轨的词表与顺序轨完全相同（仅顺序不同），跳过避免重复遍历
        if (bankId.indexOf('@r') > 0) continue
        bankIdsFromUnknown[bankId] = true
        try {
          var words = wx.getStorageSync(k)
          if (!words || !words.length) continue
          for (var j = 0; j < words.length; j++) {
            var w = words[j]
            if (w && w.word) {
              var key = w.word.toLowerCase().trim()
              if (key && !map[key]) {
                map[key] = w.meaning || ''
                if (w.phonetic) phoneticMap[key] = w.phonetic  // ★ 音标
              }
            }
          }
        } catch (e) { console.warn('[app] 读取unknown_words异常:', e && e.message || e) }
      }

      // ★ 2. 从 qb_bank_* 读取（兜底：unknown_words 不存在的词库）
      var bankStorage = require('./utils/bankStorage')
      for (var m = 0; m < keys.length; m++) {
        var bk = keys[m]
        if (bk.indexOf('qb_bank_') !== 0 || bk.indexOf('_version') !== -1) continue
        if (/__\d+$/.test(bk)) continue  // ★ 跳过大词库分块（随主 key 处理）
        var bid = bk.substring('qb_bank_'.length)
        if (bankIdsFromUnknown[bid]) continue  // 已从 unknown_words 读取
        try {
          var bankData = bankStorage.readBank(bid)
          if (!bankData || !bankData.words || !bankData.words.length) continue
          for (var n = 0; n < bankData.words.length; n++) {
            var bw = bankData.words[n]
            if (bw && bw.word) {
              var bkey = bw.word.toLowerCase().trim()
              if (bkey && !map[bkey]) {
                map[bkey] = bw.meaning || ''
                if (bw.phonetic) phoneticMap[bkey] = bw.phonetic  // ★ 音标
              }
            }
          }
        } catch (e) { console.warn('[app] 读取bank数据异常:', e && e.message || e) }
      }

      // ★ 3. 合并内置基础词表（the/is/was 等常见词）
      //   ★ 已移到云存储：staticDataLoader 缓存命中则合并，未下载完成则下次重建时补齐
      var basicMap = staticDataLoader.getSync('basicWords') || {}
      for (var bk2 in basicMap) {
        if (!map[bk2]) {
          map[bk2] = basicMap[bk2]
        }
      }

      this.globalData.fullWordMap = map
      this.globalData.phoneticMap = phoneticMap  // ★ 音标映射
      this.globalData._lastBuildMapTime = Date.now()

      var count = Object.keys(map).length
      var elapsed = Date.now() - t0
      console.log('[app] 全局词库映射表已构建，共 ' + count + ' 个单词，耗时 ' + elapsed + 'ms')
    } catch (e) {
      console.warn('[app] buildGlobalWordMap 异常:', e.message || e)
      this.globalData.fullWordMap = {}
      this.globalData.phoneticMap = {}
    }
  },

  /**
   * ★ 查询单词释义（全局映射表）
   *
   * @param {string} word - 待查询单词（可为任意大小写、含标点）
   * @returns {string|null} 释义文本，找不到返回 null
   *
   * 使用方式：var meaning = getApp().getWordMeaning('Important')
   */
  getWordMeaning(word) {
    if (!word) return null
    var map = this.globalData.fullWordMap
    if (!map) return null
    // 清理：去首尾非字母字符，转小写
    var clean = word.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '').toLowerCase()
    if (!clean) return null
    return map[clean] || null
  },

  /** ★ 查询单词音标（全局映射表） */
  getWordPhonetic(word) {
    if (!word) return null
    var map = this.globalData.phoneticMap
    if (!map) return null
    var clean = word.replace(/^[^a-zA-Z']+|[^a-zA-Z']+$/g, '').toLowerCase()
    if (!clean) return null
    return map[clean] || null
  },

  /**
   * ★★ 统一会员权限判断（所有 AI 功能入口在渲染/触发前调用）
   * @param {string} feature - wordDetailBasic|wordDetailAi|context|article|smartRepeat
   * @param {string} [bankId] - 当前词库 ID（词库解锁判断用；article 可不传）
   * @returns {{ ok: boolean, reason: 'free'|'monthly'|'bank'|'lifetime'|'share'|'dev'|'paywall' }}
   */
  vipCheck(feature, bankId) {
    return membershipService.canAccess(feature, bankId)
  },

  /** ★ 调试用：重置为免费用户 | 控制台用法：getApp().resetToFree() */
  resetToFree() {
    return membershipService.resetToFree()
  },

  /** ★ 调试用：重置为月卡会员 | 控制台用法：getApp().resetToMonthly() */
  resetToMonthly() {
    return membershipService.resetToMonthly()
  },

  /** ★ 读取会员状态（只读；过期降级由启动 checkExpiry + canAccess 实时判断负责）
   *  ★ 走服务层读取：带"强制免费用户"覆盖，直接读 vip_status 会绕过测试机制 */
  getVipStatus() {
    try {
      var s = membershipService.getVipStatus()
      if (s) {
        this.globalData.vipStatus = s
        return s
      }
    } catch (e) { console.warn('[app] 获取会员状态异常:', e && e.message || e) }
    return this.globalData.vipStatus
  },

  /** ★ 控制台输入 getApp().cloudStats() 查看云调用统计 */
  cloudStats() {
    var cs = this.globalData.cloudCallStats
    var db = this.globalData.dbCallStats
    var total = 0
    console.log('=== 云函数调用统计 ===')
    var keys = Object.keys(cs).sort(function(a, b) { return cs[b] - cs[a] })
    for (var i = 0; i < keys.length; i++) {
      console.log('  ' + keys[i] + ': ' + cs[keys[i]] + '次')
      total += cs[keys[i]]
    }
    console.log('  云函数总计: ' + total + '次')
    console.log('  数据库调用: ' + (db._total || 0) + '次')
    var ss = this.globalData.storageStats
    console.log('  云存储下载: ' + ss.download + '次 | 上传: ' + ss.upload + '次')
    console.log('===================')
    return { cloudFunctions: cs, dbCalls: db._total || 0, storage: ss, total: total }
  },

  onHide() {
    const tts = require('./services/ttsService')
    tts.stop()

    // ★ 数据安全：切后台时异步同步学习流和文章到云端
    this._syncDataToCloud()
    // ★ 数据安全：自动备份失败补偿重试
    try {
      var bs = require('./utils/backupService')
      if (bs.autoBackupCompensate) bs.autoBackupCompensate()
    } catch (e) { console.warn('[app] 备份补偿同步异常:', e.message) }

    // ★ 定时同步：15分钟后如果还在后台，再次同步（保障数据不丢）
    if (this._syncTimer) clearTimeout(this._syncTimer)
    var self = this
    this._syncTimer = setTimeout(function () { self._syncDataToCloud() }, 15 * 60 * 1000)
  },

  /** ★ 数据安全：异步同步学习流 + AI文章到云端 */
  _syncDataToCloud() {
    try {
      // 1. 学习流：检查并上传已完成但未归档的
      var ls = require('./utils/learningSession')
      if (ls.checkAndArchiveOnLaunch) ls.checkAndArchiveOnLaunch()
    } catch (e) { console.warn('[app] 学习流同步异常:', e.message) }

    try {
      // 2. AI文章：检查并上传超限的
      var ais = require('./services/aiArticleService')
      if (ais._archiveOldArticlesIfNeeded) ais._archiveOldArticlesIfNeeded()
    } catch (e) { console.warn('[app] 文章同步异常:', e.message) }
  },

  /** ★ 数据安全：检测本地数据是否丢失，引导从云端备份恢复（每天最多提示一次） */
  _checkCloudRestore() {
    try {
      var backupService = require('./utils/backupService')
      // 1. 本地已有核心数据 → 无需恢复
      if (backupService.hasLocalCoreData()) return
      // 2. 每天只检测一次
      var now = new Date()
      var dayKey = now.getFullYear() + '-' + (now.getMonth() + 1) + '-' + now.getDate()
      try { if (wx.getStorageSync('qb_restore_check_date') === dayKey) return } catch (e) {}
      // 3. 云端有备份才提示
      var self = this
      backupService.checkCloudBackup().then(function (cloud) {
        // ★ 云成本审计：这个「每天只检测一次」的标记原来写在下面的 if 里面，导致
        //   「本机无数据 + 云端也没有备份」的用户每次冷启动都要重跑一遍：
        //   getOpenid 云函数 + getTempFileURL，甚至下载整份备份文件。现在无条件写标记。
        try { wx.setStorageSync('qb_restore_check_date', dayKey) } catch (e) {}
        if (!cloud || !cloud.has || !cloud.cloudTime) return
        wx.showModal({
          title: '检测到云端备份',
          content: '发现 ' + backupService.formatTime(cloud.cloudTime) + ' 的学习备份，当前设备暂无学习数据，是否恢复？',
          confirmText: '恢复数据',
          cancelText: '暂不',
          success: function (res) {
            if (!res.confirm) return
            backupService.restore().then(function (r) {
              if (r && r.ok) {
                wx.showToast({ title: '恢复成功', icon: 'success' })
                try { self.buildGlobalWordMap() } catch (e) {}
              } else {
                wx.showModal({
                  title: '恢复失败',
                  content: (r && r.error) || '网络异常，请稍后重试',
                  showCancel: false
                })
              }
            }).catch(function (e) {
              console.warn('[app] 云端恢复异常:', e && e.message || e)
            })
          }
        })
      }).catch(function (e) {
        console.warn('[app] 云端恢复检测异常:', e && e.message || e)
      })
    } catch (e) {
      console.warn('[app] 云端恢复检测异常:', e && e.message || e)
    }
  },
})