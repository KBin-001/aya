# 10: 现代 Android 上失效的前景应用与 FPS 标记

**Parent:** ../spec.md

**What to build:** 还原「性能面板顶部 FPS 曲线」的输入：现代 Android（本仓库验证于 Android 17 / MT8781）的 `dumpsys activity` 已不再输出 `top-activity` 行，`dumpsys SurfaceFlinger` 也不再输出 `flips=` 计数器，于是前景应用名与 FPS 长期为空。改为读取当前平台真实存在的信号，并保留对旧平台的兼容。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 在现代 Android 上能拿到前景应用包名（候选信号如 `ResumedActivity`），并保持旧平台仍可用
- [ ] 能拿到一个可用的帧率信号；若只能按图层取，则说明其代价并避免让单次采集退化成多次往返
- [ ] 取不到时面板显示为不可用，而不是悄悄画一条 0 的曲线
- [ ] 有真机验证记录（至少一台现代 Android、一台旧版 Android）
- [ ] 采集仍保持每 tick 一次批量往返
