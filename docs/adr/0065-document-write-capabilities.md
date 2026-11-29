# ADR-0065：首次打开工单和文档时显示可用的文档操作

状态：已接受

日期：2026-11-29

## 背景

在基线 `19537a9` 上，只读成员能填写设计文档表单，也能进入已有文档的编辑或恢复流程。直到提交或预览被拒，Web 才收起写入口。工单详情的 `capabilities.change_status` 还受工单状态版本上限约束，即使它为 false，成员仍可能有权创建文档。文档详情只返回当前版本、关系及活动。Project 配置返回管理能力，普通 contributor 也有文档写权。[工单状态合同](0039-ticket-status-transitions.md) · [工单创建入口实测](../status/reviews/2026-11-29-ticket-document-creation-refusal.md) · [文档只读实测](../status/reviews/2026-11-29-document-write-refusal.md)

基线 `19537a9` 中，工单读取已取得当前 Project 的状态及角色，文档读写也已共用 Project 授权读取。可以在详情的同一事务计算文档写权，避免成员每次进页面都要多一次权限查询。[工单读取](../../server/internal/goldenpath/postgres/nexus_view.go) · [文档读写](../../server/internal/goldenpath/postgres/document.go) · [文档响应结构](../../server/internal/platform/httptransport/document.go)

## 读取合同

在以下两处详情 GET 接受可选查询参数 `capabilities=document`。工单请求可同时指定既有的 `include`、`relations=summary` 和 `timeline=separate`。

| 读取对象 | 请求新格式时返回 | Web 用途 |
| --- | --- | --- |
| `/tickets/{ticket_id}/nexus-view` | 在现有 `data.capabilities` 中加入布尔值 `create_document` | 控制“创建设计文档”表单及草稿预览。 |
| `/documents/{document_id}/nexus-view` | 增加 `data.capabilities.write_document` 布尔值 | 控制进入编辑、预览草稿和恢复历史版本，保留正文、来源、历史阅读与对比。 |

路径沿用 `/api/v1/workspaces/{workspace_id}` 前缀。省略新参数时按既有字段返回，兼容现有严格解析器。空值、未知值、重复参数或在其他读取对象上使用该参数均沿用非法查询处理。请求新格式时 Web 严格验证字段和布尔类型。配套上线时先升级 Go 服务再加载新 Web，回退时按相反顺序替换工件。

在对象通过当前读权检查后，服务端从同一读取事务的 Project 状态和当前成员角色得出布尔值。活跃 Project 的 contributor、decider、admin 为 true，只读成员、仅有 Workspace 可见性而没有 Project 角色的成员及归档 Project 为 false。不可读对象仍返回 404，会话失效返回 401。写权限表达成员当前是否可以发起文档写操作，每次提交仍按命令合同处理版本上限、并发冲突、幂等及权限复核。正文版本达到上限时，新保存与恢复无法再追加版本，已有操作的精确重试仍由服务端核验。[文档权限与幂等](0028-minimal-markdown-document.md#3-权限与并发撤权)

## 页面与验收

- 首次打开工单或文档时，按本次 GET 展示可执行操作。只读成员可直接浏览可见内容。有权成员沿原流程创建、编辑、预览和恢复。
- 重新读取确认由可写降为只读时，关闭写表单并清除草稿、旧预览和待重试输入，展示本次读取的内容。提交先遇到拒绝时，沿用既有读权复核。复核确认对象不可读则清屏，旧请求迟到也不能恢复表单。
- HTTP 回归需覆盖新旧表示、参数组合及严格校验。数据库与页面验收需覆盖活跃项目的各类读者、归档项目、编辑中降权，以及工单状态版本达到上限但仍能创建文档的情况。保留创建响应丢失后有权成员可精确重试的既有行为。
