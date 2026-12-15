# 02: 平台识别与按钮重命名/徽标

**Parent:** ../spec.md

**What to build:** 设备连接或切换时，主进程读取四个系统属性并调用纯分类函数识别平台，Shell 面板的「导出MTKLog」按钮改名为「导出日志」并在旁边显示识别到的平台徽标。交付后插上不同设备，徽标随之显示「导出日志 · MTK」「导出日志 · UNISOC」或「导出日志 · 未知平台」，且切换设备会重新识别、不沿用上一台结果。

**Blocked by:** 01 (纯领域模块与金样本夹具)

**Status:** done

- [ ] 主进程新增 `detectPlatform(deviceId)`，读取 `ro.board.platform` / `ro.hardware` / `ro.soc.manufacturer` / `ro.product.board` 并调用 01 的纯分类函数，返回平台与命中关键词
- [ ] preload 暴露 `detectPlatform`，渲染层可调用
- [ ] 渲染层在设备连接或切换（`changeDevice` / `selectDevice`）时按当前 `device.id` 重新检测，不缓存上一台设备的结论
- [ ] 识别结果区分大小写不敏感，`unknown` 时只显示「未知平台」、不强制套默认平台
- [ ] Shell 按钮标题由「导出MTKLog」改为「导出日志」，徽标显示「· MTK / · UNISOC / · 未知平台」
- [ ] 识别失败（设备断开、属性读不到）降级为「未知平台」并给出提示，不抛错阻断界面
- [ ] 徽标样式沿用现有深色主题的按钮配色、字号、圆角与间距
