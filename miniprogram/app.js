const dataManager = require('./services/dataManager')
const changelog = require('./utils/changelog')
const perfMonitor = require('./utils/perfMonitor')

App({
  globalData: {
    /** ★ 自定义 TabBar 总高度（px），由 custom-tab-bar 组件计算并写入
     *   包含栏自身高度 + 底部安全区，平板/手机自动适配。
     *   tabBar 页面的 padding-bottom 应以此为基准。 */
    tabBarHeight: 50,
    // ★ 性能配置（低端机型自动降级）
    perfConfig: null,
    deviceLevel: 'high'
  },

  onLaunch() {
    // ★ 启动性能优化：onLaunch 只做绝对必要的操作，其余延迟到首屏渲染后
    // 必须同步：云开发初始化 + 分享菜单
    wx.cloud.init({
      env: 'cloud1-d8gj73kil262dd09a',
      traceUser: true
    })
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })

    // ★ 延迟执行：设备检测 + 数据清理 + 完整性检查（不阻塞首屏）
    var self = this
    setTimeout(function () {
      // 设备检测 + 降级配置
      perfMonitor.init()
      self.globalData.perfConfig = perfMonitor.getDowngradeConfig()
      self.globalData.deviceLevel = perfMonitor.getDeviceLevel()

      // 非关键启动任务（再延迟1秒，等首屏完全渲染后）
      setTimeout(function () {
        self.seedDemoIfNeededAsync()
        self.showChangelogIfNeeded()
        self._autoCleanStorage()
        self._checkDataIntegrity()
      }, 1000)
    }, 0)
  },

  /** ★ 切后台回来时检查 TTS AudioContext 是否需要重建 */
  onShow() {
    try {
      require('./services/ttsService').checkAndRebuild()
    } catch (e) {}
    // ★ 去重逻辑只在 _checkDataIntegrity 中执行一次，onShow 不重复
  },

  /**
   * ★ Storage 自动清理：删除无学习进度的词库以释放空间
   *
   *   问题：用户下载了大量词库（qb_bank_*）但没有全部使用，
   *   每个词库 200-1500KB，累计占 6MB+，10MB 限额很快耗尽。
   *   同步队列（qb_syncq_*）写不进去 → 所有同步失败。
   *
   *   策略：
   *     1. 保留有学习进度（qb_progress_* 非空）的词库
   *     2. 删除无进度词库的 bank + unknownWords + study_plan
   *     3. 清理 session 保存点 + TTS 缓存
   */
  _autoCleanStorage() {
    try {
      var info = wx.getStorageInfoSync()
      var beforeKB = info.currentSize || 0
      var limitKB = info.limitSize || 10240

      if (beforeKB < limitKB * 0.85) {
        console.log('[app] Storage 正常:', beforeKB, '/', limitKB, 'KB')
        return  // 未满 85%，无需清理
      }

      console.log('[app] 🧹 Storage 接近上限，启动自动清理... ', beforeKB, '/', limitKB, 'KB')

      var keys = info.keys
      var freedKB = 0

      // 1. 清理 Session 保存点（学习中途恢复用，可丢弃）
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i]
        if (k.indexOf('qb_study_save_') === 0 || k.indexOf('qb_review_progress_') === 0) {
          try {
            var s = (wx.getStorageSync(k) || '').length
            wx.removeStorageSync(k)
            freedKB += Math.round(s / 1024)
          } catch (e) {}
        }
      }

      // 2. ★ 三重保护：收集「有学习计划」「有进度」「当前词库」的词库，均不删除
      var banksWithPlan = {}
      var banksWithProgress = {}
      var currentBankId = ''
      try {
        var cur = wx.getStorageSync('qb_current_bank')
        if (cur) {
          try { var curObj = typeof cur === 'string' ? JSON.parse(cur) : cur; currentBankId = curObj.bankId || '' } catch (e) {}
        }
      } catch (e) {}

      for (var j = 0; j < keys.length; j++) {
        var k2 = keys[j]
        if (k2.indexOf('qb_study_plan_') === 0) {
          var pid = k2.replace('qb_study_plan_', '')
          if (pid) banksWithPlan[pid] = true
        }
        if (k2.indexOf('qb_progress_') === 0) {
          var prid = k2.replace('qb_progress_', '')
          // ★ 只要 progress key 存在就保护（无论内容是否为空）
          //   用户可能刚筛选完还没开始学，progress 可能是空对象，但已建立学习计划
          if (prid) banksWithProgress[prid] = true
        }
      }

      console.log('[app] 受保护词库 - 有计划:', Object.keys(banksWithPlan).join(',') || '无',
        '| 有进度:', Object.keys(banksWithProgress).join(',') || '无',
        '| 当前:', currentBankId || '无')

      // 3. 只删除「既无计划、又无进度、且非当前」的孤儿词库数据
      var removedBanks = []
      for (var m = 0; m < keys.length; m++) {
        var k3 = keys[m]
        if (k3.indexOf('qb_bank_') === 0 && k3.indexOf('_version') === -1) {
          var bankId = k3.replace('qb_bank_', '')
          // ★ 三重保护：有计划 / 有进度 / 是当前词库 → 一律不删
          if (banksWithPlan[bankId] || banksWithProgress[bankId] || bankId === currentBankId) {
            continue
          }
          try {
            var s3 = (wx.getStorageSync(k3) || '').length
            wx.removeStorageSync(k3)
            freedKB += Math.round(s3 / 1024)
            removedBanks.push(bankId)
            // 同时删关联的孤儿数据（study_plan 已被保护条件过滤，此处不会存在）
            try { wx.removeStorageSync('qb_unknown_words_' + bankId) } catch (e) {}
            try { wx.removeStorageSync('qb_syncq_' + bankId) } catch (e) {}
          } catch (e) {}
        }
      }

      // 4. 清理 TTS 缓存（超过 500 个时）
      var ttsCount = 0
      for (var n = 0; n < keys.length; n++) {
        if (keys[n].indexOf('tts_addr_') === 0) ttsCount++
      }
      if (ttsCount > 500) {
        for (var p = 0; p < keys.length; p++) {
          if (keys[p].indexOf('tts_addr_') === 0) {
            try {
              var s4 = (wx.getStorageSync(keys[p]) || '').length
              wx.removeStorageSync(keys[p])
              freedKB += Math.round(s4 / 1024)
            } catch (e) {}
          }
        }
        console.log('[app] 清理了', ttsCount, '个 TTS 缓存')
      }

      var after = wx.getStorageInfoSync()
      console.log('[app] 🧹 清理完成:', freedKB, 'KB',
        '| 删除词库:', removedBanks.join(', ') || '无',
        '| 剩余:', after.currentSize, '/', after.limitSize, 'KB')

      return { freedKB: freedKB, removedBanks: removedBanks, beforeKB: beforeKB, afterKB: after.currentSize }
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
    } catch (e) {}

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
    } catch (e) {}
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

  seedDemoIfNeededAsync() {
    const plan = dataManager.getStudyPlan()
    if (plan) return
    wx.setStorageSync('__seed_demo_needed', true)
  },

  onHide() {
    const tts = require('./services/ttsService')
    tts.stop()
  }
})
