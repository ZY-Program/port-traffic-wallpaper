# 浏览器验收

在仓库根目录构建后执行 `node tests/browser/accept.mjs dist/wallpaper`。需要 Node 22.11+ 及 Chrome、Edge 或本地 Playwright Chromium。也可将 `NETSTAT_BROWSER` 指向指定的 Chromium 可执行文件。脚本读取 `project.json` 并直接打开 `file:` 入口，检查相对资源加载、页面错误和交互。不要启动助手或外部服务器来运行这项检查。

测试只启动自己的无头实例，分配临时浏览器目录和动态端口，退出时关闭进程并清理该目录。页面初始化前用合成 WebSocket 替换网络输入，并禁用页面 fetch。测试不点击增强模式开关，不启动 ETW，不读取本机连接或浏览器历史。

* 固定 1440 × 900 视口，核对末端 65535 对应的 63488–65535 和 65472–65535 两层范围。全局流量故意设置为目标端口流量的两倍，能分辨 HUD 是否误用了总速率。
* 在悬停的最后一行采样两次，检查上半部青色、下半部紫色及像素位置变化。颜色断言不依赖应用常量。对照时可在临时副本中互换 RX/TX 颜色，测试应该报错。
* 点击查看合成进程和远端，Esc 关闭详情、右键退一级、Esc 回顶层。模拟断开后等待 OFFLINE 和 LIVE，核对恰好创建一次新连接。

`artifacts/browser/waves.png` 和 `artifacts/browser/detail.png` 便于定位视觉回归。可把最后一个参数换成另一份可直接从磁盘打开的壁纸产物，在两版之间复用同一套预期。该检查没有覆盖 Wallpaper Engine 宿主、真实网卡或 Windows 权限提示。
