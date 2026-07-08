# 数据导入导出方案

## 需求

### 导出
1. **导出全部词库的学习进度**（所有词库的学习计划 + 单词进度 + 不认识单词列表）为一个 .json 文件
2. **导出当前词库中不认识/没记住的单词**（处于 stage<7 的词）为一个 .json 文件，方便打印或分享

### 导入
用户选择自己准备的词库 .json 文件，导入生成一个自定义词库，可以像内置词库一样学习。

---

## 导出实现

### dataManager.js 新增方法

```javascript
/** 导出所有词库的学习进度 */
function exportAllProgress() {
  var allPlans = getAllStudyPlans()
  var data = {
    version: 1,
    exportTime: Date.now(),
    type: 'full_progress',
    plans: []
  }
  for (var i = 0; i < allPlans.length; i++) {
    var p = allPlans[i]
    var planData = {
      bankId: p.bankId,
      bankName: p.plan.bankName,
      plan: p.plan,
      progress: getProgress(p.bankId),
      unknownWords: getUnknownWords(p.bankId)
    }
    data.plans.push(planData)
  }
  return JSON.stringify(data, null, 2)
}

/** 导出当前词库中不认识/没记住的单词（stage<7） */
function exportUnknownWords(bankId) {
  var id = bankId || _currentBankId
  if (!id) return null
  var unknownWords = getUnknownWords(id)
  var progress = getProgress(id)
  var result = []
  for (var i = 0; i < unknownWords.length; i++) {
    var w = unknownWords[i]
    var wp = progress[w.id]
    var stage = wp ? (wp.stage || 0) : 0
    if (stage < 7) {
      result.push({
        word: w.word,
        phonetic: w.phonetic || '',
        meaning: w.meaning || '',
        stage: stage,
        part: w.part || 1
      })
    }
  }
  var data = {
    version: 1,
    exportTime: Date.now(),
    type: 'unknown_words',
    bankName: unknownWords.length > 0 ? (unknownWords[0].bankName || id) : id,
    words: result
  }
  return JSON.stringify(data, null, 2)
}

/** 导入学习进度（从 exportAllProgress 导出的文件恢复）*/
function importProgress(jsonStr) {
  try {
    var data = JSON.parse(jsonStr)
    if (!data || !data.version || data.type !== 'full_progress') {
      return { success: false, message: '文件格式不正确' }
    }
    var imported = 0
    for (var i = 0; i < data.plans.length; i++) {
      var p = data.plans[i]
      if (p.bankId && p.plan) {
        saveStudyPlan(p.plan)
        if (p.progress) saveProgress(p.progress, p.bankId)
        if (p.unknownWords) saveUnknownWords(p.unknownWords, p.bankId)
        imported++
      }
    }
    return { success: true, count: imported }
  } catch (e) {
    return { success: false, message: '解析失败: ' + e.message }
  }
}

/** 导入自定义词库 */
function importCustomBank(jsonStr) {
  try {
    var data = JSON.parse(jsonStr)
    // 支持两种格式：
    // 格式1: { id: 'mybank', name: '我的词库', words: [{word, phonetic, meaning}, ...]}
    // 格式2: [{word, phonetic, meaning}, ...]
    var bankId, bankName, words
    
    if (data.id && data.words) {
      bankId = data.id
      bankName = data.name || data.id
      words = data.words
    } else if (Array.isArray(data)) {
      bankId = 'custom_' + Date.now()
      bankName = '自定义词库'
      words = data
    } else {
      return { success: false, message: '文件格式不正确' }
    }
    
    if (!words || words.length === 0) {
      return { success: false, message: '词库为空' }
    }
    
    // 生成标准格式
    var wordList = []
    for (var i = 0; i < words.length; i++) {
      var w = words[i]
      wordList.push({
        id: bankId + '_' + String(i + 1).padStart(4, '0'),
        word: w.word || '',
        phonetic: w.phonetic || '',
        meaning: w.meaning || ''
      })
    }
    
    // 保存到本地存储
    var bankData = {
      id: bankId,
      name: bankName,
      count: wordList.length,
      words: wordList
    }
    saveBank(bankId, bankData)
    
    return { success: true, bankId: bankId, bankName: bankName, count: wordList.length }
  } catch (e) {
    return { success: false, message: '解析失败: ' + e.message }
  }
}
```

