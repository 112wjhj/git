# 七遍词小程序 — 代码审查报告

**审查范围**：近期改动（Phase A+B+C+优化）涉及的7个文件  
**审查方法**：五轴审查（Correctness / Readability & Simplicity / Architecture / Security / Performance）  
**审查时间**：2026-07-08

---

## 一、Correctness — 代码正确性

### 评分：WARN

### 发现的问题

#### ❌ BUG-1：profile.js `computeStats()` 的连续打卡计算未包含补签日期

`computeStats()`（profile.js 第66-155行）从 `progress.firstStudyAt` 构建 `allStudyDates`，**不包含补签日期**；而 `getStreakInfo()`（dataManager.js 第800-862行）的连续打卡计算**包含**补签日期。

**影响**：用户在 profile 页面做了补签后，顶部显示的连续打卡天数 `streakDays` 会小于实际值，因为 `computeStats()` 的连续打卡计算（第118-133行）仅基于 `allStudyDates`（不包含补签）。而日历数据（通过 `getMonthStudyDates()`）正确显示了补签日期的圆点，导致 UI 内部不一致——日历显示某天已补签，但 streak 数字没变化。

**示例场景**：用户连续打卡10天，第11天断签，补签第11天。此时：
- dataManager.getStreakInfo() → streakDays = 11 ✅
- profile.js computeStats() → streakDays = 10 ❌（未将第11天的补签注入 `allStudyDates`）

**建议修复**：`computeStats()` 构建 `allStudyDates` 后，从 wx.getStorageSync('qb_makeup_days') 注入补签日期。

#### ❌ BUG-2：`_doMakeupAndRefresh()` 未设置 `makeupDone: true`

`onMakeup()`（profile.js 第366行）在补签成功后执行：
```javascript
this.setData({ makeupDone: true })
```
但 `_doMakeupAndRefresh()`（第444-478行）中补签成功的分支（第464行起）**缺少**这一行。`makeupDone` 在 data 中初始化为 `false`（第33行），目前虽未在 WXML 模板中使用，但作为 data 属性，两处入口行为不一致是隐患——若后续模板依赖该状态，日历补签路径会出错。

#### ⚠️ WARN-1：`computeStats()` 的 `checkedInToday` 未考虑补签

`computeStats()` 第138行：
```javascript
const checkedInToday = allStudyDates.has(todayDateStr)
```
其中 `allStudyDates` 不包含补签。若用户通过 `onMakeup()`（传入 today）补签了今天，`checkedInToday` 仍为 false。而 `getStreakInfo()` 的 `checkedInToday` 基于 `todayWords > 0`，二者逻辑不一致。

不过，补签今天这个场景本身有些矛盾（补签通常补过去日期），且 `onMakeupEntry()` 的提示文案是「看广告补签今天，恢复连续打卡」，暗示用补签来「补今天的卡」——这在语义上不算严谨，但在实际使用中不太可能造成用户困惑。

#### ⚠️ WARN-2：补签日期的 CSS 伪元素冲突

`buildCalendarData()` 给既 `isMakeup` 又 `hasStudy` 的日期同时添加了两个 CSS class。`profile.wxss` 中：
```css
.cal-day.has-study::after { background: #10B981; }   /* 绿色 */
.cal-day.is-makeup::after { background: #F59E0B; }   /* 橙色 */
```
`::after` 是单一伪元素，后定义的 `.is-makeup` 覆盖 `.has-study`。因此对于同一天既被学习过又被补签过的罕见情况，圆点颜色会显示为橙色而非绿色。这不会导致功能错误，但视觉上丢失了"原始学习"的信息。

---

## 二、Readability & Simplicity — 代码清晰度

### 评分：PASS

### 评价
- 命名清晰表意：`getStreakInfo`、`getMakeupInfo`、`doMakeup`、`_doMakeupAndRefresh` 函数名准确反映了功能
- 日历数据各字段命名明确（`isToday`、`isFuture`、`hasStudy`、`isMakeup`）
- `offClose`/`onClose` 的注释清晰说明了防重复绑定的意图
- WXML 模板结构清晰，用注释分隔各区块
- 补签和日历的逻辑独立，职责明确

### 可改进点
- `profile.js` 第150行日历年份/月份的兜底逻辑：`const calYear = this.data.calendarYear || calBase.getFullYear()`——若用户导航到非当前月份后 `computeStats()` 被调用，年份/月份会重置到当前月。这是已有设计（每次 computeStats 都重置到当月），但最好加注释说明意图
- `onMakeup()` 和 `_doMakeupAndRefresh()` 有大量重复代码（广告显示、offClose/onClose、toast 提示），可提取公共方法 `_showAdAndMakeup(dateStr, callback)`

---

## 三、Architecture — 架构设计

### 评分：PASS

