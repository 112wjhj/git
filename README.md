# 七遍词 — 艾宾浩斯遗忘曲线背单词小程序

遵循艾宾浩斯遗忘曲线，七遍牢记每个单词。

## 架构总览

```
┌──────────────────────────────────────────────────────┐
│  页面层 (pages/)                                      │
│  home  exam  study  review  stats                     │
│  └─ 只处理 UI 渲染 + 用户事件，不包含业务逻辑            │
├──────────────────────────────────────────────────────┤
│  组件层 (components/)                                 │
│  word-card  countdown-timer  progress-ring             │
│  └─ 可复用 UI 交互单元                                 │
├──────────────────────────────────────────────────────┤
│  服务层 (services/) ← 业务逻辑核心                     │
│  scheduleService  wordService  studyService  stats     │
│  └─ 纯 JS 模块，页面通过服务层获取数据                   │
│  └─ scheduleService 是唯一知道艾宾浩斯排期的地方         │
├──────────────────────────────────────────────────────┤
│  数据访问层 (cloudfunctions/)                          │
│  wordBank (词库)  studyPlan (学习计划)  stats (统计)    │
│  └─ 3个聚合云函数，薄封装，无业务逻辑                    │
├──────────────────────────────────────────────────────┤
│  持久层 (云数据库)                                     │
│  word_banks → words → user_study → word_progress       │
└──────────────────────────────────────────────────────┘
```

## 目录结构

```
七遍词/
├── cloudfunctions/         # 云函数
│   ├── wordBank/           # 词库操作（getBanks/getWords/getWordsByIds）
│   ├── studyPlan/          # 学习计划（初始化/每日任务/进度更新）
│   ├── stats/              # 统计数据
│   └── seedData/           # 示例词库导入（仅开发阶段）
├── miniprogram/
│   ├── components/         # 公共组件
│   │   ├── countdown-timer/  # 倒计时组件
│   │   ├── word-card/        # 单词卡片组件
│   │   └── progress-ring/    # 进度环组件
│   ├── pages/
│   │   ├── home/           # 首页（词库选择 + 进度概览 + 今日任务）
│   │   ├── exam/           # 入学考试（筛掉已掌握词）
│   │   ├── study/          # 学习模式（5分钟组 + 微复习 + 30分总复习）
│   │   ├── review/         # 复习模式（12h/48h/96h/192h）
│   │   └── stats/          # 学习统计
│   ├── services/           # 业务服务层
│   │   ├── scheduleService.js  # 艾宾浩斯排期算法
│   │   ├── wordService.js      # 词库操作
│   │   ├── studyService.js     # 学习计划管理
│   │   └── statsService.js     # 统计
│   ├── images/             # 图片资源
│   ├── app.js              # 入口
│   ├── app.json            # 全局配置
│   └── app.wxss            # 全局样式（含设计变量）
├── project.config.json
└── .gitignore
```

## 艾宾浩斯复习时间线

```
Day1 上午   学 Part N         Stage 0 → 1 → 2（初始 → 微复习 → 30分总复习）
Day1 晚上   12h 复习 Part N   Stage 2 → 3
Day2 晚上   48h 复习 Part N   Stage 3 → 4
Day4 晚上   96h 复习 Part N   Stage 4 → 5
Day8 上午   192h 复习 Part N  Stage 5 → 6 ✓ 已掌握（七遍完成）
```

每份单词独立推进，每天学新的一份 + 复习到期的旧份。

## 数据流

```
选词库 → 入学考试(筛已会) → initStudy(词分10份,创建进度)
       ↓
每日 getDailyPlan → 新学/复习任务
       ↓
study/review 界面 → saveSession + updateProgress
       ↓
getStats → 统计展示
```

## 快速开始

### 1. 初始化云环境
1. 用微信开发者工具打开本项目
2. 在工具栏点击「云开发」→ 创建或选择一个云环境
3. 将环境 ID 填写到 `miniprogram/app.js` 的 `globalData.env`

### 2. 创建数据库集合
在云开发控制台 → 数据库，创建以下集合：
| 集合名 | 权限 |
|--------|------|
| `word_banks` | 所有用户可读，仅管理员可写 |
| `words` | 所有用户可读，仅管理员可写 |
| `user_study` | 仅创建者可读写 |
| `word_progress` | 仅创建者可读写 |
| `study_sessions` | 仅创建者可读写 |

### 3. 上传云函数
在微信开发者工具中：
- 右键 `cloudfunctions/wordBank` → 上传并部署
- 右键 `cloudfunctions/studyPlan` → 上传并部署
- 右键 `cloudfunctions/stats` → 上传并部署
- 右键 `cloudfunctions/seedData` → 上传并部署

### 4. 导入示例词库
在云开发控制台 → 云函数 → 选中 `seedData` → 点击「测试」→ 执行

### 5. 编译运行
在开发者工具中点击「编译」，即可看到首页。

## 设计原则

1. **单一职责**: `scheduleService.js` 是唯一知道艾宾浩斯排期的地方
2. **服务层隔离**: 页面不直接调云函数，全部通过 `services/` 中转
3. **薄云函数**: 云函数只做数据存取，不包含业务逻辑
4. **单向依赖**: 页面 → 服务层 → 云函数 → 数据库，不允许反向依赖
5. **Git 提交粒度**: 每完成一个功能模块做一次 commit

## 技术栈

- 微信小程序原生开发
- 微信云开发（云数据库 + 云函数）
- CSS 变量设计系统（`app.wxss` 中定义全局 token）
