# 七遍词 — 修复 TTS 语音缓存导致云函数调用过多

## 问题

`ttsService.js` 中，当本地缓存的 tempURL 过期（约 2 小时），`playWord` 的 L1 播放失败后执行了 `wx.removeStorageSync(STORAGE_PREFIX + word)`，**把 fileID 也一起删了**。导致后续播放该词时：
- L1: 无 tempURL（已被删除）
- L1.5: 无 fileID（也被删了），跨过
- L2: 调用 `ttsAudio` 云函数 ← 🔴 每次都要调

用户学习一天后，每个词的 tempURL 都过期了，第二天再学每个词都调一次云函数，调用量暴涨到 1.5 万次。

## 修改

**文件**：`miniprogram/services/ttsService.js`

**位置**：约第 218 行，`playWord` 函数内 L1 降级处

**当前代码**：
```javascript
if (storedData && storedData.tempURL) {
    const ok = await _playFromURL(word, storedData.tempURL, seq)
    if (ok) return
    // tempURL 过期/失效，清除所有缓存，往下走
    try { wx.removeStorageSync(STORAGE_PREFIX + word) } catch (e) {}
    if (storedData.fileID) _tempUrlCache.delete(storedData.fileID)  // ★ 清除内存缓存中的烂URL
}
```

**改为**：
```javascript
if (storedData && storedData.tempURL) {
    const ok = await _playFromURL(word, storedData.tempURL, seq)
    if (ok) return
    // tempURL 过期/失效，保留 fileID 供 L1.5 用，只删 tempURL
    try {
      if (storedData.fileID) {
        _setStorage(word, storedData.fileID)  // 只保留 fileID，去掉过期 tempURL
        _tempUrlCache.delete(storedData.fileID)
      } else {
        wx.removeStorageSync(STORAGE_PREFIX + word)
      }
    } catch (e) {}
}
```

## 验证

1. `node -c miniprogram/services/ttsService.js` 语法通过
2. 确认文件中只有这一处 `wx.removeStorageSync(STORAGE_PREFIX +` 调用
3. 确认修改后 L1 降级时 fileID 被保留（`_setStorage(word, storedData.fileID)` 写入了仅含 fileID 的记录）

## 注意

只改 ttsService.js 这一处，不要碰其他文件。
