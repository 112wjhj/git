/**
 * 设置页
 * ──────────────────────
 * 从成长足迹(profile) + 首页(index) 迁移的功能：
 * - 复习提醒设置（订阅消息 + 提醒时间 picker）
 * - 数据管理中心（备份/恢复/导出/导入/缓存/存储）
 * - 发音测试
 * - 意见反馈
 * - 使用说明（合并原使用说明+使用教程）
 * - 高级/维护工具（份数重置、时间线修复等，折叠区 + 二次确认）
 * - 开发者调试面板 + 单词详解弹窗 + 付费引导
 */
const dataManager = require('../../services/dataManager')
const debugPanel = require('../../utils/debugPanel')
const { submitFeedback } = require('../../utils/feedback')
const backupService = require('../../utils/backupService')
const storageCleaner = require('../../utils/storageCleaner')  // ★ 统一存储管理
const theme = require('../../utils/theme')                    // ★ 夜间模式主题工具

// 调试面板连续点击计数（模块级变量）
let debugTapCount = 0
let debugTapTimer = null

Page({
  data: {
    // 夜间模式开关（深色护眼主题）
    darkModeEnabled: theme.getMode() === 'dark',
    // 复习提醒
    reviewNotifyEnabled: false,
    reminderTime: '20:00',
    timeOptions: ['08:00', '12:00', '14:00', '18:00', '20:00', '21:00'],
    isAutoTime: true,
    // 数据备份
    lastBackupText: '',
    hasBackup: false,
    cloudBackupText: '加载中...',
    cloudBackupTime: 0,
    syncStatus: '',
    // 数据管理
    cacheSize: '0 MB',
    storageUsed: '0 MB',
    storageTotal: '10 MB',
    storagePercent: 0,
    storageCurrentKB: 0,
    storageLimitKB: 0,
    cleanableKB: 0,
    // 意见反馈
    feedbackText: '',
    feedbackSubmitting: false,
    // 高级/维护折叠
    maintOpen: false,
    // ★ 预载发音下载进度（空串=未在下载）
    preloadProgress: '',
    // 使用说明弹窗
    showManual: false,
    // 更新日志弹窗
    showChangelog: false,
    changelogList: [],
    appVersion: '',
    // 调试/单词详解
    debugPanelOpen: false,
    wordDetailOpen: false,
    wordDetailData: [],
    canRegenerate: false,
    showWdPaywall: false,
    wdPaywallFeature: 'wordDetail',
    // ★ 导出词库弹层（自定义替代 showActionSheet）
    exportBankOpen: false,
    exportTypeOpen: false,
    exportBankOptions: [],
    exportBankId: '',
    exportBankName: '',
    // 会员中心
    vipLevel: 'free',
    vipLabel: '免费用户',
    vipBtnText: '立即开通会员',
    memberActive: false,
    vipExpireText: '',
    bankUnlockList: [],
    showMemberPaywall: false,
    smartRepeatEnabled: true,
  },

  onShow() {
    // ★ 加载订阅状态
    try {
      var subscribeMessage = require('../../utils/subscribeMessage')
      var settings = subscribeMessage.getSettings()
      this.setData({
        reviewNotifyEnabled: settings.subscribed,
        reminderTime: settings.reminderTime,
        isAutoTime: settings.isAutoTime
      })
    } catch (e) { console.warn('[settings] 加载订阅状态异常:', e && e.message || e) }
    // ★ 加载智能加练开关
    try {
      var sr = wx.getStorageSync('smart_repeat_enabled')
      this.setData({ smartRepeatEnabled: sr !== false })
    } catch (e) { console.warn('[settings] 加载智能加练开关异常:', e && e.message || e) }
    // ★ 加载上次备份时间
    this.setData({
      lastBackupText: backupService.formatTime(backupService.getLastBackupTime()),
      hasBackup: backupService.hasBackup(),
      cloudBackupText: '加载中...',
      cloudBackupTime: 0,
      syncStatus: ''
    })
    this._checkCloudBackup()
    this._loadStorageInfo()
    this._loadStorageStatus()
    this._loadVipStatus()
  },

  /** ★ 离开页面时清理预载发音的下载进度监听，避免页面销毁后回调 setData 报错 */
  onUnload() {
    try {
      const tts = require('../../services/ttsService')
      tts.setLocalDownloadListener(null)
    } catch (e) {}
  },

  /* ====== 会员中心 ====== */
  _loadVipStatus() {
    var vs = getApp().getVipStatus()
    var expireText = ''
    if (vs.level === 'monthly' && vs.expireAt) {
      var d = new Date(vs.expireAt)
      expireText = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    }
    // 词库解锁记录
    var dataManager = require('../../services/dataManager')
    var plans = dataManager.getAllStudyPlans() || []
    var bankList = []
    var bankUnlocks = vs.bankUnlocks || {}
    for (var k in bankUnlocks) {
      if (!bankUnlocks[k]) continue
      var name = k
      for (var i = 0; i < plans.length; i++) {
        if (plans[i].bankId === k) { name = (plans[i].plan && plans[i].plan.bankName) || k; break }
      }
      bankList.push({ bankId: k, bankName: name })
    }
    // ★ 会员状态文案：优先按会员等级，其次按词库解锁。
    // 仅解锁词库的免费用户不应再显示"免费用户"，改为"词库永久会员"，消除"已解锁却显免费"的疑惑。
    var vipLabel = '免费用户'
    var vipBtnText = '立即开通会员'
    var memberActive = false
    if (vs.level === 'monthly') {
      vipLabel = '月卡会员'
      vipBtnText = '续费 / 解锁更多词库'
      memberActive = true
    } else if (vs.level === 'lifetime') {
      vipLabel = '永久会员'
      vipBtnText = '解锁更多词库'
      memberActive = true
    } else if (bankList.length > 0) {
      vipLabel = '词库永久会员'
      vipBtnText = '解锁更多词库'
      memberActive = true
    }
    this.setData({
      vipLevel: vs.level,
      vipLabel: vipLabel,
      vipBtnText: vipBtnText,
      memberActive: memberActive,
      vipExpireText: expireText,
      bankUnlockList: bankList
    })
  },

  onOpenVip() {
    this.setData({ showMemberPaywall: true })
  },
  onMemberPaywallPaid() {
    this.setData({ showMemberPaywall: false })
    this._loadVipStatus()
  },
  onMemberPaywallClose() {
    this.setData({ showMemberPaywall: false })
  },

  noop() {},

  /* ====== 数据备份恢复 ====== */
  async _checkCloudBackup() {
    try {
      var cloud = await backupService.checkCloudBackup()
      if (cloud.has) {
        var cloudTime = cloud.cloudTime || 0
        var localTime = backupService.getLastBackupTime()
        var syncStatus = ''
        if (cloudTime === 0) syncStatus = 'unknown'
        else if (localTime === 0) syncStatus = 'newer'
        else if (cloudTime > localTime) syncStatus = 'newer'
        else if (cloudTime === localTime) syncStatus = 'synced'
        else syncStatus = 'local'
        this.setData({
          hasBackup: true,
          cloudBackupText: cloudTime ? backupService.formatTime(cloudTime) : '有备份（时间未知）',
          cloudBackupTime: cloudTime,
          syncStatus: syncStatus
        })
      } else {
        this.setData({ cloudBackupText: '云端暂无备份', cloudBackupTime: 0, syncStatus: 'none' })
      }
    } catch (e) { console.warn('[settings] 云端备份检测异常:', e && e.message || e) }
  },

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

  /* ====== 数据管理中心 ====== */
  /**
   * 加载存储空间与可清理缓存大小 — ★ 轻量版（不遍历大 key）
   *
   * 只用 getStorageStatus + getCleanableSize，不对所有 key 做 JSON.stringify
   * （analyzeStorage 只在用户主动点"分析"时调用，避免 onShow 同步阻塞 UI）
   */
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
    } catch (e) { console.warn('[settings] 加载存储信息异常:', e && e.message || e) }
  },

  _loadStorageStatus() {
    // ★ 已合并到 _loadStorageInfo（analyzeStorage 一次性返回所有信息）
    // 保留空函数避免 onShow 调用报错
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

  onExportBank() {
    var self = this
    var plans = dataManager.getAllStudyPlans() || []
    if (plans.length === 0) { wx.showToast({ title: '暂无词库可导出', icon: 'none' }); return }
    var availableBanks = []
    for (var i = 0; i < plans.length; i++) {
      var p = plans[i]
      availableBanks.push({ id: p.bankId, name: (p.plan && p.plan.bankName) || p.bankId })
    }
    // ★ 修复：真机 showActionSheet 可能被系统拦截（点了没反应）
    //   改用页面内自定义弹层，完全可控
    this.setData({ exportBankOptions: availableBanks, exportBankOpen: true })
  },

  /** 导出：关闭词库选择弹层 */
  onExportBankClose() { this.setData({ exportBankOpen: false }) },

  /** 导出：选中词库 → 弹类型选择 */
  onExportBankPick(e) {
    var id = e.currentTarget.dataset.id
    var name = e.currentTarget.dataset.name
    this.setData({ exportBankOpen: false, exportTypeOpen: true, exportBankId: id, exportBankName: name })
  },

  /** 导出：关闭类型选择弹层 */
  onExportTypeClose() { this.setData({ exportTypeOpen: false }) },

  /** 导出：选中类型 → 执行导出 */
  onExportTypePick(e) {
    var type = e.currentTarget.dataset.type
    var bankId = this.data.exportBankId
    var bankName = this.data.exportBankName
    this.setData({ exportTypeOpen: false })
    if (type === '0') this._exportAllWords(bankId, bankName)
    else if (type === '1') this._exportUnknownWords(bankId, bankName)
    else if (type === '2') this._doExportTxt(bankId, bankName)
  },

  _exportAllWords(bankId, bankName) {
    var self = this
    var words = this._getAllBankWords(bankId)
    if (!words || words.length === 0) words = dataManager.getUnknownWords(bankId) || []
    if (!words || words.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    var list = []
    for (var i = 0; i < words.length; i++) list.push({ word: words[i].word || '', meaning: words[i].meaning || '' })
    if (list.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    self._writeAndShareTxt(self._buildSimpleTxtContent(list), bankId, bankName, '全部单词')
  },

  _exportUnknownWords(bankId, bankName) {
    var self = this
    var unknownWords = dataManager.getUnknownWords(bankId) || []
    var progress = dataManager.getProgress(bankId)
    var list = []
    for (var i = 0; i < unknownWords.length; i++) {
      var w = unknownWords[i]
      var wp = progress[w.id]
      var stage = wp ? (wp.stage || 0) : 0
      if (stage < 7) list.push({ word: w.word || '', meaning: w.meaning || '' })
    }
    if (list.length === 0) { wx.showToast({ title: '暂无数据可导出', icon: 'none' }); return }
    self._writeAndShareTxt(self._buildSimpleTxtContent(list), bankId, bankName, '不认识词')
  },

  _buildSimpleTxtContent(wordList) {
    var lines = []
    for (var i = 0; i < wordList.length; i++) lines.push(wordList[i].word + '  ' + wordList[i].meaning)
    return lines.join('\n')
  },

  _doExportTxt(bankId, bankName) {
    var self = this
    var progress = dataManager.getProgress(bankId)
    if (!progress) { wx.showToast({ title: '暂无标记词可导出', icon: 'none' }); return }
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
        markedList.push({ word: (detail && detail.word) || ('词ID:' + id), meaning: (detail && detail.meaning) || '' })
      }
    }
    if (markedList.length === 0) { wx.showToast({ title: '暂无标记词可导出', icon: 'none' }); return }
    self._writeAndShareTxt(self._buildSimpleTxtContent(markedList), bankId, bankName, '标记词')
  },

  _getAllBankWords(bankId) {
    try { var bank = require('../../utils/bankStorage').readBank(bankId); if (bank && bank.words) return bank.words } catch (e) { console.warn('[settings] 获取词库缓存异常:', e && e.message || e) }
    return null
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
      var typeStr = type || '标记词'
      // ★ 安卓修复：文件名含中文时 shareFileMessage 在安卓微信高频报"发送中断"（iOS 正常）
      //   分享用文件名一律纯 ASCII（内容不受影响，仍是完整中文）
      var filePath = wx.env.USER_DATA_PATH + '/qbc_export_' + bankId + '_' + Date.now() + '.txt'
      // 写前清理：删除同名旧文件（文件名含日期，防同日重复导出残留）
      try { fs.unlinkSync(filePath) } catch (e) { /* 旧文件不存在则忽略 */ }
      try { require('../../utils/backupService').freeUpSpace() } catch (e) { console.warn('[settings] 释放空间异常:', e && e.message || e) }
      this._cleanOldExports(fs)
      fs.writeFileSync(filePath, content, 'utf-8')
      wx.hideLoading()
      // ★ 修复：shareFileMessage 需基础库 2.16.1+；旧版本直接调用会报错（用户反馈导出没用）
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
        // ★ 旧版本：无法发送文件 → 提示升级
        wx.showModal({
          title: '导出完成',
          content: '文件已保存到小程序本地。\n当前微信版本（基础库 ' + baseLib + '）不支持直接发送文件，请升级微信后再导出到聊天。',
          showCancel: false
        })
      }
    } catch (e) { wx.hideLoading(); wx.showToast({ title: '导出失败：' + e.message, icon: 'none' }) }
  },

  onImportBank() {
    var self = this
    // ★ 兼容性说明弹窗：引导用户把文件发到"文件传输助手"再选（chooseMessageFile 从聊天记录选文件）
    wx.showModal({
      title: '导入词库',
      content: '请先把词库文件（JSON/TXT/CSV）发送到"文件传输助手"或任意聊天，再从聊天记录中选择。\n\n即将打开文件选择器…',
      confirmText: '选择文件',
      cancelText: '取消',
      success: function (m) {
        if (!m.confirm) return
        self._doImportBank()
      }
    })
  },

  _doImportBank() {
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
      fail: function (err) {
        console.error('[settings] chooseMessageFile 失败:', err)
        // ★ 兜底：选择器打不开时提示
        wx.showModal({
          title: '无法打开文件选择器',
          content: '请在微信聊天中选择词库文件后重试；或确认微信已升级到最新版本。',
          showCancel: false
        })
      }
    })
  },

  /* ====== 复习提醒 ====== */
  onToggleReviewNotify() {
    var self = this
    var subscribeMessage = require('../../utils/subscribeMessage')
    var current = subscribeMessage.isSubscribed()
    if (current) {
      subscribeMessage.setSubscribed(false)
      this.setData({ reviewNotifyEnabled: false })
      wx.showToast({ title: '已关闭复习提醒', icon: 'none' })
      return
    }
    var tmplId = subscribeMessage.TEMPLATE_ID
    wx.requestSubscribeMessage({
      tmplIds: [tmplId],
      success: function (res) {
        if (res[tmplId] === 'accept') {
          wx.setStorageSync('review_subscribe_status', true)
          wx.setStorageSync('last_subscribe_time', Date.now())
          wx.removeStorageSync('last_subscribe_reject_time')
          self.setData({ reviewNotifyEnabled: true })
          wx.showToast({ title: '已开启复习提醒', icon: 'success' })
        } else if (res[tmplId] === 'reject') {
          wx.setStorageSync('review_subscribe_status', false)
          wx.setStorageSync('last_subscribe_reject_time', Date.now())
          self.setData({ reviewNotifyEnabled: false })
          wx.showToast({ title: '已取消订阅', icon: 'none' })
        } else if (res[tmplId] === 'ban') {
          self.setData({ reviewNotifyEnabled: false })
          wx.showModal({
            title: '订阅被禁止',
            content: '您已禁止订阅消息。请打开微信 → 设置 → 隐私 → 订阅消息授权，重新开启后重试。',
            showCancel: false, confirmText: '知道了'
          })
        }
      },
      fail: function (err) {
        self.setData({ reviewNotifyEnabled: false })
        if (err.errMsg && err.errMsg.indexOf('cancel') >= 0) wx.showToast({ title: '已取消', icon: 'none' })
        else wx.showToast({ title: '订阅失败：' + (err.errMsg || '').substring(0, 20), icon: 'none' })
      }
    })
  },

  onReminderTimeChange(e) {
    var time = e.detail.value
    this.setData({ reminderTime: time, isAutoTime: false })
    try { require('../../utils/subscribeMessage').setReminderTime(time) } catch (e) { console.warn('[settings] 设置提醒时间异常:', e && e.message || e) }
    try { wx.setStorageSync('reminder_time', time) } catch (e) { console.warn('[settings] 保存提醒时间异常:', e && e.message || e) }
    wx.showToast({ title: '已设为 ' + time, icon: 'none' })
  },

  /* ====== 智能加练开关 ====== */
  onToggleSmartRepeat(e) {
    var enabled = e.detail.value
    this.setData({ smartRepeatEnabled: enabled })
    try { wx.setStorageSync('smart_repeat_enabled', enabled) } catch (e) { console.warn('[settings] 保存智能加练开关异常:', e && e.message || e) }
    wx.showToast({ title: enabled ? '已开启智能加练' : '已关闭智能加练', icon: 'none' })
  },

  /* ====== 夜间模式 ====== */
  onToggleDarkMode(e) {
    var enabled = e.detail.value
    this.setData({ darkModeEnabled: enabled })
    theme.setMode(enabled ? 'dark' : 'light')
    theme.refreshCurrent()
    wx.showToast({ title: enabled ? '已开启夜间模式' : '已关闭夜间模式', icon: 'none' })
  },

  /* ====== 发音测试 ====== */
  onTestAudio() {
    var tts = require('../../services/ttsService')
    wx.showToast({ title: '正在播放测试音频...', icon: 'none', duration: 2000 })
    tts.playWord('hello', { showError: true })
    setTimeout(function () {
      wx.showModal({
        title: '🔊 发音测试',
        content: '刚才播放了单词 hello 的发音。\n\n如果能听到：发音功能正常。\n\n如果听不到，请检查：\n1. 手机是否连了蓝牙耳机/音箱\n2. 手机是否开了静音模式\n3. 按音量上键调大媒体音量\n4. 退出小程序重新进入',
        confirmText: '再测一次',
        cancelText: '知道了',
        success: function (res) {
          if (res.confirm) { tts.playWord('hello', { showError: true }); wx.showToast({ title: '正在播放...', icon: 'none', duration: 2000 }) }
        }
      })
    }, 1500)
  },

  /* ====== 意见反馈 ====== */
  onFeedbackInput(e) { this.setData({ feedbackText: e.detail.value }) },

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

  /* ====== 使用说明 ====== */
  // ★ 侵权投诉处理（第三方版权内容预留入口，便于收到投诉后快速下架）
  onShowCopyrightComplaint() {
    wx.showModal({
      title: '侵权投诉处理',
      content: '若本小程序的 AI 生成内容（含"漫威英雄"等主题涉及的第三方角色/形象）侵犯了您的合法权益，请通过以下方式投诉：\n\n1. 点击右上角「···」→「反馈」提交侵权说明（请注明：权利主体、侵权内容定位、权属证明）；\n2. 或添加微信 Ww057854 联系我们。\n\n我们收到有效投诉后，将在 48 小时内核实并下架相关内容。',
      showCancel: false,
      confirmText: '知道了'
    })
  },

  onShowManual() { this.setData({ showManual: true }) },
  onHideManual() { this.setData({ showManual: false }) },

  /** ★ 更新日志弹窗 */
  onShowChangelog() {
    var changelog = require('../../utils/changelog')
    this.setData({
      showChangelog: true,
      changelogList: changelog.getAllChangelog(),
      appVersion: changelog.CURRENT_VERSION
    })
  },
  onHideChangelog() { this.setData({ showChangelog: false }) },

  /* ====== 会员服务协议 ====== */
  onOpenAgreement() {
    wx.navigateTo({ url: '/pages/agreement/agreement' })
  },

  /* ====== 高级/维护折叠 ====== */
  onToggleMaint() { this.setData({ maintOpen: !this.data.maintOpen }) },

  /* ====== 维护工具（先选词库再操作，单词库时直接执行不弹选择） ====== */

  /** ★ 从学习计划数组中按 bankId 查找计划与显示名（多处复用，消除重复查找） */
  _findPlanByBankId(plans, bankId) {
    for (var i = 0; i < plans.length; i++) {
      if (plans[i].bankId === bankId) {
        return {
          bankId: bankId,
          plan: plans[i].plan,
          name: (plans[i].plan && plans[i].plan.bankName) || bankId
        }
      }
    }
    return null
  },

  /** ★ 选择词库后执行（所有维护工具共用） */
  _selectBankAndRun(cb) {
    const plans = dataManager.getAllStudyPlans() || []
    console.log('[settings] _selectBankAndRun | plans:', plans.length)
    if (plans.length === 0) {
      console.log('[settings] 无学习计划，弹 Modal')
      wx.showModal({
        title: '暂无学习中的词库',
        content: '请先在词库广场选择一个词库开始学习，再使用维护工具。',
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }
    const items = plans.map(p => (p.plan && p.plan.bankName) || p.bankId)
    if (plans.length === 1) {
      console.log('[settings] 只有1个词库，直接执行:', plans[0].bankId)
      cb(plans[0].bankId, plans[0].plan, items[0])
      return
    }
    // ★ 超过 6 个词库时 ActionSheet 放不下（微信限制最多 6 条），改用当前词库
    if (plans.length > 6) {
      var currentBankId = dataManager.getCurrentBankId()
      var found = this._findPlanByBankId(plans, currentBankId)
      if (!found) {
        // 当前词库不在学习计划中，取第一个
        found = { bankId: plans[0].bankId, plan: plans[0].plan, name: items[0] }
      }
      console.log('[settings] 词库数>6，使用当前词库:', found.bankId)
      wx.showModal({
        title: '确认操作词库',
        content: '你正在学习 ' + plans.length + ' 个词库，将对当前词库「' + found.name + '」执行操作。',
        confirmText: '确认',
        success: function (res) {
          if (res.confirm) cb(found.bankId, found.plan, found.name)
        }
      })
      return
    }
    console.log('[settings] 多个词库，弹 ActionSheet')
    wx.showActionSheet({
      itemList: items,
      success: (res) => {
        const p = plans[res.tapIndex]
        cb(p.bankId, p.plan, items[res.tapIndex])
      },
      fail: (err) => {
        console.warn('[settings] ActionSheet 失败:', err.errMsg || err)
        // ActionSheet 失败（如用户取消或系统异常），降级使用当前词库
        var curBankId = dataManager.getCurrentBankId()
        var cur = this._findPlanByBankId(plans, curBankId)
        if (!cur) cur = { bankId: plans[0].bankId, plan: plans[0].plan, name: items[0] }
        cb(cur.bankId, cur.plan, cur.name)
      }
    })
  },

  onPreloadAudio() {
    console.log('[settings] onPreloadAudio 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      const words = dataManager.getUnknownWords(bankId)
      if (!words || words.length === 0) { wx.showToast({ title: '暂无单词数据', icon: 'none' }); return }
      const allWords = words.map(w => w.word)
      const tts = require('../../services/ttsService')
      wx.showModal({
        title: '预载发音 - ' + bankName,
        content: `将为 ${allWords.length} 个单词下载发音缓存到本地。下载完成后飞行模式下也能正常发音。需要几分钟，确认？`,
        confirmText: '开始下载',
        success: async res => {
          if (!res.confirm) return
          // ★ 真下载：preloadAndPrefetch = 查库记录 fileID + 批量换取链接 + 后台队列落盘本地文件
          this.setData({ preloadProgress: '正在查询发音记录...' })
          tts.resetLocalDownloadStats()
          tts.setLocalDownloadListener(stats => {
            const total = stats.total || 0
            if (total === 0) { this.setData({ preloadProgress: '等待下载队列...' }); return }
            const done = stats.done + stats.failed
            if (done >= total) {
              // 全部下载完成：收尾
              this.setData({ preloadProgress: '' })
              tts.setLocalDownloadListener(null)
              wx.showToast({
                title: '预载完成 ' + stats.done + ' 个' + (stats.failed > 0 ? '，失败 ' + stats.failed + ' 个' : '') + '，可离线发音',
                icon: 'none', duration: 3000
              })
            } else {
              this.setData({ preloadProgress: `下载中 ${done}/${total}` })
            }
          })
          try {
            await tts.preloadAndPrefetch(allWords, (loaded, total) => {
              this.setData({ preloadProgress: `已记录 ${loaded}/${total}，准备下载...` })
            })
            // 阶段1（查库+换链接）完成：若没有任何需要下载的词（全部已缓存或无记录），立即收尾
            const stats = tts.getLocalDownloadStats()
            if (!stats.total) {
              tts.setLocalDownloadListener(null)
              this.setData({ preloadProgress: '' })
              wx.showToast({ title: '已就绪，无需下载（已缓存或无发音记录）', icon: 'none', duration: 2500 })
            }
          } catch (e) {
            tts.setLocalDownloadListener(null)
            this.setData({ preloadProgress: '' })
            wx.showToast({ title: '预载失败，请检查网络', icon: 'none' })
          }
        }
      })
    })
  },

  onResetPart() {
    console.log('[settings] onResetPart 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      if (!plan) { wx.showToast({ title: '词库计划数据异常', icon: 'none' }); return }
      wx.showModal({
        title: '重置当前及之后份 - ' + bankName,
        content: `将第 ${plan.currentPart}～${plan.partCount} 份的进度清零、重新随机均分、清除学习保存点。确认？`,
        confirmText: '确认重置',
        success: res => {
          if (res.confirm) {
            const r = dataManager.resetCurrentPart(bankId)
            let msg = `重置 ${r.count} 词`
            if (r.stale > 0) msg += `；⚠ 残留 ${r.stale} 条活跃进度` + (r.staleParts ? `（${r.staleParts}份）` : '')
            else msg += `；✓ 零残留`
            wx.showToast({ title: msg, icon: 'none', duration: 3000 })
          }
        }
      })
    })
  },

  onReshuffleParts() {
    console.log('[settings] onReshuffleParts 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      if (!plan) { wx.showToast({ title: '词库计划数据异常', icon: 'none' }); return }
      const fromPart = plan.currentPart || 1
      if (fromPart >= plan.partCount) { wx.showToast({ title: '已到最后一份，无需重分', icon: 'none' }); return }
      wx.showModal({
        title: `从第 ${fromPart} 份开始重分 - ` + bankName,
        content: `将第 ${fromPart}～${plan.partCount} 份的未学单词打乱重新均分，已学的单词不受影响。确认？`,
        confirmText: '确认重分',
        success: res => {
          if (res.confirm) {
            const count = dataManager.reshuffleFromPart(bankId, fromPart, plan.partCount)
            wx.showToast({ title: `已重分 ${count} 个单词`, icon: 'success', duration: 2000 })
          }
        }
      })
    })
  },

  onFixTimeline() {
    console.log('[settings] onFixTimeline 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      wx.showModal({
        title: '修复复习时间线 - ' + bankName,
        content: '将检测 firstStudyAt 超过 24 小时且复习已过期的单词，重置其复习时钟从当前时间开始。确认？',
        confirmText: '开始修复',
        success: res => {
          if (res.confirm) {
            const result = dataManager.fixStaleTimestamps(bankId)
            wx.showToast({ title: result.details, icon: 'none', duration: 2500 })
          }
        }
      })
    })
  },

  onResetToday() {
    console.log('[settings] onResetToday 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      const progress = dataManager.getProgress(bankId)
      const today = new Date(); today.setHours(0, 0, 0, 0)
      const todayStart = today.getTime()
      let count = 0
      for (const id of Object.keys(progress)) {
        const wp = progress[id]
        if (!wp || wp.stage === 0) continue
        if (!wp.firstStudyAt || wp.firstStudyAt < todayStart) continue
        wp.stage = 0; wp.nextReviewAt = 0; wp.firstStudyAt = 0
        count++
      }
      if (count === 0) { wx.showToast({ title: '今日暂无新学单词', icon: 'none' }); return }
      wx.showModal({
        title: '重置今日新词 - ' + bankName,
        content: '将 ' + count + ' 个今日新学单词退回待学习状态，其他进度不变。确认？',
        confirmText: '确认重置',
        success: res => {
          if (res.confirm) {
            dataManager.saveProgress(progress, bankId)
            wx.showToast({ title: '已重置 ' + count + ' 个单词', icon: 'none' })
          }
        }
      })
    })
  },

  onReset() {
    console.log('[settings] onReset 被点击')
    this._selectBankAndRun((bankId, plan, bankName) => {
      wx.showModal({
        title: '重新开始 - ' + bankName, content: '确定放弃「' + bankName + '」的进度？其他词库不受影响。', confirmText: '确认',
        success: res => {
          if (res.confirm) {
            dataManager.removeStudyPlan(bankId)
            wx.showToast({ title: '已清空', icon: 'none' })
          }
        }
      })
    })
  },

  /** ★ 清除全部数据（重置打卡）：删除所有本地学习/打卡/偏好数据，会员权益不受影响（云端权威） */
  onClearAll() {
    console.log('[settings] onClearAll 被点击')
    var self = this
    wx.showModal({
      title: '清除全部数据',
      content: '将删除：所有词库进度、打卡天数、补签记录、每日目标与偏好设置。\n\n此操作不可恢复！已购买会员与云端备份不受影响。确认继续？',
      confirmText: '确认清除',
      confirmColor: '#e64340',
      success: res => {
        if (!res.confirm) return
        wx.showLoading({ title: '清除中...', mask: true })
        setTimeout(() => {
          try {
            var r = dataManager.clearAllData()
            wx.hideLoading()
            wx.showToast({ title: '已清除 ' + (r.removed || 0) + ' 项数据', icon: 'none' })
            // 回到首页，强制重新加载所有数据
            setTimeout(() => { wx.reLaunch({ url: '/pages/index/index' }) }, 800)
          } catch (e) {
            wx.hideLoading()
            wx.showToast({ title: '清除失败：' + (e.message || e), icon: 'none' })
          }
        }, 200)
      }
    })
  },

  /* ====== 开发者调试面板 ====== */
  onDebugTap() {
    var app = getApp()
    if (!app || !app.globalData.DEBUG_MODE) return
    var now = Date.now()
    if (!debugTapTimer || now - debugTapTimer > 1500) { debugTapCount = 0; debugTapTimer = now }
    debugTapCount++
    if (debugTapCount === 3) wx.vibrateShort({ type: 'light' })
    if (debugTapCount >= 5) {
      debugTapCount = 0; debugTapTimer = null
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
    var wordGroup = ['abandon', 'concept', 'significant', 'approach', 'analysis', 'theory', 'evidence', 'interpret']
    wx.showLoading({ title: '加载基础详解...', mask: true })
    wx.cloud.callFunction({
      name: 'aiWordDetail',
      data: { words: [{ word: word, meaning: meaning }] }
    }).then(res1 => {
      var r1 = res1.result || {}
      var base = (r1.ok && r1.data && r1.data[0]) ? r1.data[0] : { word: word, meaning: meaning, root: '', synonymDiff: '', collocations: '' }
      var baseData = [{
        word: word, meaning: meaning,
        root: base.root || '', synonymDiff: base.synonymDiff || '', collocations: base.collocations || '',
        memoryTip: '', example: '', exampleZh: '', dynamicLoaded: false, dynamicLocked: false
      }]
      this.setData({ wordDetailOpen: true, wordDetailData: baseData })
      wx.hideLoading()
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
    this._wdCancelled = true
    this.setData({ wordDetailOpen: false })
  },

  _isPaidUser() {
    // ★ 统一改用 vipCheck（兼容旧调用），按当前词库判断：解锁哪个词库，只能在该词库用 AI 单词详解
    var bankId = dataManager.getCurrentBankId() || ''
    return getApp().vipCheck('wordDetailAi', bankId).ok
  },

  onWdGenArticle() {
    var bankId = dataManager.getCurrentBankId() || ''
    if (!getApp().vipCheck('article', bankId).ok) { this.setData({ showWdPaywall: true, wdPaywallFeature: 'article' }); return }
    var words = (this.data.wordDetailData || []).map(function (d) { return d.word })
    if (words.length === 0) return
    getApp().globalData.pendingAiWordList = words
    this.setData({ wordDetailOpen: false })
    wx.switchTab({ url: '/pages/ai-reader/ai-reader' })
  },

  onWdRegenerate() {
    var bankId = dataManager.getCurrentBankId() || ''
    if (!getApp().vipCheck('wordDetailAi', bankId).ok) { this.setData({ showWdPaywall: true, wdPaywallFeature: 'wordDetail' }); return }
    if (!this.data.canRegenerate) { wx.showToast({ title: '已无更多难词', icon: 'none' }); return }
    var excludeWords = (this.data.wordDetailData || []).map(function (d) { return d.word })
    debugPanel.regenerateWordDetail(this, excludeWords)
  },

  onCloseWdPaywall() { this.setData({ showWdPaywall: false }) },

  /** wd paywall 支付成功 → 关闭弹窗，刷新会员态 */
  onWdPaywallPaid() {
    this.setData({ showWdPaywall: false })
    this._loadVipStatus()
    wx.showToast({ title: '已开通，可继续操作', icon: 'none' })
  },

  onShareAppMessage() {
    return { title: '七遍词 · 设置', path: '/pages/index/index' }
  }
})
