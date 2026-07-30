# SailForge

SailForge 是面向已有订单的中小型 Shopify 独立站经营者的增长运营智能体：根据真实商品、库存和订单数据发现增长机会，在预算和人工确认约束下完成多语言内容营销，并把流量、评论、线索和订单结果反馈到下一轮经营决策。

当前仓库中的第一版代码仍是本地优先内容运营原型；后续产品与技术演进以 V3 设计文档为准。

## 产品与设计文档

- [V3 Shopify 增长运营智能体产品设计（当前决策基准）](docs/superpowers/specs/2026-07-30-shopify-growth-agent-v3-design.md)
- [V2 产品需求文档](docs/prd-v2.md)
- [Shopify、语音与主动 Agent 方案（评审稿）](docs/architecture/shopify-voice-agent-plan.md)
- [Agent Runtime 可交互架构图（方案）](docs/architecture/sailforge-agent-runtime.html)
- [原型设计稿与页面索引](docs/prototype.md)
- [V2 高保真设计基准](prototype-v2/README.md)
- [V2 原型审核报告](docs/prototype-v2-audit.md)
- [市场与投资可行性尽调报告](docs/diligence/sailforge-market-diligence.html)
- [MVP 技术设计](docs/superpowers/specs/2026-07-28-sailforge-mvp-design.md)

## 第一版已包含

- 素材库：文本、URL、二进制文件和 MediaCrawler JSON 导入；保留来源、语言和权利状态。
- 活动工作流：`草稿 → 处理中 → 待审核 → 已审核 → 已发布`，失败后可重试。
- TTS/配音适配：Fish Audio、MiniMax、小米 MiMo、本地 TTS；同一活动无需改数据结构即可切换。
- 视频输出：配置 FFmpeg 时生成竖屏 MP4；未配置时导出 OpenCut hand-off JSON，方便手工微调。
- 分发：通过 Postiz 上传本地视频或远程素材并创建帖子；默认 dry-run，避免误发。
- 中文浏览器工作台与 JSON/文件本地持久化；无需数据库或运行时依赖。

## 启动

需要 Node.js 22 或更新版本。

```bash
git clone https://github.com/hahayatt6-boop/sailforge-ai-sailforge.git
cd sailforge-ai-sailforge
cp .env.example .env
npm start
```

打开 `http://localhost:3000`。首次使用不配置任何密钥也可完成完整的“素材 → 多语言草稿 → 审核 → dry-run 发布”演示闭环。

数据默认保存在 `data/`，其中 `data/db.json` 保存工作区记录，`data/files/` 保存上传素材与生成产物；这些文件不会被 Git 提交。

## 典型操作

1. 在“素材库”新增产品卖点、拥有使用权的图片/视频，或导入 MediaCrawler 导出的 JSON。
2. 在“内容活动”填写主题、目标市场和素材，选择配音引擎后创建活动。
3. 点击“生成草稿”，查看每个市场的 hook、脚本、caption 和产物。
4. 在“待审核”确认内容；审核通过前，系统拒绝发布请求。
5. 选择平台和 Postiz integration ID。默认只创建本地回执；确认 `POSTIZ_DRY_RUN=false` 后才会调用 Postiz。

## 连接器配置

把需要的值写入 `.env`（不要提交这个文件）。详见 [连接器说明](docs/connectors.md)。

- Fish Audio：`FISH_AUDIO_API_KEY`、`FISH_AUDIO_VOICE_ID`
- MiniMax：`MINIMAX_API_KEY`、`MINIMAX_VOICE_ID`
- 小米 MiMo：`XIAOMI_MIMO_API_KEY`、`XIAOMI_MIMO_VOICE_ID`
- 本地 TTS：`LOCAL_TTS_EXECUTABLE`、`LOCAL_TTS_ARGS`
- 视频渲染：`FFMPEG_PATH`
- Postiz：`POSTIZ_BASE_URL`、`POSTIZ_API_KEY`、`POSTIZ_DRY_RUN=false`

## 合规边界

- MediaCrawler 当前明确禁止商业用途，因此不作为 SailForge 商业版依赖、数据源或分发组件。第一版界面中的 JSON 导入仅为实验原型；商业 MVP 只接受用户自有导出、官方 API 或取得商业授权的数据。
- 导入趋势参考不会自动取得商业转载权。发布前请在素材库中确认权利状态。
- Fish Audio、MiniMax、小米 MiMo、Postiz 的账户、价格、许可和平台审核规则由各自服务商管理；生产商用前请复核对应条款。

## 验证

```bash
npm test
npm run check
```

测试包括持久化与路径安全、MediaCrawler 规范化、四类 TTS 请求、FFmpeg/OpenCut 产物验证、Postiz 上传/草稿行为、活动状态机、HTTP API 和从素材到发布回执的端到端闭环。
