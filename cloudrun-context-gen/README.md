# 语境练习场 · 长文生成 Worker（微信云托管）

## 这是干嘛的

语境练习场生成一篇完整语境短文（350–600 词 + coreWords/语法标注）在 hy4-preview 下需要 100 秒+，
而云函数有 60 秒硬上限，所以写不完、必超时。
这个服务跑在**云托管**（没有 60 秒限制），由它去调 AI 网关把长文一次生成完，供云函数轮询取回。

```
小程序 ──调用云函数 aiContextArticle──► 云函数构造好 prompt
                                          │ POST /gen（秒回 taskId）
                                          ▼
                                      云托管 worker ──调 hy4 网关（最长等 200s）──► 生成完整长文
                                          │ 存内存态
                                          ▼
小程序 ◄──每 3 秒轮询云函数 poll──云函数 GET /task?taskId 取结果 ◄──┘
```

## 目录文件

| 文件 | 说明 |
|---|---|
| `index.js` | HTTP 服务：`POST /gen` 提交、`GET /task?taskId=` 查结果、`GET /health` |
| `Dockerfile` | Node 18 容器 |
| `package.json` | 依赖（got） |

## ✅ 已部署（2026-09-04）

- 服务：`context-gen-worker`（CloudBase Cloud Run，container）
- 访问域名：`https://context-gen-worker-287825-10-1440357107.sh.run.tcloudbase.com`
- 规格：0.25 核 / 0.5G / 最小实例 0 / 最大 1 / 端口 80
- 环境变量已配：`GEN_KEY`（内部调用密钥）
- ⚠️ 修复过的问题：云服务配置里的 `BuildDir` 不能存本地 Windows 路径，须用 `.`

## 待联调

- 云函数 `aiContextArticle` 需加环境变量：`WORKER_URL=https://context-gen-worker-287825-10-1440357107.sh.run.tcloudbase.com`、`GEN_KEY=<与 worker 同值>`，然后重新上传部署。

## 部署步骤（存档参考）

1. **进云托管**：微信开发者工具 → 「云开发」→ 顶部切到「**云托管**」标签（若提示开通，按引导开通，会进入现有环境）。

2. **创建服务**：点「新建服务」→ 服务名称填 `context-gen-worker`（全小写），环境选你当前的 `cloud1-d8gj73kil262dd09a`。

3. **部署版本**：进入服务 → 「新建版本」：
   - 上传方式：**上传文件夹**（选本目录 `cloudrun-context-gen`，工具会自动用里面的 Dockerfile 构建）
   - 规格：CPU 0.25 核 / 内存 512M 即可（长文计算发生在 AI 网关，worker 只是等待+转发，不吃资源）
   - 实例数：最小 0、最大 1（★关键：**能缩到 0 = 不跑就不花钱**，AI 生成本来就是低频）

4. **配环境变量**（服务 → 版本/环境变量，部署前填好）：
   | 变量 | 值 |
   |---|---|
   | `GEN_KEY` | 你自己生成一个长随机串（例如 `openssl rand -hex 32`），**记住它，云函数要用同一个** |
   | `AI_API_KEY` | 你云函数现在用的 `HUNYUAN_API_KEY` 的值（云开发控制台 → 云函数 → aiGenerateArticle → 环境变量里能看到） |
   | `AI_GATEWAY_URL` | 可不填，默认走你现在的混元网关地址 |

5. **发布 + 拿域名**：部署成功后，在服务详情里找到**访问域名**（形如 `https://xxx.xxx.weixin.qq.com` 或自定义域名）。

6. 把这个域名告诉我（形如 `https://域名/`），并顺手把 `GEN_KEY` 同步配到**云函数 `aiContextArticle` 的环境变量**里（同值）。我这边已经写好云函数用环境变量 `WORKER_URL` + `GEN_KEY` 去调它。

## 费用预期（很重要）

- 云托管**按量**：CPU 0.055 元/核·时、内存 0.032 元/GB·时，**按秒计费**。
- 首次开通送 3 个月免费额度（720 核·时 + 1440 GB·时）。
- 关键在**实例数设 0.25核/512M、最小 0、最大 1**：没人用时缩到 0 不花钱；每次生成约 2 分钟 → 约 0.001–0.002 元/次。
- 万一你看到它一直 1 个实例常驻，去把「最小实例数」改成 0。

## 验证 worker 是否正常（可先手动测）

拿到域名后，浏览器/命令行访问：
`GET https://<域名>/health` → 应返回 `{"ok":true,...}`

（POST /gen 需要 `x-gen-key` 请求头，正常会由云函数代发，不用手测。）
