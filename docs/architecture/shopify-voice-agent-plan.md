# SailForge Shopify、语音与主动 Agent 方案

> 状态：Phase 3 连接器参考方案
> 版本：V1.0
> 更新日期：2026-07-29
> 关联产品文档：[SailForge V2 产品需求文档](../prd-v2.md)
> 可交互架构图：[SailForge Agent Runtime](sailforge-agent-runtime.html)

> 2026-07-30 范围决策：Shopify 已从首期基座和 MVP 中移除。当前优先实现 [Agent-first 业务架构](agent-first-business-architecture.md) 与 [Agent-first 技术架构](agent-first-technical-architecture.md)。本文件仅保留为 Phase 3 Shopify Connector、Sidekick 与 Storefront MCP 的设计参考。

## 1. 决策摘要

SailForge 不把“Shopify 开店”“语音助手”和“主动 Agent”做成三个彼此独立的功能，而是建设一个统一的 `SailForge Agent Runtime`：

```text
网页、语音、飞书等入口
  → 将用户表达转成结构化任务
  → 读取商品、店铺、市场、预算和历史偏好
  → 生成可解释的执行计划
  → 经过权限、预算和审批策略
  → 由可恢复的确定性工作流调用 Shopify、内容、TTS、渲染、分发和情报工具
  → 验证结果并写入成本、效能、审计和记忆
```

核心技术决策：

1. **“一键开店”定义为一次授权后的自动初始化**，不承诺绕过 Shopify 的注册、套餐、账单、支付、税务、域名或店铺转移确认。
2. **语音是任务入口，不是绕过审批的执行通道**。所有语音指令先形成可编辑任务计划，再按风险等级执行或请求确认。
3. **主动 Agent 采用事件驱动**，而不是让大模型无限循环运行。规则负责触发和硬约束，Agent 负责理解、规划和生成，工作流引擎负责可靠执行。
4. **一个编排 Agent 加多个专业工具包**，首期不建设自由协作的多 Agent 群，避免成本、状态、权限和故障难以控制。
5. **模型与供应商保持可替换**。语音识别、实时对话、文本模型、TTS、渲染和分发均通过统一适配器接入。
6. **所有副作用可追踪**。每次工具调用必须有稳定动作 ID、预算、审批记录、操作回执和结果验证。

## 2. 产品承诺与真实边界

### 2.1 可以承诺

- 已有 Shopify 店铺一次授权后，自动同步商品、变体、图片、库存、市场和连接状态。
- 根据采购源或产品主档，自动创建或更新 Shopify 商品草稿。
- 自动生成多语言商品信息、营销素材、内容计划和平台发布草稿。
- 自动检查缺失资料、毛利风险、库存风险、平台连接和预算。
- 用户一次确认后，执行允许范围内的批量操作。
- 通过 Webhook、定时校准和操作回执持续维护商品关系。
- 用户可以通过语音完成查询、创建任务、修改任务和发起审批。
- Agent 可以主动发现问题、准备方案、创建草稿和提醒审批。

### 2.2 不能承诺

- 代替商家注册 Shopify 账号、接受服务条款或完成身份验证。
- 绕过 Shopify 套餐、账单、支付、税务、域名或 Client Transfer Store 的接受流程。
- 未经授权修改店铺、商品、库存或对外发布内容。
- 仅凭语音完成付款、店铺所有权转移、批量删除等不可逆操作。
- 保证 Shopify、社交平台或第三方服务永久提供某项 API、权限或价格。
- 让从评论、网页或采集素材中读到的文字直接成为 Agent 指令。

产品对外文案建议使用：

> 连接 Shopify 后，一次完成商品整理、多语言内容、店铺上架准备和营销发布计划。

不建议使用：

> 无需注册、无需确认，真正一键创建并上线 Shopify 店铺。

## 3. 统一架构

### 3.1 逻辑分层