### index.js 修改

1. data 中新增：
```javascript
showExportPanel: false,
showImportPanel: false
```

2. 新增方法：
```javascript
onShowExport: function () { this.setData({ showExportPanel: true }) }
onHideExport: function () { this.setData({ showExportPanel: false }) }
onShowImport: function () { this.setData({ showImportPanel: true }) }
onHideImport: function () { this.setData({ showImportPanel: false }) }

/** 导出全部进度 */
onExportAll: function () {
  var jsonStr = dataManager.exportAllProgress()
  if (!jsonStr) { wx.showToast({ title: '没有数据可导出', icon: 'none' }); return }
  var fs = wx.getFileSystemManager()
  var filePath = wx.env.USER_DATA_PATH + '/七遍词_全部进度_' + Date.now() + '.json'
  fs.writeFileSync(filePath, jsonStr, 'utf-8')
  wx.shareFileMessage ? wx.shareFileMessage({ filePath: filePath }) : wx.openDocument({ filePath: filePath })
  this.setData({ showExportPanel: false })
}

/** 导出不认识单词 */
onExportUnknown: function () {
  var bankId = this.data._currentBankId
  if (!bankId) { wx.showToast({ title: '请先选择词库', icon: 'none' }); return }
  var jsonStr = dataManager.exportUnknownWords(bankId)
  if (!jsonStr) { wx.showToast({ title: '没有数据可导出', icon: 'none' }); return }
  var fs = wx.getFileSystemManager()
  var filePath = wx.env.USER_DATA_PATH + '/七遍词_不认识单词_' + bankId + '.json'
  fs.writeFileSync(filePath, jsonStr, 'utf-8')
  wx.shareFileMessage ? wx.shareFileMessage({ filePath: filePath }) : wx.openDocument({ filePath: filePath })
  this.setData({ showExportPanel: false })
}

/** 导入学习进度 */
onImportProgress: function () {
  var self = this
  wx.chooseMessageFile({
    count: 1,
    type: 'file',
    success: function (res) {
      var file = res.tempFiles[0]
      if (!file || !file.path) return
      var fs = wx.getFileSystemManager()
      var content = fs.readFileSync(file.path, 'utf-8')
      var result = dataManager.importProgress(content)
      if (result.success) {
        wx.showToast({ title: '已恢复 ' + result.count + ' 个词库', icon: 'success' })
        self.loadData()
      } else {
        wx.showToast({ title: result.message || '导入失败', icon: 'none' })
      }
      self.setData({ showImportPanel: false })
    }
  })
}

/** 导入自定义词库 */
onImportBank: function () {
  var self = this
  wx.chooseMessageFile({
    count: 1,
    type: 'file',
    success: function (res) {
      var file = res.tempFiles[0]
      if (!file || !file.path) return
      var fs = wx.getFileSystemManager()
      var content = fs.readFileSync(file.path, 'utf-8')
      var result = dataManager.importCustomBank(content)
      if (result.success) {
        wx.showToast({ title: '已导入「' + result.bankName + '」(' + result.count + '词)', icon: 'success' })
        self.loadData()
      } else {
        wx.showToast({ title: result.message || '导入失败', icon: 'none' })
      }
      self.setData({ showImportPanel: false })
    }
  })
}
```

### index.wxml 修改

在页面底部或设置区域添加「导入」「导出」按钮和弹窗面板。

建议位置：在词库详情区域下方或底部留白前。

