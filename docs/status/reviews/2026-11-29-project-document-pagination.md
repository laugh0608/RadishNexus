# 项目文档列表双向翻页

2026-11-29，在本地 `dev` 的 `2a8a54c` 加代码库导航和本轮工作区修改上验收。普通成员从工作台选择项目，点击“查看项目文档”，用“上一页文档”和“下一页文档”浏览。页面显示当前页码，显式刷新从首页重新读取。[项目文档合同](../../adr/0028-minimal-markdown-document.md) · [列表实现](../../../web/src/document/DocumentList.tsx)

## 浏览器与正式后端

无头 Chromium 加载生产构建，经回环 HTTPS 使用正式登录、项目发现与文档接口。使用仓库的数据库和 HTTPS 测试夹具，创建受限 Project，给一个合成普通成员授予 viewer。在已有的一篇文档之外，通过文档业务服务创建 40 篇。浏览器通过真实请求读取列表；标题修改和项目成员变更由夹具内的 owner 通过业务服务执行。[夹具与业务初始化](../../../server/internal/goldenpath/postgres/context_integration_test.go) · [HTTPS 服务](../../../server/internal/goldenpath/postgres/context_cli_integration_test.go)

| 操作 | 观察结果 |
| --- | --- |
| 从项目入口打开列表，用 Enter 翻页，继续到末页 | 三页分别为 20、20、1 篇，41 个详情地址唯一。首页禁用上一页，末页禁用下一页。 |
| 在第三页时，由 owner 更新第二页一篇文档的标题，再返回第二页 | 浏览器用原第二页游标重新 GET，文档地址与顺序一致，显示新标题。390 × 844 视口下继续向前可回到原首页。 |
| 再到第三页，撤销 viewer 对该受限项目的成员资格，点击上一页 | 原第二页游标收到 404。所有文档链接和分页控件消失。刷新原地址仍拒绝读取。 |
| 恢复 viewer 后点击“刷新文档列表” | 请求不带游标，显示原首页的 20 篇文档，上一页禁用。 |

验收通过一次限时 Go 测试，用临时 overlay 驱动 Playwright；浏览器、HTTPS 服务和临时 PostgreSQL 随测试结束清理。这次验收覆盖普通成员查阅项目列表，真人持续使用与原生中文输入法仍沿既有计划验证。

## 仓库内可复验检查

- `./scripts/check-web.sh` 通过，50 个测试文件、345 项用例，含格式、Lint、类型、生产构建与锁定依赖检查。Vite 继续提示主 JS chunk 超过 500 kB。
- 新增列表回归覆盖三页往返、返回时更新标题、临时错误按原游标重试、空末页返回、403 / 404 清空、页面恢复后丢弃迟到响应及无 JSON 正文的 401。[列表测试](../../../web/src/document/DocumentList.test.tsx)
- 同次 PostgreSQL 检查中，`TestDocumentTransactionsAndCurrentPermissions` 与 `TestDocumentHistoryCursorScope` 通过。浏览器测试单独覆盖了项目列表游标的重读与撤权。[文档事务测试](../../../server/internal/goldenpath/postgres/document_integration_test.go) · [游标作用域测试](../../../server/internal/platform/httptransport/document_test.go)
