# LHY Canvas Design System

## 1. Atmosphere & Identity

LHY Canvas is a quiet, dark production desk: the canvas owns the visual field, while controls appear only where the current action needs them. The signature is a continuous luminous data flow between calm graphite nodes, paired with low-chrome, bottom-docked prompt composers. The supplied LibTV captures are the interaction reference for node anatomy, connector behavior, workflow presets, prompt expansion, and the right-side conversation rail; LHY's lime accent remains the product identity.

## 2. Color

| Role | Token | Value | Usage |
|---|---|---:|---|
| Canvas | `--background` | `#101012` | Main infinite-canvas field |
| Surface | `--card` | `#202027` | Node and panel surface |
| Surface/elevated | `--popover` | `#202027` | Menus and dialogs |
| Surface/quiet | `--muted` | `#25252b` | Secondary controls |
| Surface/active | `--accent` | `#303038` | Hover and selected neutral state |
| Text/primary | `--foreground` | `#f4f4f5` | Primary copy |
| Text/secondary | `--muted-foreground` | `#a1a1aa` | Hints and metadata |
| Border/default | `--border` | `#393842` | Structural boundaries |
| Accent/LHY | `--primary` | `#a3fe44` | Primary action and video flow |
| Accent/text flow | `--flow-text` | `#c797ff` | Text connections |
| Accent/image flow | `--flow-image` | `#72c7ff` | Image connections |
| Accent/video flow | `--flow-video` | `#a3fe44` | Video connections |
| Accent/audio flow | `--flow-audio` | `#ffd166` | Audio connections |
| Accent/storyboard flow | `--flow-storyboard` | `#ff8fb3` | Storyboard connections |
| Accent/material flow | `--flow-material` | `#79e0cf` | Material/3D connections |
| Accent/stale | `--flow-stale` | `#e89a52` | Stale connections |
| Accent/missing | `--flow-missing` | `var(--destructive)` | Missing-source connections and ports |
| Status/error | `--destructive` | `#ff6b6b` | Blocking errors |

Rules:

- Accent colors communicate capability, state, direction, or focus; they are not decorative fills.
- New UI code references semantic variables. Existing raw color values are accepted legacy debt and are not expanded by this pass.
- Flow glow is translucent and continuous; no segmented “marching ants” appearance.

## 3. Typography

| Level | Size | Weight | Line height | Usage |
|---|---:|---:|---:|---|
| Panel title | 16px | 600 | 20px | Agent and dialog headings |
| Node title | 14px | 600 | 20px | Node identity |
| Body | 14px | 400 | 22px | Prompt and generated content |
| Control | 12px | 500 | 16px | Menus, model options, actions |
| Caption | 11px | 500 | 15px | Secondary node metadata |

- Primary stack: Geist Sans/system sans; mono is reserved for model IDs and machine-readable metadata.
- Chinese uses natural semantic wrapping; controls do not split two- to four-character action labels.
- Text entry never renders below 14px in the expanded editor.

## 4. Spacing & Layout

Base unit: 4px. Existing tokens map to 4, 8, 12, 16, 20, 24, 32, and 40px steps.

| Geometry role | Token | Value |
|---|---|---:|
| Node radius | `--canvas-radius-node` | 18px |
| Pointer hit target | `--canvas-hit-target` | 34px |
| Visible connector port | `--canvas-port-size` | 18px |
| Narrow Agent inset | `--canvas-agent-inset` | 12px |
| Expanded editor width | `--canvas-editor-max-width` | 880px |
| Expanded editor height | `--canvas-editor-max-height` | 620px |
| Spacing scale | `--canvas-space-*` | 4px base, named half/quarter steps |
| Typography scale | `--canvas-font-*` | 10/11/12/14/16px |
| Motion scale | `--canvas-motion-*` | 120/140/160/1800/2400ms |
| Control sizes | `--canvas-control-*` | 18/24/26/30/34/44px |
| Desktop chrome row | `--canvas-chrome-row` | 40px |
| Desktop chrome control | `--canvas-chrome-control` | 32px |
| Layering bands | `--canvas-z-*` | 10-600 in fourteen bands; see §4.1 |
| Project mark | `--canvas-project-logo-size` | 22px |
| Project header width cap | `--canvas-project-header-max-width` | 260px |
| Docked composer scale floor | `generationPanelScaleForZoom()` | 0.42 |
| Docked composer resize bounds | `--canvas-generation-panel-*` | 320-640px wide, 148-520px high |
| Agent rail edge radius | `--canvas-agent-radius` | 0px |
| Surface colors | `--canvas-node-*` | semantic color-mix tokens |
| Flow colors | `--flow-*`, `--canvas-flow-*` | typed link states |
| Elevation | `--canvas-*-shadow` | port, editor, menu, edge |
| Provider surface | `--provider-*` | dark select, secret status, provider preset rows |
| Generation options | `--generation-option-*` | quality, resolution, ratio, count controls |

