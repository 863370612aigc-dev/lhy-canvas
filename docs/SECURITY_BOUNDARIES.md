# 安全边界

本机单人应用的安全模型与现有防护层。写这份文档是因为一次审计发现 30 条写路由里
只有 10 条带同源守卫——问题本身好修，但下一个人得从头把整套边界查一遍才敢动，
所以把结论留下来。

## 1. 威胁模型

这不是公网服务，但也不是没有攻击面。

**应用监听 `http://localhost:3001`。** 用户浏览的任何网页都能向这个地址发请求，
浏览器会带上该源的 cookie 和本机可达性。这是本机应用真实存在的攻击面，通常被
低估为「本机所以安全」。

| 在威胁模型内 | 不在威胁模型内 |
|---|---|
| 用户访问的恶意网页向 localhost 发请求（CSRF） | 已取得本机代码执行权限的攻击者 |
| 浏览器扩展 | 物理接触到已解锁机器的人 |
| 同机其他用户账户读取数据目录 | 上游模型服务商本身 |

**不在模型内的那些，不是「已防护」，是「防不住也不该由本应用防」**，别把它们误读成
已解决。

## 2. 防护层

### 2.1 同源写守卫

`src/lib/server/request-security.ts`

```
validateSameOriginWrite      回环地址 + Origin 校验 + sec-fetch-site 检查
validateJsonSameOriginWrite  以上 + 强制 Content-Type 为 application/json
```

三重检查各自负责不同的绕过路径：

- **回环地址**：请求必须打到 localhost / 127.0.0.1 / ::1，公网暴露时写操作直接拒绝
- **Origin**：跨源请求带 Origin 头，不匹配即拒
- **`sec-fetch-site: cross-site`**：现代浏览器自动带，补上 Origin 可能缺失的情况

**为什么 Content-Type 那一条也算防护**：跨源发 `application/json` 会触发 CORS 预检，
而本应用不应答预检，浏览器于是直接拦下。反过来，带 body 但 Content-Type 是
`text/plain` 的请求属于「简单请求」，不触发预检——而 Next.js 的 `request.json()`
**无视 Content-Type 照样解析 body**。这正是审计时那 15 条路由暴露的原因。

### 2.2 覆盖测试

`src/app/api/write-route-guards.test.ts`

枚举所有 `route.ts`，逐个写方法断言守卫存在。**新增写路由忘了加守卫，测试就红。**

例外表里目前只有两条，都是 Codex 工具链从浏览器之外调用的：

| 路由 | 方法 | 调用方 |
|---|---|---|
| `codex-tasks` | PATCH | `scripts/codex-task-complete.mjs`、`codex-image-runner.mjs` |
| `codex-tasks/receive` | POST | `scripts/codex-task-listener.mjs`、`codex-image-runner.mjs` |

给这两条加同源守卫**会直接弄坏桥接**——Node 脚本不发 Origin 头。改动它们之前先确认
调用方是否还在。

另有三条用例防止这张表腐烂：路由必须仍存在、方法必须真的声明、条目数不得多到
没人愿意逐条读。

### 2.3 请求体积上限

`src/app/api/canvas-backups/_shared.ts`

```
MAX_SMALL_JSON_REQUEST_BYTES   64 KiB     普通 JSON 操作
MAX_STATE_REQUEST_BYTES        96 MiB     画布状态发布
MAX_PREVIEW_REQUEST_BYTES      （见源码）  恢复预览
```

先看 `content-length` 再读流，**声明超限的请求在缓冲之前就被拒**，不给内存耗尽留口子。

### 2.4 凭据永不由浏览器提供

Agent 的 `/run` 路由用 zod schema 严格描述请求体，**schema 里没有凭据字段**。
API Key 由服务端从 provider 配置解析，浏览器传什么都进不来。相关用例：
`agent/tasks/[taskId]/run/route.test.ts` 里「rejects browser-supplied credentials」。

同一处还保证模型覆盖与对话历史**不落盘**到任务文件。

### 2.5 API Key 的存放

| 位置 | 内容 | 生命周期 |
|---|---|---|
| 浏览器 `sessionStorage` | 当前会话的 API 配置 | 关闭标签即失效 |
| `provider-connections.v1.enc.json` | 已保存的连接（加密） | 持久 |
| `provider-vault-key.dpapi` | 主密钥 | 持久，**绑定 Windows 账户 + 本机** |

主密钥用 Windows DPAPI `CurrentUser` 作用域包装（`provider-vault.ts`）。**拷到别的
机器或别的账户解不开，这是设计如此，不是 bug。** 换机时必须重新录入 Key。

Key 不写入 `.asui-agent/`、不写入画布文件、不进备份包。

### 2.6 路径与项目 ID 校验

数据根目录由 `resolveUserDataRoot()` 统一解析；项目 ID 经 `validateCanvasProjectId()`
校验后才用于拼路径。备份路由的项目作用域来自 `x-lhy-canvas-project` 头，非法值返回
400 而不是落到默认路径。

### 2.7 用量台账只记数量

`data/usage/YYYY-MM.ndjson` 每行只有：时间、模态、模型名、结果、单位、数量，
外加可选的 provider 协议名与尺寸串。**没有提示词、没有图像、没有 Key。**

这不是靠自觉：`usageRecordSchema` 是 `.strict()` 的，多一个字段就整行作废；
`createUsageRecord()` 也不接受提示词参数——想把提示词写进去得先改 schema，
而改 schema 会让 `usage-record.test.ts` 红。

台账不进备份包（`project-scope.ts` 明确把 `usage` 排除在项目作用域之外），
也不随项目导出。

## 3. 已知未覆盖

**明确记下来，免得被误认为已处理：**

- **无鉴权。** 任何能访问 localhost:3001 的进程都能读画布。设计如此——本机单人。
  一旦要对外暴露，鉴权和服务端密钥管理都得先补上（README 已写明这一点）。
- **`.asui-agent/`、`.asui-codex/` 与数据目录按文件系统权限保护**，同机其他用户账户
  若有读权限即可读取。
- **备份包不加密。** 里面是画布内容与素材，不含 Key。

## 4. 改动前请先读

- 新增写路由 → 加同源守卫，否则 `write-route-guards.test.ts` 会红
- 新增外部进程调用的路由 → 进例外表并写明调用方
- 动 `request-security.ts` → 那是所有写路由共用的一层
- 动 provider vault → 参见 `docs/LHY_LOCAL_GUIDE.md` 的换机说明
