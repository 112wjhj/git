/**
 * 成长足迹 · 学习数据统计 + 意见反馈 + 结业推荐
 */
const dataManager = require('../../services/dataManager')
const debugPanel = require('../../utils/debugPanel')
const BANK_STYLE = require('../../utils/bankStyles')
const { submitFeedback } = require('../../utils/feedback')
const { getRecommendation } = require('../../utils/recommend')
const shareImageManager = require('../../utils/shareImageManager')
const { getTabBarPad } = require('../../utils/tabBarPad')
const backupService = require('../../utils/backupService')
const wordBanks = require('../../services/wordBanks')
const storageCleaner = require('../../utils/storageCleaner')  // ★ 统一存储管理

let debugTapCount = 0
let debugTapTimer = null

/**
 * ★ concept v4：记忆环"连续弧"参数
 *   环心半径 263rpx（环外径 560rpx、弧粗 26rpx），每段弧长 = 2πR / 当月天数
 *   相邻两天都学过时，两段弧首尾相接 → 看起来就是一整条连起来的弧；漏签那天没有弧 → 真正的断口
 */
const RING_R = 263
function ringFields(year, month) {
  const days = new Date(year, month, 0).getDate()
  // +4rpx 让相邻两天的弧互相咬合，配合方形端头 → 视觉上是一条完整的纯色环（无接缝、无"一节一节"）
  const arc = 2 * Math.PI * RING_R / days + 4
  return { ringTotal: days, ringArc: Math.round(arc * 10) / 10 }
}

