# KeyPilot 接入 WinSeal

KeyPilot 原有卡密、设备签名和心跳继续管理授权。Windows 客户端在有效会话内为指定核心包请求短期授权。服务端核对套餐权益、应用、设备和版本，再把内容密钥加密给该设备。WinSeal 使用自研 C++ 运行库校验和执行，无 VMProtect 依赖。

## 发布配置

1. 在隔离环境运行数据库迁移 `drizzle/0005_fresh_bloodstrike.sql`。现有设备在首次成功申请核心授权时登记 RSA 公钥。更换设备密钥时，管理员核实身份后解绑旧设备，客户重新激活。
2. 在可信构建机生成 `core.wsc`、`content.key` 和发行方密钥对。在客户端内置可信 `issuer.pub`，通过正常签名发布流程分发 `core.wsc`。给允许使用的套餐添加权益，例如 `winseal:core`。
3. 在服务端 Secret `WINSEAL_CORE_RELEASES` 中登记 JSON 数组。每项包含 `project_id`、`app_id`、`core_sha256`、`entitlement`、`content_key`、`issuer_pkcs8`。摘要是完整 `core.wsc` 的小写 SHA-256 十六进制。后二项分别是 32 字节内容密钥和 P-256 PKCS#8 私钥，均用无填充 Base64URL。用 Secret 管理入口注入，避免把值写进版本库、应用配置或诊断日志。
4. 暂停旧核心发钥时移除该版本条目。发布新版本时使用新内容密钥，并先在预发布环境确认新旧客户端切换。核心签发私钥轮换时先通过可信客户端更新分发新公钥。

## 客户端调用

1. 使用 `ActivateAsync` 激活，或用已登记的设备签名密钥调用 `OpenSessionAsync`。按 KeyPilot 返回的间隔维持心跳。
2. 当前 Windows 用户创建 WinSeal CNG 设备密钥，持久保存密钥名称。在同一用户下获取 RSA-2048 SPKI 公钥和核心包 SHA-256。签名密钥与核心解密密钥用途独立。
3. 在后台使用 `GetWinSealGrantAsync(sessionId, coreSha256, devicePublicKeySpki)` 获取带签名的 368 字节授权。将授权保存在内存，用 `RunCoreFromCard` 调用自研运行库。SDK 响应时间用于安排续期，执行前由原生运行库使用内置发行公钥验签。
4. 在到期前后台续期。遇到资格撤销时立即丢弃本地授权。遇到暂时断网时，现有已签发授权最多用到原到期时间。授权到期后暂停保护功能，恢复联网并重新授权后继续。实时处理路径仅读取当前授权状态。

核心卡最长 5 分钟，且受会话、KeyPilot 租约和卡密到期时间约束。冻结、撤销或移除发布条目后，服务端拒绝后续发放。客户手中已经收到的授权依靠运行库校验本机时间，当地时钟与宿主完整性属于客户端信任边界。CNG 软件密钥按不可导出属性配置，设备绑定尚未强制服务器验证 TPM 证明。

## 项目级设备封禁

在「设备与会话 → 授权设备」中点击「封禁」。同项目内，使用相同安装 ID 或已登记的相同 P-256 设备签名公钥时，换卡也无法激活。服务端撤销匹配设备的在线会话，拒绝登录、心跳续约和新的 WinSeal 授权。普通重放及签名错误按原规则拒绝。封禁由拥有项目操作权限的人员确认。

解绑或删除原卡密后可在同一页面找到封禁记录并解封。解封后客户端需重新激活或登录。操作日志记录项目、操作人、时间和设备。部署时应用 `drizzle/0006_abnormal_sway.sql`，它会将现有已封禁的设备记录迁移到所属项目下。安装 ID 和签名密钥都变化时，当前服务无法自动把新的身份关联到原设备。

## 云端专用核心

选择由业务结果真正依赖的一小段策略。用 `WinSeal.exe core build-cloud <策略文本> <输出目录>` 生成 `server/core.wsc`、`server/content.key` 和公开的 `client/core.json`。配置一条 `WINSEAL_CORE_RELEASES` 的 `mode: "server"` 记录，保留项目、应用、核心摘要、套餐权益及 `content_key`。另加 `argument_count` 和按顺序排列的 `package_secrets`，替代 `issuer_pkcs8`。