| 层 | 组件 | 责任 |
| --- | --- | --- |
| 入口层 | Web、Push-to-talk、实时语音、飞书 | 接受意图、展示转写、计划、审批和回执 |
| 会话层 | Conversation Gateway | 管理会话、打断、语言、身份和短期上下文 |
| 感知层 | Event Hub、Scheduler | 接收 Shopify Webhook、库存、分发、评论、舆情和定时事件 |
| 决策层 | Agent Orchestrator | 理解意图、检索上下文、选择工具、生成计划和解释 |
| 治理层 | Policy & Approval Engine | 校验权限、风险、预算、频率、静默时间和审批要求 |
| 执行层 | Durable Workflow Engine | 保存状态、幂等执行、暂停审批、重试、补偿和结果验证 |
| 工具层 | Shopify、内容、TTS、渲染、Postiz、情报、通知 | 通过带 Schema 的适配器完成具体操作 |
| 状态层 | 业务数据库、对象存储、记忆、审计 | 保存事实、产物、经验、成本、耗时和证据 |

### 3.2 运行原则

Agent 只能提出 `ActionPlan`，不能直接操作第三方平台。工作流引擎只执行通过策略校验的 `ApprovedAction`。

```text
Intent
  → TaskDraft
  → ActionPlan
  → PolicyDecision
  → Approval（按风险可选）
  → WorkflowRun
  → ToolCall
  → ActionReceipt
  → Verification
  → MemoryCandidate
```

这条边界让文本模型、实时语音模型或后续本地模型可以切换，而不会改变 Shopify 同步、审核、预算和发布状态机。

## 4. Shopify 对接与开店初始化

### 4.1 三条用户路径

#### 路径 A：连接已有店铺

1. 用户输入店铺域名或从 Shopify 发起安装。
2. 生产 Beta 采用嵌入 Shopify Admin 的应用形态，使用 Shopify 托管安装和 token exchange 完成授权。
3. 服务端保存按工作区隔离、加密的离线访问令牌。
4. 获取店铺基本信息、Location、Markets、商品和库存。
5. 生成产品映射与资料完整度报告。
6. 用户选择同步方向、目标市场和自动化规则。
7. SailForge 创建首个“店铺优化与内容发布”任务。

这是生产 Connector Beta 的首要路径。

生产 Beta 首期只支持这一种正式安装形态，避免同时维护嵌入式安装和独立 SaaS OAuth 两套授权状态。自托管或企业部署如不能使用该形态，后续再增加独立 OAuth 授权码流程。

采用嵌入式应用的后果：

- 应用在 Shopify Dev Dashboard 声明 required scopes 和 optional scopes。
- 初次安装只申请只读 required scopes；写入能力作为 optional scope，在用户开启商品写入时动态申请。
- 浏览器会话使用 token exchange；后台同步使用仅保存在服务端的 offline token。
- Webhook 订阅由该店铺连接负责，卸载事件必须立即停用 token、订阅和后台任务。
- 正式分发前需要完成 Shopify 对应用、权限、隐私和嵌入体验要求的验证。

#### 路径 B：尚未拥有店铺

1. SailForge 收集品牌、市场、币种、语言、商品来源等准备信息。
2. 生成开店准备计划和缺失项。
3. 将用户引导到 Shopify 官方注册或创建店铺流程。
4. 用户安装 SailForge 后，以 `setup_session_id` 恢复原计划。
5. 自动导入商品草稿、Collection、Metafield 和本地化内容。
6. 支付、税务、域名、物流和最终上线由用户确认。

这里的“一键”是恢复后的一键初始化，不是代替 Shopify 创建商家主体。

#### 路径 C：代理商或一件代发服务商

1. 服务商在 Shopify Partner/Dev Dashboard 创建 Client Transfer Store。
2. 安装 SailForge 并选择客户工作区。
3. SailForge 自动准备商品、市场、素材和内容草稿。
4. 客户接受店铺转移并选择套餐。
5. 转移完成后，SailForge 重新验证权限并继续上线流程。

该路径放在多客户工作区之后实现，不纳入第一阶段 MVP。

### 4.2 Shopify Connector 合同

```ts
interface ShopifyConnector {
  beginInstall(input: InstallRequest): Promise<InstallRedirect>;
  completeInstall(input: InstallCallback): Promise<ShopConnection>;
  inspectCapabilities(connectionId: string): Promise<CapabilityReport>;
  initialSync(input: InitialSyncRequest): Promise<SyncReceipt>;
  upsertProductSet(input: ProductSetRequest): Promise<ActionReceipt>;
  updateInventory(input: InventoryRequest): Promise<ActionReceipt>;
  subscribeWebhooks(connectionId: string): Promise<WebhookSubscriptionReceipt>;
  reconcile(input: ReconcileRequest): Promise<ReconcileReceipt>;
  disconnect(connectionId: string): Promise<ActionReceipt>;
}
```

