# Netstat

Windows 本机流量壁纸。第一个可运行切片接入原助手的 WebSocket，显示全网卡 RX/TX、链路状态和 32 组本地端口活动。断开时清空，缺少助手时保持 OFFLINE。

用 Node 24 执行 `npm ci`、`npm test`、`npm run build` 和 `npm run dev`，打开 http://127.0.0.1:5173 。助手默认地址为 ws://127.0.0.1:17391/metrics，可用 ?ws= 指定。

验收从两端边界开始。端口 0、2047 在首行，2048 在第二行，65535 在末行。非法端口不能落入首行。
