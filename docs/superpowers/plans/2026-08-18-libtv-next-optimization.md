# LibTV 下一步对标优化计划

原则：一次只完成一个可验收闭环，不把整套 LibTV 功能同时铺开。

1. **节点统一（已完成）**：统一文本、图片、视频、脚本节点的标题栏、内容区、输入区、端口和缩放规则。
2. **数据连线**：让每条连线真正传递上游数据，并明确 fresh / stale / missing 状态。
3. **主生产链**：打通“文本 → 脚本 → 分镜 → 图片 → 视频”，每一步都可单独修改和重跑。
4. **素材与模型**：补齐素材库、模型目录、节点级模型选择和供应商配置。
5. **时间线与导出**：加入镜头排序、时长、字幕、配音、音乐、合成与可检查导出。
6. **Agent 协作**：Agent 只编排同一张画布上的节点和任务，补齐确认、重试、失败恢复和结果回写。

第 2 步“数据连线”进度：

- [x] 连线外观与动画统一（流星连线、数据类型配色、stale / missing 覆盖色）。
- [x] 文本连线真实传递：`resolveCanvasPromptTransfer()` 按 revision 比对得出 fresh / stale，上游删除报 missing。
- [x] 媒体连线接入同一契约：`resolveCanvasMediaTransfer()` 让图片 / 视频引用也带 revision 状态，无法解析的上游进入 `missingSourceNodeIds` 而不是被静默丢弃。
- [x] 视频节点引用路径（`getVideoNodeReferenceImages()`）接入同一契约，并修掉跨类型共用循环下标导致的编号错误（`[视频, 图片]` 会显示成“上游图片 2”）。
- [ ] **待产品决策**：上游节点存在、revision 匹配（图上是 fresh），但尚无可用媒体（空图片节点 / 素材解析失败）时，`resolveCanvasMediaTransfer()` 已把它记进 `missingSourceNodeIds`，但调用方仍只消费 `references`，导致引用集静默变少而生成照常进行。`reconcileCanvasDataGraphState()` 只覆盖“上游节点被删除”，抓不到这种情况。是否把它并入节点 `dataState` 从而阻断生成，需要先定 UX：连接一个尚未生成的图片节点，应当阻断下游生成，还是仅警告？
- [ ] 真机验收：改上游图片 → 下游变 stale；删上游图片 → 下游变 missing 且阻断生成。

完成以上剩余项后再进入第 3 步“主生产链”。