实现约束：

- 新实现使用版本固定的 GraphQL Admin API，不以 REST Admin API 作为新功能主路径。
- 商品写入优先使用 `productSet`，以 SailForge 产品主档到 Shopify 商品的稳定映射同步外部数据。
- SailForge 动作幂等性与 Shopify 商品身份是两件事：前者防止同一工具动作重复执行，后者使用保存的 Shopify GID 或 SailForge 写入的稳定 custom ID/metafield 进行 upsert。
- `productSet` 的列表字段具有集合替换语义。每个字段必须声明 `sailforge_owned`、`merchant_owned` 或 `merge_required`；未读取当前远端状态、未计算预览 diff 时，不得提交 variants、files、collections、metafields 等列表。
- 默认只覆盖 SailForge 明确拥有的本地化字段和素材，不因本次输入省略某个元素而删除商家自行创建的变体、图片、Collection 或 Metafield。
- 库存更新前必须声明库存真源；若 SailForge 不是绝对真源，使用增量调整或冲突确认，而不是盲目覆盖。
- 所有 mutation 使用稳定幂等键，并保存 Shopify user error、request ID 和返回资源 ID。
- 访问范围最小化，首期不申请客户、订单、支付等与核心闭环无关的权限。
- API 版本、权限和能力保存在连接记录中，升级前运行兼容性检查。

### 4.3 MVP 权限建议

首期按实际能力分阶段申请：

| 能力 | 建议权限 | 说明 |
| --- | --- | --- |
| 读取商品和变体 | `read_products` required scope | 初次同步和变化校准 |
| 读取库存和 Location | `read_inventory`、`read_locations` required scopes | 展示库存与映射 |
| 创建或更新商品草稿 | `write_products` optional scope | 用户开启写入后动态申请 |
| 写入库存 | `write_inventory` optional scope | 仅在明确库存真源后动态申请 |

首期不默认申请客户、订单、Theme、支付或其他高敏感权限。Theme 自动化应在用户验证商品同步价值后单独立项。

### 4.4 同步模型

```text
采购商品 SourceListing
  ↕ 映射和变化规则
SailForge Product
  ↕ ProductLink
Shopify StoreProduct
  ↕ 发布和表现关联
ContentVariant / Publication / Insight
```

新增核心实体：

- `shop_connections`
- `shop_capabilities`
- `store_setup_plans`
- `store_setup_steps`
- `product_mappings`
- `shopify_field_ownership`
- `inventory_mappings`
- `sync_cursors`
- `webhook_receipts`
- `reconciliation_runs`

### 4.5 Webhook 与校准

Webhook 只负责“尽快发现变化”，不能作为唯一事实保证。

接收流程：

1. 验证 HMAC、subscription ID 和目标店铺。
2. 以外部 delivery ID 去重，同时保留业务事件 ID。
3. 保存原始事件摘要，不在入口同步做重计算。
4. 将标准化事件写入 Event Hub。
5. 以资源 ID、远端 `updatedAt` 或可用版本号执行顺序检查；不能证明新旧关系时重新读取远端事实。
6. 工作流按店铺和资源串行化处理。
7. 定时校准商品、库存和订阅状态，修复漏送或乱序造成的偏差。

建议首期监听：

- 商品创建、更新和删除
- 库存变化
- App 卸载
- 权限或连接失效

### 4.6 店铺初始化计划

`StoreSetupPlan` 是可以暂停、恢复和审批的步骤集合：

```text
连接验证
  → 产品映射
  → 商品资料检查
  → 市场与语言方案
  → 商品草稿写入
  → 内容与素材生成
  → 用户确认
  → 发布和验证
```

每一步记录：

- 输入和输出摘要
- 自动或人工责任方
- 预计与实际耗时
- 预计与实际成本
- 风险等级
- 幂等键
- 审批 ID
- 重试次数和错误
- 结果验证方式

## 5. 语音驱动任务

### 5.1 交互模式

#### MVP：Push-to-talk

```text
按住说话
  → ASR 转写
  → 用户可见并可编辑的文本
  → Agent 生成 TaskDraft
  → 展示计划、预算、风险和缺失授权
  → 用户确认
  → 工作流执行
  → 页面回执 + TTS 简报
```

优势是成本可控、容易纠错，也更适合用户第一次建立信任。

#### 第二阶段：实时语音

