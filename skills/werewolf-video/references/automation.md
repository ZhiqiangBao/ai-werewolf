# 自动化程序的结构与扩展

程序源码随技能保存在 `assets/pipeline/`，与目标仓库的 `scripts/video/` 同一结构。美术资源在 `assets/art/`。`bootstrap.mjs` 复制缺失文件，并只补齐 package.json 缺失的依赖与命令；已有实现保留。它依赖该游戏仓库的导出模块与 `SecretBox`，不能直接套到不同日志格式。

重新分发前运行 `node scripts/video/package-skill.mjs`。打包器复制月影村全部 WebP，并要求包含生成的身份牌 `role-tokens-v2.webp` 、技能道具 `skill-actions-v2.webp` 及技能接触效果 `skill-impacts-v2.webp`；缺少时停止打包。已有项目的 bootstrap 会补齐缺失图片，但保留同名已有文件，升级后应核对版本并按需合并。本仓库音频模块与网页语音共用 `packages/session/src/speech/`；打包器将对应实现放入技能的 `audio.ts`、`audio-cache.ts`、`qwen.ts`、`tts-types.ts` 并适配内部导入，不能把仅含重导出的本地入口直接作为独立模板。这样旧游戏仓库没有 `session/src/speech` 时仍能安装视频程序。

`references/*.md` 是技能目录中的维护与操作文档；`package-skill.mjs` 只生成 `assets/pipeline/`、`assets/art/` 和清单，不复制这些 Markdown。文档之间的同目录相对链接随文档保留原路径，无需把链接目标另行外拷到资源目录。

版式在制作清单逐版选择；旧作业缺省为 `legacy`，低层单局流程可用 `--layout=war-report`。公共规则保存在授权导出的 `ruleCard`。重渲前保留旧回执和成片，字幕或字体变化从时间轴重建，纯画面变化从渲染重建；按旧回执转存仍会核对媒体哈希。运行 `node scripts/video/verify-bundle.mjs` 在隔离目录验证新安装和增量安装，再播放生成的样片检查实际画面。

重新打包时由 `scripts/video/package-skill.mjs` 生成 `assets/bundle.json` 的版本与功能清单；不要在说明中固定旧版本号，也不要手工改 manifest 冒充已打包。已有仓库升级时，不能以 bootstrap 成功认定旧文件已更新：先查看本地改动，再对照 `assets/pipeline/` 合并对应文件；不要覆盖用户改动。升级凭据读取时同时合并 `qwen.ts` 与 `project-models.ts`；新模板只读项目模型库，不再依赖全局 settings。核对 `materials.ts`／`preflight.ts`、`workflow.ts` 的材料检查阶段、`prepare.ts` 的实际材料路径、音频质量门禁、`publish-copy.ts` 的公开字段选择、`project.ts` 的 `judgeCues`／`clipSeeds`，并保持原稿字幕、有限码率与完整事实不变。游戏导出还需包含公开 `ruleCard`；旧导出缺失时重新导出，不能让模型凭印象补规则。

## 运行环境

使用目标项目的 Node/tsx 和锁文件；本次验证为 Node 24.18。需要 FFmpeg / FFprobe 在 PATH 中，也可设置 `FFMPEG_PATH`、`FFPROBE_PATH`。画面依赖 `@napi-rs/canvas@0.1.100`，缺少时通过目标项目的包管理器安装。

字体不随技能包分发。Windows 的 `fonts.ts` 优先查找本机 Noto 中日韩字体，缺失时按文件中的候选顺序回退至系统字体；ASS 字幕也需要 FFmpeg 能解析相应字体。使用者应确认本机字体及其授权适用于发行，再看横竖字幕抽帧。其他系统先按 `fonts.ts` 适配已授权字体并检查回退报告，不能只凭程序退出成功判断文字正确。字体变化会触发字幕与画面重建。

## 文件分工

