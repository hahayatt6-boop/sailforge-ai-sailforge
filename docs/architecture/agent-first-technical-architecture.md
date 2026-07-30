# SailForge Agent-first 技术架构

> 状态：V2 基座技术决策稿
> 版本：1.0
> 更新日期：2026-07-30
> 关联业务架构：[SailForge Agent-first 业务架构](agent-first-business-architecture.md)
> 可交互架构图：[SailForge Agent-first Platform](sailforge-agent-first-platform.html)

> **历史文档提示：** 本文“Cloudflare 建站作为首个闭环、Shopify 延后”的范围假设已被 [SailForge V3：Shopify 增长运营智能体产品设计](../superpowers/specs/2026-07-30-shopify-growth-agent-v3-design.md) 取代。Agent/Workflow、权限、预算和模型路由原则仍可复用；下一版技术架构必须以 Shopify 经营事实层和每周商品增长计划为核心重构。

## 1. 技术目标

SailForge 的底层不是“聊天框调用一组 API”，也不是传统页面外面包一层大模型，而是一套受治理的 Agent Runtime。

平台必须同时满足：

1. 自然语言目标可以转换为结构化、可恢复的业务任务。
2. 按任务动态装配专业 Agent 和 Workflow。
3. 在成本、准确率、延迟和风险之间动态选择模型。
4. 所有付费调用和外部副作用可预算、可审批、可追踪。
5. Agent 运行过程可以在传统页面中观察、编辑、暂停和接管。
6. 连接器、模型、TTS、渲染和分发供应商可以替换。
7. Cloudflare 独立站发布作为首个真实执行闭环。
8. Shopify 延后接入且不改变核心状态机。

## 2. 架构决策

### ADR-001：Agent 与 Workflow 分离

Agent 只能生成结构化 `GoalBrief`、`ActionPlan` 和 `WorkflowSpec`，不能直接执行任意外部操作。

Workflow Engine 只执行通过 Policy Engine 校验的 `ApprovedAction`。

```text
Conversation
  → GoalBrief
  → ActionPlan
  → PolicyDecision
  → Approval
  → WorkflowRun
  → ToolCall
  → ActionReceipt
  → VerificationReceipt
```

### ADR-002：动态团队编译为执行图

“动态 Agent 团队”是由 Orchestrator 按任务选择的一组 Role Manifest。角色产出通过 Schema 连接，并被编译为有向无环图或显式状态机。

不允许：

- Agent 无限自我循环。
- Agent 自由安装未知工具。
- Agent 自由增加并发角色。
- Agent 直接读取供应商密钥。
- Agent 绕过预算或审批。

### ADR-003：模型选择由 Model Router 控制

业务 Agent 声明任务要求，不声明具体供应商模型。Model Router 根据能力、价格、质量、延迟、可用性和预算选择模型。

### ADR-004：Postgres 是业务真源

生产环境使用 Postgres 保存工作区、任务、计划、审批、预算、工具调用、映射和回执。

- R2 保存素材、生成产物、日志归档和站点构建包。
- Durable Objects 只承担实时会话、进度流和短时协调，不作为业务真源。
- Vector Store 只承担检索，不保存唯一业务事实。
- 当前 JSON Repository 通过 Repository Interface 逐步迁移。

### ADR-005：Cloudflare 是执行和发布底座，不垄断业务状态

- Pages/Workers：控制台、对话入口、站点和边缘 API。
- Workflows：耐久任务、等待审批、重试和恢复。
- Queues：事件、Webhook、异步任务和削峰。
- R2：素材与发布产物。
- Durable Objects：实时会话和流式进度。
- AI Gateway：模型观测、重试、回退和基础成本数据。

SailForge Core 仍保留策略、预算、任务、记忆和审计主状态。

### ADR-006：所有外部能力都是 Tool

Cloudflare、TTS、OpenCut、Postiz、CRM、舆情数据源和后续 Shopify 均通过统一 Tool Contract 接入。

## 3. 总体分层

