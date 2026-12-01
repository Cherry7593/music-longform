# music-longform 架构与性能治理 · 2026-12-02

在 `refactor/entropy-perf-20261202` 上，从 `cecd02d` 开始。改动以保持可见行为为约束：不改变草稿与任务状态、素材命名和历史语义、IPC 消息格式、批量规划结果或 FFmpeg 编码参数。收益主要来自**少做重复工作**，不是更换编码器或降低输出质量。

## 扫描范围与取舍

基线 `git ls-tree -r cecd02d` 共 299 个文件：`src/` 91、`tests/` 67、`scripts/` 20、`docs/` 107、`build/` 3、根目录 11。以文件清单、调用方搜索、真实入口和测试覆盖交叉定位热点，不把未被生产入口引用直接当作死代码。

- Electron：从 `src/renderer/useWorkspace.ts` 经 `src/preload/index.ts` 到 `src/main/workbench-ipc.ts`、`workbench-service.ts`。重复点在桥接参数表、全量快照和草稿核对，而不是通知协议本身。保留 `bootstrap + onChanged`、快照失效重读与每个 ID 的串行保存。
- 媒体：从 `generation-jobs.ts`、`video/composition-queue.ts` 追到命名、工具发现、渲染、登记及使用台账。裁掉命名时整库物化及同次渲染重复探测。不削弱工具能力检查、路径校验、素材租约或发布恢复。
- 批量/存储：定位 `shared/batch-planner.ts` 的重复校验和候选组累计、`storage/assets-v2.ts` 的嵌套历史扫描，以及 `storage/workbench-db.ts` 提交和恢复两套行应用逻辑。
- 保留 `tests/fixtures/v31/` 历史基线，旧测试及 `scripts/composition-performance.mjs` 等仍在用；视频基线夹具只更新已删时间线转发的导入。脚本、模板、迁移解码器、发布资源没有因文本搜索无命中而删除。

## 本地提交与收益

| 提交 | 改动和可核对的收益 |
|---|---|
| `8c75476` | 批量规划复用不变校验输入，按原顺序累加组负载。1 万首 × 100 张图的隔离用例从 1,079–1,638 ms 到 31–34 ms；另用 300 组固定种子输入与基线逐字段对照。保留平局选择和搜索预算。 |
| `f4ee517` | `AssetStore.all()` 每次快照只索引一次使用记录和排队引用；单条 `get()` 不建全库索引。4,000 素材 / 8,000 台账的 `all()` 从 15–17.5 s 到 37–46 ms。 |
| `a2ba594` | 48 个 preload 调用按类型校验过的显式白名单转发，共用方法名和 channel；主进程约束 handler 参数和返回值。保留额外参数截断、缺参补位和独立退订。 |
| `6c2ff1c` | 音频、图片、视频命名只读取可见名称；连续占用 1,000 个名称时，从 501,500 次数组元素读取变成 1,001 次集合查询。命名夹具中的 24 次历史引用解析降为 0；并发视频仍预留不同名称。 |
| `cdc44c3` | 删除无调用的旧桥接类型、renderer 工具模块和时间线薄转发，调用方直接引用 shared 实现；增加模块依赖守卫。 |
| `f40131b` | WorkbenchDB 提交和 redo 共用已校验的行应用路径，单行只解析一次，只复制涉及的表；无效 redo 不先写部分数据。 |
| `785c995` | 统一请求保护和渲染预约规则；单次 bootstrap 只读一份 executions，用 Set 过滤可见项目。隐藏项目预约仍计入全局。 |
| `b14cef0` | 仅为可见的规范素材 ID 建历史索引；空库仍校验入参但不扫残留台账。不按文件是否在线过滤。基准夹具每批最多 32 个写入，不计入快照耗时。复测同规模 `all()` 53.6 ms。 |
| `741734d` | 分层守卫覆盖 TS 的 `?raw` 和显式 `import.meta.glob`；删除时间线自比较断言。 |
| `cb9277b` | 一次渲染尝试共用同一份已校验工具发现结果和诊断版本。指定 Homebrew FFmpeg 的隔离探测，启动进程从 8 个到 4 个；三次采样分别为 156–177 ms 和 96–101 ms。不跨尝试缓存。 |
| `b420f10` | renderer 用同一遍快照核对本地生成和合成草稿；200 个已编辑会话、服务端删一条的夹具，旧代码读 ID 20,696 次，新代码通过少于 1,200 次的守卫。 |
| `0597400` | 独立审查后的测试修正：分层守卫也检查非 TS 相对资源；可选规模基准按生产素材/台账上限拒绝非法规模；修正直接拼接测试名称。 |

## 自动守卫与复现

在独立临时目录运行；macOS 若 `/tmp` 为符号链接，须传入其真实路径。样本来自 Darwin arm64、Node 24.21.0、npm 11.19.0、FFmpeg 9.0.2。耗时用于说明量级，不作为跨机器 CI 门槛。

```sh
export PI_SCRATCH_DIR="$(mktemp -d)"
export PI_SCRATCH_DIR="$(cd "$PI_SCRATCH_DIR" && pwd -P)"
export ASSETS_V2_BENCH=4000,8000
npm run check && npm run build
npm run test:integration -- tests/integration/workbench-flow.test.ts
```

- `npm run check` 含 TypeScript、ESLint 和单测。开启上述规模夹具：39 个文件、1,059 项单测通过；默认不设置 `ASSETS_V2_BENCH` 会跳过这一个可选基准。`npm run build` 的 main、preload、renderer 均成功；Rollup 对 Zod 依赖的纯函数注释有提示，不影响退出状态。
- `tests/unit/batch-planner.test.ts` 锁定大批量确定性、组分配和边界；`assets-v4.test.ts` 守住历史顺序、别名、确定/不确定去重、排队计数和引用解析次数。规模基准把 `init`、`all`、单条 `get` 分开，不把启动或造数时间算成快照时间。
- `tests/unit/workbench-ipc.test.ts` 走真实桥接转发和 handler 注册，验证白名单、参数、事件退订及拒绝外来窗口/子 frame。`module-boundaries.test.ts` 审计 `src` 下显式本地 TS 依赖、分层与循环，覆盖 Vite 资源查询；不宣称它是任意动态代码的静态分析器。
- `workbench-state.test.ts`、`composition-v4.test.ts` 和 `renderer-v4.test.ts` 守住 redo、任务预约、并发命名、工具探测次数、草稿 revision 与删除。真实 FFmpeg 隔离工作流 `tests/integration/workbench-flow.test.ts` 另跑通过（1/1），不等于运行了全部集成或桌面 E2E。

## 待确认与红线

1. 没有 Windows 实机、QSV/NVENC 或小时级素材的本轮对照。上述规划、快照和工具探测收益不能换算成端到端编码提速；若需此结论，应另用相同素材、编码参数和硬件做冷/热对照。
2. renderer 仍传输完整 bootstrap；单资产 `get()` 仍扫描相关台账，避免为单次读取构建全库索引。是否值得引入增量 IPC 或常驻索引，要先有真实负载及内存数据，本轮不改协议或持久化格式。
3. 未运行 `dist:win`，未改签名或发布流程，未动生产产物，未合并、推送或部署。普通构建输出在忽略的 `out/`，不是发布包。