Canvas-world node dimensions and tldraw placement distances remain typed constants in TypeScript because they participate in geometry calculations; DOM surface geometry uses the CSS tokens above.

- The app shell is bounded by `100dvh`; the canvas remains the flexible main region.
- Canvas camera zoom changes canvas-world content. Global viewport controls stay readable at a compact fixed size, while node-bound media chrome follows the exact camera zoom so image/video headers remain proportional to their frames. A node-attached composer follows camera zoom with a 0.42 usability floor so it remains operable at extreme zoom-out.
- The Agent rail is the fixed right region. It is resizable from its left edge, with a 360px minimum and a viewport-aware maximum. The rail, not the document, owns its vertical scroll.
- Agent collapse is the rightmost header action. API configuration sits immediately before it.
- Node generation composers are docked below their node. They never switch above the node based on available viewport space.
- The expanded prompt editor is a centered overlay that remains inside the viewport and owns its own scroll.
- At narrow viewports, the Agent rail overlays the canvas instead of shrinking primary content below a usable width.

### 4.1 Layering

**The ordering rule is passivity: what the pointer passes through sits under what the user aims at, and anything transient that is asking to be read sits over the furniture it covers.** New UI picks the band it belongs to rather than a number that happens to work today.

| Band | Token | Value | What lives here |
|---|---|---:|---|
| Flow links | `--canvas-z-link` | 10 | Connector paths between nodes |
| Node chrome | `--canvas-z-node-chrome` | 20 | Node header, type, status — pointer-transparent decoration |
| Node actions | `--canvas-z-node-actions` | 30 | The per-node action bar |
| Node control | `--canvas-z-node-control` | 40 | Size bar, node-attached action buttons |
| Node composer | `--canvas-z-node-composer` | 50 | The docked generation composer |
| Ports | `--canvas-z-node-port` | 60 | Connector ports on node edges |
| Open control | `--canvas-z-node-control-open` | 70 | A node control whose own popover is showing |
| Port menu | `--canvas-z-node-port-menu` | 72 | The upstream-reference menu |
| App chrome | `--canvas-z-app-chrome` | 100 | Main toolbar, brand mark, Agent reopen handle |
| Canvas menu | `--canvas-z-canvas-menu` | 200 | Add-node menu and its backdrop (menu at +1) |
| App menu | `--canvas-z-app-menu` | 300 | Project menu, dark select list, generation-settings popover |
| Agent rail | `--canvas-z-rail` | 400 | The right rail when open |
| Panel | `--canvas-z-panel` | 500 | Full-surface task panels |
| Dialog | `--canvas-z-dialog` | 600 | Expanded editor, API config, About |

Two defects this ordering fixes, both the same mistake — something the user cannot aim at outranking something they can:

- **Passive chrome sat above the controls.** Node chrome was at 40 and the size bar at 30, so the aspect-ratio list opened from the bar was painted over by the node label behind it. A `pointer-events: none` label must never occlude a menu.
- **Ports sat above every menu.** At 1000 they outranked the add-node menu (61), the project menu (90), and the generation-settings popover — connector dots showing through an open menu. Ports now sit inside the node bands, under anything that opens.

