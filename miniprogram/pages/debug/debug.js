const ENV_ID = 'cloud1-d8gj73kil262dd09a'
const BUCKET_TAG = '636c-cloud1-d8gj73kil262dd09a-1440357107'

Page({
  data: { logs: [] },
  onLoad() {
    const L = msg => {
      const t = new Date().toLocaleTimeString()
      this.setData({ logs: [...this.data.logs, t + ' ' + msg] })
    }

    L('=== 例句诊断开始 ===')

    // 1. 检查 cloud 初始化
    if (!wx.cloud) { L('❌ wx.cloud 不存在'); return }
    L('✅ wx.cloud 存在')

    // 2. 获取当前 bankId
    const app = getApp()
    const dm = require('../../services/dataManager')
    const bankId = dm.getCurrentBankId()
    L('当前 bankId: ' + (bankId || 'null'))

    // 3. 测试下载第一个例句文件
    const fileID = `cloud://${ENV_ID}.${BUCKET_TAG}/cloudBanks/` + (bankId || 'gaokao') + '_examples.json'
    L('尝试下载: ' + fileID)

    wx.cloud.downloadFile({
      fileID,
      success: res => {
        L('✅ 下载成功, statusCode: ' + res.statusCode)
        if (res.statusCode === 200) {
          try {
            const fs = wx.getFileSystemManager()
            const content = fs.readFileSync(res.tempFilePath, 'utf8')
            const data = JSON.parse(content)
            const keys = Object.keys(data)
            L('✅ 解析成功, 共 ' + keys.length + ' 条例句')
            L('示例: ' + keys[0] + ' → ' + (data[keys[0]] || '').substring(0, 50))
          } catch(e) {
            L('❌ 解析失败: ' + e.message)
          }
        }
      },
      fail: err => {
        L('❌ 下载失败: ' + JSON.stringify(err))
      }
    })
  }
})