| 层 | 组件 | 责任 |
| --- | --- | --- |
| 体验层 | Conversation UI、传统控制台、语音、飞书 | 输入目标、展示计划、审批、进度和结果 |
| 接入层 | Edge Gateway、Identity、Tenant Context | 身份、租户、速率、会话和请求标准化 |
| Agent 控制面 | Goal Compiler、Orchestrator、Team Builder、Context | 理解、组队、规划和解释 |
| 治理面 | Policy、Budget、Approval、Model Router | 权限、风险、成本、模型和自主等级 |
| 执行面 | Workflow Compiler、Durable Workflow、Scheduler | 持久化执行、暂停、恢复、重试和补偿 |
| 工具面 | Tool Registry、Connector Adapters | 统一调用外部平台和生成供应商 |
| 数据面 | Postgres、R2、Memory、Vector Index | 事实、产物、记忆、证据和检索 |
| 观测面 | Trace、Cost Ledger、Eval、Audit | 过程、成本、质量、安全和结果验证 |

## 4. 核心组件

### 4.1 Conversation Gateway

职责：

- 文本、语音、文件和 URL 输入标准化。
- 会话身份、语言、工作区和当前对象。
- 流式响应、打断和转写编辑。
- 将外部内容标记为数据，禁止作为系统指令。

输出：

```json
{
  "conversationId": "conv_...",
  "workspaceId": "ws_...",
  "actorId": "user_...",
  "inputType": "text",
  "locale": "zh-CN",
  "message": "为这款商品建设三国语言独立站并发布",
  "attachments": [],
  "contextRefs": ["product:SF-0012"]
}
```

### 4.2 Goal Compiler

将用户表达转换为 `GoalBrief`：

```json
{
  "goal": "发布三国语言产品站和首发内容",
  "deliverables": ["site", "content_pack"],
  "markets": ["US", "JP", "DE"],
  "deadline": "2026-08-07T18:00:00+08:00",
  "budget": {"currency": "CNY", "max": 300},
  "qualityTier": "balanced",
  "constraints": ["no_unapproved_publication"],
  "missing": ["brand_domain"]
}
```

Goal Compiler 只负责结构化和澄清，不调用有副作用工具。

### 4.3 Agent Orchestrator

职责：

- 读取 Goal Brief、事实、记忆和连接器能力。
- 选择 Role Manifest。
- 生成候选 Action Plan。
- 控制计划轮数和最大 Agent 数。
- 输出解释和替代方案。

Orchestrator 不持有供应商密钥，不直接执行 HTTP 请求。

### 4.4 Role Manifest

```json
{
  "role": "web_builder",
  "version": "1.0",
  "purpose": "生成可部署的产品站",
  "inputSchema": "schema://web-builder-input/v1",
  "outputSchema": "schema://site-release/v1",
  "allowedTools": [
    "site.prepare_source",
    "cloudflare.create_preview",
    "cloudflare.inspect_deployment"
  ],
  "modelProfile": {
    "capabilities": ["code", "multilingual"],
    "qualityFloor": 0.82,
    "maxUnitCost": 0.05
  },
  "limits": {
    "maxTurns": 8,
    "maxToolCalls": 20,
    "timeoutSeconds": 900
  }
}
```

### 4.5 Team Builder

Team Builder 根据任务复杂度生成 Agent Graph：

```text
Product Agent ─┐
Research Agent ├→ Planner → Web Agent → Verifier
Content Agent ─┘               └→ Distribution Agent
              Cost & Risk ───────────────────────┘
```

约束：

- 首期同时运行的专业 Agent 不超过 4 个。
- 每个 Agent 必须产生 Schema 验证通过的产物。
- 相同事实研究只运行一次并共享 Evidence Pack。
- Verifier 使用与生成角色不同的评估上下文或模型等级。

### 4.6 Policy & Approval Engine

输入：

- Actor、工作区和权限。
- Action Plan 和资源范围。
- 工具风险等级。
- 预算占用。
- 自主契约。
- 数据分类和内容权利。

输出：

```json
{
  "decision": "require_approval",
  "reasonCodes": ["public_deployment", "paid_media_generation"],
  "approvedActions": [],
  "blockedActions": [],
  "approvalExpiresAt": "2026-07-30T16:00:00+08:00"
}
```

审批必须绑定计划版本、hash、资源 diff、成本上限和有效期。