### 评价
- **数据层/UI层分离清晰**：`dataManager.js` 封装所有存储操作，profile.js/review.js 仅调用 API
- **补签数据结构合适**：使用独立 key `qb_makeup_days` 存储补签日期列表，不侵入已有的 progress 数据
- **增量式扩展**：新增功能（补签、日历）都作为独立方法添加，不破坏已有函数签名
- 日历数据生成（`buildCalendarData`）和使用（WXML 渲染）分离
- `getMonthStudyDates()` 返回 Set 供 UI 高效查询，设计得当

### 可改进点
- `computeStats()` 函数过于冗长（约90行），内聚了统计计算、连续打卡计算、补签刷新、日历生成等多重职责。建议按职责拆分：
  - 抽取 `_computeStreak()` 独立计算连续打卡
  - 抽取 `_computeCheckedInToday()` 
  - 将 calendar 初始化移至 `_initCalendar()`
- `onMakeup()` 和 `_doMakeupAndRefresh()` 的广告逻辑重复，建议抽取 `_playAdAndMakeup(dateStr)` 共用方法

---

## 四、Security — 安全性

### 评分：PASS

### 评价
- 所有 `wx.getStorageSync`/`wx.setStorageSync` 调用都已包裹 try-catch
- 补签次数每月上限3次，有硬性检查（`getMakeupInfo()`）
- 未发现 SQL 注入或 XSS 风险（微信小程序封闭环境）
- `doMakeup()` 对重复补签有防护：`if (makeupDays.indexOf(dateStr) !== -1)` 
- 广告激励视频使用微信官方 API，无自定义 URL 拼接

### 无安全问题

---

## 五、Performance — 性能

### 评分：PASS

### 评价
- `getMonthStudyDates()` 返回 Set，日历查询 O(1)，高效
- `computeStats()` 在 `onShow()` 中调用，频率合理（每次页面显示刷新一次）
- 使用 Set 判定日期是否学习过，避免数组遍历
- `videoAd` 延迟加载，仅在使用时才 show/load
- `offClose` 防止了广告监听器累积导致的潜在内存泄漏
- 日历使用 `wx:key="*this"` 可优化为 `item.date` 以获得更好的 diff 性能

### 可改进点
- 日历的 `wx:key="*this"`（wxml 第59行）——`calendarData.days` 中的每个 item 是对象，`*this` 使用整个对象作为 key。建议改为 `wx:key="date"` 或 `item.date`，让框架更精准地 diff DOM
- `getStreakInfo()` 每次调用都遍历所有 progress 条目（数百个单词），但在 review.js 的 `nextWord()` 中只调用一次，频率可接受。若未来需要频繁调用，可考虑缓存

---

## 特别关注项逐一验证

| 关注项 | 状态 | 说明 |
|--------|------|------|
| `getMonthStudyDates` 是否正确包含补签日期 | ✅ PASS | 第994-1002行显式注入补签日期 |
| `offClose`/`onClose` 是否有效防止监听器泄漏 | ✅ PASS | 每次绑定前先 `offClose()`，确保只有一个存活监听器 |
| 日期逻辑是否正确处理边界（未来日期、今天、补签覆盖） | ✅ PASS（WARN） | 未来日期被正确拦截；补签覆盖导致CSS伪元素冲突（见WARN-2） |
| 补签成功后 calendar 和 streak 数据的一致性 | ❌ FAIL | `computeStats()` 的连续打卡计算未纳入补签日期（见BUG-1） |
| 模块导出是否完整 | ✅ PASS | 所有新增函数均导出 |
| `_doMakeupAndRefresh` 中未设置 `makeupDone` | ❌ FAIL | 见BUG-2 |

---

## 综合评价

| 维度 | 评分 | 关键问题数 |
|------|------|-----------|
| Correctness | **WARN** | 2个BUG + 2个WARN |
| Readability & Simplicity | **PASS** | 无严重问题 |
| Architecture | **PASS** | 建议重构 `computeStats` 和重复广告逻辑 |
| Security | **PASS** | 无安全问题 |
| Performance | **PASS** | 建议优化日历 `wx:key` |

### 是否可以安全上传

**⚠️ 建议修复BUG-1后上传**

**必须修复**（影响功能正确性）：
1. **BUG-1**：`computeStats()` 中在计算连续打卡前，将补签日期注入 `allStudyDates` Set。修复方案（profile.js `computeStats()` 函数内，allStudyDates 构建完成后、streak 计算前）：

```javascript
// 注入补签日期，使连续打卡计算包含补签
try {
  const makeupDays = wx.getStorageSync('qb_makeup_days') || []
  if (Array.isArray(makeupDays)) {
    for (const day of makeupDays) {
      allStudyDates.add(day)
    }
  }
} catch (e) {}
```

**建议修复**（一致性）：
2. **BUG-2**：在 `_doMakeupAndRefresh()` 成功分支添加 `this.setData({ makeupDone: true })`，与 `onMakeup()` 保持一致

**可选优化**：
3. 日历 `wx:key="*this"` 改为 `wx:key="date"`
