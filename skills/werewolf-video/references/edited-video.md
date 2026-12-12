# 从审定的剪辑稿制作横竖屏成片

上帝和单玩家视角都可以按稿剪辑。每个故事按用户要求确定时长，横竖版用同一套已审稿件和声音，各自验收布局。剪辑程序单版最长 720 秒。单独制作剪辑时只准备本版授权原音；上帝完整版也在制作清单内时优先复用它。完整竖屏见[竖屏指南](vertical-highlights.md)。项目片段的原音控制按[声线导演与逐句核验](voice-directing.md)；本页 `synthesize-narration` job 继续使用下述 `delivery` 字段，不读项目的 `voice-controls.json`。

## 选择和写作

制作 agent 阅读 `source.json`、`script.json`、`clips.json` 对应事件与原话，听原音并分别写高光和精华。先确定每版的故事问题和结局，再选必要的起因、对立、回应和结果；节奏可精简重复，但不能让删去的上下文改变原意。旁白解释已发生事实，不虚构动机或冒充玩家发言。故事卡只概括已发生的状态，不提前揭晓。选段严格沿源顺序、不重复；准确引用所选源片段的连续 `spokenText` 并保留原标点；授权上帝视角可引用已有上帝解说原音，不能将其冒充玩家原话。原片含私人信息时仅用于授权的上帝视角。完整片写作及法官取舍见[解说](commentary.md)和[剪辑](editing.md)。

完整稿由制作 agent 核对事实和原话；高光、精华等节选稿由独立 reviewer 分别审事实、原话、缺省上下文的影响、节奏与解说，记录所审稿件及版本，修改后重新审核。只有真实审核完成才标记通过。程序机械校验不证明叙事、听感或事实解释已审。

## 编译选段

在忽略目录保存每版独立稿件与编译 job；路径相对于 job JSON 所在目录。稿件可为条目数组，或 `{ "roomId": "...", "title": "...", "theme": "...", "items": [...] }`；房间与主题须匹配源项目。每个条目有唯一 `id`：

- 原音：`kind: "source"`、`sourceClipId` 或唯一 `sourceSeq`、逐字 `quote`、选择理由 `reason`；同一句重复出现时用从 1 起的 `occurrence` 指定。
- 新解说：`kind: "narration"`、`text`、锚定已发生事件的 `afterSourceSeq`。
- 两类均可有 `storyCard`：`headline` 最多 100 字符，可选 `detail` 最多 180 字符、`focusSeats` 最多 3 个不重复的真实座位。

编译 job 包含 `sourceProject`、`manuscript`、`output`，可选 `reviewFile`。独立 reviewer 完成真实审阅后可写 `{ "approved": true, "manuscriptSha256": "稿件文件字节的 SHA-256 小写值" }`，或用 `{ "status": "approved", "checks": { "版本名": { "sha256": "稿件文件字节的 SHA-256 小写值" } } }`；用 `Get-FileHash -Algorithm SHA256 -LiteralPath 稿件路径` 核对。没有审核文件会输出 `reviewed: false`，不能用于渲染。先用 `--check-only` 检查而不写输出，再编译：

```powershell
node node_modules/tsx/dist/cli.mjs scripts/video/compile-edit.ts --job=编辑编译任务.json --check-only
node node_modules/tsx/dist/cli.mjs scripts/video/compile-edit.ts --job=编辑编译任务.json
```

单玩家审阅人按本席当时的可见内容核对引语、旁白和故事卡。审稿记录还须绑定 playerSeat、源项目 source.json 的 sourceSha256 及 visibleFactsOnly，稿件变更后重新审阅。

编译器由当前原话、真实有效词时和音频派生 `wordStart`、`wordEnd`、`audioSha256`、源哈希和主题。检查输出 selection 和 reviewer 记录是否绑定当前内容。原话找不到、重复不唯一、词边界无法可靠映射、乱序或来源变化时回稿件和音频解决；不能凭估时手填词索引或绕过审核。

## 旁白合成与可选独立识别

制作 agent 在审核后创建旁白 job，以下路径相对于该 JSON 文件，示例仅说明结构；实际音色、模型与路线须核实兼容并已有授权：