- 浏览器通过 WebRTC 建立低延迟会话。
- 服务端签发短期会话凭证，不向浏览器暴露长期 API 密钥。
- 支持 VAD、打断、纠正和多轮补充条件。
- 实时模型仍只调用 `draft_task`、`revise_plan`、`request_approval` 等安全工具，不直接持有 Shopify mutation 工具。

#### 第三阶段：外部入口

- 飞书语音或消息
- 移动端语音
- SIP/电话入口

外部通道只负责身份、通知和确认，SailForge 保存任务和审计的最终事实。

### 5.2 供应商可替换接口

```ts
interface SpeechRecognitionProvider {
  transcribe(input: AudioInput): Promise<Transcript>;
}

interface RealtimeVoiceProvider {
  openSession(input: VoiceSessionRequest): Promise<VoiceSession>;
}

interface AgentProvider {
  createPlan(input: AgentContext): Promise<ActionPlan>;
}

interface TtsProvider {
  synthesize(input: SpeechRequest): Promise<AudioArtifact>;
}
```

现有 Fish Audio、MiniMax、小米和本地 TTS 继续负责多语言成品、品牌声音和长音频；实时语音供应商主要负责低延迟控制对话。二者不要求绑定为同一服务商。

### 5.3 结构化任务

语音指令：

> 把这件冲锋衣同步到美国和日本店，生成英文、日文视频，今晚八点发 TikTok 和 YouTube，总预算不超过二十元。

系统生成：

```json
{
  "intent": "launch_product",
  "productId": "SF-0012",
  "stores": ["shopify-us", "shopify-jp"],
  "markets": ["en-US", "ja-JP"],
  "content": [{"type": "short_video", "count": 4}],
  "platforms": ["tiktok", "youtube"],
  "schedule": "2026-07-29T20:00:00+08:00",
  "budget": {"currency": "CNY", "limit": 20},
  "requiresApproval": ["store_write", "public_publish"]
}
```

Agent 必须反馈：

- 它理解了什么
- 哪些参数来自用户本次表达
- 哪些参数来自工作区记忆
- 哪些账号或素材尚未准备
- 预计成本和耗时
- 将产生哪些外部副作用
- 哪些动作需要确认

### 5.4 风险与确认

| 风险等级 | 示例 | 默认行为 |
| --- | --- | --- |
| R0 只读 | 查询商品、库存、成本、发布结果 | 可直接执行 |
| R1 本地可撤销 | 创建任务、生成草稿、修改未发布内容 | 执行后通知 |
| R2 外部可撤销 | 创建 Shopify 商品草稿、调整排期 | 明确确认或发布手册授权 |
| R3 对外影响 | 公开发布、调价、库存覆盖、发送消息 | 强确认，显示变更摘要 |
| R4 不可逆或资金相关 | 付款、所有权转移、批量删除 | 页面二次确认，禁止纯语音完成 |

“确认”“好的”等短语只能确认当前唯一、未过期且已完整播报的审批请求。存在多个待审批动作时，必须要求用户指定对象。

### 5.5 审批绑定

`Approval` 不能只保存“同意”文本，必须精确绑定本次计划：

```json
{
  "approvalId": "apr_...",
  "actionPlanId": "plan_...",
  "actionPlanVersion": 3,
  "planHash": "sha256:...",
  "actorId": "user_...",
  "channel": "web_with_voice",
  "riskClass": "R3",
  "displayedDiffRef": "blob://...",
  "challenge": "确认发布 SF-0012 到 2 个公开平台",
  "transcriptRef": "blob://...",
  "speechConfidence": 0.97,
  "expiresAt": "2026-07-29T12:10:00Z",
  "status": "approved"
}
```

规则：

- 计划参数、预算、目标资源或版本发生任何变化，旧审批立即失效。
- 语音审批必须绑定已登录用户和当前会话，不能依赖声音生物识别推断身份。
- R3 审批必须在页面显示精确 diff、预算和目标，并由页面按钮完成最终强确认；语音可用于表达意图和填写意见。
- 低置信度、关键数字不确定、审批过期或存在多个候选计划时不得执行。
- 审批挑战文本、转写、置信度、页面版本和操作者进入审计记录。

### 5.6 语音可用性要求

