# 更新日志 CHANGELOG

> 本文件记录「七遍词」小程序的功能迭代与修复。最近一次为「学习教练 + 长期记忆」大版本。

---

## [2026-08-22] 学习教练 · 结构化长期记忆 · 长期档案拼接

### 一、新增功能

#### 1. AI 学习教练（coach）
- 新增 `pages/coach`（教练对话/诊断页）与 `pages/coach-onboarding`（首次引导页：学习阶段 / 目标 / 痛点）。
- 新增全站浮动入口 `components/coach-fab`（可拖动悬浮按钮，已注入 60+ 页面），任何页面一键进入教练。
- 教练对话与诊断调用云函数 `aiStudyCoach`（环境 `cloud1-d8gj73kil262dd09a`，**本次已重新部署**）。

#### 2. 结构化长期记忆（q-mem）
- 新增 `services/coachProfile.js`：用户长期事实以结构化档案 `qb_coach_profile_` 存储。
  - facts 带 `kind` 分类：`identity / goal / preference / mastered / weakness / general`。
  - 三条去重规则（同 text 刷新 / 同 kind+theme 覆盖 / 新增），并做交叉清理（`mastered` 自动删除同主题 `weakness`）。
- 数据来源四条链路齐全：
  - 新用户：onboarding 保存时同步沉淀身份/目标/偏好/自述薄弱点。
  - 老用户：`seedProfileFromOnboarding()` 幂等回填（仅当缺 identity 时）。
  - 练习回灌：`practice-cloze` 判分后，正确率 ≥85% 记 `mastered`、<70% 记 `weakness`。
  - AI 对话抽取：`extractedFacts` 带 `kind` 写回档案。

#### 3. 长期档案拼接（伪进化，q-evo）
- 云函数 `aiStudyCoach` 每次对话把 `_profileContext` 分节档案（身份/目标/偏好/已掌握/薄弱点/近期练习结果）整份注入 system，并附带 4 条个性化要求，模型基于真实数据作答。

### 二、优化 / 修复

#### 教练「用学过的单词练起来 → 去试试」跳转
- **修复点击无反应**：A 类推荐（无 grammarKey）不再 `switchTab` 到 ai-reader（多数已激活 tab，静默无反应），改为 `navigateTo practice-article`，按模板映射风格（`_mapTemplateToGenre`）。B 类（带 grammarKey）走 `practice-article?grammar=...` 做语法专项。
- **修复按钮遮挡文字**：原 `去试试` 用绝对定位浮在条目上、文字只留 90rpx 右距，长标题会从按钮下穿过。`coach.wxml/wxss` 改为 flex 布局——文字包进 `.step-info` 占满剩余宽度自动换行，`去试试` 独占右侧一列，物理隔离不再重叠。
- **模板→风格按词库校正**：「真题风 / 雅思考试风」原硬编码为 `ielts`，非雅思词库会静默失效。现统一归入 `exam` 体系，按当前词库映射（cet4→cet4exam、ky→kaoyan、quanya→ielts），与 practice 页「真题风」逻辑一致。
- **漫威会员校验（防越权）**：漫威为会员专属，原仅手动点 chip 时拦截；从教练 URL 预选 `genre=marvel` 走 `onLoad` 会绕过。现 `practice-article.onLoad` 增加与 `onGenreSelect` 一致的 VIP 拦截，非会员自动回退普通风格。
- **具体模板名优先展示**：教练传入 `genreLabel=故事星球·旅行` 这类具体名，原逻辑命中 genre 后用通用风格名覆盖。现入口传入的具体模板名优先作为展示名。

#### 其它
- `practice-cloze`：判分回灌长期档案（高/低分沉淀）。
- `ai-reader`：历史归档文章支持异步下载（`onHistoryTap` / `onToggleHistoryFav`）。
- 首页 `hero-more` 入口样式微调（`.hero-more text` → `.hero-more-item`）。

### 三、涉及文件（节选）
- 新增：`pages/coach/`、`pages/coach-onboarding/`、`components/coach-fab/`、`services/coachProfile.js`、`services/studyProfile.js`、`cloudfunctions/aiStudyCoach/`
- 修改：`app.json`（注册 coach 页面）、`pages/index`、`pages/ai-reader`、`pages/practice-article`、`pages/practice-cloze`、各页 `.json/.wxml`（注入 coach-fab）等 64 个文件
- 配置：`cloudbaserc.json` 新增 `aiStudyCoach` 函数注册

### 四、上传前检查清单 ✅
- [x] 关键 JS 全部 `node --check` 通过（coach / coach-onboarding / coachProfile / studyProfile / practice-article / practice-cloze / ai-reader / aiStudyCoach）
- [x] IDE lint 0 告警
- [x] 云函数 `aiStudyCoach` 已部署（环境 `cloud1-d8gj73kil262dd09a`，部署成功）
- [x] 清理会话临时文件（`_coach_*.json` / `_inject_fab.js` / `_orig_*.txt` / `header_preview*.html` 等）
- [ ] 微信开发者工具「上传代码」：前端随包上传即生效，无需额外构建
- [ ] 真机/体验版自测：①首页浮动按钮进入教练 ②「去试试」跳转与文字不遮挡 ③对话能引用已记住的目标/薄弱点

### 五、已知边界（非缺陷）
- 用户尚未选词库时进入 `practice-article` 会提示「没有可用的未使用单词」——教练场景默认已选词库，属通用行为。
- AI 返回的 `grammarKey` 若仅中文无 ASCII，降级按风格兜底处理（合理容错）。
- A 类进入后需手动点「生成」，即「去试试」语义本身，符合设计。

---

## 历史版本
（更早的迭代记录可后续补充。本文件始建于 2026-08-22 的教练/记忆大版本。）