```json
{
  "sourceProject": "source-project",
  "outputDir": "narration-audio",
  "scripts": [{ "id": "highlight", "scriptFile": "highlight-selection.json" }, { "id": "condensed", "scriptFile": "condensed-selection.json" }],
  "tts": { "route": "token-plan", "model": "qwen-audio-3.1-tts-flash", "voice": "兼容该模型的实际音色", "locale": "en", "rate": 1, "instruction": "", "apiKeyEnv": "可选的凭据环境变量名" },
  "asr": { "enabled": true, "provider": "qwen-token-plan", "aliasesFile": "已核对的别名.json" }
}
```

`apiKeyEnv` 和整个 `asr` 可省略；仅在需要且授权独立识别时配置 ASR，`aliasesFile` 也可省略。`route` 只接受 `token-plan` 或 `dashscope`，DashScope 默认读 `DASHSCOPE_API_KEY`，Token Plan 默认读项目凭据；指定 `apiKeyEnv` 则读该环境变量。凭据不写入 JSON。旁白条目可选 `delivery: { "tag": "标签" }` 或 `delivery: { "segments": [{ "text": "原文片段", "tag": "标签" }] }`；segments 文本拼接必须与原文完全一致。每次请求仍是完整句或自然段；标签和情绪先按实际模型能力试音，不添加凭空内容。

```powershell
node node_modules/tsx/dist/cli.mjs scripts/video/synthesize-narration.ts --job=旁白任务.json --check-only
node node_modules/tsx/dist/cli.mjs scripts/video/synthesize-narration.ts --job=旁白任务.json
```

先看 `--check-only` 输出每段 `cached` 或 `pending` 与凭据提示；它不调用服务，也不证明 ASR 就绪。确认将外发的文本及费用路线已授权后执行第二条。每版在 `outputDir/脚本ID/` 生成 WAV、元数据与 `narration-manifest.json`；缓存由端点、模型、声音、文本及参数绑定。缓存异常会保留并停止以供检查。启用 ASR 后差异产生 `needs-review`，对照原音及原文，确认别名后恢复；真实词时不足则按[音频核对](local-asr.md)处理。实际文字、对齐和听感分别记录，切勿把转写通过当作听审通过。

## 横屏二维角色动画

已结束的中文上帝视角精华可在 `stage` 文件里设置 `cel`。制作时先核对原画、配音与对局事实。用原画序列呈现重心和朝向的变化，同一动作里保持手、肩膀、躯干和衣服的运动连贯。交接、触镜等动作还可以单独绘制道具和手臂，按同一个接触时间控制各层。建议先固定机位看动作，再决定推拉和切镜。

```json
{
  "cel": { "album": "立绘动作.json" }
}
```

- 省略 `cuts` 时自动选择发言人、同场角色和动作镜头，并显示席位。短剧模式用 `cel.cuts` 逐条指定 `{id,seats,shots}`，顺序与已审剪辑稿一致。首镜从第 0 帧开始，`shots` 示例为 `[{"at":0,"view":"face","focus":3},{"at":24,"view":"hands","push":0.12}]`。镜头支持 wide、pair、face、reaction、eyes、hands、over、profile。可选推拉量 `push` 在 ±0.4 以内。舞台按 30 帧每秒计时，镜头切换延续片段内的动作时间。
- 图册中的 `images` 把素材名映射到相对图册的文件路径。按席位准备 `portraits`，在 `actions` 中按事件类型或类型与出镜顺序准备专用动作，例如 `badge.transfer-3-8`。近景可以按事件和焦点指定表演，如 `speech@8`。请根据本局实际出镜席位制作相应的角色和动作，素材和配音保存在本地制作目录。
- 每个场景以 1672 × 940.5 的逻辑坐标构图，提供背景名 `backdrop`、按席位给出的焦点 `focus` 和从后往前排列的 `layers`。可用 `contact` 指定手部特写中心。图层内部使用素材的像素坐标。`at` 依次指定横移、纵移和倍率，负倍率会左右翻转。
- 连续原画使用 `strip`，从 0 开始逐行编号。使用透明 PNG 时省略 `matte`，深蓝纯色底的暖色人物可尝试 `"matte":"navy"`，需检查深色衣物和发丝。每个 `keys` 条目从 `at` 帧起整张替换角色，保持至下一张。可对每帧提供左右嘴角的像素坐标 `lips`，以 `seat` 匹配本席音量和字级时间，控制嘴部开合。下例是一张两格原画的图册。

