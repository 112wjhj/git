# GLM-5.2 调用环境存档（Hermes 模型配置）

> 最后更新：2026-08-06
> 用途：七遍词开发者本机 Hermes 使用微信 chatapi 提供的 GLM-5.2 模型的完整调用环境。
> 换机器/重装后按此文档恢复；报错时先对照「已知坑」排查。

## 1. 核心信息速查

| 项目 | 值 |
|:--|:--|
| **模型名** | `GLM-5.2`（服务端实际型号 `cp_glm_5d2_w4a8_p800`） |
| **API 端点** | `https://chatapi.weixin.qq.com/openai/v1/chat/completions` |
| **base_url（配置用）** | `https://chatapi.weixin.qq.com/openai/v1` |
| **鉴权方式** | `Authorization: Bearer <GLM_API_KEY>` |
| **API Key** | 见 `.env` 的 `GLM_API_KEY`（微信 chatapi 渠道） |
| **Hermes provider** | `zai`（内置 GLM provider，OpenAI 兼容传输） |

## 2. 配置文件位置

| 文件 | 路径 | 改动项 |
|:--|:--|:--|
| config.yaml | `C:\Users\wjh\AppData\Local\hermes\config.yaml` | `model.provider=zai`、`model.default=GLM-5.2`、`model.base_url=https://chatapi.weixin.qq.com/openai/v1` |
| .env | `C:\Users\wjh\AppData\Local\hermes\.env` | `GLM_API_KEY=<微信key>`、`GLM_BASE_URL=https://chatapi.weixin.qq.com/openai/v1` |

### config.yaml 当前 model 段（应与下面一致）
```yaml
model:
  default: GLM-5.2
  provider: zai
  base_url: https://chatapi.weixin.qq.com/openai/v1
```

### .env 中 GLM 相关（key 值勿外泄）
```
GLM_API_KEY=bzWXZggBEAEaIAgBEhwx...（微信 chatapi 渠道 key）
GLM_BASE_URL=https://chatapi.weixin.qq.com/openai/v1
```

## 3. 验证命令

```bash
# 直接 curl 测试端点（unset 代理，微信域名需直连）
unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy
curl -s -m 60 -X POST "https://chatapi.weixin.qq.com/openai/v1/chat/completions" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $GLM_API_KEY" \
  -d '{"model":"GLM-5.2","messages":[{"role":"user","content":"回复OK"}],"max_tokens":200}'

# Hermes 实测
hermes chat -q "回复两个字：在线" -m GLM-5.2 --provider zai -Q
```

## 4. 已知坑（踩过的坑，务必注意）

1. **⚠️ base_url 绝对不能带 `/chat/completions` 后缀**
   Hermes 会自动拼接 `/chat/completions`。如果 `.env` 的 `GLM_BASE_URL` 写成了
   `https://chatapi.weixin.qq.com/openai/v1/chat/completions`，
   实际请求会变成 `.../chat/completions/chat/completions` → **HTTP 400: invalid model: model name not found**。
   正确写法：`https://chatapi.weixin.qq.com/openai/v1`。

2. **⚠️ 修改 .env / config.yaml 后必须重启所有 Hermes 进程才生效**
   Hermes 在进程启动时一次性加载配置，运行中不重载。涉及进程：
   - Hermes 桌面端（Hermes.exe + 其 serve 子进程）
   - Hermes Gateway（`hermes gateway restart`）
   重启后新窗口才会用新配置。**只改文件不重启 = 别的窗口仍报旧错误。**

3. **⚠️ 微信 chatapi 并发上限 = 4**
   错误 `429 concurrent limit exceeded: running=5 max=4` = 并发被占满。
   该 key 同时只允许 4 个进行中的请求；多个窗口/脚本同时调用会互相挤占。
   触发后等待几十秒~几分钟自动释放（注意：curl 超时但服务端仍可能挂着请求占用并发）。

4. **GLM-5.2 是思考型模型**
   响应含 `reasoning_content`（思考过程）+ `content`（正式回答）。
   `max_tokens` 给太小时 `content` 可能为 null（思考占满配额），调用时给足 token（≥200）。

5. **本地代理干扰**
   本机代理 127.0.0.1:17890 会影响 curl 直连测试，需 `unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy`；
   Hermes 进程本身是否走代理取决于其网络栈配置。

## 5. 恢复到 DeepSeek（如不再用 GLM-5.2）

```bash
hermes config set model.provider deepseek
hermes config set model.default deepseek-v4-flash
hermes config set model.base_url ""   # deepseek 官方直连
# 然后重启 Hermes 进程
```

## 6. 时间线备忘

- 2026-08-05：发现 `GLM_BASE_URL` 带 `/chat/completions` 后缀 → 修正为 `/v1`
- 2026-08-05：config.yaml 配为 `provider=zai` + `default=GLM-5.2`
- 2026-08-06：排查「别的窗口仍报 400」→ 确认为进程缓存旧配置，需重启 Hermes 全部进程