Two rules that follow from how stacking contexts work:

- **A popover cannot outrank its own parent.** `position` plus a non-`auto` `z-index` makes the parent a stacking context, so a child's `z-index` only orders it against its siblings. The size bar therefore raises *itself* to `--canvas-z-node-control-open` while its list is open; giving the list a bigger number does nothing.
- **No Tailwind `z-*` utility on a band member.** A `@apply z-30` competes by source order instead of by this table.

Purely local orderings inside a component's own stacking context (the 1-5 range on node internals, rail internals, preview panes) are not part of this ladder and stay as they are. `src/lib/canvas/canvas-layers.test.ts` asserts the ordering, that each band member reads from its token, and that no band member carries a Tailwind z-utility.

## 5. Components

### Resizable Agent rail

- **Structure**: resize handle / header / scroll body / fixed composer.
- **States**: closed, open, resizing, minimum, maximum, narrow viewport.
- **Accessibility**: separator has a keyboard-operable range; collapse and API buttons have explicit labels.
- **Motion**: 200ms transform/opacity for open-close; no width transition while actively resizing.
- **Layout**: fixed-sidenav-shell; rail body is the only scroll owner. The rail is flush with the top, right, and bottom viewport edges, uses square corners, and exposes one continuous left divider as its resize affordance.

### Node card

- **Structure**: compact identity header, content/preview body, optional suggestion actions, docked composer.
- **Variants**: text, image, video, script.
- **States**: empty, editing, selected, generating, stale, error.
- **Accessibility**: editable regions are keyboard reachable; drag handle is separate from controls.
- **Motion**: selected/focus states use color and opacity, not layout shifts.
- **Media chrome**: image/video headers render in the app-root viewport overlay from current viewport bounds and scale by the current camera zoom; at 25% zoom the header, type, icon, and status occupy the same proportion of the media frame as at 100%. The overlay and passive header are pointer-transparent so the underlying tldraw frame owns selection and drag. It uses `--canvas-media-overlay-z-index` between flow links and ports/menus. Native media content, empty-state grid, and GenerationPanel remain in their existing frame/root layers.
- **Unified resize**: text, image, video, and script nodes share `CanvasNodeResizeHandle` and the pure `resizeCanvasNodeSize()` rule. Minimum canvas-world sizes are text `160×130`, image `240×180`, video `320×180`, and script `360×320`; screen pointer deltas are converted through the current canvas zoom and rounded before updating the frame `w/h`. Pointer drag captures and filters the initiating `pointerId`, so a second touch cannot move or terminate the active resize.

### Shared node primitives

- **Kinds**: `CanvasNodeKind` is the closed set `text | image | video | script`.
- **Status**: `CanvasNodeStatus` is readonly `{ label: string; tone: neutral | connected | stale | error }`. The rendered status keeps `role="status"`, an accessible label, and the matching tone.
- **Shell**: `CanvasNodeShell` owns the section, node-kind data attribute, and header/body/footer slots. `CanvasNodeHeader` owns the drag handle, identity, optional status, and actions.
- **Interaction boundary**: pointer and keyboard events from `button`, `input`, `textarea`, `select`, or `[data-canvas-node-interactive]` stop before reaching the canvas; non-interactive header space remains draggable.

### Text node starter

- **Structure**: simple document mark, “自己编写内容 / 文生视频 / 图片反推提示词” actions, no duplicate input/output form labels.
- **Transitions**: “自己编写内容” opens the editable document state; workflow actions create and connect the required nodes immediately.

### Text document states

- **Starter**: three action entries plus the only model selector in the text-node flow.
- **Inline editor**: choosing “自己编写内容” replaces the starter body with a node-local textarea immediately; users type in place without an intermediate click. It has no native resize affordance and no repeated model selector.
- **Node resize**: the writing state exposes a visible lower-right handle that resizes the tldraw shape bounds, keeping links and persisted `w/h` synchronized; pointer drag and arrow keys share the same size calculation.
- **Expanded editor**: the top-right expand action or a double-click opens a viewport-filling document editor with a compact formatting bar. Closing always returns focus to the node-local textarea.
- **Focus**: the expand action and double-click share one state transition; closing the expanded editor returns to the inline editor and restores focus.

