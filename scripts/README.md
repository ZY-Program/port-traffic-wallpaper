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
