# 画布

`drawFrame` 按 CSS 像素绘制，DPR 只在帧起点应用。调用方负责 canvas 大小、交互和帧调度。返回的行坐标用于命中测试，分隔线只在绘制时对齐半像素。悬停首尾行时两条边都高亮。

运行 `node --test tests/canvas-*.test.mjs` 核对绘制调用。
