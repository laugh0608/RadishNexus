# 组件关联事项的原页重试

2026-12-09，在 `dev` 基线 `38163ee` 上验证本批改动。组件详情的“涉及此组件的事项”可按原游标重试失败页或主动返回首页。新的解除仍须选择当前可解除关系并确认。已发送的解除保留原关联 ID 和操作 ID。如果事项已从当前列表消失，页面先重新核对事项的读权及所属 Project 的写权，再提供原请求重试。 [组件事项列表](../../../web/src/collaboration/TicketComponents.tsx) · [Ticket 与 Component 关系合同](../../adr/0034-ticket-component-relations.md)

## 浏览器验收

在 390 × 844 的无头 Chrome 中，合成 contributor 打开组件详情。正式 Web 构建经回环 HTTPS 访问 Go 服务与临时 PostgreSQL。夹具用已有命令准备 27 条关联事项、27 条关联代码库，并用签名接收准备多页构建。

| 情形 | 实际结果 |
| --- | --- |
| 事项第二页暂时读取失败 | 重试使用失败时的相同 URL，主动返回首页时省略游标。代码库和构建停在各自的第二页，期间没有重新请求。 |
| 首次解除已成功但浏览器未收到回执，随后列表读取和事项权限读取各失败一次 | 等列表恢复且事项权限核对通过后，页面才提供原解除重试。显式重试发出的 DELETE 与首次 URL、请求体和操作 ID 一致，服务端返回原关联 ID 的 200 回执。 |
| 仅将合成成员的 Project 角色改为 viewer | 事项仍可读，解除按钮与待确认表单消失。 |
| 第二页读取失败后停用同一成员的工作区资格 | 重试同一 URL 得到 404，页面清除组件详情与三个列表。 |

503 与首次解除响应丢失由浏览器注入。实际写入、原回执和权限变化均经正式服务验证。浏览器业务写入为一次确认解除及对同一 DELETE 的一次显式重试。修正验收脚本的临时证书公钥取值和行选择器后，全流程通过。临时 HTTPS、PostgreSQL、Chrome 和本轮夹具均已清理。

## 自动化回归

- 修改前，定向回归复现了原页重试缺失和重新关联后仍显示旧解除确认。修改后，工单组件、代码库关系和构建的 27 项定向 Web 测试通过。测试还覆盖了当前 Project 禁止写入后丢弃待重试操作，以及列表中已消失的事项失去读权后清除待解除表单。 [事项页面测试](../../../web/src/collaboration/TicketComponents.test.tsx)
- `./scripts/check-server-postgres.sh` 定向通过 `TestTicketComponentHTTPHistoryAndCurrentPermissions`、`TestTicketComponentFilteredPaginationAndConcurrentWriters` 和 `TestTicketComponentPermissionSerialization`，分别覆盖 HTTP 操作历史与权限、过滤后分页与并发写入，以及权限变更和写入的串行边界。 [PostgreSQL 关系测试](../../../server/internal/goldenpath/postgres/ticket_component_integration_test.go)
- `./scripts/check-web.sh` 最终通过 50 个文件、420 项测试，以及格式、Lint、类型、生产构建和依赖检查。首轮有一项现有的文档历史版本焦点断言失败，同文件 28 项定向复验和随后的全量复跑均通过。Vite 仍提示主 JS 产物超过 500 kB。
- 仓库检查、检查器的 9 项单元测试和差异检查均通过。
