/**
 * 结业海报绘制工具
 * 独立绘制函数，与 poster.js 页面逻辑解耦
 */

/**
 * 绘制结业海报到 Canvas 2D context
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} w - 画布宽度
 * @param {number} h - 画布高度
 * @param {Object} data
 * @param {string} data.bankIcon
 * @param {string} data.bankName
 * @param {string} data.color
 * @param {number} data.wordsCount - 本词库单词数
 * @param {number} data.totalWords - 累计背诵单词数
 * @param {number} data.streakDays - 连续打卡天数
 * @param {number} data.totalStudyDays - 坚持总天数
 * @param {string} data.date - 完成日期
 * @param {Function} roundRect - 页面提供的圆角矩形工具
 * @param {Function} lightenColor - 页面提供的颜色变亮工具
 * @param {Object|null} qrImage - 小程序码 Image 对象
 */
function drawGraduatePoster(ctx, w, h, data, roundRect, lightenColor, qrImage) {
  const { bankIcon, bankName, color, wordsCount, totalWords, streakDays, totalStudyDays, date } = data

  // ---- 背景：温暖米色 ----
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h)
  bgGrad.addColorStop(0, '#FFFDF5')
  bgGrad.addColorStop(0.3, '#FFF8EC')
  bgGrad.addColorStop(1, '#FFFDF5')
  ctx.fillStyle = bgGrad
  roundRect(ctx, 0, 0, w, h, 0)
  ctx.fill()

  // ---- 顶部金色装饰条 ----
  const topGrad = ctx.createLinearGradient(0, 0, w, 0)
  topGrad.addColorStop(0, '#D4A853')
  topGrad.addColorStop(0.5, '#F3CD7D')
  topGrad.addColorStop(1, '#D4A853')
  ctx.fillStyle = topGrad
  roundRect(ctx, 0, 0, w, 140, 0)
  ctx.fill()
  // 底部弧线
  ctx.fillStyle = topGrad
  ctx.beginPath()
  ctx.moveTo(0, 140)
  ctx.quadraticCurveTo(w / 2, 220, w, 140)
  ctx.lineTo(w, 0)
  ctx.lineTo(0, 0)
  ctx.closePath()
  ctx.fill()

  // ---- 顶部装饰星点 ----
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  ;[80, 200, 400, 550, 670].forEach(x => {
    ctx.font = '28px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('✦', x, 45)
  })

  // ---- 标题 ----
  ctx.fillStyle = '#FFFFFF'
  ctx.font = 'bold 48px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('结 业 证 书', w / 2, 100)

  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = '20px sans-serif'
  ctx.fillText('GRADUATION  ·  十七天完整周期', w / 2, 130)

  // ---- 词库图标 + 名称 ----
  ctx.fillStyle = '#5B4636'
  ctx.textAlign = 'center'
  ctx.font = '48px sans-serif'
  ctx.fillText(bankIcon, w / 2, 280)

  ctx.fillStyle = '#3D2E1F'
  ctx.font = 'bold 40px sans-serif'
  ctx.fillText(bankName, w / 2, 335)

  // ---- 金线装饰 ----
  const lineGrad = ctx.createLinearGradient(100, 0, w - 100, 0)
  lineGrad.addColorStop(0, 'rgba(212,168,83,0.2)')
  lineGrad.addColorStop(0.5, '#D4A853')
  lineGrad.addColorStop(1, 'rgba(212,168,83,0.2)')
  ctx.strokeStyle = lineGrad
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(100, 370)
  ctx.lineTo(w - 100, 370)
  ctx.stroke()
  ctx.font = '18px sans-serif'
  ctx.fillStyle = '#C4A87C'
  ctx.fillText('——  ✦  ——', w / 2, 392)

  // ---- 数据卡片区 ----
  const cardY = 420
  const cardW = (w - 160) / 2 - 12
  const cardH = 120
  const cardGap = 20

  const stats = [
    { label: '词库单词数', value: String(wordsCount), icon: '📖' },
    { label: '累计背诵单词', value: String(totalWords), icon: '🏆' },
    { label: '连续打卡天数', value: String(streakDays), icon: '🔥' },
    { label: '坚持学习天数', value: String(totalStudyDays), icon: '📅' }
  ]

  stats.forEach((s, i) => {
    const col = i % 2
    const row = Math.floor(i / 2)
    const cx = 80 + col * (cardW + 24)
    const cy = cardY + row * (cardH + cardGap)

    // 卡片背景
    ctx.fillStyle = '#FFFFFF'
    ctx.shadowColor = 'rgba(180,140,90,0.10)'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 2
    roundRect(ctx, cx, cy, cardW, cardH, 14)
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0

    // 细边框
    ctx.strokeStyle = '#F0E8D8'
    ctx.lineWidth = 1
    roundRect(ctx, cx, cy, cardW, cardH, 14)
    ctx.stroke()

    // 数值
    ctx.fillStyle = '#3D2E1F'
    ctx.textAlign = 'center'
    ctx.font = 'bold 44px sans-serif'
    ctx.fillText(s.value, cx + cardW / 2, cy + 52)

    // 标签
    ctx.fillStyle = '#9B8C7C'
    ctx.font = '20px sans-serif'
    ctx.fillText(s.label, cx + cardW / 2, cy + 95)
  })

  // ---- 结业感言 ----
  const msgY = cardY + 2 * (cardH + cardGap) + 60
  ctx.fillStyle = '#5B4636'
  ctx.textAlign = 'center'
  ctx.font = 'bold 28px sans-serif'
  ctx.fillText('十七天，七遍词，终有所成', w / 2, msgY)

  ctx.fillStyle = '#B8A080'
  ctx.font = '22px sans-serif'
  ctx.fillText('不积跬步，无以至千里', w / 2, msgY + 36)

  // ---- 日期 ----
  ctx.fillStyle = '#C4B090'
  ctx.font = '20px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(date + '  完成', w / 2, msgY + 80)

  // ---- 底部分隔 ----
  ctx.strokeStyle = '#F0E8D8'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(80, msgY + 115)
  ctx.lineTo(w - 80, msgY + 115)
  ctx.stroke()

  // ---- 底部品牌 ----
  ctx.fillStyle = '#9B8C7C'
  ctx.font = '20px sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('七遍词 · 艾宾浩斯遗忘曲线记忆法', w / 2, msgY + 148)

  // ---- 小程序码 ----
  if (qrImage) {
    const qrSize = 140
    const qrY = msgY + 168
    // 码的背景
    ctx.fillStyle = '#FFFFFF'
    roundRect(ctx, (w - qrSize - 20) / 2, qrY - 10, qrSize + 20, qrSize + 20, 16)
    ctx.fill()
    ctx.strokeStyle = '#F0E8D8'
    ctx.stroke()
    ctx.drawImage(qrImage, (w - qrSize) / 2, qrY, qrSize, qrSize)
    ctx.fillStyle = '#C4B090'
    ctx.font = '16px sans-serif'
    ctx.fillText('长按识别小程序码，开启你的七遍之旅', w / 2, qrY + qrSize + 28)
  }
}

module.exports = { drawGraduatePoster }
