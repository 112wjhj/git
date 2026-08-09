# -*- coding: utf-8 -*-
"""emoji → PNG 线性图标批量替换（只改 wxml，tabBar 不动，状态符号保留）"""
import os, re, sys

ROOT = r'D:\七遍词\miniprogram\pages'
sys.stdout.reconfigure(encoding='utf-8')

# 每个文件: [(old, new, 说明)]   old 必须唯一
REPL = {
'index/index.wxml': [
    ('<text class="header-settings-icon">⚙️</text>',
     '<image class="icon-repl" src="/images/icons/gear.png" mode="aspectFit" />', '设置齿轮'),
    ('<text class="rc-icon">📖</text>',
     '<image class="icon-repl rc-icon" src="/images/icons/book.png" mode="aspectFit" />', '复习提醒书'),
    ('<text class="hero-emoji">📖</text>',
     '<image class="btn-icon hero-emoji" src="/images/icons/book.png" mode="aspectFit" />', '主卡学习中📖'),
    ('<text class="mini-btn" catchtap="onQuickBrush" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}">⚡ 速刷</text>',
     '<view class="mini-btn" catchtap="onQuickBrush" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}"><image class="btn-icon" src="/images/icons/bolt.png" mode="aspectFit" />速刷</view>', '速刷按钮1'),
    ('<text class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}">📝 自测</text>',
     '<view class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />自测</view>', '自测按钮1'),
    ('<text class="mini-btn" catchtap="onQuickBrush" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}">⚡ 速刷</text>',
     '<view class="mini-btn" catchtap="onQuickBrush" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}"><image class="btn-icon" src="/images/icons/bolt.png" mode="aspectFit" />速刷</view>', '速刷按钮2'),
    ('<text class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}">📝 自测</text>',
     '<view class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />自测</view>', '自测按钮2'),
    ('<text class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}">📝 自测</text>',
     '<view class="mini-btn alt" catchtap="onSelfTest" data-part="{{currentPart}}" data-bankid="{{_currentBankId}}"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />自测</view>', '自测按钮3'),
    ('<text catchtap="onShowAdjustParts">⚙ 调整份数</text>',
     '<view catchtap="onShowAdjustParts" style="padding:8rpx 16rpx;"><image class="btn-icon-sm" src="/images/icons/gear.png" mode="aspectFit" />调整份数</view>', '调整份数齿轮'),
    ('<text class="debug-title">🛠 开发者调试面板</text>',
     '<view class="debug-title"><image class="section-icon" src="/images/icons/gear.png" mode="aspectFit" />开发者调试面板</view>', 'debug标题'),
    ('<view class="debug-btn debug-btn-danger" bindtap="onDebugClearBank">🗑 清空词库进度</view>',
     '<view class="debug-btn debug-btn-danger" bindtap="onDebugClearBank"><image class="btn-icon" src="/images/icons/trash.png" mode="aspectFit" />清空词库进度</view>', 'debug清空'),
    ('<view class="debug-btn" bindtap="onDebugPrintStatus">📊 查看词库状态</view>',
     '<view class="debug-btn" bindtap="onDebugPrintStatus"><image class="btn-icon" src="/images/icons/chart.png" mode="aspectFit" />查看词库状态</view>', 'debug状态'),
    ('<view class="debug-btn" bindtap="onDebugViewStatus">👁 查看提醒状态</view>',
     '<view class="debug-btn" bindtap="onDebugViewStatus"><image class="btn-icon" src="/images/icons/eye.png" mode="aspectFit" />查看提醒状态</view>', 'debug眼睛'),
    ('<view class="debug-btn" bindtap="onDebugTestAudio">🔊 测试音频播放</view>',
     '<view class="debug-btn" bindtap="onDebugTestAudio"><image class="btn-icon" src="/images/icons/speaker.png" mode="aspectFit" />测试音频播放</view>', 'debug喇叭'),
],
'settings/settings.wxml': [
    ('<view class="section-title">💎 会员中心</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/diamond.png" mode="aspectFit" />会员中心</view>', '会员中心'),
    ('<view class="section-title">🔔 复习提醒</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/bell.png" mode="aspectFit" />复习提醒</view>', '复习提醒'),
    ('<view class="section-title">💾 数据管理中心</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/disk.png" mode="aspectFit" />数据管理中心</view>', '数据管理'),
    ('<view class="section-title">🧠 智能加练</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/brain.png" mode="aspectFit" />智能加练</view>', '智能加练'),
    ('<view class="section-title">🔊 发音测试</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/speaker.png" mode="aspectFit" />发音测试</view>', '发音测试'),
    ('<view class="section-title">💬 意见反馈</view>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/chat.png" mode="aspectFit" />意见反馈</view>', '意见反馈'),
    ('<text class="fb-tip-icon">💡</text>',
     '<image class="icon-repl fb-tip-icon" src="/images/icons/bulb.png" mode="aspectFit" />', '反馈灯泡'),
    ('<text class="nc-title">📋 使用说明</text>',
     '<view class="nc-title"><image class="section-icon" src="/images/icons/list.png" mode="aspectFit" />使用说明</view>', '使用说明'),
    ('<text class="nc-title">🔧 高级 / 维护</text>',
     '<view class="nc-title"><image class="section-icon" src="/images/icons/gear.png" mode="aspectFit" />高级 / 维护</view>', '高级维护'),
    ('<view class="maint-row" bindtap="onResetPart">⚙ 重置当前及之后份</view>',
     '<view class="maint-row" bindtap="onResetPart"><image class="btn-icon" src="/images/icons/gear.png" mode="aspectFit" />重置当前及之后份</view>', '重置份数'),
    ('<view class="maint-row" bindtap="onFixTimeline">🔧 修复复习时间线</view>',
     '<view class="maint-row" bindtap="onFixTimeline"><image class="btn-icon" src="/images/icons/gear.png" mode="aspectFit" />修复复习时间线</view>', '修复时间线'),
    ('<view class="maint-row danger" bindtap="onReset">🗑 清空当前词库进度</view>',
     '<view class="maint-row danger" bindtap="onReset"><image class="btn-icon" src="/images/icons/trash.png" mode="aspectFit" />清空当前词库进度</view>', '清空进度'),
    ('<view class="maint-row" bindtap="onDebugTap" data-debugtap="1">🛠 开发者调试面板</view>',
     '<view class="maint-row" bindtap="onDebugTap" data-debugtap="1"><image class="btn-icon" src="/images/icons/gear.png" mode="aspectFit" />开发者调试面板</view>', '调试入口'),
    ('<text class="debug-title">🛠 开发者调试面板</text>',
     '<view class="debug-title"><image class="section-icon" src="/images/icons/gear.png" mode="aspectFit" />开发者调试面板</view>', 'debug标题'),
    ('<view class="debug-btn debug-btn-demo" bindtap="onDebugDemoDetail">🖼 演示详解弹窗（本地假数据）</view>',
     '<view class="debug-btn debug-btn-demo" bindtap="onDebugDemoDetail"><image class="btn-icon" src="/images/icons/image.png" mode="aspectFit" />演示详解弹窗（本地假数据）</view>', 'debug演示'),
    ('<view class="debug-btn debug-btn-e2e" bindtap="onDebugE2ETest">🚀 端到端测试：混元AI详解（真实）</view>',
     '<view class="debug-btn debug-btn-e2e" bindtap="onDebugE2ETest"><image class="btn-icon" src="/images/icons/rocket.png" mode="aspectFit" />端到端测试：混元AI详解（真实）</view>', 'debug火箭'),
    ('<view class="debug-btn" bindtap="onDebugSimulateFew">📝 模拟完成学习（少量标记：5 词）</view>',
     '<view class="debug-btn" bindtap="onDebugSimulateFew"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />模拟完成学习（少量标记：5 词）</view>', 'debug模拟学习'),
    ('<view class="debug-btn debug-btn-danger" bindtap="onDebugClear">🗑 清空测试数据</view>',
     '<view class="debug-btn debug-btn-danger" bindtap="onDebugClear"><image class="btn-icon" src="/images/icons/trash.png" mode="aspectFit" />清空测试数据</view>', 'debug清空'),
    ('<view class="debug-btn" bindtap="onDebugShowMarked">👁 查看今日标记单词</view>',
     '<view class="debug-btn" bindtap="onDebugShowMarked"><image class="btn-icon" src="/images/icons/eye.png" mode="aspectFit" />查看今日标记单词</view>', 'debug眼睛'),
    ('<view class="debug-btn debug-btn-warn" bindtap="onDebugForceGenerate">⚡ 强制生成详解</view>',
     '<view class="debug-btn debug-btn-warn" bindtap="onDebugForceGenerate"><image class="btn-icon" src="/images/icons/bolt.png" mode="aspectFit" />强制生成详解</view>', 'debug闪电'),
    ('<text class="wd-title">🔍 单词详解</text>',
     '<view class="wd-title"><image class="section-icon" src="/images/icons/search.png" mode="aspectFit" />单词详解</view>', '单词详解标题'),
    ('<view class="wd-locked">🔒 开通会员，解锁 AI 联想记忆 + 联动例句</view>',
     '<view class="wd-locked"><image class="icon-repl" src="/images/icons/lock.png" mode="aspectFit" />开通会员，解锁 AI 联想记忆 + 联动例句</view>', '锁定提示'),
    ('<view class="wd-btn wd-btn-primary" bindtap="onWdGenArticle">📝 用这些词生成短文</view>',
     '<view class="wd-btn wd-btn-primary" bindtap="onWdGenArticle"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />用这些词生成短文</view>', '生成短文'),
    ('<view class="manual-block-title">📐 记忆时间轴</view>',
     '<view class="manual-block-title"><image class="section-icon" src="/images/icons/ruler.png" mode="aspectFit" />记忆时间轴</view>', '记忆时间轴'),
    ('<view class="manual-block-title">🎯 能做到什么</view>',
     '<view class="manual-block-title"><image class="section-icon" src="/images/icons/target.png" mode="aspectFit" />能做到什么</view>', '能做到什么'),
],
'profile/profile.wxml': [
    ('<text class="checkin-card-icon">👥</text>',
     '<image class="btn-icon checkin-card-icon" src="/images/icons/team.png" mode="aspectFit" />', '搭子打卡'),
    ('<text class="rec-icon">📊</text>',
     '<image class="btn-icon rec-icon" src="/images/icons/chart.png" mode="aspectFit" />', '成长推荐'),
    ('<text>🎯</text>',
     '<image class="icon-repl" src="/images/icons/target.png" mode="aspectFit" />', '练习徽章'),
    ('<text class="debug-title">🛠 开发者调试面板</text>',
     '<view class="debug-title"><image class="section-icon" src="/images/icons/gear.png" mode="aspectFit" />开发者调试面板</view>', 'debug标题'),
    ('<view class="debug-btn debug-btn-demo" bindtap="onDebugDemoDetail">🖼 演示详解弹窗（本地假数据）</view>',
     '<view class="debug-btn debug-btn-demo" bindtap="onDebugDemoDetail"><image class="btn-icon" src="/images/icons/image.png" mode="aspectFit" />演示详解弹窗（本地假数据）</view>', 'debug演示'),
    ('<view class="debug-btn debug-btn-e2e" bindtap="onDebugE2ETest">🚀 端到端测试：混元AI详解（真实）</view>',
     '<view class="debug-btn debug-btn-e2e" bindtap="onDebugE2ETest"><image class="btn-icon" src="/images/icons/rocket.png" mode="aspectFit" />端到端测试：混元AI详解（真实）</view>', 'debug火箭'),
    ('<view class="debug-btn" bindtap="onDebugSimulateFew">📝 模拟完成学习（少量标记：5 词）</view>',
     '<view class="debug-btn" bindtap="onDebugSimulateFew"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />模拟完成学习（少量标记：5 词）</view>', 'debug模拟学习'),
    ('<view class="debug-btn debug-btn-danger" bindtap="onDebugClear">🗑 清空测试数据</view>',
     '<view class="debug-btn debug-btn-danger" bindtap="onDebugClear"><image class="btn-icon" src="/images/icons/trash.png" mode="aspectFit" />清空测试数据</view>', 'debug清空'),
    ('<view class="debug-btn" bindtap="onDebugShowMarked">👁 查看今日标记单词</view>',
     '<view class="debug-btn" bindtap="onDebugShowMarked"><image class="btn-icon" src="/images/icons/eye.png" mode="aspectFit" />查看今日标记单词</view>', 'debug眼睛'),
    ('<view class="debug-btn debug-btn-warn" bindtap="onDebugForceGenerate">⚡ 强制生成详解</view>',
     '<view class="debug-btn debug-btn-warn" bindtap="onDebugForceGenerate"><image class="btn-icon" src="/images/icons/bolt.png" mode="aspectFit" />强制生成详解</view>', 'debug闪电'),
    ('<text class="wd-title">🔍 单词详解</text>',
     '<view class="wd-title"><image class="section-icon" src="/images/icons/search.png" mode="aspectFit" />单词详解</view>', '单词详解标题'),
    ('<view class="wd-locked">🔒 开通会员，解锁 AI 联想记忆 + 联动例句</view>',
     '<view class="wd-locked"><image class="icon-repl" src="/images/icons/lock.png" mode="aspectFit" />开通会员，解锁 AI 联想记忆 + 联动例句</view>', '锁定提示'),
    ('<view class="wd-btn wd-btn-primary" bindtap="onWdGenArticle">📝 用这些词生成短文</view>',
     '<view class="wd-btn wd-btn-primary" bindtap="onWdGenArticle"><image class="btn-icon" src="/images/icons/pen.png" mode="aspectFit" />用这些词生成短文</view>', '生成短文'),
],
'ai-reader/ai-reader.wxml': [
    ('<text class="pe-icon">🎯</text>',
     '<image class="btn-icon pe-icon" src="/images/icons/target.png" mode="aspectFit" />', '语境练习场'),
    ('<text class="genre-lock" wx:if="{{!isGenreVip}}">🔒</text>',
     '<image class="icon-repl genre-lock" src="/images/icons/lock.png" mode="aspectFit" wx:if="{{!isGenreVip}}" />', '风格锁'),
    ('<text class="grammar-header-lock" wx:if="{{!isPro}}">🔒</text>',
     '<image class="icon-repl grammar-header-lock" src="/images/icons/lock.png" mode="aspectFit" wx:if="{{!isPro}}" />', '语法锁'),
    ('<text class="grammar-tip" wx:if="{{selectedGrammarCount > 3}}">💡 选 1-3 种语法效果最佳，选太多会让文章不自然</text>',
     '<view class="grammar-tip" wx:if="{{selectedGrammarCount > 3}}"><image class="icon-repl" src="/images/icons/bulb.png" mode="aspectFit" />选 1-3 种语法效果最佳，选太多会让文章不自然</view>', '语法提示'),
    ('<view class="grammar-sub-title">📐 句型结构</view>',
     '<view class="grammar-sub-title"><image class="section-icon" src="/images/icons/ruler.png" mode="aspectFit" />句型结构</view>', '句型结构'),
    ('<text>📐 本文使用的句型（{{article.grammarList.length}} 处）</text>',
     '<view><image class="icon-repl" src="/images/icons/ruler.png" mode="aspectFit" />本文使用的句型（{{article.grammarList.length}} 处）</view>', '本文句型'),
    ('<view class="action-btn" bindtap="onPoster">🖼️ 炫耀一下</view>',
     '<view class="action-btn" bindtap="onPoster"><image class="btn-icon" src="/images/icons/image.png" mode="aspectFit" />炫耀一下</view>', '炫耀一下'),
    ('<text>🔊</text>',
     '<image class="icon-repl" src="/images/icons/speaker.png" mode="aspectFit" />', '弹窗发音'),
],
'review/review.wxml': [
    ('<text class="word-sound-icon" bindtap="onPlaySound">🔊</text>',
     '<image class="icon-repl word-sound-icon" src="/images/icons/speaker.png" mode="aspectFit" bindtap="onPlaySound" />', '发音'),
    ('<view class="example-label">💬 例句</view>',
     '<view class="example-label"><image class="icon-repl" src="/images/icons/chat.png" mode="aspectFit" />例句</view>', '例句标签'),
    ('<text class="sentence-icon">🔒</text>',
     '<image class="icon-repl sentence-icon" src="/images/icons/lock.png" mode="aspectFit" />', '锁定造句'),
    ('<text class="ai-btn-mini-icon">🔒</text>',
     '<image class="icon-repl ai-btn-mini-icon" src="/images/icons/lock.png" mode="aspectFit" />', '小锁'),
    ('<text class="sentence-icon">📖</text>',
     '<image class="icon-repl sentence-icon" src="/images/icons/book.png" mode="aspectFit" />', '单词详解入口'),
    ('<text class="dms-title">📌 标记词复习完成</text>',
     '<view class="dms-title"><image class="section-icon" src="/images/icons/pin.png" mode="aspectFit" />标记词复习完成</view>', '标记词总结'),
    ('<text class="qt-icon">⚡</text>',
     '<image class="btn-icon qt-icon" src="/images/icons/bolt.png" mode="aspectFit" />', '极速自测'),
],
'review-list/review-list.wxml': [
    ('<text class="me-icon">📌</text>',
     '<image class="icon-repl me-icon" src="/images/icons/pin.png" mode="aspectFit" />', '复习标记词'),
],
'review-reminder/review-reminder.wxml': [
    ('<text class="rr-hint">📖 通过阅读原文来巩固这些单词。反复读几遍，让单词在语境中自然记住。</text>',
     '<view class="rr-hint"><image class="icon-repl" src="/images/icons/book.png" mode="aspectFit" />通过阅读原文来巩固这些单词。反复读几遍，让单词在语境中自然记住。</view>', '阅读提示'),
],
'wordlist/wordlist.wxml': [
    ('<text class="tg tg-quick" bindtap="onQuickStart" wx:if="{{isMastered}}">⚡速刷</text>',
     '<view class="tg tg-quick" bindtap="onQuickStart" wx:if="{{isMastered}}"><image class="btn-icon-sm" src="/images/icons/bolt.png" mode="aspectFit" />速刷</view>', '顶栏速刷'),
    ('<text class="ft ft-quick" catchtap="onQuickPickPart">⚡ 速刷</text>',
     '<view class="ft ft-quick" catchtap="onQuickPickPart"><image class="btn-icon-sm" src="/images/icons/bolt.png" mode="aspectFit" />速刷</view>', '筛选速刷'),
    ('<text class="ft ft-test" catchtap="onSelfTestPickPart">📝 自测</text>',
     '<view class="ft ft-test" catchtap="onSelfTestPickPart"><image class="btn-icon-sm" src="/images/icons/pen.png" mode="aspectFit" />自测</view>', '筛选自测'),
    ('<text class="w-mark" wx:if="{{w.marked}}">📌</text>',
     '<image class="icon-repl w-mark" src="/images/icons/pin.png" mode="aspectFit" wx:if="{{w.marked}}" />', '标记针'),
    ('<text class="w-speaker" catchtap="onWordTap" data-word="{{w.word}}">🔊</text>',
     '<image class="icon-repl w-speaker" src="/images/icons/speaker.png" mode="aspectFit" catchtap="onWordTap" data-word="{{w.word}}" />', '词表发音'),
],
'wordPicker/wordPicker.wxml': [
    ('<text class="search-icon">🔍</text>',
     '<image class="icon-repl search-icon" src="/images/icons/search.png" mode="aspectFit" />', '搜索'),
],
'quicktest/quicktest.wxml': [
    ('<text class="quiz-sound-icon">🔊</text>',
     '<image class="icon-repl quiz-sound-icon" src="/images/icons/speaker.png" mode="aspectFit" />', '答题发音'),
],
'report/report.wxml': [
    ('<text class="legend-item">📊 峰值：{{stats.peakDay.date}} 学了 {{stats.peakDay.count}} 个</text>',
     '<view class="legend-item"><image class="icon-repl" src="/images/icons/chart.png" mode="aspectFit" />峰值：{{stats.peakDay.date}} 学了 {{stats.peakDay.count}} 个</view>', '图例峰值'),
    ('<text class="suggestion-title">💡 下月学习建议</text>',
     '<view class="suggestion-title"><image class="icon-repl" src="/images/icons/bulb.png" mode="aspectFit" />下月学习建议</view>', '学习建议'),
],
'practice/practice.wxml': [
    ('<view class="cs-step {{currentSession.currentStep > 1 ? \'done\' : \'\'}} {{currentSession.currentStep === 1 ? \'active\' : \'\'}}">📝</view>',
     '<view class="cs-step {{currentSession.currentStep > 1 ? \'done\' : \'\'}} {{currentSession.currentStep === 1 ? \'active\' : \'\'}}"><image class="icon-repl" src="/images/icons/pen.png" mode="aspectFit" /></view>', '步骤1背词'),
    ('<view class="cs-step {{currentSession.currentStep > 2 ? \'done\' : \'\'}} {{currentSession.currentStep === 2 ? \'active\' : \'\'}}">📖</view>',
     '<view class="cs-step {{currentSession.currentStep > 2 ? \'done\' : \'\'}} {{currentSession.currentStep === 2 ? \'active\' : \'\'}}"><image class="icon-repl" src="/images/icons/book.png" mode="aspectFit" /></view>', '步骤2阅读'),
    ('<view class="cs-step {{currentSession.currentStep > 3 ? \'done\' : \'\'}} {{currentSession.currentStep === 3 ? \'active\' : \'\'}}">✏️</view>',
     '<view class="cs-step {{currentSession.currentStep > 3 ? \'done\' : \'\'}} {{currentSession.currentStep === 3 ? \'active\' : \'\'}}"><image class="icon-repl" src="/images/icons/mark.png" mode="aspectFit" /></view>', '步骤3填空'),
    ('<view class="cs-step {{currentSession.currentStep > 4 ? \'done\' : \'\'}} {{currentSession.currentStep === 4 ? \'active\' : \'\'}}">🎯</view>',
     '<view class="cs-step {{currentSession.currentStep > 4 ? \'done\' : \'\'}} {{currentSession.currentStep === 4 ? \'active\' : \'\'}}"><image class="icon-repl" src="/images/icons/target.png" mode="aspectFit" /></view>', '步骤4造句'),
    ('<view class="cs-step {{currentSession.currentStep > 5 ? \'done\' : \'\'}} {{currentSession.currentStep === 5 ? \'active\' : \'\'}}">💬</view>',
     '<view class="cs-step {{currentSession.currentStep > 5 ? \'done\' : \'\'}} {{currentSession.currentStep === 5 ? \'active\' : \'\'}}"><image class="icon-repl" src="/images/icons/chat.png" mode="aspectFit" /></view>', '步骤5对话'),
    ('<text class="ah-icon">📖</text>',
     '<image class="icon-repl ah-icon" src="/images/icons/book.png" mode="aspectFit" />', '历史文章'),
],
'practice-article/practice-article.wxml': [
    ('<text class="wpe-icon">📋</text>',
     '<image class="icon-repl wpe-icon" src="/images/icons/list.png" mode="aspectFit" />', '选词清单'),
    ('<view wx:else class="kc-note-btn" bindtap="onWriteNote" data-idx="{{index}}">📝 写笔记</view>',
     '<view wx:else class="kc-note-btn" bindtap="onWriteNote" data-idx="{{index}}"><image class="btn-icon-sm" src="/images/icons/pen.png" mode="aspectFit" />写笔记</view>', '写笔记'),
],
'practice-cloze/practice-cloze.wxml': [
    ('<text wx:if="{{submitted}}" class="note-btn" bindtap="onWriteNote" data-idx="{{seg.blankIndex}}">✏️</text>',
     '<image wx:if="{{submitted}}" class="btn-icon-sm note-btn" src="/images/icons/mark.png" mode="aspectFit" bindtap="onWriteNote" data-idx="{{seg.blankIndex}}" />', '填空笔记'),
    ('<text wx:if="{{clozeNotes[sIdx]}}" class="note-marker" bindtap="onViewNote" data-idx="{{sIdx}}">📝</text>',
     '<image wx:if="{{clozeNotes[sIdx]}}" class="btn-icon-sm note-marker" src="/images/icons/pen.png" mode="aspectFit" bindtap="onViewNote" data-idx="{{sIdx}}" />', '笔记标记'),
    ('<text class="np-title">📖 我的笔记</text>',
     '<view class="np-title"><image class="section-icon" src="/images/icons/book.png" mode="aspectFit" />我的笔记</view>', '我的笔记标题'),
],
'practice-sentence/practice-sentence.wxml': [
    ('<text class="ref-title">📖 文章参考<text class="ai-gen-tag">AI生成</text></text>',
     '<view class="ref-title"><image class="icon-repl" src="/images/icons/book.png" mode="aspectFit" />文章参考<text class="ai-gen-tag">AI生成</text></view>', '文章参考'),
    ('<text class="guide-title">📝 造句指南 — 6123456</text>',
     '<view class="guide-title"><image class="icon-repl" src="/images/icons/pen.png" mode="aspectFit" />造句指南 — 6123456</view>', '造句指南'),
    ('<text class="gi-label">🎯 宾语</text>',
     '<view class="gi-label"><image class="icon-repl" src="/images/icons/target.png" mode="aspectFit" />宾语</view>', '宾语'),
    ('<text class="gi-label">🔧 方式</text>',
     '<view class="gi-label"><image class="icon-repl" src="/images/icons/gear.png" mode="aspectFit" />方式</view>', '方式'),
],
'practice-dialogue/practice-dialogue.wxml': [
    ('<text class="dh-stat">💬 第 {{turnCount}} 轮{{!turnLimitReached && turnCount < 15 ? \'/\' + 15 : \'\'}}</text>',
     '<view class="dh-stat"><image class="icon-repl" src="/images/icons/chat.png" mode="aspectFit" />第 {{turnCount}} 轮{{!turnLimitReached && turnCount < 15 ? \'/\' + 15 : \'\'}}</view>', '对话轮数'),
    ('<text class="mc-label">✏️ 正确表达：</text>',
     '<view class="mc-label"><image class="icon-repl" src="/images/icons/mark.png" mode="aspectFit" />正确表达：</view>', '正确表达'),
    ('<text class="sw-title">📖 对话中使用的单词（{{dialogWords.length}}）</text>',
     '<view class="sw-title"><image class="icon-repl" src="/images/icons/book.png" mode="aspectFit" />对话中使用的单词（{{dialogWords.length}}）</view>', '对话单词'),
    ('<text class="sr-icon">🔔</text>',
     '<image class="icon-repl sr-icon" src="/images/icons/bell.png" mode="aspectFit" />', '复习提醒'),
],
'banks/banks.wxml': [
    ('<text class="section-title">📖 学习中</text>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/book.png" mode="aspectFit" />学习中</view>', '学习中'),
    ('<text>🎯 语境练习</text>',
     '<image class="icon-repl" src="/images/icons/target.png" mode="aspectFit" />语境练习', '语境练习'),
    ('<text class="section-title">🎯 全部词库</text>',
     '<view class="section-title"><image class="section-icon" src="/images/icons/target.png" mode="aspectFit" />全部词库</view>', '全部词库'),
],
}

total_ok = 0
total_fail = 0
for rel, pairs in REPL.items():
    path = os.path.join(ROOT, rel)
    if not os.path.exists(path):
        print('!! MISSING', rel)
        continue
    content = open(path, encoding='utf-8').read()
    orig = content
    ok = 0
    for old, new, desc in pairs:
        if old not in content:
            print('  ✗ FAIL [%s] %s' % (rel, desc))
            total_fail += 1
            continue
        if content.count(old) > 1:
            print('  ✗ NOT-UNIQUE [%s] %s (count=%d)' % (rel, desc, content.count(old)))
            total_fail += 1
            continue
        content = content.replace(old, new, 1)
        ok += 1
    if content != orig:
        open(path, 'w', encoding='utf-8', newline='').write(content)
    total_ok += ok
    print('  ✓ %s: %d/%d 替换成功' % (rel, ok, len(pairs)))

print('\n总计: 成功 %d, 失败 %d' % (total_ok, total_fail))