### Agent progress and canvas writeback

- **Conversation progress**: interpretation, planning, execution, writeback, and completion are distinct visible stages. Partial state is surfaced as structured progress rather than one late wall of prose.
- **Streaming honesty**: real provider deltas may stream when available. If the backend only exposes a completed message, the UI may progressively reveal the already-complete message but must label the task complete and must not imply the model is still generating.
- **Canvas organization**: Agent prompt/spec nodes have a bounded working height and an internal scroll/expand path. Generated results preserve execution order and are grouped beside their source instead of producing unbounded vertical text walls.
- **Action reliability**: every Agent header/composer action has one event boundary and visible pressed/loading/success feedback.

### Provider configuration

- **Protocols**: OpenAI-compatible (OpenAI, DeepSeek, Volcano Ark and compatible gateways), Anthropic Messages, and Google Vertex Express.
- **Secret field**: while typing, users can reveal or hide the current draft; after server handoff, the draft is cleared and replaced by an explicit masked “已安全保管” state, never a blank field that looks unconfigured.
- **Model field**: every protocol supplies current recommended model IDs while preserving manual entry for provider-specific models.
- **Save state**: saving keeps the dialog open, replaces the action with a checked “保存成功” state, and allows model discovery immediately afterward.
- **Unified model directory**: text, image, and video model entries are provider-labelled. Confirmation means “capability classification reviewed”; it does not silently switch the active model. Choosing a model in a node selects that model explicitly.
- **Connections**: Google, Volcano Ark, MiniMax, Alibaba Model Studio, Kling, and compatible gateways are separate credential profiles. A single credential can expose multiple models only when the selected gateway actually aggregates them.
- **Layering**: the modal scrim and surface always sit above canvas nodes, ports, selection chrome, and floating panels.

### Image generation options

- **Structure**: quality tier, output resolution, common aspect ratios, output count, and node-local model selector.
- **Ratios**: 1:1, 1:2, 2:1, 9:16, 16:9, 3:4, 4:3, 3:2, 2:3, 5:4, 4:5, 21:9, and 9:21.
- **Behavior**: selecting a ratio updates the canvas target size; resolution selects the long-edge pixel budget; count remains bounded by provider support.
- **Layout**: options open upward from the docked composer while the composer itself remains below the image node.

### Project header

- **Structure**: LHY mark, editable project name, and canvas selector in one compact top-left control.
- **Rename**: single-clicking or double-clicking the project name enters inline edit; Enter commits, Escape cancels, and blank values fall back to “未命名项目”.
- **Persistence**: project and canvas labels belong to canvas document metadata so reload/backup preserve names.
- **Density**: desktop chrome is content-sized rather than reserving a fixed 20rem width; long project names truncate inside the declared width cap.

### Docked prompt composer

- **Structure**: optional references, prompt area, model/options row, primary send action, top-right expand control.
- **States**: idle, focused, expanded, submitting, error, disabled.
- **Accessibility**: expand control has `aria-label`; Escape closes expanded mode; focus returns to the source textarea.
- **Layout**: always below the owning node.
- **Viewport bound**: desktop width is capped by both an absolute token and a fraction of the available canvas. Browser zoom must never turn it into a page-dominating surface.

### Connector port

- **Structure**: invisible generous hit target around a restrained circular visual port; no visible “输入/输出” text.
- **States**: idle, nearby-pointer attraction, dragging, compatible target, incompatible target, connected.
- **Accessibility**: keyboard/click menu remains available as a fallback to pointer drag.
- **Motion**: the visual port may translate a few pixels toward the pointer while the hit target remains stable.

### Flow link

