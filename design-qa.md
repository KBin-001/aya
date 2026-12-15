# AYA 性能页设计验收

本次构建来自 `D:\桌面\AYA\aya`，实测使用该项目的 `getMetrics` 采样。参考图位于 [三张设计图](<C:/Users/PC/Desktop/AYA/AYA-性能页设计图>)，每张为 1619 × 971 px。Electron 实测视口为 1620 × 972 CSS px，设备像素比为 1。对照图左侧为参考图，右侧为实测，同尺度缩至约 800 × 480。

| 视图 | 真机实测 | 全页对照 |
| --- | --- | --- |
| 性能总览 | [截图](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/01-overview.png>) | [对照](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/01-overview-comparison.png>) |
| CPU / 核心 | [截图](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/02-cpu.png>) | [对照](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/02-cpu-comparison.png>) |
| 温控与异常定位 | [截图](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/03-thermal.png>) | [对照](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/03-thermal-comparison.png>) |

- 版式和字体。核对了侧栏、五张指标卡、CPU 八核网格、温控四色读数和事件栏。标题、数值、辅助文案层级清晰，内存图单位完整。
- 配色和素材。深蓝灰面板配合薄荷绿 CPU、蓝色 GPU、橙色功耗和紫色刷新率。图标复用 AYA 字体，图表根据真实样本绘制。
- 文案和状态。权限问题由采集结果决定，事件可选中并查看设备返回的原因。温控详情保留传感器选择、冷却设备和单传感器曲线，超出视口时可滚动。[事件栏局部对照](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/03-thermal-events-focus.png>)
- 窄窗口。820 × 680 下指标自动换行，主面板无横向溢出。[窄窗口截图](<C:/Users/PC/AppData/Local/Temp/aya-design-d-drive-01a1cdb8/04-overview-narrow.png>)

使用已连接的 MT8781 真机验证六个视图、暂停与恢复、事件选中、60 Hz 显示、导出采样和录制保存。两个 JSON 文件均含真实快照。渲染器无控制台错误。设备当前无法读取 DDR/GPU 频率和背光亮度，熄屏时暂无 FPS 数据。

主进程、预加载、渲染构建通过。13 个测试文件共 144 项通过。修改涉及的 TypeScript 和 ESLint 检查通过。

final result: passed
