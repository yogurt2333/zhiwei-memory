# 苇记 · 项目知识页

截至 2026-12-02，苇记首版的用途是让两位内部成员从普通工作对话里共享业务记忆，再让桌面 Agent 结合本机资料完成工作。以下记录区分了实际结果和待验收项。[首版规格](../../docs/mvp-scope.md)

| 问题 | 有依据的回答 |
| --- | --- |
| 首版部署在哪？ | v0.1.0 在北京 ECS 上以 systemd 服务运行。内部部署记忆 ID 为 `e30e404ab6db7c55c0e8ea3ed87ac3b402810e236ff5eacbf20d812901b5e2a8`。见[部署摘要](https://drive.google.com/open?id=1qaHN3ZVDSACZaeVrTWCDd5EiyuJWmJhR)。 |
| 怎样通过电脑访问？ | 负责人已从自己的 Codex 会话查回部署记录及原话。插件通过成员身份访问内部空间，两位成员的真实桌面交接仍待验收。见[发布记录](https://github.com/yogurt2333/zhiwei-memory/releases/tag/v0.1.0)和[ticket #2](https://github.com/yogurt2333/zhiwei-memory/issues/2)。 |
| 工作成果在哪里？ | 已有一份本机生成、上传到 Drive 并校验过的部署摘要。桌面同步实现位于 ticket-3 分支；二号位的文件夹访问与双人验收待完成。见[同步实现](https://github.com/yogurt2333/zhiwei-memory/tree/ticket-3)和[ticket #3](https://github.com/yogurt2333/zhiwei-memory/issues/3)。 |
| 接下来哪项能用到这些知识？ | 飞书 Hermes 的冲突提醒和日周结已列入计划。它可以复用待定、已确认、冲突及来源这些语义。见[ticket #4](https://github.com/yogurt2333/zhiwei-memory/issues/4)和[决策状态](../topics/business-memory.md)。 |
