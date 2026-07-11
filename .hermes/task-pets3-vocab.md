# 七遍词 — 新增公共英语三级（PETS-3）词库

## 任务
从新东方在线词典抓取 PETS-3 词汇列表，匹配已有词库获取释义音标，生成词库 JSON 文件，注册到系统。

## 具体步骤

### 1. 抓取词汇列表
访问新东方 PETS-3 词汇列表页（共 10 页）：
- https://www.koolearn.com/dict/tag_2326_1.html（第1页）
- https://www.koolearn.com/dict/tag_2326_2.html（第2页）
- ... 直到第 10 页

每页提取所有单词（页面中每个单词是一个链接，用正则提取文本）。

### 2. 匹配释义+音标
遍历每个 PETS-3 单词，在 `D:/七遍词/cloudBanks/` 下的现有词库中查找匹配项，提取 phonetic 和 meaning。

**匹配顺序**（PETS-3 约 CET-4 难度）：
1. 先查 cet4.json
2. 再查 gaokao.json
3. 然后 ky.json
4. 最后查其他词库

### 3. 对未匹配到的单词
用 web_extract 访问新东方单词详情页获取释义。
详情页 URL 格式：https://www.koolearn.com/dict/wd_{id}.html

### 4. 生成词库文件
格式与现有词库一致：
```json
{
  "id": "pets3",
  "name": "公共英语三级",
  "count": N,
  "words": [
    {"id": "p3_0001", "word": "abandon", "phonetic": "/ə'bændən/", "meaning": "v. 放弃；遗弃"},
    ...
  ]
}
```

保存到 `D:/七遍词/cloudBanks/pets3.json`

### 5. 注册到系统

**cloudBanks/_index.json** — 在 banks 数组中追加一条：
```json
{"id": "pets3", "name": "公共英语三级", "count": N, "sizeKB": 大约值}
```

**wordBanks.js**（`D:/七遍词/miniprogram/services/wordBanks.js`）— 在 BANK_META 数组中追加：
```javascript
{ id: 'pets3', name: '公共英语三级', count: N, pkg: 'subpkg_bank4' },
```

### 6. 验证
- JSON 语法正确
- 每个词都有 word / phonetic / meaning 字段
- _index.json 已更新
- wordBanks.js 已更新
- count 与实际词数一致
