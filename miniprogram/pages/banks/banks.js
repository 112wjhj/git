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
  onShowExport() { this.setData({ showExportPanel: true }) },
  onHideExport() { this.setData({ showExportPanel: false }) },
  onShowImport() { this.setData({ showImportPanel: true }) },
  onHideImport() { this.setData({ showImportPanel: false }) },

  onExportAll() {
    const jsonStr = dataManager.exportAllProgress()
    if (!jsonStr) { wx.showToast({ title: '没有数据可导出', icon: 'none' }); return }
    const self = this
    wx.showLoading({ title: '正在导出…' })
    try {
      const fs = wx.getFileSystemManager()
      const filePath = wx.env.USER_DATA_PATH + '/七遍词_全部进度.json'
      fs.writeFileSync(filePath, jsonStr, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        success() { self.setData({ showExportPanel: false }) },
        fail() {
          wx.openDocument({
            filePath,
            success() { self.setData({ showExportPanel: false }) },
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
      const filePath = wx.env.USER_DATA_PATH + '/七遍词_不认识_' + safeName + '.json'
      fs.writeFileSync(filePath, jsonStr, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        success() { self.setData({ showExportPanel: false }) },
        fail() {
          wx.openDocument({
            filePath,
            success() { self.setData({ showExportPanel: false }) },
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
      count: 1, type: 'file',
      success(res) {
        const file = res.tempFiles[0]
        if (!file || !file.path) return
        var content
        try {
          content = wx.getFileSystemManager().readFileSync(file.path, 'utf-8')
        } catch (e) {
          wx.showToast({ title: '读取文件失败', icon: 'none' })
          self.setData({ showImportPanel: false })
          return
        }
        // ★ 覆盖前二次确认，避免误操作丢失现有进度
        wx.showModal({
          title: '确认恢复进度',
          content: '将覆盖当前所有学习进度，此操作不可撤销。确认恢复？',
          confirmText: '确认恢复',
          confirmColor: '#EF4444',
          success: function (modalRes) {
            if (!modalRes.confirm) {
              self.setData({ showImportPanel: false })
              return
            }
            try {
              const result = dataManager.importProgress(content)
              if (result.success) {
                wx.showToast({ title: '已恢复 ' + result.count + ' 个词库', icon: 'success' })
                self.loadBanks()
              } else {
                wx.showToast({ title: result.message || '导入失败', icon: 'none' })
              }
            } catch (e) {
              wx.showToast({ title: '导入失败：' + (e.message || '未知错误'), icon: 'none' })
            }
            self.setData({ showImportPanel: false })
          }
        })
      },
      fail() {
        // ★ 用户取消选文件时关闭导入面板
        self.setData({ showImportPanel: false })
      }
    })
  },

  onImportBank() {
    const self = this
    wx.chooseMessageFile({
      count: 1, type: 'file',
      success(res) {
        const file = res.tempFiles[0]
        if (!file || !file.path) return
        try {
          const content = wx.getFileSystemManager().readFileSync(file.path, 'utf-8')
          const result = dataManager.importCustomBank(content)
          if (result.success) {
            // ★ 用文件名（去扩展名）作为默认词库名，弹窗让用户自定义
            var fileName = (file.name || '').replace(/\.[^.]+$/, '').trim() || result.bankName
            wx.showModal({
              title: '导入成功（' + result.count + ' 词）',
              editable: true,
              content: fileName,
              placeholderText: '请输入词库名称',
              success(modalRes) {
                var finalName = result.bankName
                if (modalRes.confirm) {
                  finalName = (modalRes.content || '').trim() || fileName
                  dataManager.renameCustomBank(result.bankId, finalName)
                }
                wx.showToast({ title: '已导入「' + finalName + '」', icon: 'success' })
                self.loadBanks()
              }
            })
          } else {
            wx.showToast({ title: result.message || '导入失败', icon: 'none' })
          }
        } catch (e) {
          wx.showToast({ title: '读取文件失败', icon: 'none' })
        }
        self.setData({ showImportPanel: false })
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

    // 单词数不足 10 个，不弹分份选项，直接导出
    if (unknownList.length < 10) {
      const content = self._buildTxtContent(unknownList, 'merge')
      self._writeAndShareTxt(content, bankId)
      return
    }

    // 弹分份选项
    wx.showActionSheet({
      itemList: ['合并为一份', '分成 10 份'],
      success(res) {
        const mode = res.tapIndex === 0 ? 'merge' : 'split'
        const content = self._buildTxtContent(unknownList, mode)
        self._writeAndShareTxt(content, bankId)
      }
    })
  },

  _getAllBankWords(bankId) {
    try {
      const bank = wx.getStorageSync('qb_bank_' + bankId)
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
   */
  _buildTxtContent(wordList, mode) {
    const shuffled = this._shuffle(wordList)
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

  _writeAndShareTxt(content, bankId) {
    wx.showLoading({ title: '正在导出…' })
    try {
      const fs = wx.getFileSystemManager()
      const safeName = bankId.replace(/[\\/:*?"<>|]/g, '_')
      const filePath = wx.env.USER_DATA_PATH + '/七遍词_不认识_' + safeName + '.txt'
      fs.writeFileSync(filePath, content, 'utf-8')
      wx.hideLoading()
      wx.shareFileMessage({
        filePath,
        success() {},
        fail() {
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
      path: '/pages/banks/banks'
    }
  }
})
