const dataManager = require('./services/dataManager')
const changelog = require('./utils/changelog')
const membershipService = require('./services/membershipService')

App({
  globalData: {
    /** ★ 自定义 TabBar 总高度（px），由 custom-tab-bar 组件计算并写入
     *   包含栏自身高度 + 底部安全区，平板/手机自动适配。
     *   tabBar 页面的 padding-bottom 应以此为基准。 */
    tabBarHeight: 50
  },

  onLaunch() {
    wx.cloud.init({
      env: 'cloud1-d8gj73kil262dd09a',
      traceUser: true
    })
    // 启用分享功能
    wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] })
    // ★ 初始化会员状态（云端为权威源，失败则本地兜底）
    membershipService.init().catch(function (e) { console.warn('[app] 会员初始化失败:', e) })
    this.seedDemoIfNeededAsync()
    this.showChangelogIfNeeded()

    // ★ 启动时 Storage 自动清理：删除从未学过的词库数据
    this._autoCleanStorage()

    // ★ 【沉没成本促单】连续打卡 7/14 天触发月卡 5 折券
    this._checkStreakGift()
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

      // 2. 找出有进度的词库
      var banksWithProgress = {}
      for (var j = 0; j < keys.length; j++) {
        var k2 = keys[j]
        if (k2.indexOf('qb_progress_') === 0) {
          var id = k2.replace('qb_progress_', '')
          try {
            var raw = wx.getStorageSync(k2) || ''
            // 有非空进度数据的才算
            if (raw.length > 2) {  // '{}' = 2
              banksWithProgress[id] = true
            }
          } catch (e) {}
        }
      }

      console.log('[app] 有进度的词库:', Object.keys(banksWithProgress).join(', ') || '无')

      // 3. 删除无进度的词库
      var removedBanks = []
      for (var m = 0; m < keys.length; m++) {
        var k3 = keys[m]
        if (k3.indexOf('qb_bank_') === 0 && k3.indexOf('_version') === -1) {
          var bankId = k3.replace('qb_bank_', '')
          if (!banksWithProgress[bankId]) {
            try {
              var s3 = (wx.getStorageSync(k3) || '').length
              wx.removeStorageSync(k3)
              freedKB += Math.round(s3 / 1024)
              removedBanks.push(bankId)

              // 同时删关联数据
              try { wx.removeStorageSync('qb_unknown_words_' + bankId) } catch (e) {}
              try { wx.removeStorageSync('qb_study_plan_' + bankId) } catch (e) {}
              try { wx.removeStorageSync('qb_syncq_' + bankId) } catch (e) {}
            } catch (e) {}
          }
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

  /**
   * 【沉没成本促单】连续打卡 7/14 天 → 发放月卡 5 折券
   * 优惠券存入 qb_pending_streak_gift，AI 阅读器页弹出领取
   */
  _checkStreakGift() {
    try {
      var streakCalculator = require('./utils/streakCalculator')
      var streakDays = streakCalculator.computeStreakDays()
      if (streakDays !== 7 && streakDays !== 14) return

      var result = membershipService.checkStreakGift(streakDays)
      if (result.gift) {
        wx.setStorageSync('qb_pending_streak_gift', result.coupon)
        console.log('[app] 🎁 连续打卡', streakDays, '天，发放月卡5折券')
      }
    } catch (e) {
      console.warn('[app] streak gift check failed:', e.message)
    }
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