| 程序 | 输入 → 输出 |
| --- | --- |
| workflow.ts | 最新已结束房间/指定 ID → 材料准备、检查及后续视频流水线；`--tts-model` 自动选择 TTS 端点、凭据环境和兼容音色；解说写作、封面和文案由制作者完成 |
| export-video.ts / player-video.ts | 指定席位 → `projectSeat` 权限投影、去除终局 `review`、仅保留本人身份的独立视频记录 |
| prepare.ts / narration.ts | 原始剪辑稿 → 法官材料、解说模板、声音表、plan.json；制作 AI 仍须实际创作解说 |
| materials.ts / preflight.ts | 实际解说稿、声音表与源记录 → 配音前检查、output/materials-check.json；不调用外部服务 |
| publish-copy.ts / publication-materials.ts | 定稿文案与公开字段同步；逐版绑定可见看点、标题、生图提示词、封面及审核，不判断艺术质量 |
| hosting.ts | 原事实锚点 → 法官流程与实际选择者的席位配音 |
| integrity.ts | TTS 之前拒绝改写玩家原话、伪造朗读文字或没有对应实际动作的角色配音 |
| editorial.ts | 按 sourceSeq 应用法官编辑，保护玩家原话和完整事实 |
| tts.ts / tts-types.ts | 可选择的服务商入口与统一 WAV/时间戳契约 |
| qwen.ts / synthesize.ts | Qwen 协议适配与通用的多段合成调度 |
| audio-cache.ts | 显式指定缓存目录 → 仅复用完整请求键相同的音频与元数据 |
| audio-inspection.ts / audit-audio.ts | 原始 PCM → 非零平段、削波、静音及时间戳检查，定位报告和试听片段 |
| review-audio.ts / asr-comparison.ts | 规范化同一原音 → 按所选路线独立识别、原稿比较与缓存 |
| audio-alignment.ts / import-audio-alignment.ts | 核实独立转写与真实词边界，创建绑定原音/原稿/响应的 sidecar；不覆盖原 TTS 元数据 |
| repair-audio.ts | 异常报告／显式选择 → 有限次新种子重配、备份、质量通过后替换及可选重建成片 |
| project.ts | 路径、类型、原文分段、号码读法、按法官 cue 选择已审核的连读／语速配置 |
| audio.ts / timeline.ts | 实际 PCM → 规范音轨、字幕、绝对帧时间轴 |
| replay.ts | 真实事实前缀 → 当前存活、身份、警徽、竞选、胜负 |
| scene.ts | 纯回放状态+已有素材 → 一段无损 PNG 场景底图 |
| geometry.ts / speaker.ts | 画面共享坐标、获准的座位与身份、法官／上帝标签及来源标记 |
| palette.ts / rule-cards.ts / rule-strip.ts | 昼夜主题、公共规则与原版滚动规则栏 |
| production.ts / deliver-edition.ts | 读取本局版本清单，按授权视角选源、复用原音、渲染、核验成片与字幕并转存四件素材 |
| master-audio.ts / player-audio-provenance.ts | 匹配同事件、同席位的真实原音与词时，记录并复核来源 |
| publication-materials.ts | 绑定本版看点、定稿标题、实际生图提示词、封面与审阅 |
| encoding.ts / render.ts | upload/compact 编码配置+PNG 底图+真实配音+字幕 → 分段视频、章节、复制视频流的最终整片 |
| preview.ts | 已完成片段 → 非连续预览和四类抽帧 |
| verify.ts | 源记录+成片 → 原话、事实、媒体时长核对 |
| metrics.ts | 运行中的编码 → 整卡资源采样 |
| compress.ts | 用户指定的已有旧文件 → 独立压缩文件；不在默认制作流程中 |
| sample.ts / verify-sample.ts | 明确的选段清单 → 独立样品与原话/时序/媒体检查 |

### 单玩家历史视角

`workflow.ts --player-seat=N` 导出前调用 `buildPlayerVideo`；它通过 `projectSeat` 取该座位与公开事件，排除全知终局 `review`，再构造只包含本人真实身份的 cast，其余座位角色统一为 `unknown`。公共 `ruleCard` 和不含座位归属的公开身份组成仍保留，因此单玩家画面可以显示所有公共技能。授权可见的查验结果、狼队密谈和其他私密原话仍保留在事件流中；它们不改变其他座位的身份标签。不能用终局 `review`、当前状态或 `knownIdentities` 回填早先画面。`project.ts` 会按当前存档重建投影并与导出逐项比较，`verify.ts` 再检查没有私密越权或真实身份泄漏；不要以改摘要、重用旧导出或复制上帝视角缓存绕过这些检查。操作、审核和样片规则见[单玩家视角制作](player-view.md)。

`workflow.ts` 用参数数组启动子进程，设置 cwd 和本次房间环境变量，不拼接 shell 字符串。每个阶段成功后写检查点；出错停止，保留前面产物。新程序也应保持这个接口，方便低成本模型直接运行而不重新手写整套流程。

按[主流程](../SKILL.md)和[音频核对操作指南](local-asr.md)选择音频审计、可选独立识别与真实词时路线。缺可靠字词边界时停止并按当前支持的对齐方式处理，不能估时或将未执行的识别声称通过。准备与材料检查不启动识别或下载模型。

## 核心数据契约

```typescript
// 源事实不受法官删句影响。
type Fact = { sourceSeq: number; day: number; phase: string;
  type: string; audience: 'public' | number[]; data: Record<string, unknown> };

// 玩家语音片段保留源事件和原文；朗读文本另存。
type Clip = { id: string; sourceSeq: number; voiceKey: string; seat?: number;
  text: string; spokenText: string; part: number; parts: number; audioFile: string };

// 以实际声音长度驱动时间，动画使用局部时间。
type TimedClip = Clip & { startFrame: number; frames: number;
  audioDuration: number; captions: {text: string; start: number; end: number}[] };
```

24kHz / 30fps 对应每帧 800 个样本。用真实样本数加编辑停顿后向上补齐整帧，把补齐的静音写进主音轨。这样逐段拼接不会累计音画误差。

`timeline.ts` 的 `sourceCaptionWords` 用已提交朗读稿生成字幕文字，并保留服务商的实际字词时间。服务商标签与原稿存在字形差异时写入 `caption-audit.json`；增删字导致无法对应时停止，不能均分时长或编造时间。`verify.ts` 和 `verify-sample.ts` 再检查字幕正文与朗读稿一致，避免同音错字只在成片里暴露。

