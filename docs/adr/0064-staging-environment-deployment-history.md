# ADR-0064：从 staging 环境查阅部署历史

状态：已接受

日期：2026-11-29

## 背景

成员已能从具体 CI Run 或原讨论找到已有 Deployment。排查某个环境最近发生了什么时，成员通常先知道环境名称。环境详情应能直接列出该环境已记录的部署，并沿原详情核对来源。[部署读权](0011-workspace-scoped-deployment-read.md) · [环境与记录授权](0032-component-environment-configuration-and-authorization.md)

## 决定

新增 Session 只读 `GET /api/v1/workspaces/{workspace_id}/environments/{environment_id}/deployments`。每页在独立的一致快照内检查 Workspace 准入和 staging Environment 读权，包括已归档的 staging。每行同时要求其来源 CI Run 当前可读，按 ADR-0007 经同 Workspace 的 Component 判定。记录部署的授权仅用于写入；单独撤销该授权后，仍能读取两端的成员可以继续翻页。

响应沿用 `private, no-store` 和 `data.items / data.next_cursor`。每项仅有 Deployment 的 `ref`、终态 `status`、`completed_at` 和来源 `ci_run` 引用。按完成时间倒序，同一时刻按稳定 Deployment ID 的 ASCII 字节升序。先过滤可读行再取 `limit + 1`，默认 25 条，上限 50。只有下一条可读记录存在时才发游标。游标绑定列表种类、成员、Workspace、Environment、末行完成时间和 ID。

续页按排序边界读取当时可见的记录；边界之前新记录的事实可在刷新首页后找到。单个来源不可读时略去对应记录；当前模型下来源组件与环境共用 Workspace 成员读权。环境不可读、不存在、跨 Workspace 或类别不符统一返回 `404`。会话失效沿用 `401`；未知查询参数、无效页长和错用游标沿用 `400`。可读环境无记录时返回空数组和空游标。

正式 Web 的 staging 环境详情地址为 `/workspaces/{workspace_id}/environments/{environment_id}`。工作区列表和 Deployment 详情中的环境名共用该地址。直接访问先校验会话与 Workspace，按既有配置接口确认目标属于 staging，再读取历史。owner 沿用已有授权管理入口。

Web 在普通成员可进入的 staging 详情展示完成时间、结果、部署详情链接和来源构建链接。换页、重进、刷新及浏览器恢复后按当前权限重读；失权后移除旧行与链接。数据库沿用已有表及环境时间线索引。此读取不产生业务事件、授权、部署动作或外部请求。