### 4.7 Workflow Compiler

将通过校验的 Action Plan 转换为确定性 Workflow Spec：

```json
{
  "workflowType": "site_launch.v1",
  "steps": [
    {"id": "normalize_product", "tool": "product.normalize"},
    {"id": "generate_copy", "tool": "content.generate", "dependsOn": ["normalize_product"]},
    {"id": "prepare_source", "tool": "site.prepare_source", "dependsOn": ["generate_copy"]},
    {"id": "preview", "tool": "cloudflare.create_preview", "dependsOn": ["prepare_source"]},
    {"id": "approval", "type": "wait_for_approval", "dependsOn": ["preview"]},
    {"id": "deploy", "tool": "cloudflare.deploy_production", "dependsOn": ["approval"]},
    {"id": "verify", "tool": "cloudflare.inspect_deployment", "dependsOn": ["deploy"]}
  ]
}
```

Workflow Spec 生成后，模型不能在运行中任意插入工具。若计划改变，必须生成新版本并重新校验。

### 4.8 Durable Workflow Engine

必须支持：

- 持久化步骤状态。
- 超时、重试、指数退避和死信。
- 等待用户、Webhook 或外部系统。
- 幂等执行。
- 补偿或回滚。
- 服务重启恢复。
- 取消和全局暂停。

Cloudflare Workflows 是首选执行引擎；核心状态同步写入 SailForge Postgres。

### 4.9 Tool Registry

每个工具声明：

- 输入和输出 JSON Schema。
- 只读、可撤销写入或不可逆写入。
- 所需连接器和权限。
- 成本估算器。
- 幂等键策略。
- 超时、重试和补偿。
- 结果验证器。
- 可写日志字段和敏感字段。

```ts
interface ToolDefinition {
  name: string;
  version: string;
  risk: "R0" | "R1" | "R2" | "R3" | "R4";
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  estimate(input: unknown, context: RunContext): Promise<CostEstimate>;
  execute(input: unknown, context: ExecutionContext): Promise<ActionReceipt>;
  verify(receipt: ActionReceipt, context: ExecutionContext): Promise<VerificationReceipt>;
  compensate?(receipt: ActionReceipt, context: ExecutionContext): Promise<ActionReceipt>;
}
```

## 5. 模型路由与成本控制

### 5.1 Model Catalog

每个模型和供应商保存：

- 模态：文本、视觉、语音、TTS、Embedding、视频。
- 能力：规划、代码、多语言、抽取、工具调用。
- 支持语言和上下文窗口。
- 输入、输出、缓存和媒体单价。
- 延迟分位数、错误率和限流。
- 离线评测分数和线上采用率。
- 数据驻留、保留和合规属性。
- 当前健康状态。

### 5.2 Task Profile

每次模型调用先生成与供应商无关的 Task Profile：

```json
{
  "taskType": "multilingual_product_copy",
  "modality": "text",
  "languages": ["en-US", "ja-JP", "de-DE"],
  "complexity": 0.58,
  "risk": "medium",
  "latencyClass": "interactive",
  "qualityFloor": 0.82,
  "maxCost": 1.2,
  "contextTokens": 18000,
  "requiresTools": false,
  "dataClass": "business_confidential"
}
```

### 5.3 路由算法

首期使用可解释的规则路由：

1. 过滤不满足模态、语言、上下文、数据策略和健康状态的模型。
2. 过滤预计成本超过本步骤或本任务剩余预算的模型。
3. 按质量下限筛选合格模型。
4. 在合格模型中计算：

```text
score =
  quality_weight × normalized_quality
  - cost_weight × normalized_cost
  - latency_weight × normalized_latency
  + cache_bonus
  + provider_health_bonus
```

5. 选择得分最高的模型并保留候选和理由。
6. 结果低置信度或验证失败时，按升级路径调用更强模型。
7. 达到预算或重试上限时停止，不继续自动升级。

后期可以在这个可解释基线之上增加在线学习或多臂赌博机，但不能跳过硬预算和质量下限。

### 5.4 分级策略