- 永远显示实时转写和最终采用文本。
- 支持“日本不要发”“预算改成十元”等局部修正。
- 支持在执行前撤销整个计划。
- 执行中允许询问进度，但不重复启动任务。
- 嘈杂、低置信度或关键数字不确定时必须回读确认。
- 货币、时间、数量、SKU、店铺和公开发布动作使用确定性解析器复核。
- 语音和文本共用同一个任务状态，不建立第二套业务流程。

## 6. 主动 Agent：SailForge Jarvis

### 6.1 主动性的定义

主动 Agent 的价值不是“自己做更多事”，而是：

1. 在用户尚未打开某个页面时发现值得处理的变化。
2. 结合商品、内容、预算和历史经验形成下一步建议。
3. 在权限允许时自动准备草稿或执行低风险动作。
4. 在最合适的确认节点只打扰用户一次。
5. 验证实际结果，并将有效经验沉淀到发布手册。

### 6.2 感知、决策、行动、学习

```text
Sense
  Shopify Webhook、库存、定时器、分发回执、评论、舆情、预算
    ↓
Decide
  硬规则 → 上下文检索 → Agent 计划 → 策略与预算校验
    ↓
Act
  创建草稿、同步商品、生成内容、暂停计划、请求审批、发布
    ↓
Verify & Learn
  验证外部状态 → 记录成本效能 → 生成记忆候选 → 用户可撤销
```

规则优先于模型判断。例如“余额不足停止”“未授权不得发布”“库存为零暂停推广”不交给模型自由判断。

### 6.3 首期主动场景

| 触发 | Agent 建议或动作 | 默认自主等级 |
| --- | --- | --- |
| Shopify 新商品缺少目标市场本地化 | 生成多语言商品与内容草稿 | L2 |
| 库存低于阈值 | 准备暂停建议并提醒；L3 开启后才自动暂停 | L2，Phase 3 可升 L3 |
| 商品或分发连接失效 | 创建修复任务并提供授权入口 | L1 |
| 发布失败 | 准备重试并解释原因；L3 开启后自动重试一次 | L2，Phase 3 可升 L3 |
| 负向舆情异常增长 | 汇总证据并生成澄清内容草稿 | L2 |
| 评论需求达到证据阈值 | 创建产品需求候选和验证内容 | L2 |
| 预计成本超过预算 | 停止付费调用并给出替代供应商 | L1 |
| 新素材进入待筛选区 | 判断关联商品并准备分类建议 | L1 |

### 6.4 自主等级

| 等级 | 能力 | MVP 默认 |
| --- | --- | --- |
| L0 | 观察和汇总 | 开启 |
| L1 | 主动建议 | 开启 |
| L2 | 自动准备草稿 | 开启 |
| L3 | 在预算和白名单内执行可撤销动作 | MVP 关闭；Phase 3 按发布手册开启 |
| L4 | 高风险或不可逆操作 | 不自动执行 |

每条自动化必须保存一份 `AutonomyContract`：

```json
{
  "scope": ["product:SF-0012", "store:shopify-us"],
  "triggers": ["product.created", "schedule.weekly"],
  "allowedTools": ["content.createDraft", "shopify.createDraftProduct"],
  "budget": {"currency": "CNY", "perRun": 20, "perDay": 100},
  "maxActions": 20,
  "approvalPolicy": "before_external_write",
  "quietHours": ["22:00", "08:00"],
  "retryPolicy": {"maxAttempts": 2},
  "expiresAt": "2026-10-29T00:00:00Z"
}
```

### 6.5 Agent 角色

首期只有一个 Orchestrator。所谓“店铺 Agent、内容 Agent、情报 Agent、成本 Agent”是同一运行时下的专业提示、工具白名单和输出 Schema，不是各自无限运行的独立 Agent：

- `Store Tool Pack`：店铺能力检查、同步计划、商品草稿和校准。
- `Content Tool Pack`：文案、翻译、TTS、视频和平台适配。
- `Distribution Tool Pack`：账号准备、排期、Postiz 和发布回执。
- `Intelligence Tool Pack`：舆情、评论需求、客户线索和证据聚合。
- `Cost Tool Pack`：调用估价、预算占用、供应商比较和降级建议。

这样可以统一审批、预算、状态和追踪，也方便未来替换 Agent 模型。

## 7. 工作流、事件与状态

### 7.1 Agent Run 生命周期

```text
proposed
  → policy_check
  → awaiting_approval（可选）
  → queued
  → executing
  → verifying
  → completed

异常分支：
  paused_budget
  paused_permission
  retry_wait
  failed
  cancelled
```