Page({
  data: {
    totalWords: 0,
    streakDays: 0,
    checkedInToday: false,
    totalStudyDays: 0,
    completedBanks: 0,
    currentBank: null,
    dueReviewCount: 0,
    bankList: [],
    displayBankList: [],
    bankListExpanded: false,
    hiddenBankCount: 0,
    // 意见反馈
    feedbackText: '',
    feedbackSubmitting: false,
    // 结业推荐
    recommendation: null,
    showRecommendation: false,
    recCard: null,
    // ★ 底部 TabBar 动态留白（px）
    tabBarPad: 80,
    // ★ 补签相关
    makeupInfo: { canMakeup: false, makeupCountThisMonth: 0, missedDays: [] },
    makeupDone: false,
    // ★ 日历相关
    calendarData: null,
    calendarYear: 0,
    calendarMonth: 0,
    ringTotal: 30,   // 当月天数（决定每段弧的夹角）
    ringArc: 55,     // 每段弧长（rpx），与 ringTotal 配套
    ringMonthDays: 0, // ★ 环上亮着的天数（与环同一份数据算，保证数字和环一致）
    ringGradient: '', // ★ 环本体（conic-gradient，按天均分 N 段）
    // ★ 日历折叠（已并入打卡弹层，保留字段防旧缓存引用）
    calPopupOpen: false,
    calExpanded: false,   // ★ 弹层内日历默认收起
    // ★ 复习提醒订阅
    reviewNotifyEnabled: false,
    reminderTime: '20:00',
    timeOptions: ['08:00', '12:00', '14:00', '18:00', '20:00', '21:00'],
    isAutoTime: true,
    // ★ 数据备份
    lastBackupText: '',
    hasBackup: false,
    cloudBackupText: '加载中...',
    cloudBackupTime: 0,
    syncStatus: '',
    // ★ 数据管理中心
    cacheSize: '0 MB',
    storageUsed: '0 MB',
    storageTotal: '10 MB',
    storagePercent: 0,
    debugPanelOpen: false,
    wordDetailOpen: false,
    wordDetailData: [],
    canRegenerate: false,
    showWdPaywall: false,
    wdPaywallBankId: '',   // ★ 单词详解付费墙当前词库（无词库时为空 → 走词库选择器）
    storageCurrentKB: 0,
    storageLimitKB: 0,
    cleanableKB: 0,
    // ★ 顶部问候 + 打卡卡片
    greetingDate: '',
    greetingText: '',
    teamStreak: 0,
    hasTeam: false,
    streakDetailOpen: false,
    sdDragY: 0,
    // ★ 搭子打卡半屏弹层
    teamSheetShow: false,
    teamSheetOptions: {},
  },

  /** ★ 搭子邀请卡片进入（分享路径 /pages/profile/profile?joinTeamId=xxx） */
  onLoad(options) {
    if (options && options.joinTeamId) {
      this.setData({
        teamSheetOptions: { joinTeamId: options.joinTeamId },
        teamSheetShow: true
      })
    }
  },

  onShow() {
        this.updateTabBar()
    this.setData({ greetingDate: this._formatGreetingDate(new Date()) })
    setTimeout(() => this.computeStats(), 0)  // ★ 延迟执行，避免大词库同步IO卡UI
    this._loadTeamSummary()
    this.checkRecommendation()
    this._buildRecCard()
    // ★ 加载订阅状态
    try {
      var subscribeMessage = require('../../utils/subscribeMessage')
      var settings = subscribeMessage.getSettings()
      this.setData({
        reviewNotifyEnabled: settings.subscribed,
        reminderTime: settings.reminderTime,
        isAutoTime: settings.isAutoTime
      })
    } catch (e) {}
    this.setData({ tabBarPad: getTabBarPad() })
    // ★ 加载上次备份时间（本地快速判断）
    this.setData({
      lastBackupText: backupService.formatTime(backupService.getLastBackupTime()),
      hasBackup: backupService.hasBackup(),
      cloudBackupText: '加载中...',
      cloudBackupTime: 0,
      syncStatus: ''
    })
    // ★ 异步检测云端备份（换设备后本地无记录，但云端有备份）
    this._checkCloudBackup()
    // ★ 加载存储空间与缓存大小
    this._loadStorageInfo()
  },

  async _checkCloudBackup() {
    try {
      var cloud = await backupService.checkCloudBackup()
      if (cloud.has) {
        var cloudTime = cloud.cloudTime || 0
        var localTime = backupService.getLastBackupTime()
        var syncStatus = ''
        if (cloudTime === 0) {
          syncStatus = 'unknown'
        } else if (localTime === 0) {
          syncStatus = 'newer'
        } else if (cloudTime > localTime) {
          syncStatus = 'newer'
        } else if (cloudTime === localTime) {
          syncStatus = 'synced'
        } else {
          syncStatus = 'local'
        }
        this.setData({
          hasBackup: true,
          cloudBackupText: cloudTime ? backupService.formatTime(cloudTime) : '有备份（时间未知）',
          cloudBackupTime: cloudTime,
          syncStatus: syncStatus
        })
      } else {
        this.setData({
          cloudBackupText: '云端暂无备份',
          cloudBackupTime: 0,
          syncStatus: 'none'
        })
      }
    } catch (e) {}
  },

  /* ====== ★ 数据备份恢复 ====== */
  async onBackup() {
    wx.showLoading({ title: '备份中...', mask: true })
    try {
      var res = await backupService.backup()
      wx.hideLoading()
      if (res.ok) {
        this.setData({
          lastBackupText: backupService.formatTime(res.time),
          hasBackup: true,
          cloudBackupText: backupService.formatTime(res.time),
          cloudBackupTime: res.time,
          syncStatus: 'synced'
        })
        // ★ v2.2：附带内容（AI短文历史/语境练习场学习流）上传失败时明确提示
        var extras = res.extras || {}
        var failNames = []
        if (extras.articles && !extras.articles.ok && !extras.articles.skipped) failNames.push('AI短文历史')
        if (extras.sessions && !extras.sessions.ok && !extras.sessions.skipped) failNames.push('语境练习场记录')
        if (failNames.length > 0) {
          wx.showModal({
            title: '备份完成（部分内容未上传）',
            content: '核心学习数据已备份成功，但' + failNames.join('、') + '上传失败，恢复后这部分可能为空。请检查网络后重新备份。',
            showCancel: false
          })
        } else {
          wx.showToast({ title: '备份成功', icon: 'success' })
        }
      } else {
        wx.showModal({ title: '备份失败', content: res.error || '请稍后重试', showCancel: false })
      }
    } catch (e) {
      wx.hideLoading()
      wx.showModal({ title: '备份失败', content: '网络错误，请稍后重试', showCancel: false })
    }
  },

  onRestore() {
    var cloudText = this.data.cloudBackupText
    var tip = ''
    if (this.data.syncStatus === 'newer' && cloudText) {
      tip = '将恢复以下备份：' + cloudText + '（云端最新）\n\n此操作会覆盖当前所有学习数据，确定继续吗？'
    } else if (cloudText && cloudText !== '加载中...' && cloudText !== '云端暂无备份') {
      tip = '将恢复以下备份：' + cloudText + '\n\n此操作会覆盖当前所有学习数据，确定继续吗？'
    } else {
      tip = '将从云端恢复学习数据，覆盖当前所有数据。此操作不可撤销，确定继续吗？'
    }
    wx.showModal({
      title: '恢复数据',
      content: tip,
      confirmText: '确定恢复',
      cancelText: '取消',
      success: async (res) => {
        if (!res.confirm) return
        wx.showLoading({ title: '恢复中...', mask: true })
        try {
          var r = await backupService.restore()
          wx.hideLoading()
          if (r.ok) {
            wx.showModal({
              title: '恢复成功',
              content: '数据已恢复，请重新打开小程序',
              showCancel: false,
              success: () => { wx.restartMiniProgram() }
            })
          } else if (r.needConfirm) {
            // ★ P1-9：备份早于本地数据 → 二次确认（防止旧备份覆盖新学习进度）
            var t = '检测到云端备份早于当前设备的数据：\n'
            if (r.backupTime) t += '· 云端备份时间：' + backupService.formatTime(r.backupTime) + '\n'
            if (r.localLatest) t += '· 本地最近学习时间：' + backupService.formatTime(r.localLatest) + '\n\n'
            t += '继续恢复将丢失本地较新的学习数据，确定仍要恢复吗？'
            wx.showModal({
              title: '备份早于本地数据',
              content: t,
              confirmText: '仍要恢复',
              cancelText: '取消',
              success: function (m2) {
                if (!m2.confirm) return
                wx.showLoading({ title: '恢复中...', mask: true })
                backupService.restore(true).then(function (r2) {
                  wx.hideLoading()
                  if (r2 && r2.ok) {
                    wx.showModal({
                      title: '恢复成功',
                      content: '数据已恢复，请重新打开小程序',
                      showCancel: false,
                      success: () => { wx.restartMiniProgram() }
                    })
                  } else {
                    wx.showModal({ title: '恢复失败', content: (r2 && r2.error) || '请稍后重试', showCancel: false })
                  }
                }).catch(function () {
                  wx.hideLoading()
                  wx.showModal({ title: '恢复失败', content: '网络错误，请稍后重试', showCancel: false })
                })
              }
            })
          } else {
            wx.showModal({ title: '恢复失败', content: r.error || '请稍后重试', showCancel: false })
          }
        } catch (e) {
          wx.hideLoading()
          wx.showModal({ title: '恢复失败', content: '网络错误，请稍后重试', showCancel: false })
        }
      }
    })
  },

  /* ====== ★ 数据管理中心 ====== */

  /** 加载存储空间与可清理缓存大小 — ★ 轻量版（不遍历大 key，避免阻塞 UI） */
  _loadStorageInfo() {
    try {
      var status = storageCleaner.getStorageStatus()
      var cleanable = storageCleaner.getCleanableSize()
      var usedKB = status.currentKB
      var limitKB = status.limitKB
      var cacheKB = cleanable.totalKB

      this.setData({
        storageUsed: (usedKB / 1024).toFixed(1) + ' MB',
        storageTotal: (limitKB / 1024).toFixed(0) + ' MB',
        storagePercent: status.percent,
        cacheSize: (cacheKB / 1024).toFixed(1) + ' MB',
        storageCurrentKB: usedKB,
        storageLimitKB: limitKB,
        cleanableKB: cacheKB
      })
    } catch (e) {}
  },

  /** 清理缓存 — ★ 改用 storageCleaner.manualClean 统一清理（含 AI缓存/音频/session/孤儿词库） */
  onCleanCache() {
    var self = this
    wx.showModal({
      title: '清理缓存',
      content: '将清理音频缓存、AI详解缓存、学习保存点和孤儿词库（不影响学习进度），预计释放 ' + this.data.cacheSize + '。确认？',
      confirmText: '清理',
      success: function (res) {
        if (!res.confirm) return
        wx.showLoading({ title: '清理中...', mask: true })
        try {
          var freedKB = storageCleaner.manualClean()
          wx.hideLoading()
          wx.showToast({ title: '已释放 ' + (freedKB / 1024).toFixed(1) + ' MB', icon: 'none', duration: 2000 })
          self._loadStorageInfo()
        } catch (e) {
          wx.hideLoading()
          wx.showToast({ title: '清理失败', icon: 'none' })
        }
      }
    })
  },

  /**
   * ★★ 存储空间分析 — 弹窗显示 Top 10 大户 + 类别汇总
   *   调用 storageCleaner.analyzeStorage，同时打印完整报告到控制台
   */
  onAnalyzeStorage() {
    try {
      var r = storageCleaner.analyzeStorage()

      // 完整报告打印到控制台（开发者用）
      storageCleaner.logStorageReport()

      // 弹窗展示 Top 10 + 类别汇总
      var top10 = r.entries.slice(0, 10).map(function (e, i) {
        var mark = e.estimated ? ' ~' : ''  // 估算值标注 ~
        return (i + 1) + '. ' + e.key + mark + '\n   ' + e.kb
      }).join('\n')

      var catSummary = Object.keys(r.byCategory).map(function (c) {
        var item = r.byCategory[c]
        return item.label + ': ' + item.kb + ' KB (' + item.count + ' 项)'
      }).join('\n')

      var content = '总占用: ' + (r.totalKB / 1024).toFixed(1) + ' MB / ' + (r.limitKB / 1024).toFixed(0) + ' MB (' + r.percent + '%)\n\n' +
        '【Top 10 大户】(~ 为估算值)\n' + top10 + '\n\n' +
        '【按类别】\n' + catSummary

      wx.showModal({
        title: '存储空间分析',
        content: content,
        showCancel: false,
        confirmText: '知道了'
      })
    } catch (e) {
      wx.showToast({ title: '分析失败', icon: 'none' })
    }
  },

/** ★ 导出词库入口 — 先选词库，再选导出类型 */
onExportBank() {
    var self = this
    var plans = dataManager.getAllStudyPlans() || []
    if (plans.length === 0) { wx.showToast({ title: '暂无词库可导出', icon: 'none' }); return }
    var availableBanks = []
    for (var i = 0; i < plans.length; i++) {
      var p = plans[i]
      availableBanks.push({ id: p.bankId, name: (p.plan && p.plan.bankName) || p.bankId })
    }
    wx.showActionSheet({
      itemList: availableBanks.map(function (b) { return b.name }),
      success: function (res) {
        var bank = availableBanks[res.tapIndex]
        // ★ 修复：真机上连续弹两个 showActionSheet，第二个可能被系统拦截（点了没反应）
        setTimeout(function () {
          wx.showActionSheet({
            itemList: ['导出全部单词', '导出不认识的词', '导出难词'],
            success: function (res2) {
              if (res2.tapIndex === 0) self._exportAllWords(bank.id, bank.name)
              else if (res2.tapIndex === 1) self._exportUnknownWords(bank.id, bank.name)
              else if (res2.tapIndex === 2) self._doExportTxt(bank.id, bank.name)
            }
          })
        }, 350)
      }
    })
  },

  /** ★ 导出全部单词 */
  _exportAllWords(bankId, bankName) {
    var self = this
    // ★ 先试 qb_bank_ 缓存，读不到从 unknown_words 取（一定有）
    var words = this._getAllBankWords(bankId)
    if (!words || words.length === 0) {
      words = dataManager.getUnknownWords(bankId) || []
    }
    if (!words || words.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    var list = []
    for (var i = 0; i < words.length; i++) {
      list.push({ word: words[i].word || '', meaning: words[i].meaning || '' })
    }
    if (list.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    self._writeAndShareTxt(self._buildSimpleTxtContent(list), bankId, bankName, '全部单词')
  },

  /** ★ 导出不认识词（stage < 7） */
  _exportUnknownWords(bankId, bankName) {
    var self = this
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var progress = dataManager.getProgress(bankId)
    var list = []
    for (var i = 0; i < unknownWords.length; i++) {
      var w = unknownWords[i]
      var wp = progress[w.id]
      var stage = wp ? (wp.stage || 0) : 0
      if (stage < 7) {
        list.push({ word: w.word || '', meaning: w.meaning || '' })
      }
    }
    if (list.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    self._writeAndShareTxt(self._buildSimpleTxtContent(list), bankId, bankName, '不认识词')
  },

  /** ★ 构建简单 TXT 内容（每行"单词 释义"） */
  _buildSimpleTxtContent(wordList) {
    var lines = []
    for (var i = 0; i < wordList.length; i++) {
      lines.push(wordList[i].word + '  ' + wordList[i].meaning)
    }
    return lines.join('\n')
  },

  _doExportTxt(bankId, bankName) {
    var self = this
    var progress = dataManager.getProgress(bankId)
    if (!progress) { wx.showToast({ title: '暂无难词可导出', icon: 'none' }); return }
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var wordMap = {}
    for (var i = 0; i < unknownWords.length; i++) wordMap[unknownWords[i].id] = unknownWords[i]
    if (unknownWords.length === 0) {
      var allBankWords = self._getAllBankWords(bankId) || []
      for (var j = 0; j < allBankWords.length; j++) wordMap[allBankWords[j].id] = allBankWords[j]
    }
    var markedList = []
    for (var id in progress) {
      var wp = progress[id]
      if (wp && wp.marked) {
        var detail = wordMap[id]
        markedList.push({
          word: (detail && detail.word) || ('词ID:' + id),
          meaning: (detail && detail.meaning) || ''
        })
      }
    }
    if (markedList.length === 0) { wx.showToast({ title: '暂无难词可导出', icon: 'none' }); return }
    // ★ 统一用简单格式 + 分享文件，跟其他两个选项一致
    self._writeAndShareTxt(self._buildSimpleTxtContent(markedList), bankId, bankName, '难词')
  },

  _getAllBankWords(bankId) {
    try { var bank = require('../../utils/bankStorage').readBank(bankId); if (bank && bank.words) return bank.words } catch (e) {}
    return null
  },

  _shuffle(arr) {
    var a = arr.slice()
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t }
    return a
  },

  _buildTxtContent(wordList, mode) {
    var list = wordList
    var lines = []
    if (mode === 'merge' || list.length < 10) {
      for (var i = 0; i < list.length; i++) {
        var w = list[i]
        lines.push(w.word + '  ' + w.meaning + (w.markedAt ? '  [标记于 ' + this._fmtDate(w.markedAt) + ']' : ''))
        lines.push('')
      }
      return lines.join('\n')
    }
    var partCount = 10, partSizes = [], remaining = list.length
    for (var p = 0; p < partCount; p++) { var size = Math.ceil(remaining / (partCount - p)); partSizes.push(size); remaining -= size }
    var idx = 0
    for (var p2 = 0; p2 < partCount; p2++) {
      if (p2 > 0) lines.push('')
      lines.push('==================== 第' + (p2 + 1) + '份 ====================')
      lines.push('')
      for (var k = 0; k < partSizes[p2] && idx < list.length; k++, idx++) {
        var ww = list[idx]
        lines.push(ww.word + '  ' + ww.meaning + (ww.markedAt ? '  [标记于 ' + this._fmtDate(ww.markedAt) + ']' : ''))
        lines.push('')
      }
    }
    return lines.join('\n')
  },

  _fmtDate(ts) {
    var d = new Date(ts)
    function pad(n) { return n < 10 ? '0' + n : '' + n }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
  },

  /** ★ 清理 1 小时前的旧导出文件
   *  ★ 绝不能在 shareFileMessage 成功后立刻删文件：微信在后台异步上传，
   *    删掉会导致对方一直"对方上传中"、本机报"发送中断"（安卓尤为明显） */
  _cleanOldExports(fs) {
    try {
      var dir = wx.env.USER_DATA_PATH
      var files = fs.readdirSync(dir)
      var now = Date.now()
      for (var i = 0; i < files.length; i++) {
        var f = files[i]
        if (f.indexOf('qbc_') !== 0) continue
        try {
          var st = fs.statSync(dir + '/' + f)
          var mt = st && st.lastModifiedTime ? st.lastModifiedTime * 1000 : 0
          if (mt && now - mt > 3600 * 1000) fs.unlinkSync(dir + '/' + f)
        } catch (e) {}
      }
    } catch (e) {}
  },

  _writeAndShareTxt(content, bankId, bankName, type) {
    wx.showLoading({ title: '正在导出…' })
    try {
      var fs = wx.getFileSystemManager()
      var safeName = (bankName || bankId).replace(/[\\/:*?"<>|]/g, '_')
      var d = new Date()
      function pad(n) { return n < 10 ? '0' + n : '' + n }
      var dateStr = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      var typeStr = type || '难词'
      // ★ 安卓修复：文件名含中文时 shareFileMessage 在安卓微信高频报"发送中断"（iOS 正常）
      //   分享用文件名一律纯 ASCII（内容不受影响，仍是完整中文）
      var filePath = wx.env.USER_DATA_PATH + '/qbc_export_' + bankId + '_' + Date.now() + '.txt'
      // 写前清理：删除同名旧文件（文件名含日期，防同日重复导出残留）
      try { fs.unlinkSync(filePath) } catch (e) { /* 旧文件不存在则忽略 */ }
      try { require('../../utils/backupService').freeUpSpace() } catch (e) {}
      this._cleanOldExports(fs)
      fs.writeFileSync(filePath, content, 'utf-8')
      wx.hideLoading()
      // ★ 修复：shareFileMessage 需基础库 2.16.1+；旧版本直接调用会报错
      var sysInfo = null
      try { sysInfo = wx.getSystemInfoSync() } catch (e) {}
      var baseLib = (sysInfo && sysInfo.SDKVersion) || '0'
      var verNum = parseInt(String(baseLib).split('.')[1] || '0', 10)
      var canShareFile = verNum >= 16 || (String(baseLib).split('.')[0] === '3')
      if (canShareFile) {
        // ★ 安卓修复：必须显式传 fileName（纯 ASCII 无路径）——USER_DATA_PATH 的 wxfile:// 路径
        //   直接作为分享文件名会被安卓微信拒绝/中断（报"发送中断"、对方一直"正在上传中"）
        var shareName = 'qbc_export_' + bankId + '_' + Date.now() + '.txt'
        wx.shareFileMessage({
          filePath: filePath,
          fileName: shareName,
          success: function () {
            // ★ 不删文件！微信后台异步上传要用它（下次导出时统一清理 1 小时前的旧文件）
            wx.showToast({ title: '导出成功', icon: 'success' })
          },
          fail: function (err) {
            try { fs.unlinkSync(filePath) } catch (e) {}
            // ★ 安卓"发送中断"兜底：提供复制全文到剪贴板（粘贴到聊天/备忘录即可保存）
            wx.showModal({
              title: '发送失败',
              content: '文件发送被中断（部分安卓机型的限制）。可以把全部内容复制到剪贴板，再粘贴到聊天或备忘录保存。',
              confirmText: '复制内容',
              cancelText: '不了',
              success: function (m) {
                if (m.confirm) {
                  wx.setClipboardData({ data: content, success: function () { wx.showToast({ title: '已复制，去粘贴吧', icon: 'none' }) } })
                }
              }
            })
          }
        })
      } else {
        wx.showModal({
          title: '导出完成',
          content: '文件已保存到小程序本地。\n当前微信版本（基础库 ' + baseLib + '）不支持直接发送文件，请升级微信后再导出到聊天。',
          showCancel: false
        })
      }
    } catch (e) { wx.hideLoading(); wx.showToast({ title: '导出失败：' + e.message, icon: 'none' }) }
  },

  /** 导入自定义词库 */
  onImportBank() {
    var self = this
    // ★ 兼容性说明：引导用户先发文件到聊天再选
    wx.showModal({
      title: '导入词库',
      content: '请先把词库文件（JSON/TXT/CSV）发送到"文件传输助手"或任意聊天，再从聊天记录中选择。\n\n即将打开文件选择器…',
      confirmText: '选择文件',
      cancelText: '取消',
      success: function (m) {
        if (!m.confirm) return
        wx.chooseMessageFile({
          count: 1,
          type: 'all',   // ★ 修复：部分机型 type:'file' 无反应，用 'all' 更稳
          success: function (res) {
            var file = res.tempFiles[0]
            if (!file || !file.path) return
            try {
              var content = wx.getFileSystemManager().readFileSync(file.path, 'utf-8')
              var result = dataManager.importCustomBank(content)
              if (result.success) {
                var fileName = (file.name || '').replace(/\.[^.]+$/, '').trim() || result.bankName
                wx.showModal({
                  title: '导入成功（' + result.count + ' 词）',
                  editable: true,
                  content: fileName,
                  placeholderText: '请输入词库名称',
                  success: function (modalRes) {
                    var finalName = result.bankName
                    if (modalRes.confirm) { finalName = (modalRes.content || '').trim() || fileName; dataManager.renameCustomBank(result.bankId, finalName) }
                    wx.showToast({ title: '已导入「' + finalName + '」', icon: 'success' })
                  }
                })
              } else { wx.showToast({ title: result.message || '导入失败', icon: 'none' }) }
            } catch (e) { wx.showToast({ title: '读取文件失败', icon: 'none' }) }
          },
          fail: function () {
            wx.showModal({
              title: '无法打开文件选择器',
              content: '请在微信聊天中选择词库文件后重试；或确认微信已升级到最新版本。',
              showCancel: false
            })
          }
        })
      }
    })
  },

  /** 同步自定义 TabBar 选中态 */
  updateTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 })
    }
  },

  /* 顶部问候日期：如 7月28日 · 周二 */
  _formatGreetingDate(d) {
    const week = ['日', '一', '二', '三', '四', '五', '六']
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 · 周' + week[d.getDay()]
  },

  computeStats() {
    // ★ 诊断：输出成长足迹数据源真实状态（定位"没有学习记录"问题，打开页面即可在控制台查看）
    try {
      const diagPlans = dataManager.getAllStudyPlans()
      const diag = { plans: diagPlans.length, banks: {} }
      for (const { bankId } of diagPlans) {
        const prog = dataManager.getProgress(bankId)
        let studied = 0, firstStudy = 0, maxStage = 0
        for (const id in prog) {
          const wp = prog[id]
          if (wp && (wp.stage > 0 || wp.firstStudyAt > 0)) studied++
          if (wp && wp.firstStudyAt > 0) firstStudy++
          if (wp && wp.stage > maxStage) maxStage = wp.stage
        }
        diag.banks[bankId] = { progressKeys: Object.keys(prog).length, studied, firstStudy, maxStage }
      }
      diag.checkin = (function () { try { const r = wx.getStorageSync('qb_checkin_records'); return r ? (typeof r === 'string' ? 'str:' + r.slice(0, 40) : 'obj:' + Object.keys(r).length + '天') : 'MISSING' } catch (e) { return 'ERR:' + e.message } })()
      diag.makeup = (function () { try { const r = wx.getStorageSync('qb_makeup_days'); return r ? (Array.isArray(r) ? r.length + '天' : 'bad:' + typeof r) : 'MISSING' } catch (e) { return 'ERR' } })()
      diag.daily = (function () { try { const r = wx.getStorageSync('qb_daily_activity'); return r ? Object.keys(r).length + '天' : 'MISSING' } catch (e) { return 'ERR' } })()
      console.log('[profile诊断] 成长足迹数据源:', JSON.stringify(diag))
    } catch (e) { console.warn('[profile诊断] 输出异常:', e) }

    try {
    const allPlans = dataManager.getAllStudyPlans()
    const nowMs = Date.now()

    let totalWords = 0
    let completedBanks = 0
    let dueReviewCount = 0
    const allStudyDates = new Set()
    const bankList = []
    const currentBankId = dataManager.getCurrentBankId()
    let currentBank = null

    for (const { bankId, plan } of allPlans) {
      const stats = dataManager.getStats(bankId)
      const style = BANK_STYLE[bankId] || {}

      if (plan.currentPart > plan.partCount) {
        completedBanks++
      }

      const progress = dataManager.getProgress(bankId)
      if (progress) {
        for (const id of Object.keys(progress)) {
          const wp = progress[id]
          // ★ 累计学习 = 所有"学过"的单词数（有任何学习痕迹即算）
          //   原口径 masteredWords（stage>=7 七遍全过）导致绝大多数用户显示 0
          if (wp && (wp.stage >= 1 || wp.firstStudyAt > 0)) {
            totalWords++
          }
          if (wp && wp.firstStudyAt && wp.firstStudyAt > 0) {
            const d = new Date(wp.firstStudyAt)
            allStudyDates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
          }
          if (wp && wp.stage >= 2 && wp.stage < 7 && wp.nextReviewAt > 0 && wp.nextReviewAt <= nowMs) {
            dueReviewCount++
          }
        }
      }

      const bankItem = {
        bankId,
        bankName: stats.bankName || plan.bankName,
        icon: style.icon || '📖',
        color: style.color || '#6366F1',
        bg: style.bg || '#EEF2FF',
        mastered: stats.masteredWords || 0,
        total: stats.totalWords || 0,
        percent: stats.totalPercent || 0,
        currentPart: plan.currentPart,
        partCount: plan.partCount,
        completed: plan.currentPart > plan.partCount
      }

      if (bankId === currentBankId) currentBank = bankItem
      bankList.push(bankItem)
    }

    // 注入补签日期
    try {
      const makeupDays = wx.getStorageSync('qb_makeup_days') || []
      if (Array.isArray(makeupDays)) {
        for (const day of makeupDays) allStudyDates.add(day)
      }
    } catch (e) { /* 静默降级 */ }

    // ★ 注入显式打卡记录（新打卡系统）
    try {
      const checkinRecords = wx.getStorageSync('qb_checkin_records') || {}
      for (const dateStr in checkinRecords) allStudyDates.add(dateStr)
    } catch (e) {}

    const dates = Array.from(allStudyDates).sort().reverse()
    let streakDays = 0
    if (dates.length > 0) {
      const streakBase = new Date(); streakBase.setHours(0, 0, 0, 0)
      const yesterday = new Date(streakBase.getTime() - 24 * 3600 * 1000)
      const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`
      const streakTodayStr = `${streakBase.getFullYear()}-${String(streakBase.getMonth() + 1).padStart(2, '0')}-${String(streakBase.getDate()).padStart(2, '0')}`
      if (dates[0] === streakTodayStr || dates[0] === yesterdayStr) {
        streakDays = 1
        for (let i = 1; i < dates.length; i++) {
          const prev = new Date(dates[i - 1]), curr = new Date(dates[i])
          const diff = (prev.getTime() - curr.getTime()) / (24 * 3600 * 1000)
          if (Math.abs(diff - 1) < 0.1) streakDays++
          else break
        }
      }
    }

    // 检查今日是否已打卡
    const todayDate = new Date()
    const todayDateStr = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`
    const checkedInToday = allStudyDates.has(todayDateStr)

    // 统计当月学习天数
    const currentMonthStr = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}`
    let monthStudyDays = 0
    for (const dateStr of allStudyDates) {
      if (dateStr.startsWith(currentMonthStr)) monthStudyDays++
    }

    // 获取补签状态
    const makeupInfo = dataManager.getMakeupInfo()

    // 生成当月日历数据
    const calBase = new Date()
    const calYear = this.data.calendarYear || calBase.getFullYear()
    const calMonth = this.data.calendarMonth || (calBase.getMonth() + 1)
    const calendarData = this.buildCalendarData(calYear, calMonth)

    // ★ 合并为一次 setData
    this.setData({
      totalWords, streakDays, checkedInToday, totalStudyDays: dates.length,
      monthStudyDays, completedBanks, currentBank, dueReviewCount, bankList,
      displayBankList: bankList.slice(0, 2),
      bankListExpanded: false,
      hiddenBankCount: Math.max(0, bankList.length - 2),
      dailyGoal: dataManager.getDailyGoal(),
      todayLearnCount: dataManager.getTodayLearnCount(),
      makeupInfo,
      calendarData, calendarYear: calYear, calendarMonth: calMonth,
      ...ringFields(calYear, calMonth),
      greetingText: checkedInToday ? '今日已打卡，继续保持' : '今日还未打卡，去学一组吧'
    })
    this._scheduleRingDraw()   // ★ 环改用 Canvas 绘制，数据更新后重绘
    } catch (e) {
      // ★ 防御：computeStats 异常不再静默——控制台打印堆栈 + 页面提示，避免"成长足迹空白但不知道原因"
      console.error('[profile] computeStats 异常:', e && (e.stack || e.message || e))
      try {
        wx.showToast({ title: '统计计算异常：' + ((e && e.message) || e), icon: 'none', duration: 3000 })
      } catch (e2) {}
    }
  },

  /* ======== 打卡日历 ======== */

  /**
   * 生成某月的日历数据
   * @param {number} year
   * @param {number} month - 1~12
   * @returns {{ year: number, month: number, days: Array }}
   */
  buildCalendarData(year, month) {
    // ★ 修复：记忆环用"严格口径"——只有真正学过（firstStudyAt）和补签的日子才亮，
    //   不再把"打开过 App 的打卡记录"算进来（否则会出现"只学两天、环亮半个月"）
    const studyDates = dataManager.getStudyDatesStrict()
    const now = new Date()
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

    const daysInMonth = new Date(year, month, 0).getDate()
    const firstDayOfWeek = new Date(year, month - 1, 1).getDay() // 0=周日

    const days = []

    // 填充空白
    for (let i = 0; i < firstDayOfWeek; i++) {
      days.push({ date: '', day: 0, isPlaceholder: true })
    }

    // 填充日期
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      const isToday = dateStr === todayStr
      const isFuture = dateStr > todayStr
      const hasStudy = studyDates.has(dateStr)
      const isMakeup = hasStudy && this._isMakeupDate(dateStr)

      days.push({
        date: dateStr,
        day: d,
        isToday,
        hasStudy: hasStudy && !isFuture,
        isMakeup,
        isFuture,
        // ★ 漏卡标记：过去的日期、非今天、无学习记录 → 淡红提示
        isMissed: !isFuture && !isToday && !hasStudy
      })
    }

    return { year, month, days }
  },

  /** 检查某日期是否为补签日期 */
  _isMakeupDate(dateStr) {
    try {
      const makeupDays = wx.getStorageSync('qb_makeup_days') || []
      return Array.isArray(makeupDays) && makeupDays.indexOf(dateStr) !== -1
    } catch (e) {
      return false
    }
  },

  /** 延迟重绘环（setData 后画布可能还没挂载，延一帧更稳） */
  _scheduleRingDraw() {
    var self = this
    if (this._ringTimer) clearTimeout(this._ringTimer)
    this._ringTimer = setTimeout(function () { self._updateRing() }, 60)
  },

  /**
   * ★ concept v4：记忆环 = 一圈真圆环（conic-gradient 按角度切分）
   *   - 连续学过的日子合并成一段色 → 视觉上是一条完整纯色环
   *   - 漏签那天不产生色段 → 环上就是真断口；补签那段橙色；未来一段淡底
   *   - 今天只由弧上的发光点表达（环本身保持同一个颜色）
   */
  _updateRing() {
    var days = (this.data.calendarData && this.data.calendarData.days) || []
    if (!days.length) return
    var N = this.data.ringTotal || 30
    var byDay = {}
    var studied = 0
    days.forEach(function (d) {
      if (d.isPlaceholder) return
      byDay[d.day] = d
      if (d.hasStudy || d.isMakeup) studied++
    })
    // ★ 环按"当月天数"均分成 N 份（30 天就 30 份、31 天就 31 份），每份 = 一号到 N 号：
    //   一天一段、段与段紧挨着（不留缝），只靠颜色区分：打卡亮 / 补签橙 / 没打卡暗底 / 还没到更淡
    var step = 360 / N
    var OVER = 0.15   // 相邻两段之间"咬合"0.15° → 保证画面没有一丝缝，也不会有抗锯齿白线
    var stops = []
    for (var d = 1; d <= N; d++) {
      var it = byDay[d]
      var color = '#E6E8F1'                                  // 未打卡：按下去（暗）
      if (it) {
        if (it.isMakeup) color = '#F59E0B'                   // 补签：橙
        else if (it.hasStudy) color = '#6366F1'              // 已打卡：亮
        else if (it.isFuture) color = '#F1F2F7'              // 还没到的日子：更淡
      }
      var a0 = (d - 1) * step
      var a1 = d * step
      stops.push(color + ' ' + a0.toFixed(2) + 'deg ' + (a1 + (d < N ? OVER : 0)).toFixed(2) + 'deg')
    }
    var grad = 'conic-gradient(from -90deg, ' + stops.join(', ') + ')'
    var patch = {}
    if (grad !== this.data.ringGradient) patch.ringGradient = grad
    // ★ 这一行数字与环用同一份数据算，保证"环上亮几段 = 学了几天"
    if (studied !== this.data.ringMonthDays) patch.ringMonthDays = studied
    if (Object.keys(patch).length) this.setData(patch)
  },

  /**
   * ★ concept v4：用 Canvas 2D 直接画记忆环（真圆弧，不是拼接）
   *   - 连续学过的日子合并成一段 ctx.arc → 视觉上是一条完整的纯色环
   *   - 漏签那天不画 → 真断口；补签那段橙色；未来是一整圈淡底；今天在弧上画一个发光点
   */
  _drawRing() {
    var self = this
    var days = (this.data.calendarData && this.data.calendarData.days) || []
    if (!days.length) return
    wx.createSelectorQuery().select('#ringCanvas').fields({ node: true, size: true }).exec(function (res) {
      var info = res && res[0]
      if (!info || !info.node || !info.width) return
      var canvas = info.node
      var ctx = canvas.getContext('2d')
      var dpr = 2
      try { dpr = wx.getSystemInfoSync().pixelRatio || 2 } catch (e) {}
      var W = info.width, H = info.height
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, W, H)

      var N = self.data.ringTotal || 30
      var cx = W / 2, cy = H / 2
      var SW = W * 0.047                 // 弧粗（560rpx 环 ≈ 26rpx）
      var R = cx - SW / 2 - 1            // 外缘留 1px

      // 按"日"取数据（days 数组含前置占位格，不能按下标取）
      var byDay = {}
      days.forEach(function (d) { if (!d.isPlaceholder) byDay[d.day] = d })
      var today = 0
      for (var k = 1; k <= N; k++) { if (byDay[k] && byDay[k].isToday) { today = k; break } }

      function seg(from, to, color) {
        var a0 = -Math.PI / 2 + (from - 1) * 2 * Math.PI / N
        var a1 = -Math.PI / 2 + to * 2 * Math.PI / N
        ctx.beginPath()
        ctx.arc(cx, cy, R, a0, a1)
        ctx.strokeStyle = color
        ctx.lineWidth = SW
        ctx.lineCap = 'butt'
        ctx.stroke()
      }

      // 已学 / 补签：连续的日子合并成一段真圆弧
      var runFrom = 0, runColor = ''
      for (var d = 1; d <= N; d++) {
        var it = byDay[d]
        var color = ''
        if (it && (it.hasStudy || it.isMakeup)) color = it.isMakeup ? '#F59E0B' : '#6366F1'
        if (color !== runColor) {
          if (runColor) seg(runFrom, d - 1, runColor)
          runFrom = d
          runColor = color
        }
      }
      if (runColor) seg(runFrom, N, runColor)

      // 今天：本段弧加宽发光（不再画独立圆点）
      if (today > 0 && byDay[today] && byDay[today].hasStudy) {
        var ta0 = -Math.PI / 2 + (today - 1) * 2 * Math.PI / N
        var ta1 = -Math.PI / 2 + today * 2 * Math.PI / N
        ctx.beginPath()
        ctx.arc(cx, cy, R, ta0, ta1)
        ctx.strokeStyle = 'rgba(79,70,229,0.22)'
        ctx.lineWidth = SW + 10
        ctx.lineCap = 'round'
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(cx, cy, R, ta0, ta1)
        ctx.strokeStyle = '#4F46E5'
        ctx.lineWidth = SW + 2
        ctx.lineCap = 'round'
        ctx.stroke()
      }
    })
  },

  /** 上个月 */
  onPrevMonth() {
    let { calendarYear, calendarMonth } = this.data
    calendarMonth--
    if (calendarMonth < 1) {
      calendarMonth = 12
      calendarYear--
    }
    const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
    // ★ 修复：切月必须同步 ringTotal / ringArc，否则弧的夹角与缺口位置仍按上个月算
    this.setData({ calendarData, calendarYear, calendarMonth, ...ringFields(calendarYear, calendarMonth) })
    this._scheduleRingDraw()
  },

  /** 下个月（不能超过当前月） */
  onNextMonth() {
    const now = new Date()
    let { calendarYear, calendarMonth } = this.data
    const nextMonth = calendarMonth + 1
    const nextYear = nextMonth > 12 ? calendarYear + 1 : calendarYear
    const nextM = nextMonth > 12 ? 1 : nextMonth

    // 不能超过当前月
    if (nextYear > now.getFullYear() || (nextYear === now.getFullYear() && nextM > now.getMonth() + 1)) {
      wx.showToast({ title: '不能查看未来月份', icon: 'none' })
      return
    }

    calendarMonth = nextM
    calendarYear = nextYear
    const calendarData = this.buildCalendarData(calendarYear, calendarMonth)
    // ★ 修复：切月必须同步 ringTotal / ringArc（同 onPrevMonth）
    this.setData({ calendarData, calendarYear, calendarMonth, ...ringFields(calendarYear, calendarMonth) })
    this._scheduleRingDraw()
  },

  /* ======== 结业推荐 ======== */
  checkRecommendation() {
    // 避免重复弹出
    if (this.data.showRecommendation) return

    const rec = getRecommendation()
    if (!rec) return

    // 检查是否已经对该完成词库推荐过
    const dismissedKey = `qb_rec_dismissed_${rec.completedBankId}`
    if (wx.getStorageSync(dismissedKey)) return

    this.setData({ recommendation: rec, showRecommendation: true })
  },

  onStartNewBank() {
    const { suggestedBankId } = this.data.recommendation
    const wordBanks = require('../../services/wordBanks')
    this.setData({ showRecommendation: false })
    wx.navigateTo({
      url: '/' + wordBanks.getBankPkg(suggestedBankId) + '/pages/exam/exam?bankId=' + suggestedBankId
    })
  },

  onRestLater() {
    const rec = this.data.recommendation
    wx.setStorageSync(`qb_rec_dismissed_${rec.completedBankId}`, Date.now())
    this.setData({ showRecommendation: false })
    wx.showToast({ title: '好好休息，随时回来 🌿', icon: 'none', duration: 2500 })
  },

  onSkipForNow() {
    const rec = this.data.recommendation
    wx.setStorageSync(`qb_rec_dismissed_${rec.completedBankId}`, Date.now())
    this.setData({ showRecommendation: false })
  },

  /** ★ 成长推荐卡片：跳转 AI 学习报告页 */
  onGoReport() {
    wx.navigateTo({ url: '/pages/report/report' })
  },

  /** ★ 成长推荐卡片：跳转推荐的下一本词库 */
  onGoSuggestedBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId) return
    wx.navigateTo({
      url: '/' + wordBanks.getBankPkg(bankId) + '/pages/exam/exam?bankId=' + bankId
    })
  },

  /** ★ 成长推荐卡片：计算"下一本词库"推荐（尊重用户已忽略的状态） */
  _buildRecCard() {
    const rec = getRecommendation()
    let recCard = null
    if (rec) {
      const dismissedKey = 'qb_rec_dismissed_' + rec.completedBankId
      if (!wx.getStorageSync(dismissedKey)) recCard = rec
    }
    this.setData({ recCard: recCard })
  },

  /** ★ 设置每日学习目标 */
  onSetDailyGoal() {
    var self = this
    var current = this.data.dailyGoal || 10
    wx.showActionSheet({
      itemList: ['5 个', '10 个', '15 个', '20 个', '30 个', '50 个'],
      success: function (res) {
        var goals = [5, 10, 15, 20, 30, 50]
        var goal = goals[res.tapIndex] || 10
        dataManager.setDailyGoal(goal)
        self.setData({ dailyGoal: goal })
        wx.showToast({ title: '已设为每日 ' + goal + ' 词', icon: 'none' })
      }
    })
  },

  /** 生成成长足迹海报（半屏弹层，下滑关闭） */
  onDailyPoster(e) {
    this.setData({
      posterShow: true,
      posterOptions: {
        mode: 'profile',
        totalWords: this.data.totalWords,
        streakDays: this.data.streakDays,
        totalStudyDays: this.data.totalStudyDays,
        todayCount: dataManager.getTodayLearnCount()  // ★ 今日学习数（海报统计项优先级候补）
      }
    })
  },

  /** 海报半屏弹层关闭 */
  onPosterClose() {
    this.setData({ posterShow: false })
  },

  /** ★ 搭子打卡入口（半屏弹层，下滑关闭，不再跳转页面） */
  onGoTeam() {
    this.setData({ teamSheetOptions: {}, teamSheetShow: true })
  },

  /** ★ 打卡主卡「今日状态」徽章：已打卡 → 看详情弹层；未打卡 → 回首页学习 */
  onTodayTap() {
    if (this.data.checkedInToday) {
      this.onOpenStreakDetail()
      return
    }
    wx.switchTab({ url: '/pages/index/index' })
  },

  /** ★ 月环圆点：点任意一天 → 打开打卡详情弹层（含当月日历与补签） */
  onRingDayTap() {
    this.onOpenStreakDetail()
  },

  /**
   * ★ 点环上任意一天 → 看这一天详情（原来的问题：只有点环心才有反应，点环本身没绑事件）
   *   用点击坐标反算角度 → 落在第几段 = 当月几号
   *   已打卡：弹一句状态；缺卡：直接问要不要补签
   */
  onRingTap(e) {
    var self = this
    var x = e && e.detail ? e.detail.x : undefined
    var y = e && e.detail ? e.detail.y : undefined
    if (x === undefined || y === undefined) return
    wx.createSelectorQuery().select('.rw-ring').boundingClientRect(function (rect) {
      if (!rect || !rect.width) return
      var cx = rect.left + rect.width / 2
      var cy = rect.top + rect.height / 2
      var dx = x - cx
      var dy = y - cy
      var r = Math.sqrt(dx * dx + dy * dy)
      var outer = rect.width / 2
      var thick = 26 * (rect.width / 560)      // 环厚 26rpx 换算成 px（560rpx 环宽）
      // 只认落在"环带"上的点击；环心那块有自己的点击（打开打卡详情）
      if (r > outer + 8 || r < outer - thick - 8) {
        self.onOpenStreakDetail()
        return
      }
      var N = self.data.ringTotal || 30
      var ang = Math.atan2(dy, dx) * 180 / Math.PI + 90   // 12 点方向 = 0°
      if (ang < 0) ang += 360
      var day = Math.floor(ang / (360 / N)) + 1
      if (day < 1) day = 1
      if (day > N) day = N
      self._showRingDay(day)
    }).exec()
  },

  /** 环上某一天的详情 / 补签 */
  _showRingDay(day) {
    var self = this
    var year = this.data.calendarYear
    var month = this.data.calendarMonth
    var days = (this.data.calendarData && this.data.calendarData.days) || []
    var it = null
    for (var i = 0; i < days.length; i++) {
      if (!days[i].isPlaceholder && days[i].day === day) { it = days[i]; break }
    }
    if (!it) return
    var label = month + ' 月 ' + day + ' 日'
    if (day > 31) return
    if (it.isFuture) {
      wx.showToast({ title: label + '还没到', icon: 'none' })
      return
    }
    if (it.hasStudy || it.isMakeup) {
      wx.showModal({ title: label, content: it.isMakeup ? '✓ 已补签' : '✓ 已打卡', showCancel: false, confirmText: '知道了' })
      return
    }
    var dateStr = year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0')
    wx.showModal({
      title: label,
      content: '这天没有打卡记录，要补签吗？',
      confirmText: '补签',
      cancelText: '算了',
      success: function (res) {
        if (!res.confirm) return
        var r = dataManager.doMakeup(dateStr)
        if (r && r.success) {
          wx.showToast({ title: '补签成功', icon: 'success' })
          self.computeStats()
          self._scheduleRingDraw()
        } else {
          wx.showToast({ title: (r && r.message) || '补签失败', icon: 'none' })
        }
      }
    })
  },

  /** 搭子弹层关闭：刷新顶部胶囊的搭子连续天数 */
  onTeamSheetClose() {
    this.setData({ teamSheetShow: false, teamSheetOptions: {} })
    this._loadTeamSummary()
  },

  /** ★ 静默加载搭子队伍摘要（顶部胶囊展示用）
   *  ★ 云成本审计：原来每次 profile onShow 都拉一次云端（无缓存）。
   *    改为 5 分钟本地缓存，冷启动/切页频繁时不再重复调用；队伍页关闭时会主动刷新。 */
  _loadTeamSummary(force) {
    var self = this
    if (!wx.cloud) return
    var CACHE_KEY = 'qb_team_summary_cache'
    var TTL = 5 * 60 * 1000
    try {
      var cached = wx.getStorageSync(CACHE_KEY)
      if (!force && cached && cached.t && (Date.now() - cached.t) < TTL) {
        this.setData({ hasTeam: !!cached.hasTeam, teamStreak: cached.teamStreak || 0 })
        return
      }
    } catch (e) {}
    wx.cloud.callFunction({ name: 'teamService', data: { action: 'getMyTeam' } })
      .then(function (res) {
        var r = res.result || {}
        var hasTeam = !!(r.ok && r.team)
        var teamStreak = hasTeam ? (r.team.currentStreak || 0) : 0
        self.setData({ hasTeam: hasTeam, teamStreak: teamStreak })
        try { wx.setStorageSync(CACHE_KEY, { t: Date.now(), hasTeam: hasTeam, teamStreak: teamStreak }) } catch (e) {}
      })
      .catch(function () {
        // 静默失败：保留上次状态
      })
  },

  /** ★ 打开我的打卡详情弹层 */
  onOpenStreakDetail() {
    this.setData({ streakDetailOpen: true })
  },

  /** ★ 关闭我的打卡详情弹层 */
  onCloseStreakDetail() {
    this.setData({ streakDetailOpen: false, sdDragY: 0 })
  },

  /** ★ 打卡弹层下滑手势关闭（只绑在抓手区，不拦截内容滚动） */
  onSdGripStart(e) { this._sdGripY = e.touches[0].clientY },
  onSdGripMove(e) {
    var dy = e.touches[0].clientY - this._sdGripY
    if (dy > 0) this.setData({ sdDragY: dy })
  },
  onSdGripEnd() {
    if (this.data.sdDragY > 100) { this.onCloseStreakDetail(); return }
    this.setData({ sdDragY: 0 })
  },

  /** 生成结业海报（半屏弹层，下滑关闭） */
  onGraduatePoster(e) {
    const { bankid, bankname, wordscount } = e.currentTarget.dataset
    this.setData({
      posterShow: true,
      posterOptions: {
        mode: 'graduate',
        bankId: bankid,
        bankName: bankname,
        wordsCount: wordscount,
        totalWords: this.data.totalWords,
        streakDays: this.data.streakDays,
        totalStudyDays: this.data.totalStudyDays,
        percent: 100
      }
    })
  },

  onSwitchBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId) return
    // ★ 查找词库名称用于持久化
    const plans = dataManager.getAllStudyPlans()
    const planItem = plans.find(p => p.bankId === bankId)
    const bankName = planItem ? planItem.plan.bankName : ''
    dataManager.setCurrentBankId(bankId, bankName)
    this.computeStats()
  },

  /** ★ 展开/收起词库列表 */
  onToggleBankList() {
    var expanded = !this.data.bankListExpanded
    this.setData({
      bankListExpanded: expanded,
      displayBankList: expanded ? this.data.bankList : this.data.bankList.slice(0, 2)
    })
  },

  /* ======== 意见反馈 ======== */
  onFeedbackInput(e) {
    this.setData({ feedbackText: e.detail.value })
  },

  async onSubmitFeedback() {
    const content = this.data.feedbackText
    if (!content || !content.trim()) { wx.showToast({ title: '请输入反馈内容', icon: 'none' }); return }
    if (content.trim().length < 4) { wx.showToast({ title: '反馈内容至少 4 个字', icon: 'none' }); return }
    this.setData({ feedbackSubmitting: true })
    const result = await submitFeedback({ content })
    this.setData({ feedbackSubmitting: false })
    if (result.success) {
      wx.showToast({ title: '感谢反馈！', icon: 'success' })
      this.setData({ feedbackText: '' })
    } else {
      wx.showToast({ title: result.message || '提交失败', icon: 'none' })
    }
  },

  /* ======== 补签：做任务补签（速刷 50 词 / 自测 30 题，二选一，不依赖广告） ======== */
  onMakeupEntry() {
    // ★ 统一走 _jumpMakeupTask（校验 + 弹选择 + 跳转），补最近断签日
    this._jumpMakeupTask()
  },

  /** 跳转补签任务页：带当前词库 + 任务标记 + 固定任务量（速刷 50 / 自测 30）
   *  @param {string} [type] - 'quickbrush' | 'quicktest'，缺省时弹选择
   *  @param {string} [targetDate] - 指定补签日期（日历点选），缺省补最近断签日 */
  _jumpMakeupTask(type, targetDate) {
    // ★ 指定日期优先校验（日历点选）：只校验"那一天"是否缺卡 + 本月次数
    if (targetDate) {
      const info = dataManager.getMakeupInfo()
      if (info.makeupCountThisMonth >= 3) {
        wx.showToast({ title: '本月补签次数已用完', icon: 'none' })
        return
      }
      const studyDates = dataManager.getMonthStudyDates()
      const makeupDays = (() => { try { return wx.getStorageSync('qb_makeup_days') || [] } catch (e) { return [] } })()
      if (studyDates.has(targetDate) || (Array.isArray(makeupDays) && makeupDays.indexOf(targetDate) !== -1)) {
        wx.showToast({ title: '这一天已打卡', icon: 'none' })
        return
      }
      // ★ 未来日期拦截
      const todayS = (() => {
        const t = new Date()
        return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
      })()
      if (targetDate > todayS) {
        wx.showToast({ title: '未来日期不能补签', icon: 'none' })
        return
      }
      const bankId = dataManager.getCurrentBankId()
      if (!bankId) {
        wx.showToast({ title: '暂无可用的词库，请先学习', icon: 'none' })
        return
      }
      const dateParam = '&targetDate=' + targetDate
      if (!type) {
        wx.showActionSheet({
          itemList: ['速刷 50 词补签', '自测 30 题补签'],
          success: (res) => {
            if (res.tapIndex === 0) {
              wx.navigateTo({ url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&limit=50&makeupTask=1' + dateParam })
            } else if (res.tapIndex === 1) {
              wx.navigateTo({ url: '/pages/quicktest/quicktest?bankId=' + bankId + '&limit=30&makeupTask=1' + dateParam })
            }
          }
        })
      } else if (type === 'quickbrush') {
        wx.navigateTo({ url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&limit=50&makeupTask=1' + dateParam })
      } else {
        wx.navigateTo({ url: '/pages/quicktest/quicktest?bankId=' + bankId + '&limit=30&makeupTask=1' + dateParam })
      }
      return
    }

    // 补签按钮（无指定日期）：全局校验 + 补最近断签日
    const info = dataManager.getMakeupInfo()
    const can = info.canMakeup
    if (!can) {
      if (info.makeupCountThisMonth >= 3) {
        wx.showToast({ title: '本月补签次数已用完', icon: 'none' })
      } else if (!info.allMissedDays || info.allMissedDays.length === 0) {
        wx.showToast({ title: '连续打卡未中断，暂时无需补签', icon: 'none' })
      } else {
        wx.showToast({ title: '当前无需补签', icon: 'none' })
      }
      return
    }
    const bankId = dataManager.getCurrentBankId()
    if (!bankId) {
      wx.showToast({ title: '暂无可用的词库，请先学习', icon: 'none' })
      return
    }
    const dateParam = ''
    if (!type) {
      wx.showActionSheet({
        itemList: ['速刷 50 词补签', '自测 30 题补签'],
        success: (res) => {
          if (res.tapIndex === 0) {
            wx.navigateTo({ url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&limit=50&makeupTask=1' + dateParam })
          } else if (res.tapIndex === 1) {
            wx.navigateTo({ url: '/pages/quicktest/quicktest?bankId=' + bankId + '&limit=30&makeupTask=1' + dateParam })
          }
        }
      })
      return
    }
    if (type === 'quickbrush') {
      wx.navigateTo({ url: '/pages/quickbrush/quickbrush?bankId=' + bankId + '&limit=50&makeupTask=1' + dateParam })
    } else {
      wx.navigateTo({ url: '/pages/quicktest/quicktest?bankId=' + bankId + '&limit=30&makeupTask=1' + dateParam })
    }
  },

  /* ======== 打卡日历（已并入「我的打卡」弹层，默认收起） ======== */
  onToggleCalendar() {
    this.setData({ calExpanded: !this.data.calExpanded })
  },

  /** ★ 去复习：跳转复习列表页 */
  onGoReviewList() {
    wx.navigateTo({ url: '/pages/review-list/review-list' })
  },

  /* ★ 复习提醒时间选择器（picker mode="time" 滚轮选择） */
  onReminderTimeChange(e) {
    var time = e.detail.value
    this.setData({ reminderTime: time, isAutoTime: false })
    try {
      var subscribeMessage = require('../../utils/subscribeMessage')
      subscribeMessage.setReminderTime(time)
    } catch (e) {}
    try { wx.setStorageSync('reminder_time', time) } catch (e) {}
    wx.showToast({ title: '已设为 ' + time, icon: 'none' })
  },

  /* ======== 点击日历日期 ======== */
  onTapDay(e) {
    const dateStr = e.currentTarget.dataset.date
    if (!dateStr) return

    const { calendarData } = this.data
    if (!calendarData || !calendarData.days) return

    const dayObj = calendarData.days.find(d => d.date === dateStr)
    if (!dayObj) return

    // 未来日期 → 不处理
    if (dayObj.isFuture) return

    // ★ 修复（审计 打卡域一般2）：不允许补签今天——今天未结束不算缺卡，
    //   补签今天会消耗月度额度且随后可能被自动清理回滚
    if (dayObj.isToday) {
      wx.showToast({ title: '今天还没结束，先去学习吧', icon: 'none' })
      return
    }

    // 已打卡 → 提示
    if (dayObj.hasStudy) {
      wx.showToast({ title: '已打卡 ✅', icon: 'none' })
      return
    }

    // ★ 未打卡 → 补指定日期（点哪一天补哪一天）
    this._jumpMakeupTask(undefined, dateStr)
  },

  /** ★ 复习提醒订阅开关 — 必须在点击事件中同步调用 wx.requestSubscribeMessage */
  onToggleReviewNotify() {
    var self = this
    var subscribeMessage = require('../../utils/subscribeMessage')
    var current = subscribeMessage.isSubscribed()

    if (current) {
      // 关闭
      subscribeMessage.setSubscribed(false)
      this.setData({ reviewNotifyEnabled: false })
      wx.showToast({ title: '已关闭复习提醒', icon: 'none' })
      return
    }

    // ★ 开启：直接在点击事件中同步调用，不能用 Promise 包裹
    var tmplId = subscribeMessage.TEMPLATE_ID
    console.log('[profile] 请求订阅 | tmplId:', tmplId)

    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: function (res) {
        console.log('[profile] 订阅结果:', JSON.stringify(res))
        if (res[tmplId] === 'accept') {
          wx.setStorageSync('review_subscribe_status', true)
          wx.setStorageSync('last_subscribe_time', Date.now())
          wx.removeStorageSync('last_subscribe_reject_time')
          // ★ 修复（审计 复习域 S2）：开启提醒同步云端 upsert（否则云端无记录，收不到推送）
          subscribeMessage.setSubscribed(true)
          self.setData({ reviewNotifyEnabled: true })
          wx.showToast({ title: '已开启复习提醒', icon: 'success' })
        } else if (res[tmplId] === 'reject') {
          wx.setStorageSync('review_subscribe_status', false)
          wx.setStorageSync('last_subscribe_reject_time', Date.now())
          // ★ 修复（审计 复习域 S1）：拒绝授权也同步云端取消
          subscribeMessage.setSubscribed(false)
          self.setData({ reviewNotifyEnabled: false })
          wx.showToast({ title: '已取消订阅', icon: 'none' })
        } else if (res[tmplId] === 'ban') {
          // 用户已禁止订阅，需要引导去设置开启
          self.setData({ reviewNotifyEnabled: false })
          wx.showModal({
            title: '订阅被禁止',
            content: '您已禁止订阅消息。请打开微信 → 设置 → 隐私 → 订阅消息授权，重新开启后重试。',
            showCancel: false,
            confirmText: '知道了'
          })
        }
      },
      fail: function (err) {
        console.error('[profile] 订阅调用失败:', JSON.stringify(err))
        self.setData({ reviewNotifyEnabled: false })
        if (err.errMsg && err.errMsg.indexOf('cancel') >= 0) {
          wx.showToast({ title: '已取消', icon: 'none' })
        } else {
          wx.showToast({ title: '订阅失败：' + (err.errMsg || '').substring(0, 20), icon: 'none' })
        }
      }
    })
  },

  /** ★ 选择提醒时间 */
  onSelectReminderTime() {
    var self = this
    var subscribeMessage = require('../../utils/subscribeMessage')
    wx.showActionSheet({
      itemList: this.data.timeOptions.concat(['自动（根据学习习惯）']),
      success: function (res) {
        if (res.tapIndex < self.data.timeOptions.length) {
          var time = self.data.timeOptions[res.tapIndex]
          subscribeMessage.setReminderTime(time)
          self.setData({ reminderTime: time, isAutoTime: false })
          wx.showToast({ title: '已设为 ' + time, icon: 'none' })
        } else {
          // 自动
          wx.removeStorageSync('reminder_time')
          var auto = subscribeMessage.getReminderTime()
          self.setData({ reminderTime: auto, isAutoTime: true })
          wx.showToast({ title: '已设为自动（' + auto + '）', icon: 'none' })
        }
      }
    })
  },

  /** ★ 发音测试与排查（普通用户可见，听不到声音时自助诊断） */
  onTestAudio() {
    var tts = require('../../services/ttsService')
    wx.showToast({ title: '正在播放测试音频...', icon: 'none', duration: 2000 })
    tts.playWord('hello', { showError: true })
    setTimeout(function () {
      wx.showModal({
        title: '🔊 发音测试',
        content: '刚才播放了单词 hello 的发音。\n\n如果能听到：发音功能正常。\n\n如果听不到，请检查：\n1. 手机是否连了蓝牙耳机/音箱（声音可能输出到蓝牙设备）\n2. 手机是否开了静音模式（iOS 侧边静音键）\n3. 按音量上键调大媒体音量\n4. 退出小程序重新进入\n\n仍有问题请点右上角「···」反馈。',
        confirmText: '再测一次',
        cancelText: '知道了',
        success: function (res) {
          if (res.confirm) {
            tts.playWord('hello', { showError: true })
            wx.showToast({ title: '正在播放...', icon: 'none', duration: 2000 })
          }
        }
      })
    }, 1500)
  },


  /* ====== ai-feature 合并方法（会员/调试/练习） ====== */

    _loadStorageStatus() {
    try {
      var storageCleaner = require('../../utils/storageCleaner')
      var status = storageCleaner.getStorageStatus()
      var cleanable = storageCleaner.getCleanableSize()
      this.setData({
        storagePercent: status.percent,
        storageCurrentKB: status.currentKB,
        storageLimitKB: status.limitKB,
        cleanableKB: cleanable.totalKB
      })
    } catch (e) {}
  },

    onDebugTap() {
    var app = getApp()
    if (!app || !app.globalData.DEBUG_MODE) return

    var now = Date.now()
    // 初始化或超时（>1500ms）→ 重置
    if (!debugTapTimer || now - debugTapTimer > 1500) {
      debugTapCount = 0
      debugTapTimer = now
    }

    debugTapCount++
    // 第 3 次点击给震动反馈，让用户知道"你点对了"
    if (debugTapCount === 3) {
      wx.vibrateShort({ type: 'light' })
    }
    // 第 5 次点击打开面板
    if (debugTapCount >= 5) {
      debugTapCount = 0
      debugTapTimer = null
      this.setData({ debugPanelOpen: true })
      wx.vibrateShort({ type: 'medium' })
    }
  },

    onDebugClose() { this.setData({ debugPanelOpen: false }) },

    onDebugSimulateFew() { debugPanel.simulateFewMarks() },

    onDebugSimulateMany() { debugPanel.simulateManyMarks() },

    onDebugSimulateNone() { debugPanel.simulateNone() },

    onDebugClear() { debugPanel.clearDebugData() },

    onDebugShowMarked() { debugPanel.showMarkedWords() },

    onDebugForceGenerate() { debugPanel.forceGenerate() },

    onDebugDemoDetail() { debugPanel.openWordDetailDemo(this) },

    onDebugE2ETest() { debugPanel.e2eTestWordDetail(this) },

    onDebugTestDetail() {
    var word = 'abandon'
    var meaning = 'v. 放弃；抛弃'
    // ★ 模拟一组难词，用于联动例句生成
    var wordGroup = ['abandon', 'concept', 'significant', 'approach', 'analysis', 'theory', 'evidence', 'interpret']
    wx.showLoading({ title: '加载基础详解...', mask: true })
    // ① 基础三维度（aiWordDetail，免费）
    wx.cloud.callFunction({
      name: 'aiWordDetail',
      data: { words: [{ word: word, meaning: meaning }] }
    }).then(res1 => {
      var r1 = res1.result || {}
      var base = (r1.ok && r1.data && r1.data[0]) ? r1.data[0] : { word: word, meaning: meaning, root: '', synonymDiff: '', collocations: '' }
      var baseData = [{
        word: word, meaning: meaning,
        root: base.root || '', synonymDiff: base.synonymDiff || '', collocations: base.collocations || '',
        memoryTip: '', example: '', exampleZh: '',
        dynamicLoaded: false, dynamicLocked: false
      }]
      this.setData({ wordDetailOpen: true, wordDetailData: baseData })
      wx.hideLoading()
      // ② 动态两维度（aiGenerateWordDetail，融入难词组联动）
      wx.showLoading({ title: '生成联动例句...', mask: true })
      return wx.cloud.callFunction({
        name: 'aiGenerateWordDetail',
        data: { words: [{ word: word, meaning: meaning }], wordGroup: wordGroup }
      })
    }).then(res2 => {
      wx.hideLoading()
      var r2 = res2.result || {}
      if (r2.success && r2.data && r2.data[0]) {
        var d = r2.data[0]
        console.log('========== 动态详解 ==========')
        console.log('🧠 联想记忆:', d.memoryTip)
        console.log('📝 联动例句:', d.example)
        console.log('   中文翻译:', d.exampleZh)
        console.log('==============================')
        var merged = this.data.wordDetailData.slice()
        merged[0].memoryTip = d.memoryTip || ''
        merged[0].example = d.example || ''
        merged[0].exampleZh = d.exampleZh || ''
        merged[0].dynamicLoaded = true
        this.setData({ wordDetailData: merged })
      } else {
        var failed = this.data.wordDetailData.slice()
        failed[0].dynamicLocked = true
        this.setData({ wordDetailData: failed })
        wx.showToast({ title: '动态生成失败', icon: 'none' })
      }
    }).catch(err => {
      wx.hideLoading()
      console.error('调用失败:', err)
      wx.showToast({ title: '调用失败，请重试', icon: 'none' })
    })
  },

    onCloseWordDetail() {
    this._wdCancelled = true  // ★ 标记取消：异步动态生成完成后不再更新已关闭的弹窗
    this.setData({ wordDetailOpen: false })
  },

    _isPaidUser() {
    // ★ 按当前词库判断：解锁哪个词库，只能在该词库用 AI 单词详解
    var bankId = dataManager.getCurrentBankId() || ''
    return getApp().vipCheck('wordDetailAi', bankId).ok
  },

    onWdGenArticle() {
    var bankId = dataManager.getCurrentBankId() || ''
    if (!getApp().vipCheck('article', bankId).ok) {
      this.setData({ wdPaywallBankId: bankId, showWdPaywall: true })
      return
    }
    var words = (this.data.wordDetailData || []).map(function (d) { return d.word })
    if (words.length === 0) return
    getApp().globalData.pendingAiWordList = words
    this.setData({ wordDetailOpen: false })
    wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
  },

    onWdRegenerate() {
    var bankId = dataManager.getCurrentBankId() || ''
    if (!getApp().vipCheck('wordDetailAi', bankId).ok) {
      this.setData({ wdPaywallBankId: bankId, showWdPaywall: true })
      return
    }
    if (!this.data.canRegenerate) {
      wx.showToast({ title: '已无更多难词', icon: 'none' })
      return
    }
    var excludeWords = (this.data.wordDetailData || []).map(function (d) { return d.word })
    debugPanel.regenerateWordDetail(this, excludeWords)
  },

    onCloseWdPaywall() { this.setData({ showWdPaywall: false }) },

    /** wd paywall 支付成功 → 关闭弹窗，刷新会员态（复用 settings 同款模式） */
    onWdPaywallPaid() {
      this.setData({ showWdPaywall: false })
      wx.showToast({ title: '已开通，可继续操作', icon: 'none' })
    },

    onGoPractice(e) {
    var bankId = e.currentTarget.dataset.bankid
    var bankName = e.currentTarget.dataset.bankname || '词库'
    if (!getApp().vipCheck('context', bankId).ok) {
      wx.showModal({
        title: '语境练习场 · 会员专属',
        content: '开通月卡或解锁该词库，即可使用 5 步学习流。',
        confirmText: '去开通',
        cancelText: '暂不需要',
        success: function (res) { if (res.confirm) wx.switchTab({ url: '/pages/ai-reader/ai-reader' }) }
      })
      return
    }
    wx.navigateTo({ url: '/pages/practice/practice?bankId=' + bankId + '&bankName=' + encodeURIComponent(bankName) })
  },

  noop() {},

  onShareAppMessage() {
    // ★ 搭子邀请分享（team-sheet 组件写入的覆盖配置，一次性读取）
    try {
      var override = getApp().globalData && getApp().globalData._teamShare
      if (override) {
        getApp().globalData._teamShare = null
        return override
      }
    } catch (e) {}
    return {
      title: '七遍词 · 我已累计学习 ' + this.data.totalWords + ' 个单词',
      path: '/pages/index/index',
          }
  }
})