将要求强制在线的项目 ID 登记到服务端配置 `WINSEAL_CLOUD_ONLY_PROJECTS`，值为 JSON 字符串数组。登记后，该项目禁用 `/api/v1/core/grant` 发放的本地授权。仅把 `client/core.json` 添加到客户端交付物。不要将输出根目录或 `server` 子目录交给客户端。

`package_secrets` 填写 1 至 3 个 `WINSEAL_PACKAGE_...` 服务端 Secret 名称。把完整 `core.wsc` 编为无填充 Base64URL，再按每段最多 4096 字符切分并设置这些 Secret。服务端拼接、比对包摘要、通过 AES-GCM 认证并解密执行。发布给客户端的配置只需要项目、应用和核心包摘要。旧客户端已经取得的包或密钥仍然由持有人保留，迁移高价值逻辑时应使用没有发布到客户端的新策略包。 [Cloudflare Worker 变量大小限制](https://developers.cloudflare.com/workers/platform/limits/#environment-variables)

.NET 用 `WinSealCloudManifest.Parse` 读取 `core.json`，然后调用 `ExecuteWinSealCoreAsync(sessionId, manifest, arguments)`。请求为 `POST /api/v1/core/execute`。签名域是 `KEYPILOT-WINSEAL-EXECUTE-V1`，按行依次签入项目、应用、会话、时间戳、24 字节随机数、核心摘要和每个实参。请求字段 `arguments` 最多 32 个规范格式的十进制 Int64 字符串。响应的业务数据为 `data.result`，同样使用十进制 Int64 字符串。服务端按卡密每分钟限 60 次。该流程适用于低频策略。

每次计算都核对现有卡密会话、设备状态和套餐权益。断网后客户端无法获取新的计算结果。冻结、撤销或封禁后，后续调用被拒绝。相同核心摘要登记为云端专用后，设备发钥接口拒绝发出该摘要的任何授权。结果无法防止已经收到它的人留存，合法客户仍可用输入输出推测规则，因此应控制接口粒度和输出字段。

## HTTP 协议

向 `POST /api/v1/core/grant` 发送 JSON。请求含 `project_id`、`app_id`、`session_id`、`timestamp`、`nonce`、`core_sha256`、`device_public_key`、`signature`。时间戳为 UTC Unix 秒，随机数为 24 字节的无填充 Base64URL，公钥为同编码的 RSA-2048 SPKI。使用已登记的 P-256 设备签名密钥，对下列 UTF-8 行用 SHA-256 签名。行间使用 LF，末行后无换行。

```text
KEYPILOT-WINSEAL-GRANT-V1
{project_id}
{app_id}
{session_id}
{timestamp}
{nonce}
{core_sha256}
{device_public_key}
```

签名为 64 字节 IEEE P1363 格式的无填充 Base64URL。成功返回 `CORE_GRANT_OK` 与 `data.card`、`data.core_sha256`、`data.expires_at`、`data.server_time`。卡字节为无填充 Base64URL。重试使用新随机数和新签名。响应带 `Cache-Control: no-store`。

## 回归

WinSeal 的 `pack-app-online` 生成的整个应用包也可走原有设备发钥接口。发布配置 `core_sha256` 使用打包命令输出的 `onlineReleaseId`，它绑定了该次发布的经过完整性认证的包头。配置使用 `mode: "device"` 或原有默认模式，建议独立的套餐权益用于联机启动。客户端内置服务端地址和 WinSeal 发行公钥，每次启动向 KeyPilot 申请当前设备的签名授权。此启动模式由设备本地执行应用，适用项目须允许设备发钥；`WINSEAL_CLOUD_ONLY_PROJECTS` 内的项目继续只允许云端执行。

`npm run test:winseal` 用临时 SQLite 和合成授权直接执行项目里的路由处理器，检查激活、两台设备各自解封、跨设备拒绝、请求并发重放、密钥替换、发行摘要与权益、心跳续期以及冻结拒绝。预发布环境还需运行实际 Worker 和 D1 迁移，并从 Windows 客户端验证完整 HTTPS、签发和加载链路。