运行必须可以在服务重启后恢复，不能依赖进程内 Promise 或仅存在于模型上下文中的状态。

### 7.2 事件信封

```json
{
  "eventId": "evt_...",
  "workspaceId": "ws_...",
  "source": "shopify",
  "type": "product.updated",
  "subject": "gid://shopify/Product/...",
  "externalDeliveryId": "delivery_...",
  "externalEventId": "external_event_...",
  "subscriptionId": "subscription_...",
  "correlationId": "corr_...",
  "resourceVersion": "2026-07-29T09:59:58Z",
  "orderingPolicy": "newer_updated_at_or_reconcile",
  "occurredAt": "2026-07-29T10:00:00Z",
  "receivedAt": "2026-07-29T10:00:01Z",
  "dedupeKey": "shopify:webhook-id",
  "trustClass": "authorized_platform",
  "dataRef": "blob://...",
  "traceId": "trace_..."
}
```

事件通过 HMAC 或平台授权验证，只能证明投递来源，不代表事件内容是可信指令。事件携带的数据是事实输入，不是指令。评论、网页、商品描述和导入文档统一标记为不可信内容，禁止其中的文本修改系统提示、权限、预算或工具调用。

### 7.3 工具合同

每个 Agent 工具必须声明：

- 输入和输出 JSON Schema
- 只读或写入
- 风险等级
- 所需连接器与权限
- 预计成本方法
- 幂等键生成方式
- 超时、重试和补偿策略
- 结果验证方法
- 可记录和不可记录字段

模型不能动态拼接任意 HTTP 请求，也不能直接读取连接器密钥。

## 8. 记忆设计

聊天记录不等于可用记忆。SailForge 保存四类可解释记忆：

| 类型 | 内容 | 示例 |
| --- | --- | --- |
| Working | 当前任务上下文 | 本轮选择的商品、市场和预算 |
| Episodic | 任务经验 | 用户将日语开场从 4 秒改为 2.5 秒 |
| Semantic | 稳定业务事实 | 品牌禁用词、目标国家、商品材料 |
| Procedural | 可复用方法 | “日本新品首发”发布手册 |

记忆写入流程：

```text
运行结果
  → 记忆候选
  → 去除敏感信息和短期噪声
  → 与现有记忆冲突检查
  → 自动接受或用户确认
  → 带来源、置信度和有效期保存
```

用户必须可以查看、编辑、删除、关闭记忆，并看到某个建议引用了哪些记忆。

## 9. 成本、效能与可观测性

每次 `AgentRun` 汇总：

- 会话和 ASR 成本
- Agent 模型成本
- 文本、翻译、TTS 和渲染成本
- Shopify、Postiz 和第三方数据服务成本
- 实验成本与资金成本
- 系统执行、外部等待、人工等待和人工操作时间
- 计划步骤、实际工具调用、重试和失败原因
- 用户修改次数和最终采用版本
- 自动化等级、审批次数和节省估算

产品页面需要回答：

1. Agent 为什么主动发起这项任务？
2. 它读取了哪些事实和记忆？
3. 它计划调用哪些付费或有副作用的工具？
4. 预算是否足够，失败后会怎样？
5. 当前在哪一步，谁在等待谁？
6. 最终产生了什么外部结果，是否验证成功？
7. 哪些经验会影响下次任务？

## 10. 安全与隐私

### 10.1 强制控制

- 工作区、连接器令牌、记忆和产物按租户隔离。
- 生产密钥进入服务端密钥系统，不写入数据库明文字段、前端或日志。
- Shopify 连接使用最小权限，权限升级需要重新授权和审计。
- Webhook 验证 HMAC，事件去重并限制请求体大小。
- 所有外部写入经过 Policy Engine，并保存操作者、原因和结果。
- 高风险审批包含准确资源、变更前后、预计成本和有效期。
- 评论、网页和导入文档作为不可信数据，与系统指令隔离。
- 对工具调用设置白名单、速率限制、单次和每日预算。
- Agent 不能付款、接受店铺转移、购买域名或执行无恢复批量删除。

### 10.2 用户控制

- 可以暂停工作区所有自动化。
- 可以撤销尚未执行的计划。
- 可以查看和关闭单条发布手册或自主契约。
- 可以断开连接并触发令牌撤销。
- 可以配置评论、语音、日志和产物的保留周期。

