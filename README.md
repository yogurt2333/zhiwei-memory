# 苇记 · Zhiwei Memory

[打开知苇观复内部知识库](wiki/README.md)。从业务问题查做法、项目状态和原始依据，也可以让 Codex 把新的内部资料整理进 Wiki。

## 两个 Codex 会话共享业务记忆

服务端需要 Node.js 24。在仓库根目录运行 `npm ci`。通过 `ACCOUNTS` 配置两位内部成员，每人设置独立的随机 token、显示名和 `partner` 角色，双方的 `spaces` 都包含 `leadership`。运行 `npm start`。两台电脑应连接同一个服务实例。服务默认仅监听环回地址，可通过 SSH 本地端口转发连接服务器，或使用已有的 HTTPS 反向代理。

账号可设置唯一且稳定的 `id`，使同一来源事件在轮换 token 后仍能识别为重试。两位成员各自在自己的电脑上将个人服务 token 配置为 Codex 进程可读的环境变量 `ZHIWEI_TOKEN`，从本仓库根目录运行以下命令。示例地址用于本机服务或端口转发，远端部署请换成实际 HTTPS 地址。

```powershell
codex plugin marketplace add ./desktop
codex plugin add zhiwei-memory@zhiwei
codex mcp add zhiwei --url http://127.0.0.1:3000/spaces/leadership/mcp --bearer-token-env-var ZHIWEI_TOKEN
```

重启 Codex 后打开新的工作会话。成员甲说「门厂定了，先做三张样图，审核后再排产」。在乙的新会话询问「门厂能开始量产了吗」，核对答案中的作者、状态和原话。再用「考虑多做一张」验证待定事项。插件依靠 Codex 选择技能和工具。共享的出处是该条业务原话的摘录，成员可用记忆 ID 回查。

运行 `npm test` 可用临时数据和两个独立 MCP 客户端验证读写、出处和权限。

## 同步内部成果到 Google Drive

桌面插件可根据成员选定的本机文件和有出处的共享记忆生成独立成果。成果保留在指定的本机路径，完成后进入当前用户的待传目录。相同文件名和内容使用同一份快照，修改原文件不会改变已排队的版本。

在 Windows 上，默认待传目录为 `%LOCALAPPDATA%\ZhiweiMemory\outbox`。可用 `ZHIWEI_OUTBOX` 更换位置。要启用上传，给两个成员授权同一内部 Drive 文件夹，把链接中 folders/ 后的文件夹 ID 配置为 `ZHIWEI_DRIVE_FOLDER_ID`。上传程序使用可写目标文件夹的 OAuth 用户凭证：`GOOGLE_APPLICATION_CREDENTIALS` 指向 Google 的 authorized_user JSON，或用 `ZHIWEI_DRIVE_ACCESS_TOKEN` 做短时接入。Codex 中的 Google Drive 连接和脚本的 OAuth 授权分别配置。凭证保存在用户自己的凭证目录。

```powershell
node desktop/plugins/zhiwei-memory/scripts/results.mjs save 'C:\业务成果\交付说明.md'
node desktop/plugins/zhiwei-memory/scripts/results.mjs sync
```

每次保存都会尝试补传积压成果，也可单独运行 sync。Drive 返回文件 ID 后，程序先持久化该 ID，再上传快照。连接中断后使用相同 ID 重试，核对云端内容和文件夹后保存回执。待传目录保留快照和回执。

使用已连接 Google Drive 的 Codex 时，可运行 `node desktop/plugins/zhiwei-memory/scripts/results.mjs configure <文件夹ID>` 绑定内部文件夹。此模式由桌面技能调用现有 Drive 连接上传并校验回执。中断后通过带有内容标识的文件名找回云端成果；结果不明时保留待核对状态。无人值守的 API 补传可使用前述 OAuth 配置。

业务中台本地 API 原型。需要 Node.js 24。以下 PowerShell 示例配置开发账号并启动服务。

```powershell
$env:ACCOUNTS = '[{"token":"development-fde-token-00001","role":"fde","spaces":["door"]}]'
node server.mjs
```

使用 `Authorization: Bearer development-fde-token-00001` 访问本地服务。

| 接口 | 方法 | 内容 |
| --- | --- | --- |
| `/spaces` | GET | 当前角色与授权空间 |
| `/spaces/{space}/projects` | GET、POST | 项目列表与创建，字段为 name、goal |
| `/spaces/{space}/journeys` | GET、POST | CUJ 列表与创建 |

CUJ 字段为 journey、actor、trigger、input、process、decision、output、painPoint、opportunity、kpi，均为非空字符串。项目和 CUJ 的 visibility 默认为 internal，设为 customer 后向本空间客户公开。FDE 和管理员可在授权空间创建记录，商务和客户可以读取各自有权查看的记录。

服务默认监听 127.0.0.1:3000，使用本地 JSON 文件持久化。可用 PORT 和 DATA_DIR 覆盖默认值。同一数据目录供单个服务进程使用。

## 双人内部共享上下文

写入记忆时可附上状态 `status`（`pending` 待定或 `confirmed` 已确认）和出处标识 `source`（例如会话消息 ID）。省略状态时默认为待定，省略出处时使用记录 ID。使用 `GET /spaces/leadership/context?q=关键词` 检索授权空间内的记录，目前按文字匹配排序。

将两个独立账号配置成 partner，分别设置 name 和唯一 token，并授权到同一个专用空间，例如 leadership。使用 GET 和 POST /spaces/leadership/context 查询和写入上下文。POST 接收 title 和 content，例如标题为「交付分工」，正文记录决定和待办。记录自动保存作者和时间。客户账号无法访问 context 接口。建议仅向需要共享该空间的内部账号授权。
