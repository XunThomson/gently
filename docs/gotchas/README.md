# GOTCHAS 索引

> 只带路。改条目后跑 `pnpm docs:index`。

<!-- routes:start -->
| 领域 | 什么时候读 | 关键词 |
|---|---|---|
| [Tauri](tauri.md) | 事件 / 窗口 / 命令 / ACL | emit, 事件名, capabilities |
| [Windows](windows.md) | 构建 / 权限 / WebView2 | 拒绝访问, Low, WebView2 |
| [Android](android.md) | 真机 / WebView / 返回键 | 白屏, reload, 前台服务 |
| [播放](playback.md) | 无声 / 进度 / 恢复 | 没声音, play() 卡住, 302 |
| [宠物](pet.md) | 窗口 / 动画 / 穿透 | 透明窗口, 穿透, 拖不动 |
| [UI](ui.md) | 布局 / 浮层 / 移动端 | 浮层, fixed, backdrop-filter |
| [构建与工具](build.md) | 出包 / 脚本 / cargo | custom-protocol, cargo, 截图 |
<!-- routes:end -->

## 全局高频

<!-- hot:start -->
- [G02](tauri.md#g02) Tauri 事件名带点号会整条丢失
- [G30](tauri.md#g30) 新增 Tauri 窗口必须写进 capabilities/default.json
- [G74](android.md#g74) 安卓 `tauri android build --debug` 默认仍是 dev 包：reload 后白屏
<!-- hot:end -->