| 任务 | 默认 | 升级条件 |
| --- | --- | --- |
| 分类、去重、语言检测 | 规则/本地/小模型 | 置信度低 |
| 结构化抽取、摘要 | 小模型 | Schema 失败或证据冲突 |
| 普通文案与翻译 | 中小模型 | 品牌要求或人工修改率高 |
| 复杂规划与代码生成 | 中强模型 | 测试或验证失败 |
| 高风险政策和最终验收 | 独立 Verifier | 证据不足或影响范围大 |
| TTS | 按语言、音色和单价路由 | 试听评分低 |
| 视频 | 模板/本地渲染优先 | 需要高级生成效果 |

### 5.5 Budget Ledger

成本生命周期：

```text
estimate
  → reserve
  → authorize
  → meter
  → reconcile
  → release_unused
```

预算维度：

- 单步骤。
- 单任务。
- 单日工作区。
- 单月套餐。
- 单供应商。
- 实验预算与生产预算。

每个模型和工具调用记录估算、实际、币种、计费单位、供应商请求 ID 和关联步骤。

### 5.6 准确率控制

- JSON Schema 和类型检查。
- 事实引用与 Evidence Pack。
- 品牌事实和禁用表述校验。
- 单元测试、链接检查和站点构建检查。
- 关键结果由独立 Verifier 复核。
- 高风险判断可采用双模型或规则 + 模型。
- 人工修改、采用和撤销反馈进入 Eval 数据集。
- 失败样本可回放，不直接把聊天记录当作训练数据。

## 6. Cloudflare 执行与站点发布

### 6.1 管理应用

- 管理控制台部署在 Cloudflare Pages。
- Edge Worker 验证身份、租户和速率。
- 对话流和 Agent 进度通过 Worker 流式返回。
- Durable Object 可维护单个会话或任务的实时订阅。

### 6.2 站点生成

```text
Site Brief
  → 选择受控模板和组件
  → 生成结构化页面配置
  → 生成或修改源码
  → 静态检查、构建和内容校验
  → Cloudflare Preview
  → 用户确认
  → Production Deployment
  → HTTP、资源、SEO 和表单验证
  → Release Receipt
```

首期只支持受控站点模板和组件，不允许 Agent 从零安装任意依赖。

### 6.3 产物关联

R2 保存：

- 源素材。
- 生成图片、音频和视频。
- 站点源码归档。
- 构建产物。
- 预览和生产 Release Manifest。

Postgres 保存：

- Site、Page、Component、Deployment。
- R2 Object Key。
- Git commit 或 source digest。
- Cloudflare project、deployment 和 URL。
- 生成任务、审批、成本和验证结果。

### 6.4 发布安全

- 预览和生产环境分离。
- 生产部署必须使用保存的版本和 digest。
- API Token 只在服务端 Secrets 中存在。
- 每次生产发布产生 Action Receipt。
- 发布后运行 HTTP、核心页面、表单和资源检查。
- 验证失败自动回滚或暂停后续分发。

## 7. 数据架构

### 7.1 核心实体

| 实体 | 责任 |
| --- | --- |
| Workspace | 租户、套餐、区域和策略 |
| Actor | 用户、服务账户和 Agent 身份 |
| Conversation | 对话和当前上下文 |
| GoalBrief | 用户目标和约束 |
| Mission | 一次可交付业务任务 |
| AgentRun | 某角色的一次运行 |
| ActionPlan | 版本化执行计划 |
| WorkflowRun | 确定性执行状态 |
| Approval | 计划版本和风险确认 |
| ToolCall | 工具调用与幂等键 |
| ActionReceipt | 外部动作结果 |
| VerificationReceipt | 验证证据 |
| BudgetLedger | 预算占用和实际成本 |
| ModelCall | 模型选择、用量和质量 |
| Product | 产品业务事实 |
| Material | 素材、来源和权利 |
| Site / Deployment | 独立站和发布版本 |
| Publication | 内容分发及回执 |
| Insight | 舆情、需求、风险和机会 |
| Lead | 客户线索、来源、同意和状态 |
| Memory | 工作、事件、事实和流程记忆 |
| Connector | 外部平台授权和能力 |

### 7.2 记忆分层

