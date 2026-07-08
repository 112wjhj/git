# 七遍词 Steps 2-5 功能开发方案

## 当前状态
- ✅ Step 1（词库数据 + 注册）：已完成，含 zhongkao/gaozhikao
- ❌ **释义隐藏开关**：用户学习时点击释义才显示，默认隐藏
- ❌ **A-Z 跳转**：study 页支持按首字母快速跳转
- ❌ **数据导入导出**：导出学习记录到本地，支持导入恢复
- ❌ **功能说明引导**：首次进入时的引导提示

## 实施计划

### 1. 释义隐藏开关（study.js / study.wxml / study.wxss）

**需求**：study 页当前显示单词时，释义和例句默认隐藏。用户点击「显示释义」按钮后才显示。

**改法**：
- study.js data 新增 `showMeaning: false`
- 单词卡片区域：释义和例句用 `wx:if="{{showMeaning}}"` 控制显示
- 新增一个「显示释义」按钮，点击设 `showMeaning = true`
- 下一个单词时重置为 false

**难度**：⭐ 简单，只改 study 页

### 2. A-Z 跳转（study.js / study.wxml / study.wxss）

**需求**：study 页的单词列表（或学习过程中）支持按首字母 A-Z 快速跳转到对应单词。

**改法**：
- 在 study 页面顶部或侧边加 A-Z 索引条
- 点击字母时跳转到以该字母开头的第一个单词
- 当前单词位置对应高亮

**难度**：⭐⭐ 中等

### 3. 数据导入导出（index.js / index.wxml / dataManager.js）

**需求**：
- **导出**：将学习进度（已学单词列表、复习状态）导出为 JSON 文件
- **导入**：从 JSON 文件恢复学习进度

**改法**：
- index 页设置区域新增「导出数据」「导入数据」按钮
- 导出：`wx.getFileSystemManager().writeFile` 写入本地临时文件 → `wx.shareFileMessage` 或 `wx.saveFile`
- 导入：`wx.chooseMessageFile` 选择文件 → 解析 JSON → `dataManager.importData()`
- dataManager 新增 `exportData()` 和 `importData()` 方法

**难度**：⭐⭐ 中等

### 4. 功能说明引导（index.js / index.wxml）

**需求**：首次进入小程序或首次开始学习时，弹窗或引导页说明「七遍词」的学习方法。

**改法**：
- index.js 的 onLoad 中检查 `wx.getStorageSync('guideShown')` 
- 如果没显示过，显示引导弹窗/引导页
- 内容：艾宾浩斯遗忘曲线 + 七遍学习法说明 + 按钮关闭
- 关闭后设 `wx.setStorageSync('guideShown', true)`

**难度**：⭐ 简单

## 实施顺序

1. 释义隐藏开关（最简单，先改）
2. 功能说明引导（简单）
3. A-Z 跳转（中等）
4. 数据导入导出（中等，最后）

## 委派方式

每个功能写一个子代理任务，用 delegate_task 并行执行（最多 3 个并行）。
每个子代理只改本功能的文件，不互相影响。

## 文件说明

注意：study 页有 4 个子包（subpkg_bank1~4），study.js/study.wxml/study.wxss 需要同步改 4 份。
review.js/review.wxml/review.wxss 只在主包有 1 份。
index.js/index.wxml/index.wxss 只在主包有 1 份。
dataManager.js 在 services/ 目录有 1 份。