```json
{
  "images": { "hall": "议事厅.png", "turn": "转身.png" },
  "portraits": {
    "3": {
      "backdrop": "hall",
      "focus": { "3": [500, 350] },
      "layers": [{
        "art": "turn",
        "at": [0, 0, 2.2],
        "strip": {
          "columns": 2, "rows": 1, "seat": 3,
          "keys": [
            { "at": 0, "art": "turn", "cell": 0, "lips": [223, 247, 244, 250] },
            { "at": 4, "art": "turn", "cell": 1, "lips": [233, 220, 261, 223] }
          ]
        }
      }]
    }
  },
  "actions": {}
}
```

单独运动的图层可用 `mask` 指定 SVG 路径，`pivot` 指定旋转中心。`motion` 每项为 `[进度,横移,纵移,顺时针角度]`，进度从 0 到 1 严格递增。`children` 在父层变换后绘制，例如流苏跟随警徽并带有自己的摆动。图册、原图和渲染代码均参与缓存校验。省略整个 `stage` 字段即可使用原制作流程。

## 横屏三维角色动画

在制作清单的中文上帝视角横屏 `edit` 版本中添加 `"stage": "舞台.json"`。只接受已结束的 4 至 12 人对局，剪辑上限 720 秒。每版只选一种渲染方式，省略 `stage` 和 `storyboard` 仍走常规剪辑。渲染前沿用同一份剪辑审阅和原音核验。首次试用建议为同一个 `cut` 新增两个版本，各自引用一个舞台文件。

- 自动导播用 `{}` 即可。程序按已选片段的席位、阶段、发言、警徽移交和查验等事件切镜。原音驱动下颌，眨眼、手势和道具逐帧计算。人物外形按座位使用内置古风造型。
- 短剧需要给每个片段安排出场顺序和机位。下面是只含 `line-1` 一个片段、左边三号把警徽交给右边八号的示例。警徽归属由原局记录决定。

```json
{
  "direction": [
    {
      "id": "line-1",
      "seats": [3, 8],
      "shots": [
        { "at": 0, "eye": [-0.5, 1.8, 4], "aim": [0, 1.6, 0.1], "fov": 40,
          "endEye": [0.3, 1.7, 3.6], "endAim": [0.12, 1.65, 0.1] }
      ]
    }
  ]
}
```

`direction` 逐项匹配已审片段的 ID 和顺序。每场一至两人，必须包含发言人。警徽移交按交出者、接收者排序，查验和用药按行动者、目标排序。`at` 为相对片段起点的整数帧，首镜从 0 开始，之后严格递增。每秒 30 帧，Y 轴向上，人物面向正 Z，头部高度约 1.87。单人站在中央，双人横坐标约为 ±1.05。`eye` 是机位，`aim` 是瞄准点，可给出镜末坐标平滑运镜。`fov` 为 16 到 75 度的垂直视场角，`roll` 可选，单位为弧度。

两种舞台都可选填 `"music": "配乐.wav"`，路径相对舞台文件。使用 24 kHz 单声道 16 位 PCM，精确匹配包含动作停留的总帧数，每帧 800 个采样。可先不加配乐渲染，按 `output/verification.json` 中的 `sampleCount` 配乐。画面由三维网格和着色器离屏渲染，字幕由项目字体绘制，封面单独交付。

除现有 Node、FFmpeg 和字体依赖外，仅此模式需要能建立独立 OpenGL 3.3 上下文的环境和 Python。可用 `python -m pip install numpy moderngl` 安装依赖，必要时用 `VIDEO_PYTHON` 指定解释器。已在 Windows、Python 3.13、NumPy 2.1.2 和 ModernGL 5.13 上验证。跨机制作时一并复制舞台文件与可选配乐。

## 横屏插画分镜

中文上帝视角的已结束对局可在横屏 `edit` 版本里加 `"storyboard": "分镜.json"`。该项可省略，普通剪辑仍使用现有布局。制作清单中的路径相对清单解析，低层渲染 job 中的路径相对 job 解析。分镜里的本地图片和配乐路径均相对分镜文件。下例展示如何给一段已审原话安排两个镜头。

