/**
 * 词库广场 · 词库管理 + 数据导入导出
 */
const wordBanks = require('../../services/wordBanks')
const dataManager = require('../../services/dataManager')
const BANK_STYLE = require('../../utils/bankStyles')
const { getTabBarPad } = require('../../utils/tabBarPad')

Page({
  data: {
    banks: [],
    studyingBanks: [],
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
          displayCount: count >= 1000 ? (count / 1000).toFixed(1) + 'k' : String(count),
          studying: false
        }
      })

    this.setData({ banks: availableBanks, studyingBanks })
  },

  onSelectBank(e) {
    const bankId = e.currentTarget.dataset.bankid
    if (!bankId) return
    wx.navigateTo({
      url: '/' + wordBanks.getBankPkg(bankId) + '/pages/exam/exam?bankId=' + bankId
    })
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

  /* =============================================
     数据导入导出
     ============================================= */
  onShareAppMessage() {
    return {
      title: '七遍词 · 词库广场',
      path: '/pages/banks/banks'
    }
  }
})
