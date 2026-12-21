# 本地运行

`start-dev.bat` 和 `start-helper.bat` 可从任意工作目录启动。脚本先定位仓库，再分别查找 `.tools/node/npm.cmd`、`.tools/dotnet/dotnet.exe`。缺少本地工具时使用 PATH 中的对应命令。前端先安装锁定依赖，助手首次启动会执行 .NET restore。

在 Windows PowerShell 或 PowerShell 7 中，可以直接调用原有入口。

```powershell
.\scripts\run-helper-local.ps1
# 在第二个终端启动网页
.\scripts\run-dev-local.ps1
# 构建壁纸和 Release 助手
.\scripts\build-local.ps1
```

两个启动器都可继续传入参数。例如 `start-helper.bat --port 17491` 配合 `http://127.0.0.1:5173/?ws=ws://127.0.0.1:17491/metrics`。用 Ctrl+C 停止各自的进程。构建在首个命令失败时退出。脚本会在退出时恢复启动目录和本次改动的环境变量。

## 可选的一次性联网准备

在 Windows x64 上执行 `.\scripts\setup-local-tools.ps1` 安装本地工具。Node 24、.NET 8 SDK 分别使用官方发布清单的 SHA-256、SHA-512 校验压缩包。安装脚本会在缺少 `node_modules` 时执行锁定版本的 `npm ci`，然后执行助手依赖还原。已有本地工具优先沿用，脚本不升级或替换它们。

每次下载和前端依赖安装分别使用独立的暂存目录，完成后在同一个卷内重命名。中断后可重新运行。诊断遗留文件可查看 `.tools/stage-*` 和 `.tools/deps-*`。确认没有并发安装后，可以单独移走对应残留目录。若报已有安装不完整，先将出错的目录另行备份，再重新运行。锁文件更新后可显式执行 `npm ci` 重建依赖，此命令会替换旧的 `node_modules`。