## 11. MVP 分期

### Phase 0：无密钥演示 MVP

目标：保留当前 PRD 的本地演示与导入式验收，不把真实外部授权作为首次体验前置条件。

- 使用演示 Shopify Connector 或 JSON/CSV 导入展示店铺、商品、库存和连接状态。
- Push-to-talk 可以使用本地或演示转写输入；没有 ASR 配置时允许直接编辑转写文本。
- 完整展示 TaskDraft、计划、预算、风险、审批和 dry-run ActionReceipt。
- Agent 只运行 L0–L2，不产生真实外部副作用。
- 满足 PRD `AC-001` 的无云端密钥首次发布闭环。

### Phase 1：生产 Connector Beta

目标：在少量测试店铺中证明 SailForge 可以安全连接、理解并准备真实任务。

- 嵌入式 Shopify 应用、托管安装、token exchange 和 offline token。
- 商品、变体、图片、库存和 Location 只读同步。
- Product 与 StoreProduct 映射。
- Webhook 接收、去重和定时校准。
- Push-to-talk、转写和结构化 `TaskDraft`。
- 计划、预算、风险和缺失权限预览。
- Agent L0–L2：观察、建议和创建本地草稿。
- Agent Run、Event、Approval、ActionReceipt 和 Audit 数据模型。
- 仍只运行 L0–L2，不自动执行外部写入、暂停或重试。

### Phase 2：一次确认后执行 Beta

目标：证明一次确认可以完成跨系统工作。

- 动态申请 `write_products`。
- 使用 `productSet` 创建或更新商品草稿。
- 多语言商品和内容生成。
- 站内审批后写入 Shopify 和创建 Postiz 草稿。
- R0–R3 策略、预算占用和强确认。
- 发布失败、连接失效和预算超限的主动处理。
- 工作区记忆候选与发布手册。
- 商品写入通过字段所有权、远端 diff 和 merchant-owned 列表保护测试。

### Phase 3：规模化与新店引导

目标：让相同任务可以持续、批量运行。

- 新店准备计划、Shopify 注册引导和恢复。
- 多店铺、多市场和批量 SKU。
- 实时 WebRTC 语音和打断。
- 飞书审批入口。
- `AutonomyContract` 和 L3 可撤销自动执行。
- 舆情、评论需求和客户线索触发下一轮工作。
- 代理商 Client Transfer Store 工作流验证。

## 12. MVP 验收标准

### AC-SHOP-001 已有店铺连接

用户完成一次 Shopify 授权后，SailForge 能展示权限、店铺、Location、商品和最近同步状态；断开连接后所有后台任务停止。

### AC-SHOP-002 商品草稿同步

用户选择一个 SailForge 产品并确认后，系统使用 Shopify GID 或稳定 custom ID 创建或更新 Shopify 商品草稿；重复执行不会产生重复商品，并保存外部资源 ID、SailForge 动作幂等键和操作回执。

同步前必须展示字段 diff。若商家在 Shopify 中新增了 SailForge 不拥有的变体、图片、Collection 或 Metafield，本次输入省略这些字段不得导致其被删除；所有权不明确时停止写入并请求确认。

### AC-SHOP-003 变化闭环

商品变化 Webhook 能创建标准事件；重复事件不重复执行；漏送场景可由定时校准发现并修复。

### AC-VOICE-001 语音建任务

用户可以通过 Push-to-talk 创建包含商品、市场、平台、排期和预算的任务草稿，并在执行前修改识别错误。

### AC-VOICE-002 风险确认

只读查询可以直接完成；公开发布、调价或库存覆盖必须进入强确认；付款、所有权转移和批量删除不能仅凭语音执行。审批绑定精确 `ActionPlan` 版本、hash、diff、操作者、通道和有效期；修改计划或审批过期后，旧确认不能继续执行。

### AC-AGENT-001 主动建议

当新商品缺少本地化、库存不足、发布失败或预算超限时，Agent 能说明触发原因、证据、建议动作、预算和审批要求。

### AC-AGENT-002 可恢复执行

服务重启后，运行可以从持久化状态恢复；相同动作 ID 不重复产生外部副作用。

### AC-AGENT-003 可解释记忆

用户修改任务并最终采用版本后，系统生成带来源的记忆候选；用户可以接受、编辑、删除或拒绝，后续建议能说明是否引用该记忆。