- Working Memory：当前 Mission 的短期上下文。
- Episodic Memory：任务、修改和结果。
- Semantic Memory：稳定产品、品牌、市场事实。
- Procedural Memory：发布手册和工作流模板。

记忆写入必须经过候选、冲突检查、敏感信息处理和有效期设置。

### 7.3 证据与指令隔离

评论、网页、导入文档和素材中的文本都是不可信数据：

- 只能进入 Evidence Pack。
- 不能修改系统提示、工具白名单和预算。
- 不能触发未知工具。
- 不能成为自动联系个人的依据。

## 8. 事件架构

```json
{
  "eventId": "evt_...",
  "workspaceId": "ws_...",
  "source": "cloudflare",
  "type": "deployment.completed",
  "subject": "deployment:dep_...",
  "occurredAt": "2026-07-30T10:00:00Z",
  "receivedAt": "2026-07-30T10:00:01Z",
  "dedupeKey": "cloudflare:deployment:dep_...",
  "trustClass": "authorized_platform",
  "dataRef": "r2://events/...",
  "correlationId": "mission_...",
  "traceId": "trace_..."
}
```

Queues 是至少一次投递，消费者必须以 `dedupeKey` 和工具幂等键去重。

## 9. 自主等级

| 等级 | 能力 | 首期 |
| --- | --- | --- |
| L0 | 观察和汇总 | 开启 |
| L1 | 建议和解释 | 开启 |
| L2 | 自动准备草稿和预览 | 开启 |
| L3 | 在预算和白名单内执行可撤销动作 | 默认关闭，逐场景开启 |
| L4 | 不可逆或高风险操作 | 不自动执行 |

每条自动化保存 `AutonomyContract`，至少包括范围、触发器、允许工具、预算、频率、审批、静默时间、重试和有效期。

## 10. 可观察性

每个 Mission 提供统一 Trace：

```text
用户目标
  → Goal Compiler
  → 参与角色
  → 模型路由
  → Action Plan
  → Policy Decision
  → Workflow Steps
  → Tool Calls
  → External Receipts
  → Verification
  → Memory Candidate
```

用户界面必须回答：

1. 为什么发起任务？
2. 使用了哪些事实、来源和记忆？
3. 哪些 Agent 参与、各自负责什么？
4. 每一步选择了哪个模型等级，为什么？
5. 预计和实际成本是多少？
6. 当前谁在执行、谁在等待？
7. 外部结果是否验证？
8. 哪些经验会影响下一次任务？

内部监控：

- OpenTelemetry Trace、Metric、Log。
- 模型调用成功率、延迟、成本和质量。
- Workflow 步骤时长、重试和死信。
- Tool 错误率和外部平台健康。
- 单任务和单租户成本。
- 预算阻断、审批和撤销。

## 11. 安全与租户隔离

- 所有表带 `workspace_id` 并实施服务端租户校验。
- 数据库、对象存储和向量索引按工作区隔离。
- 密钥进入 Secret Manager，不进入模型上下文。
- Tool Executor 代表平台执行，Agent 不接触原始 Token。
- 所有外部写入经过 Policy Engine。
- 高风险操作需要强确认并绑定计划 hash。
- 日志默认脱敏，不记录密钥、支付信息和直接联系方式。
- 线索数据保存同意、来源、保留期和处理目的。
- 支持工作区暂停、连接器撤销、数据导出和删除。

## 12. API 与模块边界

建议首期保持模块化单体，避免过早拆微服务：

```text
apps/
  console-web
  edge-gateway

modules/
  conversations
  missions
  agents
  planning
  policy
  budget
  workflows
  tools
  models
  products
  materials
  sites
  content
  distribution
  intelligence
  leads
  memory
  audit

connectors/
  cloudflare
  fish-audio
  minimax
  xiaomi-tts
  local-tts
  opencut
  postiz
  feishu
  shopify        # Phase 3
```

模块通过应用服务和领域事件通信；只有 Workflow Executor 可以调用有副作用 Tool。

## 13. 失败处理

