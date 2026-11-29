# 工单与文档首次读取写权限的验收

2026-11-29，在本地 `dev` 基线 `19537a9` 上验证。Web 打开工单和文档详情时随 GET 请求 `capabilities=document`。工单据此展示创建表单，文档据此展示编辑与恢复入口。成员可以从已有关系进入可读文档，阅读正文并对比历史。[ADR-0065](../../adr/0065-document-write-capabilities.md)

## HTTP 与 PostgreSQL

通过正式 HTTPS 路由读取两个对象，使用真实 Session 和独立 PostgreSQL 数据库。[集成回归](../../../server/internal/goldenpath/postgres/document_integration_test.go)

| 条件 | 实际结果 |
| --- | --- |
| 活跃项目 | contributor、decider、admin 读取到两个文档能力均为 true。viewer 和仅有 Workspace 可见性的成员均为 false。受限项目的非成员读取两个对象均返回 404。 |
| 工单状态版本达到上限 | 工单返回 `change_status=false`、`create_document=true`。随后的正式创建命令成功。 |
| 已归档项目 | 管理员仍可读取两个对象，两个文档能力均为 false。归档后的精确写重试依旧检查权限。 |
| 查询兼容 | 省略参数时工单只返回原状态能力，文档响应省略能力对象。工单可单独请求新格式，也可与来源、关系及时间线参数组合。空值、未知值、重复参数及在历史版本、分页等入口使用新参数均返回 400。 |

成员授权经正式配置命令变更。项目可见性、归档状态及版本上限由测试夹具在临时数据库设置。

## Chromium

生产 Web 构建连接回环 HTTPS 与临时 PostgreSQL。合成 viewer 在桌面视口从工作台进入受限项目，打开工单，经“打开关联文档”进入正文并对比版本 1。工单没有创建表单，文档可以阅读，编辑与恢复按钮均收起。

将该成员提升为 contributor，在 390 × 844 视口重新读取、编辑并成功预览。降为 viewer 后触发焦点复核，详情返回 `write_document=false`，页面清除输入和预览，保留可读正文。

成员沿来源链接回到工单，再次取得写权后创建文档。浏览器丢弃服务端的 201 响应，手动重试返回 200，文档 ID 和原请求一致，关联只出现一行。随后成员在工单填写另一份草稿并预览，项目归档后重新读取，表单收起。沿关联可打开刚创建的文档，以只读方式查看正文。最终通过业务服务核对项目只有原有文档和本次新建的一篇。

## 检查

- `./scripts/check-web.sh` 通过，50 个文件共 373 项测试，包含新格式字段验证、首次只读、迟到的预览以及降权后清除待重试输入。类型、格式、Lint、构建及锁定依赖检查通过。Vite 仍提示主 JS chunk 超过 500 kB。[工单用例](../../../web/src/collaboration/CollaborationPage.test.tsx) · [文档用例](../../../web/src/document/DocumentPage.test.tsx)
- `./scripts/check-server.sh` 通过，包括 Go race、vet 和模块一致性检查。
- 定向运行 `./scripts/check-server-postgres.sh`，覆盖 `TestDocumentCapabilitiesOnTicketAndDocumentGET`、`TestDocumentTransactionsAndCurrentPermissions` 和临时 Go overlay 中的 `TestBoundedDocumentCapabilitiesBrowser`。浏览器用例在预览区渲染完成后执行降权，以区分预览请求被拒与随后 GET 确认降权两条路径。[HTTPS 夹具](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)
