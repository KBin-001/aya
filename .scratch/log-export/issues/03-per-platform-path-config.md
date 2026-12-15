# 03: 分平台路径配置、迁移与有效性检测

**Parent:** ../spec.md

**What to build:** 为 MTK 与 UNISOC 各自维护一组候选日志路径（MTK 默认 `/sdcard/debuglogger/`、UNISOC 默认 `/storage/emulated/0/ylog/`），持久化到 `localStorage` 并迁移旧配置；主进程新增路径有效性探测，导出前自动选中有效路径。交付后左键导出会自动落到「上次选中且仍有效」或「第一个有效候选」的路径，不再靠用户手填试错。

**Blocked by:** 01 (纯领域模块与金样本夹具), 02 (平台识别与按钮重命名/徽标)

**Status:** done

- [ ] `localStorage` 版本化存储 `ILogExportConfig`，MTK / UNISOC 各自保存候选路径与上次选中路径，重启软件后仍生效
- [ ] 首次加载自动迁移旧键（`aya.shell.mtkLogSource` / `mtkLogSource2` / `mtkLogActive` / `mtkLogOutputDir`），语义不变且迁移幂等
- [ ] 主进程新增 `detectLogPaths(deviceId, paths)`，逐路径返回 `exists` / `readable`，区分「不存在」与「不可读」（SELinux / root-only）
- [ ] `resolvePlatform(config, detected)` 计算当前生效平台：自动识别开启且命中时取检测结果，否则取手动指定平台，都无则 `unknown`
- [ ] 导出前检测路径有效性，`selectLogPath` 优先上次选中且仍有效的路径，否则回退第一个有效候选；全部失效时明确提示手动配置
- [ ] 左键导出绑定 `-s deviceId`，多设备同时连接时不会拉到别的设备
- [ ] 设备断开、目录不存在、权限不足时给出明确提示