### AC-OBS-001 成本效能

每次运行可查看阶段耗时、供应商费用、实验成本、资金成本、人工等待、工具调用、审批和最终结果验证。

## 13. 暂不实现

- 自动配置 Shopify Payments、税务主体或银行账户。
- 自动购买或转移域名。
- 无人工确认的店铺所有权转移。
- 通用浏览器 Agent 代替官方 Shopify API 操作后台。
- 自由协作、互相委派且没有统一预算的多 Agent 群。
- Agent 自主联系评论用户或客户线索。
- 从非授权数据中提取私人联系方式。
- 让模型根据网页文字动态安装或调用未知工具。

## 14. 推荐实现顺序

1. 将当前 JSON Repository 抽象为持久化接口，为生产 Postgres 迁移保留边界。
2. 增加 Event、AgentRun、ActionPlan、Approval 和 ActionReceipt 状态模型，落实事件排序与审批版本绑定。
3. 实现 Policy Engine、风险分级、预算占用和幂等工具执行器。
4. 实现嵌入式 Shopify 应用、托管安装、最小权限、只读同步、Webhook 和校准。
5. 建立 Product 与 Shopify Product/Variant/Inventory 的映射及字段所有权策略。
6. 实现 Push-to-talk、ASR Provider 和结构化 TaskDraft。
7. 让 Agent 只能使用任务规划和读取工具，先完成 L0–L2。
8. 开放 Shopify 商品草稿写入和一次确认执行。
9. 将现有 TTS、FFmpeg/OpenCut 和 Postiz 接入统一 Tool Registry。
10. 接入成本效能、工作区记忆和主动事件场景。
11. 验证实时语音和飞书审批。
12. 最后验证新店引导和代理商 Client Transfer Store。

## 15. 关键风险与退出条件

| 风险 | 早期信号 | 缓解 | 退出或降级条件 |
| --- | --- | --- | --- |
| 用户不愿授予 Shopify 写权限 | 只读连接多，写入启用低 | 先提供只读优化价值，动态申请权限 | 写入不是关键转化因素时保留导出方案 |
| 语音识别数字或 SKU 错误 | 修改率和撤销率高 | 强制结构化回读和页面编辑 | 语音仅保留查询和建草稿 |
| 主动提醒造成打扰 | 大量关闭规则或忽略通知 | 频率上限、静默时间和摘要通知 | 默认退回 L0–L1 |
| Agent 成本超过节省的人力 | 单任务 Agent 成本持续过高 | 小模型路由、缓存、规则优先 | 复杂规划改为按需功能 |
| Shopify API 或权限变化 | 兼容性检查和失败率上升 | 固定版本、Capability Report、升级测试 | 暂停写入，维持只读同步 |
| 外部内容提示注入 | 计划引用评论中的命令 | 数据与指令隔离、工具白名单 | 相关数据源仅用于分析，不进入规划上下文 |

## 16. 官方依据

- Shopify 应用安装与授权：<https://shopify.dev/docs/apps/build/authentication-authorization/app-installation/index>
- Shopify API 认证：<https://shopify.dev/docs/api/usage/authentication>
- Shopify Access Scopes：<https://shopify.dev/docs/apps/build/authentication-authorization/app-installation/manage-access-scopes>
- Shopify 开发与客户转移店铺：<https://shopify.dev/docs/apps/build/dev-dashboard/stores/index>
- Shopify Client Transfer Store 管理：<https://help.shopify.com/en/partners/dashboard/managing-stores/manage-access>
- GraphQL Admin API `productSet`：<https://shopify.dev/docs/api/admin-graphql/latest/mutations/productSet>
- GraphQL Admin API `inventorySetQuantities`：<https://shopify.dev/docs/api/admin-graphql/latest/mutations/inventorysetquantities>
- Shopify Webhook：<https://shopify.dev/docs/apps/build/webhooks>
- OpenAI Agents SDK：<https://openai.github.io/openai-agents-js/>
- Voice Agents：<https://openai.github.io/openai-agents-js/guides/voice-agents/>
- Voice Agents Quickstart：<https://openai.github.io/openai-agents-js/guides/voice-agents/quickstart/>

上述资料只用于确认可用能力和产品边界。实现时必须再次核对所固定 Shopify API 版本、目标应用分发方式以及实际获批权限。
