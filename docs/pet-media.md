---
status: active
kind: manual
last_verified: 2026-12-10
owner: gently
scope: 宠物多素材类型（GIF / APNG / 动态 WebP）的包结构、字段语义与限制
tldr: sprite 只是素材的一种；1.1 起一个动画可以绑定一个 GIF/APNG/WebP 文件。一个文件对应一个动画，`frames=1`、`frameMs` 是逻辑时长；单素材 ≤8 MiB，整包 ≤16 MiB；look 与逐像素命中仍只属于 sprite。
---

# 宠物多素材（GIF / APNG / 动态 WebP）

> 包基础结构、行为表、sprite 图集见 [`pet-package.md`](pet-package.md)。
> 实现与命令见 [`contracts/pet-core-api.md`](contracts/pet-core-api.md)。

## 1. 包结构

```text
my-gif-pet/
  pet.json
  idle.gif
  click.gif
```

`pet.json`（最小可用）：

```json
{
  "id": "my-gif-pet",
  "name": "GIF 小宠",
  "version": "1.0.0",
  "minPetCoreVersion": "1.1.0",
  "assets": [
    {"file": "idle.gif", "kind": "gif"},
    {"file": "click.gif", "kind": "gif"}
  ],
  "animations": [
    {"name": "idle", "frames": 1, "frameMs": 1200, "loop": true,
     "media": {"file": "idle.gif", "loop": true}},
    {"name": "clicked", "frames": 1, "frameMs": 600, "loop": false,
     "media": {"file": "click.gif", "loop": false}}
  ],
  "behaviors": [
    {"when": {"kind": "clicked"},
     "then": {"kind": "play", "animation": "clicked", "interrupt": true},
     "cooldownMs": 400},
    {"when": {"kind": "idle"}, "then": {"kind": "play", "animation": "idle"}}
  ]
}
```

sprite 与媒体可以混合：部分动画走 `atlas + row`，部分动画写 `media`。

## 2. 字段规则

| 字段 | 规则 |
|---|---|
| `assets[].file` | 包内纯文件名；不能含 `/`、`\`、`..` |
| `assets[].kind` | `gif` / `apng` / `webp`；**不写 `sprite`**（sprite 用 `atlas`） |
| `animations[].media.file` | 必须出现在 `assets` 里 |
| `animations[].frames` | media 动画必须为 **1**（媒体自己播放） |
| `animations[].frameMs` | **逻辑时长**：核心用它算切换/打断，不是 GIF 的真实时长 |
| `media.loop` | 不写就跟随动画 `loop` |
| `media.playbackRate` | 0.1–4.0；v1 的 GIF/APNG/WebP 忽略 |
| `fit` | 先按宠物显示高度适配，再乘 `fit.scale`；`offsetX/Y` 为显示像素微调 |
| `motion` | 与 sprite 相同；media 动画也可以声明 `walk` |
| `lookRows` | **只允许 sprite**；media + lookRows → `pet.invalid_package` |
| `atlasLayout` | 只描述 sprite；纯 media 包写它 → 拒绝 |

## 3. 限制

- 一个动画对应一个媒体文件；**不支持从一个 GIF 内部切帧段**（需要作者先拆文件）。
- 非 sprite 的点击命中是**外接矩形**，不是逐像素 alpha。
- 视频（WebM/MP4）**v1 不支持**；`kind:"video"` 会明确报错，schema 预留。
- 单素材 ≤ 8 MiB，整包 ≤ 16 MiB。
- 旧核心遇到多媒体包：通过 `minPetCoreVersion` 拒绝（不静默画错）。

## 4. 命令

| 能力 | 命令 |
|---|---|
| 安装 | `pet.install{spec, atlas?, assets?}`；`assets` 为 `[{file, kind, dataBase64}]` |
| 读取 | `pet.assets{id}` → `{files:[{file, kind, dataBase64}]}`；`pet.atlas` 保留 sprite 兼容 |
| 校验 | `pet.validate{spec, assets?}`，**无副作用**；缺素材只给警告 |
| 导出 | `pet.export{dir, spec, assets?, overwrite?}`，写 `<dir>/<id>/pet.json` + 素材 |

## 5. 渲染边界

- sprite：`atlas + row`，逐像素 alpha 命中；
- GIF/APNG/WebP：原生 `<img>` 播放；切换动画时显示对应文件；
- 混合包：按当前动画选择 sprite 或媒体图层；
- 非 sprite 的 `Frame.frame` 固定为 0（核心只负责状态机，媒体自己计时）。