- **Structure**: carrier path, broad blurred aura, and one filled comet shape with subtly pointed head and tail. The moving highlight and carrier have no terminal circles or round dash dots.
- **States**: fresh, stale, missing; text/image/video/audio/storyboard/material color variants.
- **Color**: text, image, video, audio, storyboard, and material each keep one semantic color across links and ports; stale overrides with amber, missing overrides with error red, and selection increases glow/weight without changing the data-type identity.
- **Motion**: one filled, double-tapered comet travels source-to-target with linear timing; reduced-motion keeps a static glow.
- **Transfer**: fresh consumes the recorded upstream revision, stale reruns with the latest upstream value then refreshes consumed revisions, and missing blocks generation until the broken reference is reconnected or removed.
- **Pending vs missing**: a deleted upstream node is `missing` — the link is broken, the composer shows the error-red notice and generation is blocked. An upstream node that still exists but holds no media yet is *pending*: the composer shows an amber `is-pending` notice naming how many upstream nodes will be skipped, and generation stays enabled. Connect-then-generate is the normal authoring order — workflow presets create and connect nodes before any of them have output — so treating pending as missing would deadlock that flow. `missing` takes precedence when both apply.
- **Transfer contract**: text and media edges resolve through one contract in `data-transfer.ts`. `resolveCanvasPromptTransfer()` joins upstream text ahead of the local prompt; `resolveCanvasMediaTransfer()` returns upstream image/video references. Both combine per-edge states with the same precedence — any `missing` wins, then any `stale`, otherwise `fresh`. A stale source still contributes its latest payload so a rerun uses current data. A source whose payload cannot be resolved — the upstream node was deleted, or holds no media yet — is reported in `missingSourceNodeIds` rather than dropped, so a broken reference surfaces instead of silently shrinking the reference set. Reference labels (`上游图片 N` / `上游视频 N`) are numbered per media kind by this module, not by call sites.

### Generation failure

- **Says what happened and what to do**: `classifyGenerationFailure()` turns a failed call into a kind, a cause, and a next step. Every failure previously reached the user as the response body alone, with no indication of whether retrying could help.
- **The status survives the throw**: `GenerationRequestError` carries the HTTP status, which used to be dropped at the throw site — the reason a rejected key, a wrong model name, rate limiting, and a provider outage all looked identical.
- **Status beats message**: when both exist the status decides, because a 429 body usually talks about quota and reads like a billing problem.
- **Retryable is explicit**: rate limiting, timeouts, network failures, and upstream 5xx are worth retrying; a rejected key, an unknown model, and a malformed request are not, so the UI does not invite a retry that cannot succeed.
- **Content refusals stay separate**: the video path's real-person, copyright, and safety messages are about the request's content, not its transport, and are matched before classification.

### Provider configuration check

- **Before saving, not at generation**: `validateApiConfigDraft()` checks a provider slot statically — nothing contacts the provider. Saving previously only checked that a non-empty Base URL started with `http`, so a blank Base URL, blank model, or unusable protocol saved cleanly and failed only once the user had waited on a generation.
- **Errors block, warnings do not**: a missing or malformed Base URL, a missing model, and a protocol the slot cannot use are errors. A Base URL that is a full endpoint (`…/chat/completions`) is a warning — it is a likely paste mistake, not a certainty.
- **A blank API key warns**: it is legitimate when the secret comes from `LHY_PROVIDER_*_SECRET`, when the server already holds one from an earlier save (the field never echoes it back, so editing only the model leaves it empty), or when the endpoint needs no auth. Blocking would break all three.
- **Credentials in the URL are refused**: a key pasted into the Base URL field, or `user:pass@` inside it, is an error — the URL reaches logs and referrers.
- **All at once**: every problem is reported in one pass, so setup is not a guessing game.

### Media node action bar

