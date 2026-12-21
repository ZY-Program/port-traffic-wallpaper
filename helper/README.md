# 本机助手

标准助手只绑定 IPv4 回环。Kestrel 处理 HTTP 和 WebSocket。GET / 返回 latest，GET /adapters 列网卡，GET /enhanced/status 查询状态，/metrics 推送文本帧。启停只接受 POST /enhanced/start 和 POST /enhanced/stop。独立 --collector 另有 POST /shutdown。浏览器来源限文件页和回环页，非浏览器本机客户端可无 Origin。文件页的 null Origin 无法区分本地文件和其他不透明来源，仅运行可信壁纸。

采样周期从 100 到 5000 ms。每条连接只保留最近一帧。标准采样持续运行，ETW 不可用时立即回落。字段为 camelCase，Bps 表示每秒字节，Pps 为每秒包数，timestampMs 为 Unix 毫秒。sampleIntervalMs 是兼容扩展。普通行计数可以非零而逐端口速率为零。增强行在当前没有套接字时仍可含流量。

## 进程生命周期

ModeControl 持有本次启动的取消源。状态从 off 经 starting 到 live，收到首条 ETW 帧之前仍显示标准数据。每次请求用独立管道，父端限当前用户。子进程先绑定增强端口，再连接父端，最后创建独立 ETW 会话。助手不接管占用该端口的服务。父端管道关闭触发子进程退出，过期回调不能覆盖新代状态。UAC 拒绝、占用或失去心跳时显示 failed，用户可重试。手工启动的独立采集器不依赖父管道。

tests/Etw 在不调用 UAC 的情况下验证替身启动器、过期回调、真实命名管道、超时和父端异常关闭。Windows 现场检查见根文档。