原话中的 `+`、`≥`、`>` 等符号可能由服务商读为“加”“大于等于”“大于”。程序只对这些明确读法做确定性映射，把一个符号所跨的真实词时间首尾合并，字幕仍保留原符号；不按字符数插值。其他漏字或增字仍停止并做真实对齐。

## Qwen 适配器要点

通用接入与修改步骤见 [批量 TTS](tts-batch.md)；不要通过替换 Qwen 端点假装兼容所有服务商。

- Token Plan 端点：`https://token-plan.maas.qianwenaiapi.com/api/v1/services/audio/tts/SpeechSynthesizer`。
- 模型选择通过 `workflow.ts --tts-model=qwen-audio-3.1-tts-flash|qwen-audio-3.0-tts-plus` 进入注册表。注册表同时决定端点、凭据环境和兼容系统音色；3.0 未显式选择时继续使用 `projectQwenTokenPlanKey()` 回退，不因 3.1 路由配置误设为 explicit。
- 当前 Token Plan 默认端点用于 `qwen-audio-3.0-tts-plus`；3.1 Flash 使用已验证的 DashScope TTS 端点和 `DASHSCOPE_API_KEY`。两条路线不会静默互换计费凭据。
- 请求使用 `input.instruction`（单数）、`word_timestamp_enabled: true` 和 SSE。音色必须属于当前模型。
- SSE 按空行分事件，不按每一行独立 JSON 解析；实际响应可包含多行 JSON。收集句子、字词时间和完成事件，完成后下载完整 WAV。
- 下载媒体时不向存储域名转发 API Key；不把带签名 URL、音频 base64 或密钥打印到上下文。
- 提供方 WAV 可能保留流式长度头。读实际 PCM，再写规范头和实际长度，避免编码器误报损坏或时长。
- 缓存键包括实际端点、模型、原朗读文本、音色、指令、语速、采样率、种子。音频和元数据完整一致才复用，临时文件成功后原子重命名；切换模型或端点不会误命中旧音频。
- 鉴权、额度、429 等停止批次；普通片段失败有限次重试。恢复时重新运行同一命令，只补缺失片段。

官方接口与模型变化时查 [Token Plan 接入](https://platform.qianwenai.com/docs/token-plan/best-practices/multimodal-generation)、[TTS API](https://platform.qianwenai.com/docs/api-reference/speech-synthesis/qwen-audio-tts/http-api)、[音色清单](https://platform.qianwenai.com/docs/developer-guides/speech/voice-list/qwen-audio-tts)。无需每次重新抓取几百个音色；预置音色有效时直接复用。

## 渲染与恢复

用现有背景、透明桌面和 4×3 人物图集构建场景。战报版席号与获准身份固定在头像底边；身份牌和技能效果使用生成美术，战报按阶段分组，不遮挡场景，夜景保留原色。水平发言的原话在桌心同步显示一条，取消整幅底栏；`legacy` 保留原规则栏与底栏。画面不连接实时房间，不提交游戏行动。

底图以 PNG 保存；画面变化更新相应版本或内容指纹，字幕位置变化重跑时间轴以更新逐段 ASS，随后重渲，配音缓存仍可复用。改变编码配置或源画面时使用新的导出目录，避免旧片段与新成片混用。

完整片复用解码后的静态底图，再叠加真实声波与字幕。新版人物、昼夜及章节切换均硬切。每段视频保持相同分辨率、帧率与像素格式，最终合并复制视频流并统一编码 AAC，避免逐段音频编码延迟，也不对完整视频进行第二次有损重编码。

竖屏完整片、样片、精选及剪辑版也在滤镜中循环已解码的底图。完整片、样片和竖屏剪辑的玩家发言以直通 Alpha 的 RGBA 传送声波，旧选段精选继续在 `rings/` 生成 PNG 序列。转存时对 staging 中的实际成片和字幕核对 SHA-256，对实际成片逐包测量码率。

若要移除房间号页脚或修复模糊画面，应修改场景源并在新导出目录重渲染，引用原项目已核验的 WAV 与元数据。不要用 `delogo` 或 `compress.ts` 再编码已交付的整片；新的代码不会自动修复已经上传到 YouTube 的视频。

缓存要关联底图、字幕、配音缓存键、编码参数和帧数。改一个声音或一条法官话，仅重做相关片段与最终合并；不重新运行游戏。

流程衔接和上帝点评保留原事件 `sourceSeq`，用独立 `presentationKey` 生成片段 ID。流程询问使用 `replayThrough=sourceSeq-1`，避免提前公布结果；`after` 点评使用该结果的 `sourceSeq`，不得添加假事实。玩家原话验证跳过这些非原话片段，实际选中的玩家段仍必须逐字匹配。

## 验收边界

按[主流程](../SKILL.md)验收最终交付物及受影响的视角、时间轴和画面；未覆盖项如实记录。不要为了验证重复请求整局配音。
