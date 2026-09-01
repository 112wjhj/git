/**
 * AI 学习报告页
 * ─────────────────────────────
 * ★ AI 全盘撰写 4 页报告 + 1 张 AI 生成背景图
 * ★ 会员专属（月卡/永久/词库解锁均可看），非会员弹 paywall
 * ★ 本月任意时间可看，0 词 0 天显示空状态卡
 * ★ 24h 缓存：本月内 24 小时过期重新生成
 * ★ 数据由前端收集（数字由前端渲染），AI 只写文字
 */
var dataManager = require('../../services/dataManager')
var membershipService = require('../../services/membershipService')
var aiArticleService = require('../../services/aiArticleService')
var storageCleaner = require('../../utils/storageCleaner')

var CACHE_TTL = 24 * 3600 * 1000  // 24h 过期

Page({
  data: {
    // ===== 状态 =====
    isPro: false,
    showPaywall: false,
    loading: false,
    loadingText: 'AI 正在撰写你的学习报告...',
    loadError: '',

    // ===== 报告数据 =====
    monthLabel: '',
    generatedAt: 0,
    pages: [],             // [{ title, icon, paragraphs, encourage }]
    suggestions: [],
    coverImage: '',        // 背景图 fileID
    coverLoaded: false,

    // ===== 本月统计（前端渲染的数字卡片） =====
    stats: null,           // { studyDays, newWords, articlesGenerated, ... }

    // ===== 每日柱状图（第2页） =====
    dailyStats: [],
    maxDailyCount: 1,      // 柱状图 Y 轴最大值

    // ===== swiper =====
    currentPage: 0,
    totalPages: 0,

    // ===== 空状态 =====
    emptyState: false
  },

  onLoad() {
    var now = new Date()
    var monthLabel = now.getFullYear() + '年' + (now.getMonth() + 1) + '月'
    this.setData({ monthLabel: monthLabel })

    // ★ 会员判断：学习报告为跨词库总结场景，任一词库已解锁即可用（feature='report' 跨库放行）
    var check = getApp().vipCheck('report')
    if (!check.ok) {
      this.setData({ showPaywall: true })
      return
    }
    this.setData({ isPro: true })

    // ★ 收集本地数据
    var collected = this._collectMonthStats()
    // ★ 升级（审计改进8）：stage 分布条宽归一化最大值（不含未学的 index 0）
    var stageDist = collected.stats.stageDist || []
    var stageDistMax = 1
    for (var si = 1; si < stageDist.length; si++) {
      if (stageDist[si] > stageDistMax) stageDistMax = stageDist[si]
    }
    this.setData({
      stats: collected.stats,
      dailyStats: collected.dailyStats,
      maxDailyCount: collected.maxDailyCount,
      stageDistMax: stageDistMax
    })

    // ★ 0 词 0 天 → 空状态
    if (collected.stats.newWords === 0 && collected.stats.studyDays === 0) {
      this.setData({ emptyState: true })
      return
    }

    // ★ 检查 24h 缓存
    if (this._loadFromCache()) return

    // ★ 无缓存 → 生成
    this._generateReport()
  },

  // ★ 页面卸载：清理异步回调，防止 setData 已销毁的节点（修复 updateTextView:fail 错误）
  onUnload() {
    this._unloaded = true
    if (this._loadingTimer) {
      clearInterval(this._loadingTimer)
      this._loadingTimer = null
    }
  },

  // ===== 会员弹窗 =====
  onPaywallPaid() {
    this.setData({ showPaywall: false, isPro: true })
    this.onLoad()  // 重新走流程
  },
  onPaywallClose() {
    this.setData({ showPaywall: false })
    setTimeout(function () { wx.navigateBack() }, 100)
  },

  // ===== 收集本月学习数据 =====
  _collectMonthStats() {
    var now = new Date()
    var year = now.getFullYear()
    var month = now.getMonth()
    var monthStart = new Date(year, month, 1).getTime()
    var daysInMonth = now.getDate()  // 本月已过天数

    // ===== 本月新学词数 + 累计已学/已掌握 =====
    var allPlans = dataManager.getAllStudyPlans()
    var newWords = 0
    var totalLearned = 0
    var totalMastered = 0
    var seenWords = {}  // 跨词库去重

    for (var i = 0; i < allPlans.length; i++) {
      var bankId = allPlans[i].bankId
      var progress = dataManager.getProgress(bankId)
      var unknownWords = dataManager.getUnknownWords(bankId)
      if (!progress || !unknownWords) continue

      // 构建 word → stage 映射（同一词跨词库取最高 stage）
      for (var j = 0; j < unknownWords.length; j++) {
        var w = unknownWords[j]
        var wp = progress[w.id]
        if (!wp || !wp.stage) continue
        var wordLower = (w.word || '').toLowerCase()
        var stage = wp.stage || 0

        if (seenWords[wordLower]) {
          // 取最高 stage
          if (stage > seenWords[wordLower].stage) {
            seenWords[wordLower].stage = stage
          }
        } else {
          seenWords[wordLower] = { stage: stage, firstStudyAt: wp.firstStudyAt || 0 }
        }
      }
    }

    for (var k in seenWords) {
      var item = seenWords[k]
      if (item.stage >= 1) totalLearned++
      if (item.stage >= 7) totalMastered++
      if (item.firstStudyAt && item.firstStudyAt >= monthStart) newWords++
    }

    // ===== 本月学习天数 =====
    var studyDates = dataManager.getMonthStudyDates()
    var studyDays = 0
    if (studyDates) {
      studyDates.forEach(function (dateStr) {
        var d = new Date(dateStr)
        if (d.getFullYear() === year && d.getMonth() === month) studyDays++
      })
    }

    // ===== 本月 AI 短文统计 =====
    var hist = aiArticleService.getHistory()
    var monthArticles = []
    for (var m = 0; m < hist.length; m++) {
      var d = new Date(hist[m].date)
      if (d.getFullYear() === year && d.getMonth() === month) {
        monthArticles.push(hist[m])
      }
    }

    var genreMap = {}
    var totalInputWords = 0
    var totalUsedWords = 0
    for (var n = 0; n < monthArticles.length; n++) {
      var art = monthArticles[n]
      var gk = art.genreKey
      if (gk) genreMap[gk] = (genreMap[gk] || 0) + 1

      var inputCount = art.inputWords ? art.inputWords.length : 0
      var usedCount = art.article ? (art.article.usedWords || []).length : 0
      totalInputWords += inputCount
      totalUsedWords += usedCount
    }

    var allGenres = aiArticleService.getAllGenres()
    var genreDistribution = []
    for (var gk2 in genreMap) {
      var genreInfo = null
      for (var gi = 0; gi < allGenres.length; gi++) {
        if (allGenres[gi].key === gk2) { genreInfo = allGenres[gi]; break }
      }
      genreDistribution.push({
        label: genreInfo ? genreInfo.label : gk2,
        emoji: genreInfo ? genreInfo.emoji : '',
        count: genreMap[gk2]
      })
    }
    genreDistribution.sort(function (a, b) { return b.count - a.count })

    var coverageRate = totalInputWords > 0 ? Math.round(totalUsedWords / totalInputWords * 100) : 0

    // ===== 每日明细（本月已过天数） =====
    var dailyStats = dataManager.getDailyStats(daysInMonth)
    var maxDailyCount = 1
    var peakDay = null
    for (var p = 0; p < dailyStats.length; p++) {
      if (dailyStats[p].count > maxDailyCount) maxDailyCount = dailyStats[p].count
      if (!peakDay || dailyStats[p].count > peakDay.count) {
        peakDay = { date: dailyStats[p].dateStr, count: dailyStats[p].count }
      }
    }
    // 峰值日期格式化为 "7月15日"
    if (peakDay && peakDay.date) {
      var parts = peakDay.date.split('-')
      if (parts.length === 3) {
        peakDay.date = parseInt(parts[1]) + '月' + parseInt(parts[2]) + '日'
      }
    }

    // ===== 连续打卡 =====
    var streakInfo = dataManager.getStreakInfo()
    var streakDays = streakInfo.streakDays || 0

    // ===== 日均学习词数 =====
    var avgPerDay = studyDays > 0 ? Math.round((newWords / studyDays) * 10) / 10 : 0

    // ★ 升级（审计改进8）：7 遍阶段分布（记忆曲线可视化数据源）——
    //   按 stage 1~7 统计各阶段词数，展示"单词在记忆曲线上走到哪一步"
    var stageDist = [0, 0, 0, 0, 0, 0, 0, 0]  // index = stage（0 位保留）
    for (var sk in seenWords) {
      var sItem = seenWords[sk]
      var st = sItem.stage || 0
      if (st >= 1 && st <= 7) stageDist[st] = (stageDist[st] || 0) + 1
    }

    var stats = {
      studyDays: studyDays,
      newWords: newWords,
      articlesGenerated: monthArticles.length,
      totalUsedWords: totalUsedWords,
      coverageRate: coverageRate,
      streakDays: streakDays,
      avgPerDay: avgPerDay,
      peakDay: peakDay,
      totalLearned: totalLearned,
      totalMastered: totalMastered,
      genreDistribution: genreDistribution,
      stageDist: stageDist  // ★ [stage1..stage7] 词数
    }

    console.log('[report] 本月统计:', stats)
    return { stats: stats, dailyStats: dailyStats, maxDailyCount: maxDailyCount }
  },

  // ===== 24h 缓存 =====
  _getCacheKey() {
    var now = new Date()
    return 'qb_study_report_' + now.getFullYear() + '_' + (now.getMonth() + 1)
  },

  _loadFromCache() {
    try {
      var cached = wx.getStorageSync(this._getCacheKey())
      if (!cached) return false
      var age = Date.now() - (cached.generatedAt || 0)
      if (age > CACHE_TTL) {
        console.log('[report] 缓存已过期，重新生成')
        return false
      }
      console.log('[report] 命中 24h 缓存，直接渲染')
      this.setData({
        pages: cached.pages,
        suggestions: cached.suggestions,
        coverImage: cached.coverImage || '',
        coverLoaded: !!(cached.coverImage),
        generatedAt: cached.generatedAt,
        totalPages: cached.pages.length
      })
      return true
    } catch (e) {
      console.warn('[report] 缓存读取失败:', e.message)
      return false
    }
  },

  _saveCache(report, coverImage) {
    try {
      var cacheData = {
        generatedAt: report.generatedAt || Date.now(),
        pages: report.pages,
        suggestions: report.suggestions,
        coverImage: coverImage || ''
      }
      storageCleaner.safeSet(this._getCacheKey(), cacheData, { silent: true })
    } catch (e) {
      console.warn('[report] 缓存保存失败:', e.message)
    }
  },

  // ===== 生成报告 =====
  async _generateReport() {
    if (this.data.loading) return
    this.setData({
      loading: true,
      loadingText: 'AI 正在撰写你的学习报告...',
      loadError: ''
    })

    var self = this
    var secondsElapsed = 0

    // ★ 进度计时器（每 3 秒更新 loading 文案）— 卸载后停止 setData
    this._loadingTimer = setInterval(function () {
      if (self._unloaded) return
      secondsElapsed += 3
      if (secondsElapsed < 10) {
        self.setData({ loadingText: 'AI 正在分析你的学习数据...' })
      } else if (secondsElapsed < 20) {
        self.setData({ loadingText: 'AI 正在撰写报告段落... 已等待 ' + secondsElapsed + ' 秒' })
      } else if (secondsElapsed < 35) {
        self.setData({ loadingText: 'AI 仍在创作中，请耐心等候... 已等待 ' + secondsElapsed + ' 秒' })
      } else {
        self.setData({ loadingText: '即将完成... 已等待 ' + secondsElapsed + ' 秒' })
      }
    }, 3000)

    try {
      console.log('[report] 开始同步调云函数 aiStudyReport | timeout=50s')
      var useGateway = !!this._useGatewayAndRetry
      this._useGatewayAndRetry = false  // ★ 用完后重置
      var res = await wx.cloud.callFunction({
        name: 'aiStudyReport',
        data: {
          monthLabel: this.data.monthLabel,
          daysInMonth: new Date().getDate(),
          stats: this.data.stats,
          dailyStats: this.data.dailyStats,
          useGateway: useGateway
        },
        config: { timeout: 50000 }
      })
      clearInterval(this._loadingTimer)
      this._loadingTimer = null

      // ★ 卸载后不再 setData
      if (this._unloaded) {
        console.log('[report] 页面已卸载，丢弃生成结果')
        return
      }

      if (!res || !res.result) {
        throw new Error('云函数无响应')
      }
      if (!res.result.ok) {
        throw new Error(res.result.error || '生成失败')
      }

      console.log('[report] ✅ 报告生成成功 | generatedAt:', res.result.generatedAt)
      this._renderReport(res.result.report, res.result.generatedAt)
    } catch (e) {
      clearInterval(this._loadingTimer)
      this._loadingTimer = null
      if (this._unloaded) return
      console.error('[report] 生成失败:', e)

      // ★ 区分限流（429）和其他错误
      var errMsg = e.message || '生成失败，请稍后重试'
      var isRateLimit = errMsg.indexOf('429') >= 0
      var self = this

      if (isRateLimit) {
        // ★ 免费额度限流 → 弹窗让用户确认切资源点
        wx.showModal({
          title: 'AI 服务繁忙',
          content: '当前使用人数较多，是否切换至备用通道继续生成？',
          confirmText: '再次尝试',
          cancelText: '稍后再试',
          success: function (r) {
            if (r.confirm) {
              // ★ 用户确认 → 切资源点重新生成
              self._useGatewayAndRetry = true
              self._generateReport()
            }
          }
        })
        return
      }

      var isTimeout = errMsg.indexOf('timeout') >= 0 || errMsg.indexOf('超时') >= 0 || errMsg.indexOf('timed out') >= 0
      var isNotFound = errMsg.indexOf('not found') >= 0 || errMsg.indexOf('FUNCTIONS_NOT_FOUND') >= 0 || errMsg.indexOf('-502003') >= 0

      if (isNotFound) {
        errMsg = '云函数 aiStudyReport 未部署，请在云开发面板上传并部署该云函数'
      } else if (isTimeout) {
        errMsg = 'AI 生成超时，请稍后重试'
      }

      this.setData({
        loading: false,
        loadError: errMsg
      })
    }
  },

  // ===== 渲染报告 + 异步生背景图 =====
  _renderReport(report, generatedAt) {
    if (this._unloaded) return
    this.setData({
      pages: report.pages,
      suggestions: report.suggestions,
      generatedAt: generatedAt,
      totalPages: report.pages.length,
      currentPage: 0,
      loading: false
    })

    // 先保存一次（无背景图）→ 用户能看到报告，背景图异步加载
    this._saveCache({ ...report, generatedAt: generatedAt }, '')

    // 异步生成背景图
    if (report.coverPrompt) {
      this._generateCoverImage(report.coverPrompt, generatedAt)
    }
  },

  // ===== 异步生成背景图 =====
  _generateCoverImage(coverPrompt, generatedAt) {
    var self = this
    wx.cloud.callFunction({
      name: 'generateImage-ujRnxk',
      data: { prompt: coverPrompt }
    }).then(function (res) {
      if (self._unloaded) return
      if (!res.result || !res.result.success || !res.result.imageUrl) {
        console.warn('[report] 背景图 AI 生图失败')
        return
      }
      // 下载 → 上传云存储 → 拿 fileID
      wx.downloadFile({
        url: res.result.imageUrl,
        success: function (dl) {
          if (self._unloaded) return
          wx.cloud.uploadFile({
            cloudPath: 'report_covers/' + generatedAt + '.png',
            filePath: dl.tempFilePath,
            success: function (up) {
              if (self._unloaded) return
              self.setData({ coverImage: up.fileID, coverLoaded: true })
              // 更新缓存
              self._saveCache({
                pages: self.data.pages,
                suggestions: self.data.suggestions,
                generatedAt: generatedAt
              }, up.fileID)
              console.log('[report] ✅ 背景图生成成功:', up.fileID)
            },
            fail: function () { console.warn('[report] 背景图上传失败') }
          })
        },
        fail: function () { console.warn('[report] 背景图下载失败') }
      })
    }).catch(function (e) {
      console.warn('[report] 背景图生成异常:', e.message || e)
    })
  },

  // ===== 重新生成 =====
  onRegenerate() {
    var self = this
    wx.showModal({
      title: '重新生成报告',
      content: '将清空当前报告并重新生成（约 10-20 秒）',
      confirmText: '重新生成',
      cancelText: '取消',
      success: function (r) {
        if (r.confirm) {
          // 清缓存
          try { wx.removeStorageSync(self._getCacheKey()) } catch (e) {}
          self.setData({
            pages: [],
            suggestions: [],
            coverImage: '',
            coverLoaded: false,
            currentPage: 0,
            totalPages: 0,
            emptyState: false
          })
          self._generateReport()
        }
      }
    })
  },

  // ===== swiper 切页 =====
  onPageChange(e) {
    this.setData({ currentPage: e.detail.current })
  },

  // ===== 重试 =====
  onRetry() {
    this._generateReport()
  },

  // ===== 空状态：去学习 =====
  onGoStudy() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  // ===== 分享 =====
  onShareAppMessage() {
    var s = this.data.stats || {}
    return {
      title: '我本月学了 ' + s.newWords + ' 词，连续打卡 ' + s.streakDays + ' 天！来七遍词一起学',
      path: '/pages/index/index',
      imageUrl: this.data.coverImage || ''
    }
  },

  // ===== 背景图加载完成 =====
  onCoverLoad() {
    if (this._unloaded) return
    this.setData({ coverLoaded: true })
  }
})
