# Port Traffic Wallpaper

在 Windows 桌面上实时查看 65,536 个本地端口的网络活动。开启 ETW 后，从总览点击三次就能找到单个端口的进程和连接。

![生产壁纸的实际界面：从端口总览下钻至 50000 详情，再逐级返回](docs/PortTraffic.gif)

**青色 → 接收 (RX)**　·　**紫色 ← 发送 (TX)**

*动图直接录制正式壁纸页面，画面只包含壁纸自身 UI；展示流量为本地演示数据。*

## 快速开始

在 **Windows x64** 上运行。可以直接用浏览器打开，也可以导入 Wallpaper Engine。

1. **获取运行包。** 登录 GitHub，在 [Windows 构建记录](https://github.com/ZY-Program/port-traffic-wallpaper/actions/workflows/windows.yml) 中打开一次成功的构建，从 **Artifacts** 下载 `verified-netstat-win-x64`。解压后找到 `Netstat-win-x64-*.zip`，再完整解压到新目录。包内已包含 .NET 运行时。
2. **启动本机助手。** 双击解压目录中的 `start-helper.bat`，保持终端窗口打开。默认使用普通权限。
3. **打开壁纸。** 双击 `wallpaper/index.html`。使用 Wallpaper Engine 时，新建 Web 项目并选择同一文件，保留旁边的 `project.json` 和 `assets/`。左下角出现 `LIVE`、网卡名和收发速率后，就可以开始查看流量。

已有源码？可以直接[从源码运行](#从源码运行)。

## 从总览找到一个端口

**悬停**会展开一行。左下角的 `RANGE` 是当前画面的端口范围，`HOVER` 是指针所在行的范围。移开指针后，收发速率恢复为整张网卡的总速率。

动图先下钻到 `16384–18431` 并按 `Esc` 回到总览，再进入 `49152–51199`、`49984–50047`，最后打开端口 `50000`。按 `Esc` 退出详情后继续按两次，真实展示 leaf→middle→top 的 camera zoom return；返回时相邻管道会跟随选中范围缩放，稳定后恢复原位置。要找到本地端口 **50000**，看着 `HOVER` 依次点击下面三行。

| 当前画面 | 点击这一行 | 点击后看到什么 |
| --- | --- | --- |
| 总览 · 每行 2,048 个端口 | `49152–51199` | 该范围分成 32 行，每行 64 个端口 |
| 端口段 · 每行 64 个端口 | `49984–50047` | 64 个独立端口，悬停时上半行显示接收，下半行显示发送 |
| 单端口 · 每行 1 个端口 | `50000` | 端口详情。演示中 `Demo Server` 有两条 TCP 连接，合计接收 3.25 MB/s |

**右键或 `Esc` 每次返回一级。** 在详情页按一次会回到 64 个端口的列表。

## 哪些数据是实测的？

两种模式都从网卡计数器读取总速率。要查看某个端口的实际收发速率，点右下角开关并确认 Windows UAC 提示，等到显示 **`ETW LIVE`**。

| 数据 | 标准模式（默认） | ETW 增强模式 |
| --- | --- | --- |
| 悬停时的收发速率 | 按该行的连接和绑定数量占比估算 | 汇总该行各端口的实测速率 |
| 端口详情 | TCP 连接数、UDP 端点数 | 另有收发速率、每秒包数（PPS）、进程、PID 和连接两端地址 |
| 权限 | 普通用户 | 额外启动需要管理员权限的采集器 |

**未开启 ETW 时，端口光点是根据连接情况和网卡总速率生成的估算示意动画，只用于装饰性地表现活动分布，并不代表该端口的真实收发流量。** 只有右下角显示 **`ETW LIVE`** 时，端口级数据才来自 ETW 实际采样，光点也会跟随实际收发方向；没有收到包的方向不会产生新光波。

`ESTIMATED` 下的 `—` 表示该项未测量。`IDLE` 表示端口仍有绑定，但本次采样没有收发包或进程详情。开启 ETW 后，只有实际收发的方向才会出现新光波。

停止使用时，先关闭增强开关，再在助手窗口按 `Ctrl+C`。助手断开后壁纸显示 `OFFLINE`，重新启动助手会自动连接。

<details>
<summary><strong>切换网卡、迁移配置或同时运行两个版本</strong></summary>

运行包使用 `helper/config/helper-config.json`，源码中的配置模板是 [config/helper-config.json](config/helper-config.json)。升级时先保留旧目录，再将旧配置复制到新目录的 `helper/config/`，重启助手生效。

| 设置 | 默认值 | 用法 |
| --- | --- | --- |
| `adapterId` | `null` | 自动选择网卡。助手启动后，可从[本机网卡列表](http://127.0.0.1:17391/adapters)选取 ID、名称或描述 |
| `sampleIntervalMs` | `100` | 采样间隔，可设为 100–5000 毫秒 |
| `port` | `17391` | 助手端口，允许 1024–65535 |
| `enhancedPort` | `17392` | 增强采集器端口，须与助手端口不同 |

助手依次在工作目录、程序目录下查找 `config/helper-config.json` 和 `helper-config.json`。读取失败时会报告错误并使用默认值，保留原文件。

默认连接地址为 `ws://127.0.0.1:17391/metrics`。若旧助手仍在运行，为新助手指定两个空闲端口，再给新壁纸的页面地址加上 `?ws=ws://127.0.0.1:17491/metrics`。

```powershell
.\start-helper.bat --port 17491 --enhanced-port 17492
```

助手只监听本机回环地址。文件页的来源可能显示为 `null`，请只在可信页面启用增强采集。接口与来源限制见[本机助手说明](helper/README.md)。

</details>

## 从源码运行

前端使用 TypeScript 和 Canvas 2D，本机助手使用 .NET 8。在 Windows x64 上安装 Git 后，打开 PowerShell，在仓库根目录执行以下命令。

```powershell
.\scripts\setup-local-tools.ps1
.\start-helper.bat
```

另开一个终端，在同一目录运行 `.\start-dev.bat`，然后访问 [http://127.0.0.1:5173](http://127.0.0.1:5173)。

准备脚本会将 Node.js 24 和 .NET 8 SDK 安装到 `.tools/`，并还原依赖。已有这两套工具时，可用 `npm ci` 代替准备脚本。详见[本地工具说明](scripts/README.md)。

<details>
<summary><strong>构建、打包与验证</strong></summary>

| 命令 | 用途 |
| --- | --- |
| `.\scripts\build-local.ps1` | 构建助手和网页，网页输出到 `dist/wallpaper/` |
| `.\scripts\verify.ps1` | 运行测试、打包、解压并验证，通过后将 ZIP 和 SHA-256 校验文件写入 `artifacts/releases/` |
| `.\scripts\verify.ps1 -LegacyRoot <旧项目路径>` | 额外与指定的可信旧版源码进行差分测试 |

完整验证需要 Chromium 系浏览器，可通过 `NETSTAT_BROWSER` 指定可执行文件。[Windows CI](.github/workflows/windows.yml) 在推送、拉取请求或手动触发时运行同一脚本。常规验证使用合成数据和本机标准助手，无需提升权限。[历史审计](scripts/check-history.mjs) 单独运行。

**可选的 ETW 实测。** `npm run helper:selftest:etw` 只检查端点归属。构建 Release 助手和壁纸后，运行 `.\scripts\verify-etw-download.ps1 --help` 查看选项。`npm run verify:etw` 会请求 UAC 授权，启动独立助手和浏览器，每次尝试最多下载约 100 MiB。结果默认写入 `artifacts/etw/`，可用 `--exe` 和 `--wallpaper` 指定解压版。

仅在页面地址带 `?debug=1` 时可用 `window.__firewallWallpaperDebug.snapshot()`。快照可能包含本机连接信息，分享前请脱敏。

</details>

## 代码导览

- **数据采集**　[标准采样](helper/Sampling/README.md) · [ETW 采集](helper/Etw/README.md) · [助手协议与生命周期](helper/README.md)
- **界面与交互**　[连接和指标](src/metrics/README.md) · [导航](src/navigation.ts) · [动效](src/motion/README.md) · [画布](src/canvas/README.md) · [端口详情](src/detail/README.md) · [增强开关](src/enhanced/README.md)
- **测试与历史**　[验收与回归](tests/README.md) · [浏览器测试](tests/browser/README.md) · [从 MVP 读 Git 历史](docs/history.md)