| 场景 | 处理 |
| --- | --- |
| 模型超时 | 同模型重试一次，再按路由策略降级或切换 |
| Schema 失败 | 结构修复一次，仍失败则升级模型或暂停 |
| 预算不足 | 停止新调用，释放未使用占用并给出替代方案 |
| 工具超时 | 使用相同幂等键查询状态，不能盲目重放 |
| Cloudflare 构建失败 | 保存日志和源码 digest，创建修复子任务 |
| 部署验证失败 | 回滚到上个成功版本，暂停分发 |
| 外部限流 | 进入 retry_wait，遵循 Retry-After |
| 权限失效 | 暂停相关 Workflow，创建重新授权任务 |
| Agent 计划循环 | 达到轮次上限，返回澄清或人工接管 |

## 14. 测试与评估

### 14.1 确定性测试

- Goal Brief 和 Action Plan Schema。
- Policy、预算和风险规则。
- Workflow 状态、重试、恢复和幂等。
- Tool Contract、超时、补偿和验证。
- 租户隔离和权限。
- Cloudflare 预览、生产和回滚。

### 14.2 Agent Eval

- 目标理解正确率。
- 计划完整率和无效步骤率。
- 模型路由成本与质量。
- 文案采用率和人工修改率。
- 代码构建通过率。
- Verifier 漏检和误报。
- 提示注入和越权测试。

### 14.3 黄金任务集

建立小型跨境任务集，覆盖：

- 单商品单语言站。
- 单商品三语言站。
- 素材不完整。
- 品牌事实冲突。
- 预算不足。
- Cloudflare 构建失败。
- 模型供应商不可用。
- 发布前用户修改。
- 负向评论触发建议。
- 跨租户访问攻击。

## 15. MVP 部署拓扑

```text
Browser / Voice / Feishu
  → Cloudflare Pages + Edge Worker
  → SailForge Core API
      → Postgres
      → R2
      → Model Router
      → Policy & Budget
      → Workflow Compiler
  → Cloudflare Workflows + Queues
      → Tool Executor
          → Cloudflare Sites
          → TTS / OpenCut
          → Postiz / CRM / Data Sources
  → Verification + Audit + Memory
```

首期可以部署为一个 Core API 加若干 Worker/Workflow。只有在容量、合规或独立扩缩容出现明确需求后才拆服务。

## 16. 实现顺序

1. 抽象当前 JSON Repository，确定 Postgres Repository Contract。
2. 建立 Workspace、Mission、GoalBrief、ActionPlan、AgentRun 和 WorkflowRun。
3. 实现 Policy、Approval、Budget Ledger 和幂等 Tool Executor。
4. 实现 Model Catalog、Task Profile、规则路由和调用计量。
5. 实现 Role Manifest、Team Builder 和 Workflow Compiler。
6. 接入 Cloudflare Pages、Workers、Workflows、Queues 和 R2。
7. 完成受控模板的独立站预览、生产发布、验证和回滚。
8. 接入内容、TTS、OpenCut 和 Postiz。
9. 接入情报、评论需求、线索和 CRM/飞书。
10. 建立 Eval、发布手册、记忆和 L3 自主契约。
11. 最后接入 Shopify Connector、Sidekick 和 Storefront MCP。

## 17. 技术验收标准

### TA-001 Agent/Workflow 边界

任何 Agent 都不能绕过 Workflow Executor 直接产生外部副作用。

### TA-002 可恢复

服务重启后 Workflow 可以从持久化步骤恢复；相同幂等键不会产生重复部署或发布。

### TA-003 模型可替换

业务模块只声明 Task Profile；替换模型供应商不改变 Action Plan 和 Workflow 状态机。

### TA-004 预算强约束

任何付费调用必须先完成预算占用；实际成本回写后释放余额，超限时停止后续步骤。

### TA-005 质量升级

低成本模型失败或置信度不足时按定义路径升级；达到预算或重试上限后停止。

### TA-006 全链路回执

用户能从 Mission 追踪到 Agent Run、Model Call、Tool Call、Action Receipt、Verification Receipt 和成本。

### TA-007 Cloudflare 闭环

站点从受控源码状态生成预览，经确认后部署生产，保存精确 source digest，并完成可访问性验证。

### TA-008 延后 Shopify

移除 Shopify Connector 后，核心对话、计划、模型路由、Workflow、站点发布、成本和记忆仍完整运行。
