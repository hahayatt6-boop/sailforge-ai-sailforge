# SailForge V2 设计基准

本目录保存经用户确认的 SailForge V2 高保真设计稿。它们是后续交互原型和产品实现的唯一视觉基准，不包含可运行代码，也不连接真实账户或第三方数据。

## 页面顺序

1. [发布任务](screenshots/01-launch-task.png)：当前计划、平台就绪状态、系统自动完成项、用户待办、成本与耗时。
2. [选择发布平台](screenshots/02-platform-selection.png)：逐平台选择、连接缺口、素材适配、配音和发布方案预估。
3. [产品中心](screenshots/03-product-center.png)：1688 授权来源、Shopify 店铺、库存价格、素材完整度和自动化规则。
4. [自动化](screenshots/04-automation.png)：定时运行、确认节点、系统记忆和待审核任务。
5. [成本预算](screenshots/05-cost-budget.png)：预算上限、实验成本、资金成本、TTS 服务商对比和节省建议。
6. [效能分析](screenshots/06-efficiency-analysis.png)：系统执行、人工等待、人工操作、流程瓶颈和打磨记忆。
7. [情报中心 · 舆情洞察](screenshots/07-intelligence-overview.png)：声量与情绪变化、异常事件、风险简报、应对任务和发布验证。
8. [情报中心 · 客户线索](screenshots/08-intelligence-leads.png)：线索漏斗、意向证据、建议动作和 CRM/飞书交接。
9. [情报中心 · 评论需求](screenshots/09-intelligence-comment-demand.png)：评论聚类、代表性证据、需求优先级和下一轮内容任务。

示例商品图位于 [product-asset.png](product-asset.png)。

## 视觉规范

- 深海军蓝侧边栏，白色内容画布，蓝色主操作。
- 高信息密度企业控制台布局，使用细边框、浅灰分隔和克制的状态色。
- 一级导航固定为：发布任务、产品与素材、自动化、效能与成本、情报中心、连接中心。
- 情报中心内部使用“舆情洞察 / 客户线索 / 评论需求”三级标签。
- 所有核心页面必须同时回答状态、用户待办、系统动作、成本或效能，以及下一步。

## 数据与合规边界

- 页面中的商品、评论、客户线索、金额和平台表现均为演示数据。
- 1688 和 Shopify 数据只能通过官方授权 API、用户提供的链接或结构化导入取得。
- 评论与客户线索只能来自公开或已授权数据；系统不自动私信或联系线索。
- MediaCrawler 不作为商业版依赖或默认数据源。
- 本目录是设计基准，不替代 [V2 产品需求文档](../docs/prd-v2.md)。
