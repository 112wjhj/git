# 七遍词 — 生成完整 PETS-3 词库

## 背景
已从教育部考试中心官方 PETS-3 考试大纲 PDF 提取了 3559 个大纲词汇。
又从现有词库（cet4、gaokao、ky 等）匹配到了 3494 个词的释义音标。
剩下 65 个词没找到释义，需要你补充。

## 数据文件
- 单词列表（含已匹配的释义）：`D:/七遍词/cloudBanks/pets3_wordlist.txt`（纯单词）
- 已匹配结果在 Python 脚本输出中，但你需要重新从 cloudBanks 匹配

## 具体步骤

### 1. 补充 65 个缺失释义的单词
缺失的单词列表已经在 pets3_wordlist.txt 中。逐个查找释义：
- 优先去新东方在线词典搜（https://www.koolearn.com/dict/）
- 搜不到就用 web_search 搜索 "word 英语 释义"
- 实在找不到就根据词性生成一个合理的简洁释义

### 2. 生成 pets3.json
格式与现有词库一致：
```json
{
  "id": "pets3",
  "name": "公共英语三级",
  "count": 3559,
  "words": [
    {"id": "p3_0001", "word": "abandon", "phonetic": "/ə'bændən/", "meaning": "v. 放弃；遗弃"},
    ...
  ]
}
```
保存到 `D:/七遍词/cloudBanks/pets3.json`

### 3. 更新 _index.json
在 `D:/七遍词/cloudBanks/_index.json` 的 banks 数组中追加：
```json
{"id": "pets3", "name": "公共英语三级", "count": 3559, "sizeKB": 615}
```

### 4. 更新 wordBanks.js
在 `D:/七遍词/miniprogram/services/wordBanks.js` 的 BANK_META 数组中追加：
```javascript
{ id: 'pets3', name: '公共英语三级', count: 3559, pkg: 'subpkg_bank4' },
```
并在 ALL_BANK_IDS 追加 'pets3'

### 5. 验证
- JSON 语法正确（node -c 或 Python json.load）
- 每个词都有 word / phonetic / meaning 字段
- 缺失 meaning 的词不超过 5 个
- count=3559 与实际词数一致
- _index.json 和 wordBanks.js 已更新
