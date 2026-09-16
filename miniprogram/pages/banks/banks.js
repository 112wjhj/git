/**
 * 词库广场 · 词库管理 + 数据导入导出
 */
const wordBanks = require('../../services/wordBanks')
const dataManager = require('../../services/dataManager')
const BANK_STYLE = require('../../utils/bankStyles')
const { getTabBarPad } = require('../../utils/tabBarPad')
const shareImageManager = require('../../utils/shareImageManager')

Page({
  data: {
    banks: [],
    bankGroups: [],       // ★ 按分类分组的可选词库
    displayGroups: [],    // ★ 按当前选中分类过滤后的分组（'all' 时 = bankGroups）
    activeCat: 'all',     // ★ 当前选中的分类 key（'all'=全部）
    catTabs: [],          // ★ 顶部分类标签（全部 + 各分类）
    studyingBanks: [],
    studyingExpanded: true,    // ★ 改为默认展开：收起时用户会以为"某个词库不见了"（已在学的词库不在可选列表里）
    // ★ 直接开始：份数由用户选（不自作主张预分）
    showPartPicker: false,
    pickerBankId: '',
    pickerWordCount: 0,
    // 导入导出
    showExportPanel: false,
    showImportPanel: false,
    // ★ 底部 TabBar 动态留白（px）
    tabBarPad: 80
  },

  onShow() {
    this.updateTabBar()
    this.loadBanks()
    this.setData({ tabBarPad: getTabBarPad() })
  },

  /** 同步自定义 TabBar 选中态 */
  updateTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
  },

  loadBanks() {
    const allPlans = dataManager.getAllStudyPlans()
    const studyingIds = new Set(allPlans.map(p => p.bankId))
    const rawBanks = wordBanks.getBankList()

    // 学习中词库
    const studyingBanks = allPlans.map(({ bankId, plan }) => {
      const s = BANK_STYLE[bankId] || {}
      const stats = dataManager.getStats(bankId)
      // ★ 版本标签：旧版显示"学习中（旧版）"，已通关且有新版显示"有新词！"
      const currentVer = wordBanks.getBankVersion(bankId)
      const userVer = plan.bankVersion || 1
      const isOldVersion = userVer < currentVer
      const isCompleted = plan.currentPart > plan.partCount
      const newWords = wordBanks.getNewWordsCount(bankId)
      let versionTag = ''
      if (isOldVersion && isCompleted && newWords > 0) {
        versionTag = '有新词！+' + newWords
      } else if (isOldVersion) {
        versionTag = '学习中（旧版）'
      }
      return {
        bankId,
        bankName: stats.bankName || plan.bankName,
        total: stats.totalWords || 0,
        mastered: stats.masteredWords || 0,
        percent: stats.totalPercent || 0,
        currentPart: plan.currentPart,
        partCount: plan.partCount,
        icon: s.icon || '📖',
        color: s.color || '#6366F1',
        bg: s.bg || '#EEF2FF',
        desc: s.desc || '',
        studying: true,
        versionTag: versionTag
      }
    })

    // 未开始词库
    const availableBanks = rawBanks
      .filter(b => !studyingIds.has(b.id))
      .map(b => {
        const s = BANK_STYLE[b.id] || {}
        const count = b.count
        return {
          bankId: b.id,
          bankName: b.name,
          total: count,
          icon: s.icon || '📖',
          color: s.color || '#6366F1',
          bg: s.bg || '#EEF2FF',
          desc: s.desc || '',
          cat: b.cat || 'tongyong',   // ★ 分类（词库广场按此分组）
          displayCount: count >= 1000 ? (count / 1000).toFixed(1) + 'k' : String(count),
          studying: false
        }
      })

    // ★ 按分类分组（BANK_CATEGORIES 定义的顺序），空分类跳过
    const bankGroups = []
    const cats = (wordBanks.BANK_CATEGORIES || [])
    for (let ci = 0; ci < cats.length; ci++) {
      const c = cats[ci]
      const banks = availableBanks.filter(x => x.cat === c.key)
      if (banks.length > 0) {
        bankGroups.push({ cat: c.key, label: c.label, banks })
      }
    }

    // ★ 分类标签：全部 + 各分类（热门前置）
    const catTabs = [{ key: 'all', label: '全部' }].concat(cats.map(c => ({ key: c.key, label: c.label })))

    // 当前选中分类：若已选分类不存在（如词库被移除），回退到"全部"
    const curCat = this.data.activeCat === 'all' || bankGroups.some(g => g.cat === this.data.activeCat)
      ? this.data.activeCat : 'all'
    const displayGroups = curCat === 'all'
      ? bankGroups
      : bankGroups.filter(g => g.cat === curCat)

    this.setData({ banks: availableBanks, bankGroups, displayGroups, catTabs, activeCat: curCat, studyingBanks })
  },

  /** ★ 点击顶部分类标签：只看该分类的词库 */
  /** ★ 份数选择器：确认 → 按用户选的份数建计划并进入第 1 份 */
  onPartConfirm(e) {
    const detail = (e && e.detail) || {}
    const partCount = parseInt(detail.count) || 1
    const bankId = this.data.pickerBankId
    this.setData({ showPartPicker: false })
    if (!bankId) return
    const examEngine = require('../../services/examEngine')
    wx.showLoading({ title: '创建学习计划...', mask: true })
    examEngine.startBankDirectly(bankId, partCount).then((r) => {
      wx.hideLoading()
      if (!r.success) {
        wx.showToast({ title: r.error || '无法开始', icon: 'none' })
        return
      }
      wx.redirectTo({ url: '/' + wordBanks.getBankPkg(bankId) + '/pages/study/study?part=1' })
    }).catch(() => {
      wx.hideLoading()
      wx.showToast({ title: '创建失败，请重试', icon: 'none' })
    })
  },

  onPartPickerClose() {
    this.setData({ showPartPicker: false })
  },

  /** ★ 学习中词库：默认收起，点头部的展开/收起 */
  onToggleStudying() {
    this.setData({ studyingExpanded: !this.data.studyingExpanded })
  },

  onSelectCat(e) {
    const cat = e.currentTarget.dataset.cat || 'all'
    const displayGroups = cat === 'all'
      ? this.data.bankGroups
      : this.data.bankGroups.filter(g => g.cat === cat)
    this.setData({ activeCat: cat, displayGroups })
  },

  onSelectBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId) return
    wx.showActionSheet({
      itemList: ['直接开始学习', '先筛选认识的词'],
      success: (res) => {
        if (res.tapIndex === 1) {
          // 先筛选：进入选词测试，不认识的词才进学习计划
          wx.navigateTo({
            url: '/' + wordBanks.getBankPkg(bankId) + '/pages/exam/exam?bankId=' + bankId
          })
          return
        }
        // 直接开始：先让用户选分几份（已认识的词自动排除），确认后再建计划
        const examEngine = require('../../services/examEngine')
        wx.showLoading({ title: '准备词库...', mask: true })
        examEngine.loadDirectWords(bankId).then((r) => {
          wx.hideLoading()
          if (!r.success || !r.total) {
            wx.showToast({ title: r.error || '没有可学的单词', icon: 'none' })
            return
          }
          this.setData({
            showPartPicker: true,
            pickerBankId: bankId,
            pickerWordCount: r.total
          })
        }).catch(() => {
          wx.hideLoading()
          wx.showToast({ title: '准备失败，请重试', icon: 'none' })
        })
      }
    })
  },

  /** ★ 手动刷新词库（获取最新释义）
   *  ★ 修复：原来只刷新"学习中"词库——用户没在学 gaokao 时点刷新无效，
   *    改为刷新【所有】内置词库 + 学习中词库；失败时明确提示原因 */
  async onRefreshBanks() {
    var allIds = []
    // 内置词库（全部刷新，含未学习的——用户反馈"刷新了还是老词库"往往是因为没在学它）
    try {
      var banks = wordBanks.getBankList()
      for (var i = 0; i < banks.length; i++) {
        if (banks[i] && banks[i].id && allIds.indexOf(banks[i].id) < 0) allIds.push(banks[i].id)
      }
    } catch (e) {}
    // 学习中词库（兜底，含自定义）
    var plans = dataManager.getAllStudyPlans()
    for (var j = 0; j < plans.length; j++) {
      var pid = plans[j].bankId
      if (pid && allIds.indexOf(pid) < 0) allIds.push(pid)
    }
    if (allIds.length === 0) {
      wx.showToast({ title: '没有可刷新的词库', icon: 'none' })
      return
    }
    wx.showLoading({ title: '刷新词库中...', mask: true })
    var ok = 0
    var failed = 0
    var refreshed = 0
    for (var k = 0; k < allIds.length; k++) {
      var bid = allIds[k]
      // ★ 只刷新"已下载过"的词库（有缓存/在学习中），未下载的空刷无意义且耗流量
      var hasCached = false
      try {
        var b = wx.getStorageSync('qb_bank_' + bid)
        if (b && b.words && b.words.length > 0) hasCached = true
      } catch (e) {}
      if (!hasCached && allIds.indexOf(bid) >= 0) {
        // 未缓存但学习中 → 需要下载（学习中必刷）
        var inPlan = false
        for (var pj = 0; pj < plans.length; pj++) {
          if (plans[pj].bankId === bid) { inPlan = true; break }
        }
        if (!inPlan) continue
      }
      refreshed++
      var bank = await wordBanks.forceRefreshBank(bid)
      if (bank) ok++
      else failed++
    }
    wx.hideLoading()
    if (refreshed === 0) {
      wx.showToast({ title: '没有需要刷新的词库', icon: 'none' })
      return
    }
    if (failed > 0) {
      wx.showModal({
        title: '部分词库刷新失败',
        content: '已更新 ' + ok + ' 个，' + failed + ' 个失败（可能是网络不稳或手机存储不足）。建议：检查网络后重试。',
        showCancel: false,
        confirmText: '知道了'
      })
    } else {
      wx.showToast({ title: '已更新 ' + ok + ' 个词库', icon: 'success' })
    }
    this.loadBanks()
  },

  /**
   * 点击学习中词库 → 跳转到首页
   */
  onStudyingBankTap(e) {
    const bankId = e.currentTarget.dataset.bankid
    const bankName = e.currentTarget.dataset.bankname || ''
    if (!bankId) return
    // ★ 同步词库选择到本地存储 + 云端
    dataManager.setCurrentBankId(bankId, bankName)
    wx.switchTab({ url: '/pages/index/index' })
  },

  /**
   * 点击「重新筛选」→ 进入 exam 追加模式，把计划外未学单词再筛一遍
   * catchtap 已拦截冒泡，不会触发 onStudyingBankTap 的 switchTab
   */
  onRefilterBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    const bankName = e.currentTarget.dataset.bankname || ''
    if (!bankId) return
    // 进入对应分包的 exam 页，带 append=1 标识追加模式
    wx.navigateTo({
      url: '/' + wordBanks.getBankPkg(bankId) + '/pages/exam/exam?bankId=' + bankId + '&bankName=' + encodeURIComponent(bankName) + '&append=1'
    })
  },

  /**
   * 点击「管理」→ 弹出该词库的高级维护操作（原设置页的按词库维护工具）
   * catchtap 已拦截冒泡，不会触发 onStudyingBankTap 的 switchTab
   */
  onManageBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    const bankName = e.currentTarget.dataset.bankname || ''
    if (!bankId) return
    const self = this
    wx.showActionSheet({
      itemList: ['重分剩余份', '修复复习时间线', '重置当前及之后份', '重置今日新词', '清空当前词库进度'],
      itemColor: '#374151',
      success(res) {
        const idx = res.tapIndex
        if (idx === 0) self._maintReshuffle(bankId, bankName)
        else if (idx === 1) self._maintFixTimeline(bankId, bankName)
        else if (idx === 2) self._maintResetPart(bankId, bankName)
        else if (idx === 3) self._maintResetToday(bankId, bankName)
        else if (idx === 4) self._maintClearBank(bankId, bankName)
      }
    })
  },

  /** 重分剩余份（调整份数）：把当前及以后未学单词打乱重新均分 */
  _maintReshuffle(bankId, bankName) {
    const plan = dataManager.getStudyPlan(bankId)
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
  },

  /** 修复复习时间线：重置久未复习单词的时钟 */
  _maintFixTimeline(bankId, bankName) {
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
  },

  /** 重置当前及之后份：清零并重新均分 */
  _maintResetPart(bankId, bankName) {
    const plan = dataManager.getStudyPlan(bankId)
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
          this.loadBanks()
        }
      }
    })
  },

  /** 重置今日新词：今日新学的单词退回待学习 */
  _maintResetToday(bankId, bankName) {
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
          this.loadBanks()
        }
      }
    })
  },

  /** 清空当前词库进度（重新开始） */
  _maintClearBank(bankId, bankName) {
    wx.showModal({
      title: '重新开始 - ' + bankName, content: '确定放弃「' + bankName + '」的进度？其他词库不受影响。', confirmText: '确认',
      success: res => {
        if (res.confirm) {
          dataManager.removeStudyPlan(bankId)
          wx.showToast({ title: '已清空', icon: 'none' })
          this.loadBanks()
        }
      }
    })
  },

  /* =============================================
     数据导入导出
     ============================================= */
  onShowExport() { this.setData({ showExportPanel: true }) },
  onHideExport() { this.setData({ showExportPanel: false }) },
  onShowImport() { this.setData({ showImportPanel: true }) },
  onHideImport() { this.setData({ showImportPanel: false }) },

  /** ★ 语境练习入口（已完成词库） */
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

  onExportAll() {
    const jsonStr = dataManager.exportAllProgress()
    if (!jsonStr) { wx.showToast({ title: '没有数据可导出', icon: 'none' }); return }
    const self = this
    wx.showLoading({ title: '正在导出…' })
    try {
      const fs = wx.getFileSystemManager()
      // ★ 安卓修复：文件名含中文时 shareFileMessage 在安卓微信高频报"发送中断"，统一纯 ASCII
      const filePath = wx.env.USER_DATA_PATH + '/qbc_progress_all.json'
      // 写前清理：删除同名旧文件 + 强制清理腾空间（Storage与本地文件系统共享10MB限额）
      try { fs.unlinkSync(filePath) } catch (e) { /* 旧文件不存在则忽略 */ }
      try { require('../../utils/backupService').freeUpSpace() } catch (e) {}
      self._cleanOldExports(fs)
      fs.writeFileSync(filePath, jsonStr, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        // ★ 安卓修复：显式传纯 ASCII fileName（USER_DATA_PATH 的 wxfile:// 路径直接分享会被中断）
        fileName: 'qbc_progress_all_' + Date.now() + '.json',
        success() {
          // ★ 不删文件！微信后台异步上传要用它（下次导出统一清理 1 小时前的旧文件）
          self.setData({ showExportPanel: false })
        },
        fail() {
          wx.openDocument({
            filePath,
            success() {
              try { fs.unlinkSync(filePath) } catch (e) {}
              self.setData({ showExportPanel: false })
            },
            fail() {
              wx.showModal({
                title: '导出完成',
                content: '文件已保存，可在开发者工具→存储面板中查看和导出。',
                showCancel: false
              })
              self.setData({ showExportPanel: false })
            }
          })
        }
      })
    } catch (e) {
      wx.hideLoading()
      wx.showToast({ title: '导出失败：' + e.message, icon: 'none' })
    }
  },

  onExportUnknown() {
    const self = this
    const bankList = wordBanks.getBankList()
    if (!bankList || bankList.length === 0) {
      wx.showToast({ title: '没有可用的词库', icon: 'none' })
      return
    }
    const availableBanks = bankList.filter(b => {
      const words = dataManager.getUnknownWords(b.id)
      return words && words.length > 0
    })
    if (availableBanks.length === 0) {
      wx.showToast({ title: '没有词库包含不认识单词', icon: 'none' })
      return
    }
    wx.showActionSheet({
      itemList: availableBanks.map(b => b.name + '（' + b.count + '词）'),
      success(res) {
        const bank = availableBanks[res.tapIndex]
        self._doExportUnknown(bank.id, bank.name)
      }
    })
  },

  _doExportUnknown(bankId, bankName) {
    const self = this
    const jsonStr = dataManager.exportUnknownWords(bankId)
    if (!jsonStr) { wx.showToast({ title: bankName + ' 没有不认识单词', icon: 'none' }); return }
    wx.showLoading({ title: '正在导出…' })
    try {
      const fs = wx.getFileSystemManager()
      const safeName = bankId.replace(/[\\/:*?"<>|]/g, '_')
      // ★ 安卓修复：文件名含中文时 shareFileMessage 在安卓微信高频报"发送中断"，统一纯 ASCII
      const filePath = wx.env.USER_DATA_PATH + '/qbc_unknown_' + safeName + '.json'
      // 写前清理：删除同名旧文件 + 强制清理腾空间（Storage与本地文件系统共享10MB限额）
      try { fs.unlinkSync(filePath) } catch (e) { /* 旧文件不存在则忽略 */ }
      try { require('../../utils/backupService').freeUpSpace() } catch (e) {}
      self._cleanOldExports(fs)
      fs.writeFileSync(filePath, jsonStr, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        // ★ 安卓修复：显式传纯 ASCII fileName（USER_DATA_PATH 的 wxfile:// 路径直接分享会被中断）
        fileName: 'qbc_unknown_' + safeName + '.json',
        success() {
          // ★ 不删文件！微信后台异步上传要用它（下次导出统一清理 1 小时前的旧文件）
          self.setData({ showExportPanel: false })
        },
        fail() {
          wx.openDocument({
            filePath,
            success() {
              try { fs.unlinkSync(filePath) } catch (e) {}
              self.setData({ showExportPanel: false })
            },
            fail() {
              wx.showModal({ title: '导出完成', content: '文件已保存。', showCancel: false })
              self.setData({ showExportPanel: false })
            }
          })
        }
      })
    } catch (e) {
      wx.hideLoading()
      wx.showToast({ title: '导出失败：' + e.message, icon: 'none' })
    }
  },

  onImportProgress() {
    const self = this
    wx.chooseMessageFile({
      count: 1,
      type: 'all',   // ★ 修复：部分机型 type:'file' 无反应
      success(res) {
        const file = res.tempFiles[0]
        if (!file || !file.path) return
        try {
          const content = wx.getFileSystemManager().readFileSync(file.path, 'utf-8')
          const result = dataManager.importProgress(content)
          if (result.success) {
            wx.showToast({ title: '已恢复 ' + result.count + ' 个词库', icon: 'success' })
            self.loadBanks()
          } else {
            wx.showToast({ title: result.message || '导入失败', icon: 'none' })
          }
        } catch (e) {
          wx.showToast({ title: '读取文件失败', icon: 'none' })
        }
        self.setData({ showImportPanel: false })
      },
      fail: function () {
        wx.showModal({
          title: '无法打开文件选择器',
          content: '请先在微信聊天中发送备份文件，再从聊天记录中选择。',
          showCancel: false
        })
      }
    })
  },

  onImportBank() {
    const self = this
    wx.chooseMessageFile({
      count: 1,
      type: 'all',   // ★ 修复：部分机型 type:'file' 无反应
      success(res) {
        const file = res.tempFiles[0]
        if (!file || !file.path) return
        try {
          const content = wx.getFileSystemManager().readFileSync(file.path, 'utf-8')
          const result = dataManager.importCustomBank(content)
          if (result.success) {
            wx.showToast({ title: '已导入「' + result.bankName + '」(' + result.count + '词)', icon: 'success' })
            self.loadBanks()
          } else {
            wx.showToast({ title: result.message || '导入失败', icon: 'none' })
          }
        } catch (e) {
          wx.showToast({ title: '读取文件失败', icon: 'none' })
        }
        self.setData({ showImportPanel: false })
      },
      fail: function () {
        wx.showModal({
          title: '无法打开文件选择器',
          content: '请先在微信聊天中发送备份文件，再从聊天记录中选择。',
          showCancel: false
        })
      }
    })
  },

  /* =============================================
     TXT 打印版导出
     ============================================= */
  onExportTxt() {
    const self = this
    const bankList = wordBanks.getBankList()
    if (!bankList || bankList.length === 0) {
      wx.showToast({ title: '没有可用的词库', icon: 'none' })
      return
    }
    const availableBanks = bankList.filter(b => {
      const words = dataManager.getUnknownWords(b.id)
      return words && words.length > 0
    })
    if (availableBanks.length === 0) {
      wx.showToast({ title: '没有词库包含不认识单词', icon: 'none' })
      return
    }
    wx.showActionSheet({
      itemList: availableBanks.map(b => b.name + '（' + b.count + '词）'),
      success(res) {
        const bank = availableBanks[res.tapIndex]
        self._doExportTxt(bank.id, bank.name)
      }
    })
  },

  _doExportTxt(bankId, bankName) {
    const self = this
    const unknownWords = dataManager.getUnknownWords(bankId)
    if (!unknownWords || unknownWords.length === 0) {
      wx.showToast({ title: bankName + ' 没有不认识单词', icon: 'none' })
      return
    }

    // 获取完整单词信息（raw words from bank）
    const allBankWords = self._getAllBankWords(bankId) || []
    const wordMap = {}
    for (const w of allBankWords) {
      wordMap[w.id] = w
    }

    // 只取不认识（stage < 7）的单词
    const progress = dataManager.getProgress(bankId)
    const unknownList = []
    for (const w of unknownWords) {
      const wp = progress[w.id]
      const stage = wp ? (wp.stage || 0) : 0
      if (stage < 7) {
        const detail = wordMap[w.id] || w
        unknownList.push({
          word: detail.word || w.word || '',
          phonetic: detail.phonetic || w.phonetic || '',
          meaning: detail.meaning || w.meaning || ''
        })
      }
    }

    if (unknownList.length === 0) {
      wx.showToast({ title: bankName + ' 没有不认识单词', icon: 'none' })
      return
    }

    // 单词数不足 10 个，不弹分份选项，直接导出（保持原序）
    if (unknownList.length < 10) {
      const content = self._buildTxtContent(unknownList, 'merge', false)
      self._writeAndShareTxt(content, bankId)
      return
    }

    // ★ 特殊词库提示：已精心排版（如陶然）→ 建议不打乱
    //   与 dataManager 的 NO_SHUFFLE_BANKS 保持一致（导出也尊重排版）
    const curatedBanks = []
    try { curatedBanks.push(...(dataManager.getNoShuffleBanks ? dataManager.getNoShuffleBanks() : [])) } catch (e) {}
    if (curatedBanks.length === 0) curatedBanks.push('taoran')  // 兜底
    const isCurated = curatedBanks.indexOf(bankId) !== -1
    const itemList = isCurated
      ? ['合并为一份（保持顺序）', '合并为一份（打乱）', '分成 10 份（保持顺序）', '分成 10 份（打乱）']
      : ['合并为一份（打乱）', '合并为一份（保持顺序）', '分成 10 份（打乱）', '分成 10 份（保持顺序）']

    // 弹分份选项
    wx.showActionSheet({
      itemList: itemList,
      success(res) {
        const idx = res.tapIndex
        // 归一化：无论词库类型，tapIndex → (mode, shuffle)
        const mode = (idx % 2 === 0) ? 'merge' : 'split'
        // ★ 陶然词库：不打乱选项在前（idx 0/2）；普通词库：打乱在前（idx 0/2 是打乱）
        const shuffle = isCurated ? (idx === 1 || idx === 3) : (idx === 0 || idx === 2)
        const content = self._buildTxtContent(unknownList, mode, shuffle)
        self._writeAndShareTxt(content, bankId)
      }
    })
  },

  _getAllBankWords(bankId) {
    try {
      const bank = require('../../utils/bankStorage').readBank(bankId)
      if (bank && bank.words) return bank.words
    } catch (e) {}
    return null
  },

  /**
   * Fisher-Yates 洗牌算法
   */
  _shuffle(arr) {
    const a = [...arr]
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]]
    }
    return a
  },

  /**
   * 组装 txt 内容
   * @param {Array} wordList - [{word, phonetic, meaning}, ...]
   * @param {string} mode - 'merge' 合并为一份 | 'split' 分成 10 份
   * @param {boolean} shuffle - true 打乱顺序 | false 保持词库原序（★ 精心排版词库用）
   */
  _buildTxtContent(wordList, mode, shuffle) {
    const shuffled = shuffle ? this._shuffle(wordList) : [...wordList]
    const lines = []

    if (mode === 'merge' || shuffled.length < 10) {
      // 合并为一份，词间空行
      for (const w of shuffled) {
        lines.push(w.word + '  ' + w.phonetic + '  ' + w.meaning)
        lines.push('')
      }
      return lines.join('\n')
    }

    // 分成 10 份
    const partCount = 10
    // 精确均分：前 N 份多一个词
    const partSizes = []
    let remaining = shuffled.length
    for (let i = 0; i < partCount; i++) {
      const size = Math.ceil(remaining / (partCount - i))
      partSizes.push(size)
      remaining -= size
    }

    let idx = 0
    for (let p = 0; p < partCount; p++) {
      if (p > 0) lines.push('')
      lines.push('==================== 第' + (p + 1) + '份 ====================')
      lines.push('')
      const count = partSizes[p]
      for (let i = 0; i < count && idx < shuffled.length; i++, idx++) {
        const w = shuffled[idx]
        lines.push(w.word + '  ' + w.phonetic + '  ' + w.meaning)
        lines.push('')
      }
    }

    return lines.join('\n')
  },

  /** ★ 清理 1 小时前的旧导出文件
   *  ★ 绝不能在 shareFileMessage 成功后立刻删文件：微信在后台异步上传，
   *    删掉会导致对方一直"对方上传中"、本机报"发送中断"（安卓尤为明显） */
  _cleanOldExports(fs) {
    try {
      const dir = wx.env.USER_DATA_PATH
      const files = fs.readdirSync(dir)
      const now = Date.now()
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (f.indexOf('qbc_') !== 0) continue
        try {
          const st = fs.statSync(dir + '/' + f)
          const mt = st && st.lastModifiedTime ? st.lastModifiedTime * 1000 : 0
          if (mt && now - mt > 3600 * 1000) fs.unlinkSync(dir + '/' + f)
        } catch (e) {}
      }
    } catch (e) {}
  },

  _writeAndShareTxt(content, bankId) {
    wx.showLoading({ title: '正在导出…' })
    try {
      const fs = wx.getFileSystemManager()
      const safeName = bankId.replace(/[\\/:*?"<>|]/g, '_')
      // ★ 安卓修复：文件名含中文时 shareFileMessage 在安卓微信高频报"发送中断"，统一纯 ASCII
      const filePath = wx.env.USER_DATA_PATH + '/qbc_unknown_' + safeName + '.txt'
      // 写前清理：删除同名旧文件 + 强制清理腾空间（Storage与本地文件系统共享10MB限额）
      try { fs.unlinkSync(filePath) } catch (e) { /* 旧文件不存在则忽略 */ }
      try { require('../../utils/backupService').freeUpSpace() } catch (e) {}
      this._cleanOldExports(fs)
      fs.writeFileSync(filePath, content, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        success() {
          // ★ 不删文件！微信后台异步上传要用它（下次导出统一清理 1 小时前的旧文件）
        },
        fail() {
          // 用后即删（剪贴板降级路径不再需要文件存在）
          try { fs.unlinkSync(filePath) } catch (e) {}
          // 降级：复制到剪贴板
          try {
            wx.setClipboardData({ data: content })
            wx.showModal({
              title: '导出提示',
              content: '内容已复制到剪贴板，请粘贴到备忘录中打印',
              showCancel: false
            })
          } catch (clipErr) {
            wx.showToast({ title: '导出失败', icon: 'none' })
          }
        }
      })
    } catch (e) {
      wx.hideLoading()
      wx.showToast({ title: '导出失败：' + e.message, icon: 'none' })
    }
  },

  onShareAppMessage() {
    return {
      title: '七遍词 · 词库广场',
      path: '/pages/banks/banks',
          }
  }
})
