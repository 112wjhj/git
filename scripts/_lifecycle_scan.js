// 一次性脚本：扫描所有页面对象的重复生命周期函数定义（JS 对象重复键后者覆盖前者）
const fs = require('fs'), path = require('path')

function walk(dir, out) {
  for (const f of fs.readdirSync(dir)) {
    if (f === 'node_modules' || f.startsWith('.')) continue
    const p = path.join(dir, f)
    if (fs.statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.js')) out.push(p)
  }
  return out
}

const files = walk('miniprogram', [])
let issues = 0
for (const p of files) {
  const src = fs.readFileSync(p, 'utf8')
  // 只检查 Page({ ... }) 与 Component({ ... }) 顶层（简化：统计生命周期钩子出现次数）
  const hooks = ['onLoad', 'onShow', 'onUnload', 'onHide', 'onReady', 'onReachBottom', 'onPullDownRefresh']
  for (const h of hooks) {
    const re = new RegExp('(^|[\\s,{}])((' + h + ')\\s*[:(])', 'g')
    const count = (src.match(re) || []).length
    // 页面文件可能同时有 Page 与 Component；出现 ≥2 次同名钩子视为可疑
    if (count >= 2) {
      // 排除注释里的出现
      const noComment = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
      const c2 = (noComment.match(new RegExp('(^|[\\s,{}])' + h + '\\s*[:(]', 'g')) || []).length
      if (c2 >= 2) {
        console.log('可疑: ' + p + ' | ' + h + ' 出现 ' + c2 + ' 次')
        issues++
      }
    }
  }
}
console.log(issues === 0 ? '未发现重复生命周期定义 ✓' : '发现 ' + issues + ' 处可疑')