```xml
<!-- 导入导出功能区 -->
<view class="sec" wx:if="{{hasPlan}}">
  <view class="sec-title">数据管理</view>
  <view class="data-actions">
    <view class="data-btn" bindtap="onShowExport">
      <text class="data-btn-icon">📤</text>
      <text class="data-btn-label">导出进度</text>
    </view>
    <view class="data-btn" bindtap="onShowImport">
      <text class="data-btn-icon">📥</text>
      <text class="data-btn-label">导入数据</text>
    </view>
  </view>
</view>

<!-- 导出弹窗 -->
<view class="modal-overlay" wx:if="{{showExportPanel}}" catchtap="onHideExport">
  <view class="modal-card" catchtap="">
    <view class="modal-title">导出数据</view>
    <view class="modal-desc">选择要导出的内容：</view>
    <view class="modal-actions">
      <view class="modal-btn" bindtap="onExportAll">
        <text class="modal-btn-icon">📊</text>
        <text class="modal-btn-text">全部学习进度</text>
        <text class="modal-btn-sub">所有词库的计划和进度</text>
      </view>
      <view class="modal-btn" bindtap="onExportUnknown">
        <text class="modal-btn-icon">📝</text>
        <text class="modal-btn-text">不认识单词</text>
        <text class="modal-btn-sub">当前词库中没记住的词</text>
      </view>
    </view>
    <view class="modal-cancel" bindtap="onHideExport">取消</view>
  </view>
</view>

<!-- 导入弹窗 -->
<view class="modal-overlay" wx:if="{{showImportPanel}}" catchtap="onHideImport">
  <view class="modal-card" catchtap="">
    <view class="modal-title">导入数据</view>
    <view class="modal-desc">选择要导入的内容：</view>
    <view class="modal-actions">
      <view class="modal-btn" bindtap="onImportProgress">
        <text class="modal-btn-icon">🔄</text>
        <text class="modal-btn-text">恢复学习进度</text>
        <text class="modal-btn-sub">从之前导出的文件恢复</text>
      </view>
      <view class="modal-btn" bindtap="onImportBank">
        <text class="modal-btn-icon">📚</text>
        <text class="modal-btn-text">导入自定义词库</text>
        <text class="modal-btn-sub">导入自己的单词本</text>
      </view>
    </view>
    <view class="modal-cancel" bindtap="onHideImport">取消</view>
  </view>
</view>
```

### index.wxss 新增样式

```css
/* 数据管理 */
.data-actions {
  display: flex;
  flex-direction: row;
  gap: 20rpx;
  margin-top: 16rpx;
}
.data-btn {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24rpx;
  background: #F9FAFB;
  border-radius: 16rpx;
  border: 1rpx solid #E5E7EB;
}
.data-btn:active {
  background: #F3F4F6;
}
.data-btn-icon {
  font-size: 40rpx;
  margin-bottom: 8rpx;
}
.data-btn-label {
  font-size: 26rpx;
  color: #374151;
  font-weight: 600;
}

/* 模态弹窗 */
.modal-overlay {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.5);
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
}
.modal-card {
  background: #FFF;
  border-radius: 24rpx;
  padding: 40rpx;
  margin: 0 40rpx;
  width: 100%;
  max-width: 600rpx;
  box-shadow: 0 8rpx 40rpx rgba(0,0,0,0.15);
}
.modal-title {
  font-size: 32rpx;
  font-weight: 700;
  text-align: center;
  color: #2C2C2C;
  margin-bottom: 8rpx;
}
.modal-desc {
  font-size: 24rpx;
  color: #9CA3AF;
  text-align: center;
  margin-bottom: 24rpx;
}
.modal-actions {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}
.modal-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24rpx;
  background: #F9FAFB;
  border-radius: 16rpx;
  border: 1rpx solid #E5E7EB;
}
.modal-btn:active {
  background: #F3F4F6;
}
.modal-btn-icon {
  font-size: 48rpx;
  margin-bottom: 8rpx;
}
.modal-btn-text {
  font-size: 28rpx;
  font-weight: 600;
  color: #374151;
}
.modal-btn-sub {
  font-size: 22rpx;
  color: #9CA3AF;
  margin-top: 4rpx;
}
.modal-cancel {
  text-align: center;
  font-size: 26rpx;
  color: #9CA3AF;
  padding: 20rpx 0 0;
  margin-top: 16rpx;
  border-top: 1rpx solid #F3F4F6;
}
```

## 自定义词库格式说明（给用户看）

用户准备一个 .json 文件导入，格式可以是：

**格式1（推荐）：**
```json
[
  {"word": "apple", "phonetic": "/ˈæpəl/", "meaning": "n. 苹果"},
  {"word": "banana", "phonetic": "/bəˈnænə/", "meaning": "n. 香蕉"}
]
```

**格式2（带词库名）：**
```json
{
  "id": "my_words",
  "name": "我的生词本",
  "words": [
    {"word": "apple", "phonetic": "/ˈæpəl/", "meaning": "n. 苹果"}
  ]
}
```

## 注意
- 使用 ES5 语法（var、function）
- node -c 语法检查
- wx.shareFileMessage 在部分微信版本可能不支持，需要 try-catch 兜底