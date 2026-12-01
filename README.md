# 苇记 · Zhiwei Memory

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