- **Anchored to the result, not the app**: a bar floats above the selected image or video node carrying the actions that operate on that one result. The global toolbar keeps the same download, but it makes the user first work out which node is selected; the bar removes that step, which matters most on a canvas holding many results.
- **Complete from day one**: every planned action is listed and disabled with the `即将上线` badge rather than hidden, the same rule the add-node menu follows. The bar's shape then stays put as actions land instead of shifting under the user each release.
- **`download` is the exception**: it is wired now. A generated result the user cannot get out of the canvas makes the rest moot, so it ships ahead of the others rather than waiting for the set.
- **Per medium**: an image offers 高清放大 / 多角度 / 打光 / 宫格切分; a video offers 高清放大 / 延长视频 / 抽取帧. Only the shared `download` and `expand` appear in both. Actions are grouped `derive` then `output`, and the separator is drawn at that boundary rather than at a fixed index.
- **Screen-space**: the bar keeps one size at every canvas zoom. Scaling it with the node would make it unusable at the zoom levels where picking one result out of many is most likely. It centres on the node, flips below when the node is against the top edge, and clamps to the viewport — which it tracks through a `ResizeObserver` on the app shell, so the agent rail opening does not strand it.
- **Only over a real result**: the bar needs `selected` and a generated output. An empty node has nothing to download.

### Node size vs. media resolution

- **Resizing is display-only**: dragging a node's grip updates `props.w`/`props.h` on the frame and, through `syncGeneratedMediaToCanvasFrame()`, on the child image or video shape. The asset bytes are never re-encoded and the asset's intrinsic `w`/`h` never change, so a node dragged to any size still holds the file at its generated resolution.
- **Download follows the asset, not the node**: `下载原图` resolves the asset with `shouldResolveToOriginal`, so what lands on disk is the generated file. The control names the pixel size (`下载原图（1680 × 720）`) because the canvas cannot show it — a node stretched to half its size looks no different from one that was generated small.

### Composer resize

- **Height has to reach the prompt**: the floating generation panel is `resize: both`, but the height only landed on the outer element while the beam wrapper, the composer card, and the prompt each kept a fixed or natural height. Dragging the grip downward opened empty space behind an unchanged card, which read as a dead axis while the horizontal one worked.
- **The prompt absorbs it**: height now flows down to the textarea, which is the part worth enlarging. Percentages stay indefinite until the user actually resizes, so the panel's natural height is unchanged until then.

### Generation gate

- **One decision**: `resolveGenerationGate()` decides whether a node may generate, and both the composer's submit button and the generation calls read it. They previously decided this separately, with the upstream-missing text written out at each site, so the button and the action could disagree.
- **Order**: a run already in progress blocks first; then a task the provider has already accepted is allowed through; then a missing upstream blocks; then a missing prompt blocks.
- **Resumable tasks**: a video task the provider accepted resumes even when its upstream link has since broken — the work is in flight and paid for, and refusing to poll it would strand the result. It still yields to a run currently in progress.
- **Stale generates**: only `missing` blocks. Stale reruns with the latest upstream value.

### Reference capability check

- **The problem**: `ModelModality` says which slot a model fills (text / image / video), not whether it can *use* a reference image. The app attaches references either way, so a model that ignores them produces output unrelated to the attached input and the user still pays for it — most visibly in the storyboard chain, where every video is driven by its shot's image.
- **Curated, never inferred**: `resolveModelCapabilities()` reads a table keyed on model *family* (Vertex ships one family under several suffixes) plus manual overrides. An unrecognized model resolves to `unknown` rather than a guess — guessing reads as a promise that the references took effect.
- **Three messages**: unsupported ("已连接的 N 张会被忽略"), over the documented cap ("最多接受 N 张"), and unknown ("无法确认"). No references attached means no message.
- **Warns, never blocks**: running a model deliberately without references is legitimate, so the submit button stays enabled. This sits alongside the pending-upstream warning rather than replacing it; both can show at once.
- **Derived, not stored**: the warning is computed at render from the current model and the current reference set. Storing it in state would leave it describing whichever of the two changed last — a model switched after selection would keep the old model's verdict.

### Storyboard expansion

