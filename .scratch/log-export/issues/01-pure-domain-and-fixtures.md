# 01: 纯领域模块与金样本夹具

**Parent:** ../spec.md

**What to build:** 仓库新增一个无 Electron / Node / DOM / adb 依赖的共享纯模块，把「属性集合 → 平台」「配置 + 有效性 → 有效路径」「旧配置 → 新配置」三条规则固化成可测试的纯函数，并配 vitest 表驱动测试与真实设备夹具。交付后用户看不到任何 UI 变化，但后续每一张工单都建立在它上面——这是本次特性唯一的预重构。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `common` 层新增纯模块，导出平台分类、路径选择、配置迁移三个纯函数，以及 `LogPlatform` / `ILogPathConfig` / `ILogExportConfig` 等全部类型定义
- [x] 平台分类：给定 `ro.board.platform` / `ro.hardware` / `ro.soc.manufacturer` / `ro.product.board` 属性集合，不区分大小写返回 `mtk` / `unisoc` / `unknown`；`mtk` / `mediatek` / `mt8xxx` 命中 MTK，`unisoc` / `sprd` / `ums` 命中 UNISOC
- [x] 路径选择：给定 `ILogPathConfig` 与「路径 → 是否有效」映射，优先返回 `selected`（仍有效），否则返回第一个有效候选；全部失效返回 `null`
- [x] 配置迁移：给定旧键值（`mtkLogSource` / `mtkLogSource2` / `mtkLogActive` / `mtkLogOutputDir`）产出 `ILogExportConfig`，MTK 候选路径合并旧值并保留「当前使用」为 `selected`，UNISOC 落默认值，迁移幂等
- [x] 每个纯函数至少覆盖「正常」「字段缺失」「空输入」「多候选」四类断言，采用与 `src/common/metrics/*.test.ts` 一致的表驱动风格
- [~] 提交真实 MTK 与 UNISOC 设备的 `getprop` 片段作为夹具入库 —— 当前无真机，三份夹具均为按已知输出形态手写的参考夹具，已在 `__fixtures__/README.md` 中明确标注「Reference, not captured」，待有真机时替换
- [x] `npm test` 全绿，不新增任何第三方依赖

## 备注

- 提交为 `afc3540`，仅含新增的 `src/common/logexport/`（14 文件，422 行），未触碰工作区中其他既有未提交改动。
- `DEFAULT_LOG_OUTPUT_DIR = 'D:\桌面\MTK_LOG'` 为刻意的旧行为保留（旧 Shell 面板默认值），用于让迁移不改变老用户的导出目录；code-review 已将其标注为待后续工单（03/04 重做输出目录选择）时再处理的遗留项。
- 「命中关键词」按 parent spec 属 ticket 02（`detectPlatform` 返回平台 + 关键词）范围，本工单的 `classifyPlatform` 只返回平台值。
- code-review 两轴结论：Standards 0 硬违规、4 处判断项；Spec 3 处发现，其中 `ums` 关键词过窄已在提交内修正，其余两处（默认导出目录、`unknown` 字符串哨兵）为接受并记录的设计取舍。