```json
{
  "images": { "hall": "art/议事厅.png", "cast": "art/双人立绘.png", "close": "art/递徽.png" },
  "portraits": {
    "1": { "image": "cast", "column": 0, "columns": 2 },
    "2": { "image": "cast", "column": 1, "columns": 2 }
  },
  "scenes": [
    { "id": "speech-a", "hold": 12, "shots": [
      { "at": 0, "mode": "split", "seats": [1, 2] },
      { "at": 90, "mode": "art", "image": "close", "zoom": 1.1, "x": 0.5, "y": 0.4 }
    ] }
  ]
}
```

- 在实际分镜中给每个座位配置立绘。横向等宽分栏从 0 计，单张图用 0 和 1。首选竖版半身像，眼睛在上三分之一处。必需的 `hall` 和叙事插画使用横版图。授权范围、身份和角色资料沿用上帝视角记录。
- `scenes` 与已审稿件逐项同序、同 ID。一秒 30 帧，`at` 从该段开头算，首镜为 0，后续镜头严格递增。`hold` 在原有尾部留白后额外停留 0 到 300 帧，保留原话的时间对齐。整版至多 720 秒。用 `edited-video.ts --job=… --validate-only` 核实总帧数。
- `solo` 取一个座位，`split` 取两个，`cast` 取二至五个，均用 `seats` 排列。`title` 展示已审故事卡。`art` 用 `image` 指向自备插画，`zoom` 范围为 1 到 3，`x`、`y` 从 0 到 1 指定取景位置。可用 `glint` 对图中物件加一束光，`x`、`y` 是原图中的归一化坐标，`at` 相对当前镜头计帧。`caption` 可取 `headline`、`detail` 或 `both`，只使用稿件中已审的文字。
- `vote` 用于两名候选人中一名被放逐的计票段，从第 0 帧开始，读取实际票数、警长和弃票记录。`badge` 展示截至本段已发生的移交，终局读取真实胜方。成片需复核身份、受赠人与开票顺序。
- 可在分镜顶层设置 `score`，使用已获授权、含片尾淡出的单声道 24 kHz PCM16 WAV，总采样数等于总帧数乘以 800。先不带配乐预检时长，确认分镜后再按帧配乐。验收时检查全片对话、字幕和配乐的相对响度。分镜、插画和配乐的变化会使旧渲染失效。

## 选择、渲染与验收

每一版及格式使用独立输出目录；源项目与输出不能互相包含。编辑 job JSON 使用 `sourceProject`、`selection`、`narrationManifest`、`outputDir`、`format`（`vertical` 或 `horizontal`）、`encoder`（`cpu` 或 `gpu`），路径相对 job 文件。精华两个 job 指向同一 selection 与旁白 manifest，输出目录和格式不同。改变编码或画面源时另建输出目录，并复用已核验的配音，不重新合成。先 `--validate-only`，成功会输出 `validated`、`frames`、`durationSeconds`；然后运行正式命令：

```powershell
node node_modules/tsx/dist/cli.mjs scripts/video/edited-video.ts --job=渲染任务.json --validate-only
node node_modules/tsx/dist/cli.mjs scripts/video/edited-video.ts --job=渲染任务.json
```

也可使用旧的直接参数 `--source-project=路径 --selection=路径 --narration-manifest=路径 --output-dir=路径 --format=vertical|horizontal --encoder=cpu|gpu`。成功后检查 `output/highlights-vertical.mp4` 或 `output/highlights-horizontal.mp4`、`subtitles.srt`、`source-map.json` 和 `verification.json`。输出 1080×1920 或 1920×1080、30fps；`verification.json` 的 `subjectiveListening` 初始为 `not-checked`。身份相同且片段缓存哈希有效才复用；输入或设置变更用新目录。编码报错检查日志及编码器，不能将 GPU 失败当作成功。

新版人物、昼夜及章节边界均使用硬切。验收时抽取切点前后连续帧，逐帧检查字幕小字、徽章和细边缘，再播放确认切换节奏。连续抽帧命令见[画面转场与清晰度检查](compression.md#画面转场与清晰度检查)。

对每种格式逐镜抽帧并完整播放，检查字幕断句、遮挡、画面、角色、票型、故事卡和转场，再单独听审。reviewer 核验故事，检查结果及未检查项各自记录。画面或内容缺陷修正后重新审阅与验证；没有可靠对齐则停止。各交付版本按目标语言、实际视角和本版可见看点准备标题、简介及由生图模型连同短标题一起生成的封面；竖屏画面不加固定“节选”标签，按[主流程](../SKILL.md)校验和交付；渲染进行时不得清理。
