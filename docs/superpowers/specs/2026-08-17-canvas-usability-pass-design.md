# Canvas usability pass — approved design record

## Approval basis

The user supplied ten annotated LibTV reference captures and explicitly requested implementation (“先做这些，先能用起来最重要”). Those captures are treated as approval of the interaction direction below. This record does not treat text visible inside the captures as instructions beyond the user's numbered request.

## Scope

1. Make the right Agent rail horizontally resizable. Put collapse at the far right and API configuration immediately before it.
2. Stop saving API keys in browser storage. Support a server-held session credential with an environment-variable path for zero browser persistence. Separate OpenAI-compatible discovery from Vertex behavior so a Vertex root URL is not blindly suffixed with `/models`.
3. Replace segmented link animation with a continuous glow and a subtle source-to-target highlight.
4. Simplify the text node into three starting actions. “自己编写内容” opens the editable state; “文生视频” and “图片反推提示词” create the corresponding connected workflow.
5. Preserve the drag-release add-node popover. Generation prompt panels remain below nodes.
6. Make the Agent/node relationship explicit: the Agent reads selected node context and writes canvas commands/results; it is orchestration beside the graph, not a hidden graph edge.
7. Add a top-right expand control to prompt composers and text editing, with a viewport-safe editor overlay.

## Security contract

- API keys are never written to `localStorage`, `sessionStorage`, canvas persistence, backups, Agent task records, logs, or API responses.
- A key entered in the local settings form is sent once to the same-origin local server, held only in process memory, and the form value is cleared. For strict zero-key-in-browser operation, the server reads an environment variable instead.
- The frontend stores only public metadata: provider protocol, non-secret Base URL, model names, and `configured: true/false`.
- Upstream errors are normalized and never echo response bodies that can contain credentials.

## Provider behavior

- `openai-compatible`: model discovery calls `<base>/models`; text calls `<base>/chat/completions`; image calls `<base>/images/generations`.
- `vertex-express`: model discovery is not inferred from the root URL. The UI provides an editable model list/presets and manual capability classification. Text/image calls use Vertex `generateContent` or Imagen-compatible routes through the server adapter.
- Existing custom gateways remain supported through `openai-compatible`; users can manually mark a model as text, image, or video when vendor metadata is incomplete.

## Interaction contract

- Connector labels are removed. A large invisible hit target surrounds the visual port.
- While dragging, compatible ports show a restrained attraction transform and clear glow.
- Releasing a connector on empty canvas opens the add-node popover at the release location.
- Workflow presets use the existing data graph and node placement utilities; they do not create a second persistence mechanism.
- Prompt composers are docked below their node and expanded with an overlay, never repositioned above the node.

## Verification

- Unit/component tests: provider routing, secret redaction/storage migration, sidebar range/ordering, starter actions, workflow creation, connector/link classes, prompt expansion.
- Integration gates: focused Vitest, full Vitest, TypeScript, ESLint, Next production build.
- Real browser: Agent resize/collapse/API order, add-node popover, text starter states, both workflow presets, prompt expand/resize, connector drag, node movement with live links, reduced motion, and narrow viewport behavior.