- **Chain**: 文本 → 脚本 → 分镜 → 图片 → 视频. The script node owns three actions: `从上游取用` replaces the story text with the connected text node's content, `展开到画布` creates one image node per shot, and `生成分镜视频` turns each generated storyboard image into a video node fed by that image.
- **Explicit pull**: upstream text never flows into the script source on its own. `从上游取用` is disabled until a connected text node resolves content, and it replaces rather than merges — merging would leave the script matching neither side, and undo covers a mistaken pull. An empty upstream never wipes text the user typed. Pulling does not split: `拆成分镜` stays separate so each link re-runs on its own.
- **Re-runnable**: both expansions reuse the nodes they already created, matched by `storyboardShotId` plus `storyboardSourceNodeId`. A prompt the user edited by hand (`promptSource: "manual"`) survives a re-run; a storyboard-authored prompt follows the shot text, so editing the script propagates down the chain.
- **Duration**: a shot may be 1-60s, but video generation accepts 4-15s. `planStoryboardVideoExpansion()` clamps into that range and flags each adjustment so the toast can report how many shots moved.
- **Skipping**: a shot whose image has not generated yet produces no video node — image-to-video needs a real frame. Skipped shots are counted in the toast rather than dropped silently, matching the pending-not-missing rule above.
- **Layout**: each storyboard video is placed below its source image through `findNonOverlappingNodePlacement()`, so a re-run never stacks nodes on top of existing ones.

### Add-node menu

- **Structure**: compact popover grouped by available node kinds.
- **States**: open at release point, keyboard focus, disabled planned items.
- **Accessibility**: menu semantics, arrow navigation, Escape close, focus lands on first available action.

### Workflow preset

- **Text-to-video**: text source connected to a video node with a docked video composer.
- **Image-to-prompt**: image source connected to a text node prepared for visual reverse prompting.
- **Placement**: new nodes avoid overlap and appear in the user's working direction.

## 6. Motion & Interaction

| Type | Duration | Easing | Usage |
|---|---:|---|---|
| Micro | 120-160ms | ease-out | Button and connector feedback |
| Standard | 200-260ms | ease-in-out | Menu, editor, rail open/close |
| Flow | 1600-2200ms | linear | Directional connection highlight |

- Animate transform, opacity, and filter only for continuous effects.
- Browser page zoom shortcuts are intercepted only where the canvas owns the same gesture: `Ctrl/Cmd` + wheel, `+`, `=`, and `-`. The wheel event remains available to the canvas zoom controller.
- `Ctrl/Cmd+0` is deliberately **not** intercepted. tldraw binds zoom-to-100% to `Shift+0`, so blocking `Ctrl+0` removed the browser's page-zoom reset without replacing it — a page left at 150% had no keyboard way back, and the app chrome stayed oversized against a canvas that zooms independently.
- Pointer attraction is subtle and bounded; it must improve acquisition rather than move the target away.
- `prefers-reduced-motion` disables travelling highlights and attraction, leaving clear static ports and link glow.

## 7. Depth & Surface

Strategy: mixed tonal-shift plus restrained borders.

- Canvas, node, panel, and popover are separated primarily by tonal steps.
- Borders define interactive boundaries; shadows are reserved for menus, overlays, and the Agent rail.
- Link glow uses layered SVG strokes and blur filters, not repeated dashed segments.

## 8. Accessibility Constraints & Accepted Debt

Constraints:

- Target WCAG 2.2 AA for controls and readable text.
- Every button and field has a visible focus state and an accessible name.
- Pointer connector hit areas are at least 32px; primary controls target 40px where the canvas allows it.
- Keyboard users can create links through the existing selection/menu fallback.
- Reduced-motion is respected.

Accepted debt:

| Item | Location | Why accepted | Owner / Exit |
|---|---|---|---|
| Existing global CSS contains undeclared raw colors and spacing | `src/app/globals.css` | Pre-existing surface is large; this pass must remain behavior-focused and preserve user work | Consolidate during a dedicated token migration |
| Pixel identity with LibTV is not the goal | Entire app | Reference images define interaction anatomy, not copied brand assets or exact chrome | Re-evaluate only if the user requests a full visual clone |
| Live Google Vertex call cannot be proven without user-owned credentials | Provider configuration | Secrets are not requested or inspected by Codex | User runs the explicit connection check locally |
