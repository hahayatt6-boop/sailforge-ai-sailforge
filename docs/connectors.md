# SailForge 连接器说明

SailForge 将活动层与供应商请求隔离。活动只保存 `ttsProvider`（`fish`、`minimax`、`xiaomi`、`local`）和生成结果；密钥只由服务器进程读取。

## 文本生成

未设置文本服务时，SailForge 使用可预测的模板草稿，便于验证整个工作流。若要接入 OpenAI-compatible chat completions API，设置：

```dotenv
TEXT_PROVIDER_BASE_URL=https://your-provider.example/v1/chat/completions
TEXT_PROVIDER_API_KEY=...
TEXT_PROVIDER_MODEL=...
```

返回内容应是包含 `hook`、`script`、`caption`、`hashtags` 的 JSON 对象字符串。

## TTS

### Fish Audio

设置 `FISH_AUDIO_API_KEY` 和 `FISH_AUDIO_VOICE_ID`，活动选择 Fish Audio。SailForge 请求 `POST https://api.fish.audio/v1/tts`，使用 `Authorization: Bearer` 和 `model` 请求头，并将二进制音频存入工作区。

### MiniMax

设置 `MINIMAX_API_KEY` 和 `MINIMAX_VOICE_ID`，活动选择 MiniMax。SailForge 请求 `POST https://api.minimaxi.com/v1/t2a_v2`，使用 `speech-2.8-turbo` 默认模型，并解码 `data.audio` 中的 hex 音频。

### 小米 MiMo

设置 `XIAOMI_MIMO_API_KEY`，活动选择“小米 MiMo”。默认调用 pay-as-you-go URL `https://api.xiaomimimo.com/v1/chat/completions`，将 `choices[0].message.audio.data` 作为 base64 音频保存。Token Plan 用户可用 `XIAOMI_MIMO_TTS_URL` 替换端点。

### 本地 TTS

例如 macOS：

```dotenv
LOCAL_TTS_EXECUTABLE=/usr/bin/say
LOCAL_TTS_ARGS=-o {output} {text}
```

参数不会通过 shell 执行。带 `{output}` 时，外部命令必须自己创建非空音频文件；不带 `{output}` 时，SailForge 保存命令的 stdout 作为音频。

## 视频与 OpenCut

设置 `FFMPEG_PATH` 后，SailForge 使用静帧和配音渲染 `1080×1920` MP4。未设置时会保存一个 JSON hand-off（标题、clips、audio、caption），可作为 OpenCut 人工编辑的输入说明；它不是嵌入的 OpenCut 项目文件。

## Postiz

```dotenv
POSTIZ_BASE_URL=https://postiz.example/public/v1
POSTIZ_API_KEY=...
POSTIZ_DRY_RUN=false
```

只有 `POSTIZ_DRY_RUN=false` 才会访问网络。SailForge 先将远程素材调用 `/upload-from-url`、将本地 MP4 以 multipart 调用 `/upload`，再向 `/posts` 创建 `draft`、`now` 或 `schedule` 帖子。界面中的 integration ID 必须是 Postiz integration 的 `id`，而不是平台 slug。

## 运行建议

- 先保持 Postiz dry-run，确认每个平台的审核与 OAuth 集成。
- 在生产环境把 `.env` 作为部署平台的密钥注入，而不是放入仓库或浏览器。
- 对供应商返回的音频和渲染文件，SailForge 会拒绝空产物；失败活动会保留并可再次执行。
