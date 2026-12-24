import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { Context as CordisContext } from '@deepseek-ai/cordis'

function createTestPortal(children, containerInfo) {
  return { type: 'portal', props: { children }, containerInfo }
}

// 照 dsh-grafana test/client.test.js 的套路：vm 里伪造 window.__ModuleLoader__
// 捕获浏览器模块定义，再用 require 桩喂 react，拿到 exports 测纯函数。
function loadBrowserModule(source = readFileSync(new URL('../client.js', import.meta.url), 'utf8'), hooks) {
  let definition
  const window = {
    __ModuleLoader__: {
      load(value) {
        definition = value
      },
    },
  }
  // 026：vm 沙箱里的 document。apply() 用 typeof document !== "undefined"
  // 判断是否在浏览器环境。测试需要控制 document（注入/清理 CSS 样式节点）。
  // 用 createContext + runInContext：沙箱 context 对象保留引用，测试可后设
  // context.document = fakeDoc 来模拟浏览器环境（初始 undefined = 非浏览器）。
  // 038：注入捕获式 console —— 沙箱默认没有 console，解析兜底里的留痕需要它；
  // warnCalls 供用例断言「解析失败确实留痕」（非静默降级）。
  const warnCalls = []
  const sandboxConsole = { warn: (...args) => warnCalls.push(args), log() {}, error() {} }
  const context = vm.createContext({ URL, window, console: sandboxConsole })
  vm.runInContext(source, context)
  assert.equal(definition.id, 'dsh-mindmap')
  const runtime = definition.factory((id) => {
    if (id === 'react/jsx-runtime') return {
      // 019：桩返回最小元素形状（带 props），供 renderInline 等纯渲染函数断言。
      jsx(type, props, key) { return { type, props: props || {}, key } },
      jsxs(type, props, key) { return { type, props: props || {}, key } },
      Fragment: {},
    }
    if (id === 'react') {
      return hooks ?? { useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, useCallback }
    }
    if (id === 'react-dom') return { createPortal: createTestPortal }
    throw new Error(`Unexpected browser dependency: ${id}`)
  })
  return { runtime, window, context, warnCalls }
}

// react 桩：组件不真正渲染，只保证钩子在模块加载与 apply 时可用。
// 021：useRef 统一登记，测试据此拿到组件内部的滚动区 ref 驱动平移手势。
// 026：useSyncExternalStore / useCallback 供 MindmapSlot / MindmapSidebarTab 测试。
const capturedRefs = []
function useState(initial) {
  return [typeof initial === 'function' ? initial() : initial, () => {}]
}
function useEffect() {}
function useLayoutEffect() {}
function useMemo(factory) {
  return factory()
}
function useRef(value) {
  const ref = { current: value }
  capturedRefs.push(ref)
  return ref
}
function useSyncExternalStore(subscribe, getSnapshot) {
  if (typeof subscribe === 'function') subscribe(() => {})
  return typeof getSnapshot === 'function' ? getSnapshot() : undefined
}
function useCallback(fn) {
  return fn
}

function toolResultNode(name, payload, { isError = false, callId = `call-${Math.random().toString(36).slice(2)}` } = {}) {
  return {
    kind: 'tool-result',
    callId,
    call: { name, argsRaw: '{}' },
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }],
    isError,
  }
}

function toolResultWithSubCalls(name, payload, subCalls, options = {}) {
  return { ...toolResultNode(name, payload, options), subCalls }
}

const { runtime, window: fakeWindow, context: sandboxContext, warnCalls: sandboxWarnCalls } = loadBrowserModule()
const { parseMarkdownToTree, reduceDocuments, mergeDocuments, autoOpenTarget, openingEventKeys, nodesFingerprint, matchDocError, errorEventKeys, stemOf, normalizeLayoutDirection, isVerticalLayout, buildExportSvg, measureExportBox, exportCanvasSize, resultTextOfBlocks, relPathWithin, visibleTreeRows, DEFAULT_MINDMAP_DIR, treeDirLabel, treeCreateDraft, treeCreateLabel, readDraftText, draftBlocksAutoSend, submitNodeFocusMessage, toggleCollapsed, countDescendants, pruneCollapsed, searchTreeMatches, stepMatchIndex, reconcileActiveMatch, expandAncestorsFor, TreeRow, clampZoom, stepZoom, fitZoom, fitAllZoom, focusZoom, clampFocusJump, edgePullOffsets, collectTreeIds, planGrowthReveal, resolveToken, resolveNodeStyle, exportPalette, hasInlineFormat, isTableSeparator, parseTableRow, nodeFullText, nodeTreeText, nodeFocusPrompt, nodePathText, EMPTY_NODE_MARKER, PATH_SEPARATOR, escapePathSegment, nodePathTo, nodePathLabel, renderInline, parseInlineLinkToken, mindmapBodyMode, parseTreeResult, stripInlineForExport, wrapExportText, openLink, COLOR_THEMES, PAN, shouldStartPan, panScroll, isTextEntry, isActivatable, MindmapCanvas, conversationNodesOf, settingsNamespacesOf, sidebarBus, sessionStore, focusGuard, FOCUS_SYNC_SESSION_CAP, MindmapSidebarTab, MindmapWorkspace, S, MindmapSlot } = runtime.internals
const READABLE_ZOOM = 12 / Number.parseFloat(S.box.fontSize)

test('browser module declares the expected service inject list', () => {
  // 014：layout 随 details 形态退役；shell.overlay 注册不需要额外服务。
  // i18n：locale 加入 inject；服务缺失时 apply 仍回退内置中文词典。
  assert.deepEqual(Array.from(runtime.inject), ['slots', 'locale'])
})

test('conversationNodesOf reads legacy.nodes (0.1.2-rc.1+) first and falls back to s.nodes (≤0.1.1)', () => {
  // 023 双代快照选择：0.1.2-rc.1 的 SessionSnapshot 不带 nodes，会话内容
  // 在 useChat 的 ChatSnapshot.legacy.nodes；旧版快照直接带 s.nodes。
  const legacyNodes = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' })]
  const oldNodes = [toolResultNode('mindmap_get', { ok: true, op: 'get', path: '/w/b.md', content: 'b' })]
  assert.equal(conversationNodesOf({ legacy: { nodes: legacyNodes } }), legacyNodes)
  assert.equal(conversationNodesOf({ nodes: oldNodes }), oldNodes)
  // 双形态并存（升级窗口期）时 legacy 优先
  assert.equal(conversationNodesOf({ legacy: { nodes: legacyNodes }, nodes: oldNodes }), legacyNodes)
  // legacy.nodes 非数组时不采用，回退 s.nodes
  assert.equal(conversationNodesOf({ legacy: { nodes: 'broken' }, nodes: oldNodes }), oldNodes)
  // 缺失/畸形输入回退共享空数组常量（selector 值比较稳定）
  assert.equal(conversationNodesOf({}), conversationNodesOf(null))
  assert.equal(conversationNodesOf(undefined).length, 0)
})

test('settingsNamespacesOf parses direct and wrapped array envelopes plus the legacy namespaces aggregate', () => {
  // 023 双代信封：0.1.2-rc.1 的 describe 直接返回描述符数组；≤0.1.1 聚合在
  // result.value.namespaces。描述符条目字段 ns/value 两代同名。
  const descriptors = [{ ns: 'mindmap', value: { requireApproval: false } }, { ns: 'other', value: {} }]
  assert.deepEqual(settingsNamespacesOf(descriptors), descriptors)
  assert.deepEqual(settingsNamespacesOf({ value: descriptors }), descriptors)
  assert.deepEqual(settingsNamespacesOf({ result: { value: descriptors } }), descriptors)
  assert.deepEqual(settingsNamespacesOf({ result: { value: { namespaces: descriptors } } }), descriptors)
  assert.deepEqual(settingsNamespacesOf({ ok: true, value: { namespaces: descriptors } }), descriptors)
  // 空值/畸形应答回退空数组（面板降级路径，不抛错）。
  // 断言形状而非 deepEqual([])：vm realm 造出的 [] 与本 realm 的 []
  // 结构相等但原型不同源，deepStrictEqual 会误报 not reference-equal。
  for (const bad of [{ result: {} }, null, { result: { value: { namespaces: 'broken' } } }]) {
    const out = settingsNamespacesOf(bad)
    assert.equal(Array.isArray(out), true)
    assert.equal(out.length, 0)
  }
})

test('headings nest by level with H1 children of the root', () => {
  const tree = parseMarkdownToTree('# A\n## B\n### C\n# D\n## E', 'doc')
  assert.equal(tree.topic, 'doc')
  assert.equal(tree.kind, 'root')
  assert.deepEqual([...tree.children.map((n) => n.topic)], ['A', 'D'])
  assert.deepEqual([...tree.children[0].children.map((n) => n.topic)], ['B'])
  assert.deepEqual([...tree.children[0].children[0].children.map((n) => n.topic)], ['C'])
  assert.deepEqual([...tree.children[1].children.map((n) => n.topic)], ['E'])
  assert.equal(tree.children[0].data.level, 1)
})

test('first H1 echoing the root title merges into the root node', () => {
  // 记录文档常以文件名作首行 H1，与根节点标题重复——并入根节点
  const tree = parseMarkdownToTree('# doc.md\n## A\n- x', 'doc')
  assert.deepEqual([...tree.children.map((n) => n.topic)], ['A'])
  // 不带 .md 后缀的同名 H1 同样并入
  const bare = parseMarkdownToTree('# doc\n## B', 'doc')
  assert.deepEqual([...bare.children.map((n) => n.topic)], ['B'])
  // 不同名的 H1 保留为子节点（映射语义不变）
  const other = parseMarkdownToTree('# other\n## C', 'doc')
  assert.deepEqual([...other.children.map((n) => n.topic)], ['other'])
})

test('lists nest by indentation and empty items become placeholders', () => {
  const tree = parseMarkdownToTree('- a\n  - b\n    - c\n- \n- d', 'doc')
  const [a, placeholder, d] = tree.children
  assert.equal(a.topic, 'a')
  assert.equal(a.children[0].topic, 'b')
  assert.equal(a.children[0].children[0].topic, 'c')
  assert.equal(placeholder.kind, 'placeholder')
  assert.equal(placeholder.topic, '')
  assert.equal(d.topic, 'd')
})

test('placeholder list items need no trailing space at any depth', () => {
  // 反馈清单第 6 条的实证：占位节点不要求尾随空格，缩进层级同样成立。
  const tree = parseMarkdownToTree('- a\n-\n  -\n- b', 'doc')
  assert.deepEqual([...tree.children.map((n) => n.kind)], ['list', 'placeholder', 'list'])
  assert.equal(tree.children[1].children[0].kind, 'placeholder')
})

test('ordered list items keep their numbers in the topic', () => {
  const tree = parseMarkdownToTree('1. first\n2. second', 'doc')
  assert.deepEqual([...tree.children.map((n) => n.topic)], ['1. first', '2. second'])
  assert.equal(tree.children[0].data.ordered, true)
})

test('code fences become leaf nodes titled by language and first line', () => {
  const tree = parseMarkdownToTree('```js\nconsole.log(1)\nsecond line\n```', 'doc')
  const [node] = tree.children
  assert.equal(node.kind, 'code')
  assert.equal(node.topic, '[js] console.log(1)')
  assert.equal(node.data.code, 'console.log(1)\nsecond line')
  // 超长首行截断："[code] " 前缀（7 字符）+ 40 字符 + 省略号
  const long = parseMarkdownToTree('```\n' + 'x'.repeat(80) + '\n```', 'doc')
  assert.ok(long.children[0].topic.endsWith('…'))
  assert.ok([...long.children[0].topic].length <= 7 + 40 + 1)
})

test('paragraphs become text/md block nodes (019 block concept)', () => {
  // 019 段落升格：不再塞 description，自己成为节点；含行内格式 → md，否则 text。
  const tree = parseMarkdownToTree('# T\nfirst note\nsecond line\n\nanother para', 'doc')
  assert.equal(tree.children.length, 1)
  assert.deepEqual([...tree.children[0].children.map((n) => n.kind)], ['text', 'text'])
  assert.equal(tree.children[0].children[0].topic, 'first note second line')
  assert.equal(tree.children[0].children[0].data.raw, 'first note second line')
  // 没有标题时挂到根
  const bare = parseMarkdownToTree('just text', 'doc')
  assert.equal(bare.children.length, 1)
  assert.equal(bare.children[0].kind, 'text')
  assert.equal(bare.children[0].topic, 'just text')
  // 行内格式分流：含粗体/行内代码/链接 → md 块（原文完整存 data.raw）
  const mixed = parseMarkdownToTree('plain words\n\n**bold** and `code` and [t](https://x.y)', 'doc')
  assert.equal(mixed.children[0].kind, 'text')
  assert.equal(mixed.children[1].kind, 'md')
  assert.equal(mixed.children[1].data.raw, '**bold** and `code` and [t](https://x.y)')
  assert.equal(hasInlineFormat('plain words'), false)
  assert.equal(hasInlineFormat('**bold**'), true)
  assert.equal(hasInlineFormat('see [doc](https://a.b)'), true)
})

test('blockquotes become quote nodes with the first paragraph promoted (001 §3.1)', () => {
  // frontmatter 与分隔线仍跳过；引用不再被吞。
  const tree = parseMarkdownToTree('---\ntitle: x\n---\n# A\n---\n> quoted words\n> second line\n## B', 'doc')
  const [a] = tree.children
  assert.deepEqual([...a.children.map((n) => n.kind)], ['quote', 'heading'])
  // 首段提升为自身内容，其余成子节点；原文存 data.raw。
  assert.equal(a.children[0].topic, 'quoted words second line')
  assert.equal(a.children[0].data.raw, 'quoted words\nsecond line')
  // 递归：引用内的标题/段落照同一套块规则解析（首段被提升后不重复）。
  // 段落的既有语义：挂到最近的未闭合标题下（历史行为是塞进该节点的 description）。
  const nested = parseMarkdownToTree('> intro\n> ## Inner\n> more', 'doc')
  const [q] = nested.children
  assert.equal(q.kind, 'quote')
  assert.equal(q.topic, 'intro')
  assert.deepEqual([...q.children.map((n) => n.kind)], ['heading'])
  assert.equal(q.children[0].topic, 'Inner')
  assert.deepEqual([...q.children[0].children.map((n) => n.kind)], ['text'])
  assert.equal(q.children[0].children[0].topic, 'more')
})

test('tables become table nodes keeping every cell (019 block concept)', () => {
  const tree = parseMarkdownToTree('| h1 | h2 |\n| --- | --- |\n| a | b |\n| c | d |', 'doc')
  const [t] = tree.children
  assert.equal(t.kind, 'table')
  assert.equal(t.topic, '3×2 表格')
  // vm 里产出的数组原型来自另一个 realm，deepStrictEqual 会拒绝——展开拆进宿主数组。
  assert.deepEqual([...t.data.rows.map((r) => [...r])], [['h1', 'h2'], ['a', 'b'], ['c', 'd']])
  // 无分隔行的 | 行不是表格，退化为段落。
  const notTable = parseMarkdownToTree('| only | one |', 'doc')
  assert.equal(notTable.children[0].kind, 'text')
  assert.deepEqual([...parseTableRow('| a | b |')], ['a', 'b'])
  assert.equal(isTableSeparator('| --- | :---: |'), true)
  assert.equal(isTableSeparator('| a | b |'), false)
  // GFM 转义：\| 是字面竖线，不切单元格。
  assert.deepEqual([...parseTableRow('| a \\| b | c |')], ['a | b', 'c'])
  // GFM 对齐契约：列数钉在分隔行——少列补空、多列截断（未转义竖线切碎的行网格不参差）。
  const ragged = parseMarkdownToTree('| x | y |\n| --- | --- |\n| 三栏 [会|脑图|聊天] | ⚠️ |\n| only |', 'doc')
  const [rt] = ragged.children
  assert.equal(rt.kind, 'table')
  assert.deepEqual([...rt.data.rows.map((r) => [...r])], [
    ['x', 'y'],
    ['三栏 [会', '脑图'],
    ['only', ''],
  ])
})

test('unclosed leading --- is not treated as frontmatter (doc not swallowed)', () => {
  // 只有分隔线开头、没有闭合 ---：整篇曾被当 frontmatter 吞成空树。
  // 回退为普通解析：--- 按水平分隔线跳过，其余内容照旧
  // （正文段落归属最近的标题，挂在 A 名下而非根级）。
  const tree = parseMarkdownToTree('---\n# A\nbody words', 'doc')
  assert.deepEqual([...tree.children.map((n) => n.kind)], ['heading'])
  assert.equal(tree.children[0].topic, 'A')
  assert.deepEqual([...tree.children[0].children.map((n) => n.kind)], ['text'])
  // 正常闭合的 frontmatter 仍被跳过（既有契约不变）
  const closed = parseMarkdownToTree('---\ntitle: x\n---\n# A', 'doc')
  assert.deepEqual([...closed.children.map((n) => n.topic)], ['A'])
})

test('root-title echo only counts top-level H1 (H2 or quoted headings do not consume it)', () => {
  // H2 先行：随后的同名顶层 H1 仍应并入根节点。
  const t1 = parseMarkdownToTree('## sub\n# doc\nbody', 'doc')
  assert.deepEqual([...t1.children.map((n) => n.topic)], ['sub'])
  // 引用块内的标题不消耗回声名额（递归不参与回声）。
  const t2 = parseMarkdownToTree('> ## Inner\n# doc\nbody', 'doc')
  assert.deepEqual([...t2.children.map((n) => n.kind)], ['quote', 'text'])
  // 只有首个顶层 H1 参与回声：它不匹配时，之后的同名 H1 保留为节点。
  const t3 = parseMarkdownToTree('# other\n# doc', 'doc')
  assert.deepEqual([...t3.children.map((n) => n.topic)], ['other', 'doc'])
})

test('table column count follows the separator row per GFM', () => {
  // 分隔行 3 列：表头 2 列补空到 3，数据 3 列完整保留。
  const wide = parseMarkdownToTree('| a | b |\n| --- | --- | --- |\n| 1 | 2 | 3 |', 'doc')
  const [w] = wide.children
  assert.equal(w.kind, 'table')
  assert.deepEqual([...w.data.rows.map((r) => [...r])], [['a', 'b', ''], ['1', '2', '3']])
  assert.equal(w.topic, '2×3 表格')
  // 分隔行 2 列：表头 3 列截断到 2。
  const narrow = parseMarkdownToTree('| a | b | c |\n| --- | --- |\n| 1 | 2 |', 'doc')
  const [n] = narrow.children
  assert.deepEqual([...n.data.rows.map((r) => [...r])], [['a', 'b'], ['1', '2']])
})

test('code fences close only on a matching marker of at least the same length', () => {
  // ~~~ 块不会被 ``` 行提前关闭。
  const tilde = parseMarkdownToTree('~~~\n``` inside\nstill code\n~~~', 'doc')
  assert.equal(tilde.children.length, 1)
  assert.equal(tilde.children[0].kind, 'code')
  assert.equal(tilde.children[0].data.code, '``` inside\nstill code')
  // 闭合围栏至少与开启围栏等长。
  const long = parseMarkdownToTree('````\n```\nstill code\n````', 'doc')
  assert.equal(long.children.length, 1)
  assert.equal(long.children[0].data.code, '```\nstill code')
})

test('parseTableRow treats \\\\| as escaped backslash plus a real separator', () => {
  // 双反斜杠是转义的反斜杠，其后的 | 是真切分（GFM）——
  // 回归点是「照常切开」（旧代码误当转义竖线不切）；
  // 反斜杠对本身保留原样（与解析器其余处保留字面反斜杠一致）。
  assert.deepEqual([...parseTableRow('| a\\\\| b |')], ['a\\\\', 'b'])
  // 单反斜杠转义语义不变（输入 a\| 本无空格，还原后也无空格）。
  assert.deepEqual([...parseTableRow('| a\\| b |')], ['a| b'])
})

test('nodeFullText returns the complete own content per kind (020 copy full text)', () => {
  const tree = parseMarkdownToTree('para words\n\n```js\nconst a = 1\nconst b = 2\n```\n\n| h1 | h2 |\n| --- | --- |\n| a | b |\n\n> q1\n> q2', 'doc')
  const [text, code, table, quote] = tree.children
  // 散文块取原文（data.raw）。
  assert.equal(nodeFullText(text), 'para words')
  // 代码块取围栏全文，不是盒内摘要。
  assert.equal(nodeFullText(code), 'const a = 1\nconst b = 2')
  // 表格块按 Markdown 源码形态输出完整网格。
  assert.equal(nodeFullText(table), '| h1 | h2 |\n| --- | --- |\n| a | b |')
  // 引用块取整块引用源码。
  assert.equal(nodeFullText(quote), 'q1\nq2')
  assert.equal(nodeFullText(null), '')
})

test('nodeFullText keeps the separator row for header-only tables (038 regression)', () => {
  // 表头-only 表格（分隔行后无数据行）复制时也必须补分隔行，
  // 否则粘回 Markdown 不再是合法表格。
  const table = parseMarkdownToTree('| a | b |\n| --- | --- |\n', 'doc').children[0]
  assert.equal(table.kind, 'table')
  assert.equal(nodeFullText(table), '| a | b |\n| --- | --- |')
})

test('nodeFullText round-trips escaped table cells without changing their columns', () => {
	const table = parseMarkdownToTree('| value |\n| --- |\n| a \\| b |', 'doc').children[0]
	const copied = nodeFullText(table)
	const reparsed = parseMarkdownToTree(copied, 'doc').children[0]
	assert.deepEqual([...reparsed.data.rows.map((row) => [...row])], [['value'], ['a | b']])
})

test('037 nodeTreeText copies the selected subtree with two-space indentation', () => {
  const root = {
    id: 'focus', kind: 'heading', topic: '当前节点', data: {}, children: [
      { id: 'child', kind: 'text', topic: '子节点', data: { raw: '子节点' }, children: [
        { id: 'code', kind: 'code', topic: '[code] line 1', data: { code: 'line 1\nline 2' }, children: [] },
      ] },
      { id: 'empty', kind: 'placeholder', topic: '', data: {}, children: [] },
    ],
  }
  assert.equal(nodeTreeText(root), [
    '当前节点',
    '  子节点',
    '    line 1',
    '    line 2',
    `  ${EMPTY_NODE_MARKER}`,
  ].join('\n'))
})

test('037 nodeFocusPrompt describes the plugin and path but never includes descendants', () => {
  const grandchild = { id: 'grandchild', kind: 'text', topic: '禁止出现的孙节点', data: { raw: '禁止出现的孙节点' }, children: [] }
  const target = { id: 'target', kind: 'text', topic: '当前焦点', data: { raw: '当前焦点的完整内容' }, children: [grandchild] }
  const parent = { id: 'parent', kind: 'heading', topic: '父节点', data: {}, children: [target] }
  const root = { id: 'root', kind: 'root', topic: '文档根', data: {}, children: [parent] }
  const prompt = nodeFocusPrompt(root, target)

  assert.ok(prompt.includes('这是插件功能的一部分，不是用户普通聊天内容。'))
  assert.ok(prompt.includes('【文档根】 >>> 【父节点】 >>> 【当前焦点】'))
  assert.ok(prompt.includes('当前焦点的完整内容'))
  assert.ok(prompt.includes('不展开当前节点的子节点、孙子节点或其他下级内容'))
  assert.equal(prompt.includes('禁止出现的孙节点'), false)
  assert.equal(prompt.split('已理解和对齐您选中的节点，我们开始聊吧~').length - 1, 1)
})

test('037 nodeFocusPrompt keeps an objectively existing empty node in the full path', () => {
  const empty = { id: 'empty', kind: 'placeholder', topic: '', data: {}, children: [] }
  const parent = { id: 'parent', kind: 'heading', topic: 'yyy', data: {}, children: [empty] }
  const root = { id: 'root', kind: 'root', topic: 'xxx', data: {}, children: [parent] }
  const prompt = nodeFocusPrompt(root, empty)

  assert.ok(prompt.includes(`【xxx】 >>> 【yyy】 >>> 【${EMPTY_NODE_MARKER}】`))
  assert.ok(prompt.includes(`【当前选中节点内容】\n${EMPTY_NODE_MARKER}`))
  assert.deepEqual([...nodePathTo(root, empty).map(nodePathLabel)], ['【xxx】', '【yyy】', `【${EMPTY_NODE_MARKER}】`])
})

test('037 path segments escape display delimiters without changing node content', () => {
  assert.equal(escapePathSegment('a【b】\nc >>> d'), 'a〔b〕 c >>> d')
  assert.equal(PATH_SEPARATOR, ' >>> ')
  assert.equal(nodePathLabel({ topic: 'a【b】' }), '【a〔b〕】')
})

test('nodePathText copies the root-to-current path with plain arrow-separated labels only', () => {
  const root = parseMarkdownToTree('# 节点2\n## 节点3\n### 节点4\n#### 不应复制的子节点', '节点1')
  const target = root.children[0].children[0].children[0]
  assert.equal(nodePathText(root, target), '节点1--->节点2--->节点3--->节点4')
  assert.equal(nodePathText(root, root), '节点1')
  assert.equal(nodePathText(root, null), '')
})

test('nodePathText identifies the correct branch even when node labels repeat', () => {
  const root = parseMarkdownToTree('# 分支甲\n- 同名节点\n# 分支乙\n- 同名节点', '根节点')
  const target = root.children[1].children[0]
  assert.equal(nodePathText(root, target), '根节点--->分支乙--->同名节点')
  assert.equal(nodePathText(root, { ...target }), '根节点--->分支乙--->同名节点')
})

test('nodePathText keeps empty path segments and makes multiline labels single-line', () => {
  const target = { id: 'empty', topic: '  ', children: [] }
  const parent = { id: 'parent', topic: '父节点\r\n第二行\t【原文】', children: [target] }
  const root = { id: 'root', topic: ' 根节点 ', children: [parent] }
  assert.equal(nodePathText(root, target), `根节点--->父节点 第二行 【原文】--->${EMPTY_NODE_MARKER}`)
  assert.equal(parent.topic, '父节点\r\n第二行\t【原文】', 'copying never edits the original node label')
  assert.equal(nodePathText(root, { id: 'missing', topic: '外部节点' }), '外部节点')
})

test('table parsing limits pathological grid expansion', () => {
  const cols = Array.from({ length: 101 }, () => '---').join(' | ')
  const rows = Array.from({ length: 1200 }, () => '| x |').join('\n')
  const table = parseMarkdownToTree(`| h |\n| ${cols} |\n${rows}`, 'doc').children[0]
  assert.equal(table.kind, 'table')
  assert.equal(table.data.truncated, true)
  assert.ok(table.data.rows.length * table.data.rows[0].length <= 10000)
  assert.equal(table.data.rows[0].length, 100)
})

test('node ids stay stable when siblings are inserted or removed', () => {
  const before = parseMarkdownToTree('# A\n- x\n- y', 'doc')
  const after = parseMarkdownToTree('# A\n- x\n- NEW\n- y', 'doc')
  const idOf = (tree, topic) => {
    const found = []
    const walk = (n) => {
      if (n.topic === topic) found.push(n.id)
      n.children.forEach(walk)
    }
    walk(tree)
    return found[0]
  }
  for (const topic of ['A', 'x', 'y']) {
    assert.equal(idOf(after, topic), idOf(before, topic), `id drifted for ${topic}`)
  }
  assert.notEqual(idOf(after, 'NEW'), idOf(before, 'x'))
})

test('duplicate identical siblings get unique ids', () => {
  const tree = parseMarkdownToTree('- dup\n- dup\n- dup', 'doc')
  const ids = tree.children.map((n) => n.id)
  assert.equal(new Set(ids).size, 3)
})

test('collectTreeIds gathers every node id including the root', () => {
  const tree = parseMarkdownToTree('# A\n- x\n  - y', 'doc')
  const ids = collectTreeIds(tree)
  assert.ok(ids.has('root'))
  assert.equal(ids.size, 4)
  assert.equal(collectTreeIds(null).size, 0)
})

test('planGrowthReveal animates only nodes missing from the previous id set', () => {
  // 兄弟插拔后稳定 id 不漂移（上方同款断言）→ 旧节点不进计划，只有新增节点渐显。
  const before = parseMarkdownToTree('# A\n- x\n- y', 'doc')
  const after = parseMarkdownToTree('# A\n- x\n- NEW\n- y', 'doc')
  const plan = planGrowthReveal(after, collectTreeIds(before))
  assert.equal(plan.nodes.size, 1)
  assert.ok(plan.nodes.has(after.children[0].children[1].id))
  assert.equal(plan.nodes.get(after.children[0].children[1].id), 0)
  // 连线浮现挂在其父节点（A）上，延迟 = 最早新子节点。
  assert.ok(plan.edges.has(after.children[0].id))
  assert.equal(plan.edges.size, 1)
  assert.ok(plan.totalMs > 0)
  // 无新增/变化 → 不出动画计划（旧节点不重播）。
  assert.equal(planGrowthReveal(after, collectTreeIds(after)), null)
})

test('planGrowthReveal covers first screen (null prev) and text-edited nodes', () => {
  // 首屏/切文档：全量节点含根，广度优先（根 → 一层子 → 二层孙）。
  const first = parseMarkdownToTree('# A\n- x\n  - deep\n# B', 'doc')
  const full = planGrowthReveal(first, null)
  assert.equal(full.nodes.size, 5)
  assert.ok(full.nodes.has('root'))
  const byDelay = [...full.nodes.entries()].sort((a, b) => a[1] - b[1])
  assert.equal(byDelay[0][0], 'root')
  assert.deepEqual([...full.nodes.values()].sort((a, b) => a - b), [0, 90, 180, 270, 360])
  // 文本修改 = 结构路径/内容变化 → 归入「变化」节点照样渐显。标题改名会
  // 级联其后代的结构路径（父路径进 id）→ 改名标题连同子树一起渐显。
  const edited = parseMarkdownToTree('# A 改名\n- x\n  - deep\n# B', 'doc')
  const diff = planGrowthReveal(edited, collectTreeIds(first))
  assert.equal(diff.nodes.size, 3)
  assert.ok(diff.nodes.has(edited.children[0].id))
  // 未改动的另一支（heading B）不受影响。
  assert.ok(!diff.nodes.has(edited.children[1].id))
})

test('planGrowthReveal staggers breadth-first and compresses large batches within budget', () => {
  // BFS 层级序：同层先于下层（A、B 先于 C），与文档先序（A、C、B）不同。
  const tree = parseMarkdownToTree('# A\n  - C\n# B'.replace('  - C', '## C'), 'doc')
  const plan = planGrowthReveal(tree, null)
  const delayOf = (topic) => {
    let found = null
    const walk = (n) => {
      if (n.topic === topic) found = plan.nodes.get(n.id)
      n.children.forEach(walk)
    }
    walk(tree)
    return found
  }
  assert.ok(delayOf('A') < delayOf('B'))
  assert.ok(delayOf('B') < delayOf('C'))
  // 大图：200 节点错峰自动压缩，末节点延迟 + 动画时长 ≤ 2s 预算。
  const big = parseMarkdownToTree(Array.from({ length: 200 }, (_, i) => `- item ${i}`).join('\n'), 'doc')
  const bigPlan = planGrowthReveal(big, null)
  assert.equal(bigPlan.nodes.size, 201)
  assert.ok(bigPlan.totalMs <= 2000)
  const step = bigPlan.nodes.get(big.children[1].id)
  assert.ok(step > 0 && step <= 90)
})

test('reduceDocuments replays tool results and follows renames', () => {
  const nodes = [
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/plan.md', rootTitle: 'plan', content: '' }),
    { kind: 'user/message' },
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/plan.md', content: '# A\n' }),
    toolResultNode('mindmap_get', { ok: true, op: 'get', path: '/w/other.md', content: 'zzz' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/renamed.md', renamedFrom: '/w/plan.md', content: '# B\n' }),
    toolResultNode('bash', 'irrelevant'),
    toolResultNode('mindmap_get', 'not json', {}),
    toolResultNode('mindmap_get', { ok: false }, {}),
  ]
  const docs = reduceDocuments(nodes)
  assert.deepEqual([...docs.order], ['/w/other.md', '/w/renamed.md'])
  assert.equal(docs.byPath['/w/renamed.md'].content, '# B\n')
  assert.equal(docs.byPath['/w/renamed.md'].rootTitle, 'renamed')
  assert.equal(docs.byPath['/w/renamed.md'].renamedFrom, '/w/plan.md')
  assert.equal(docs.byPath['/w/plan.md'], undefined)
})

test('reduceDocuments remembers the latest open intent even when an update follows it', () => {
  const nodes = [
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/a.md', content: '' }, { callId: 'create-a' }),
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/b.md', content: '' }, { callId: 'create-b' }),
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' }, { callId: 'open-a' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/a.md', content: 'a\n- child' }, { callId: 'update-a' }),
  ]
  const docs = reduceDocuments(nodes)
  assert.equal(docs.latestOpeningPath, '/w/a.md')
  assert.equal(docs.latestOpeningEventKey, 'call:open-a')
  assert.equal(docs.byPath['/w/a.md'].openingEventKey, 'call:open-a')
  assert.equal(autoOpenTarget(docs, null), '/w/a.md')
  assert.equal(autoOpenTarget(docs, new Set(['call:create-a', 'call:create-b'])), '/w/a.md')
})

test('reduceDocuments replays a mindmap result nested in a code tool subCalls list', () => {
  const docs = reduceDocuments([
    toolResultWithSubCalls('code', 'ignored parent result', [
      toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/nested.md', content: '# Nested\n' }, { callId: 'nested-open' }),
    ], { callId: 'code-parent' }),
  ])
  assert.deepEqual([...docs.order], ['/w/nested.md'])
  assert.equal(docs.byPath['/w/nested.md'].content, '# Nested\n')
  assert.equal(docs.byPath['/w/nested.md'].eventKey, 'call:nested-open')
  assert.equal(docs.byPath['/w/nested.md'].openingEventKey, 'call:nested-open')
  assert.equal(docs.latestOpeningPath, '/w/nested.md')
})

test('reduceDocuments follows multiple levels of subCalls in event order', () => {
  const docs = reduceDocuments([
    toolResultWithSubCalls('code', 'ignored', [
      toolResultWithSubCalls('bash', 'ignored', [
        toolResultWithSubCalls('wrapper', 'ignored', [
          toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/deep.md', content: 'first' }, { callId: 'deep-create' }),
          toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/deep.md', content: 'latest' }, { callId: 'deep-update' }),
        ], { callId: 'wrapper-call' }),
      ], { callId: 'bash-call' }),
    ], { callId: 'code-call' }),
  ])
  assert.deepEqual([...docs.order], ['/w/deep.md'])
  assert.equal(docs.byPath['/w/deep.md'].content, 'latest')
  assert.equal(docs.byPath['/w/deep.md'].eventKey, 'call:deep-update')
  assert.equal(docs.byPath['/w/deep.md'].openingEventKey, 'call:deep-create')
})

test('reduceDocuments ignores an errored nested mindmap result', () => {
  const docs = reduceDocuments([
    toolResultWithSubCalls('code', 'ignored', [
      toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/error.md', content: 'must not show' }, {
        callId: 'nested-error',
        isError: true,
      }),
    ]),
  ])
  assert.deepEqual([...docs.order], [])
  assert.equal(docs.byPath['/w/error.md'], undefined)
  assert.equal(docs.latestOpeningPath, null)
})

test('reduceDocuments migrates the latest opening path and event across a rename', () => {
  const docs = reduceDocuments([
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/old.md', content: 'old' }, { callId: 'open-old' }),
    toolResultNode('mindmap_update', {
      ok: true,
      op: 'update',
      path: '/w/new.md',
      renamedFrom: '/w/old.md',
      content: 'new',
    }, { callId: 'rename-new' }),
  ])
  assert.equal(docs.latestOpeningPath, '/w/new.md')
  assert.equal(docs.latestOpeningEventKey, 'call:open-old')
  assert.equal(docs.byPath['/w/new.md'].openingEventKey, 'call:open-old')
  assert.equal(autoOpenTarget(docs, null), '/w/new.md')
  assert.equal(docs.byPath['/w/old.md'], undefined)
})

test('repeated nested mindmap_open results expose the newest opening event', () => {
  const first = reduceDocuments([
    toolResultWithSubCalls('code', 'ignored', [
      toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/repeat.md', content: 'v1' }, { callId: 'nested-open-1' }),
    ]),
  ])
  const repeated = reduceDocuments([
    toolResultWithSubCalls('code', 'ignored', [
      toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/repeat.md', content: 'v1' }, { callId: 'nested-open-1' }),
    ]),
    toolResultWithSubCalls('code', 'ignored', [
      toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/repeat.md', content: 'v2' }, { callId: 'nested-open-2' }),
    ]),
  ])
  assert.equal(repeated.byPath['/w/repeat.md'].openingEventKey, 'call:nested-open-2')
  assert.equal(repeated.latestOpeningEventKey, 'call:nested-open-2')
  assert.equal(autoOpenTarget(repeated, openingEventKeys(first)), '/w/repeat.md')
})

test('autoOpenTarget ignores already consumed opens but switches to a repeated open', () => {
  const first = reduceDocuments([
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' }, { callId: 'open-a-1' }),
  ])
  assert.deepEqual([...openingEventKeys(first)], ['call:open-a-1'])
  assert.equal(autoOpenTarget(first, openingEventKeys(first)), null)

  const repeated = reduceDocuments([
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' }, { callId: 'open-a-1' }),
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' }, { callId: 'open-a-2' }),
  ])
  assert.equal(autoOpenTarget(repeated, openingEventKeys(first)), '/w/a.md')
})

// issue #4：焦点同步的比较基准必须事件驱动——order 只反映首次出现（创建）
// 顺序，两文档并存后 order 末位永远钉在较新文档上，显示旧文档时比较永不
// 相等，这是自发消息循环的根因。latestActivePath = 最后一次 create/open/
// update 成功事件的文档（get 是纯读，不移动焦点）。
test('reduceDocuments tracks latestActivePath by event, not creation order (issue #4)', () => {
  const twoDocs = reduceDocuments([
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/older.md', content: '' }, { callId: 'create-older' }),
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/newer.md', content: '' }, { callId: 'create-newer' }),
  ])
  // order 仍是创建序（快照回放的既有语义不变）；焦点跟随最后的事件。
  assert.deepEqual([...twoDocs.order], ['/w/older.md', '/w/newer.md'])
  assert.equal(twoDocs.latestActivePath, '/w/newer.md')

  // 重新打开旧文档：order 不动，焦点移过去——比较从此可达「相等」。
  const reopened = reduceDocuments([
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/older.md', content: '' }, { callId: 'create-older' }),
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/newer.md', content: '' }, { callId: 'create-newer' }),
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/older.md', content: 'older' }, { callId: 'open-older' }),
  ])
  assert.deepEqual([...reopened.order], ['/w/older.md', '/w/newer.md'], 'order keeps first-seen positions')
  assert.equal(reopened.latestActivePath, '/w/older.md')

  // update（AI 编辑）同样移动焦点；get（纯读）不动。
  const edited = reduceDocuments([
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/older.md', content: '' }, { callId: 'create-older' }),
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/newer.md', content: '' }, { callId: 'create-newer' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/older.md', content: '# A' }, { callId: 'update-older' }),
  ])
  assert.equal(edited.latestActivePath, '/w/older.md')
  const read = reduceDocuments([
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/older.md', content: '' }, { callId: 'create-older' }),
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/newer.md', content: '' }, { callId: 'create-newer' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/older.md', content: '# A' }, { callId: 'update-older' }),
    toolResultNode('mindmap_get', { ok: true, op: 'get', path: '/w/newer.md', content: 'read only' }, { callId: 'get-newer' }),
  ])
  assert.equal(read.latestActivePath, '/w/older.md', 'a read-only get must not move the focus baseline')

  // renameRoot：update 携带新路径，焦点跟到新路径；merge 透传。
  const renamed = reduceDocuments([
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/older.md', content: 'older' }, { callId: 'open-older' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/renamed.md', renamedFrom: '/w/older.md', content: '# B' }, { callId: 'update-rename' }),
  ])
  assert.equal(renamed.latestActivePath, '/w/renamed.md')
  const merged = mergeDocuments(renamed, {})
  assert.equal(merged.latestActivePath, '/w/renamed.md', 'mergeDocuments passes the event focus through')
  assert.equal(reduceDocuments([]).latestActivePath, null, 'empty replay has no focus')
})

test('mergeDocuments: snapshot wins, locals append, rename drops stale local tabs', () => {
  const snapshot = {
    order: ['/w/a.md', '/w/renamed.md'],
    byPath: {
      '/w/a.md': { path: '/w/a.md', rootTitle: 'a', content: 'AI 版', op: 'open', callId: 'c1', renamedFrom: null },
      '/w/renamed.md': { path: '/w/renamed.md', rootTitle: 'renamed', content: 'x', op: 'update', callId: 'c2', renamedFrom: '/w/old.md' },
    },
  }
  const locals = {
    '/w/a.md': { path: '/w/a.md', rootTitle: 'a', content: '本地占位', op: 'local', callId: null, renamedFrom: null },
    '/w/b.md': { path: '/w/b.md', rootTitle: 'b', content: '本地', op: 'local', callId: null, renamedFrom: null },
    '/w/old.md': { path: '/w/old.md', rootTitle: 'old', content: '旧名', op: 'local', callId: null, renamedFrom: null },
  }
  const merged = mergeDocuments(snapshot, locals)
  // 快照优先：同 path 用 AI 版
  assert.equal(merged.byPath['/w/a.md'].content, 'AI 版')
  // 本地追加在快照之后
  assert.deepEqual([...merged.order], ['/w/a.md', '/w/renamed.md', '/w/b.md'])
  // renamedFrom 指向的本地旧名条目被丢弃
  assert.equal(merged.byPath['/w/old.md'], undefined)
  assert.equal(merged.byPath['/w/b.md'].content, '本地')
})

test('nodesFingerprint changes when a node is appended in place (same array reference)', () => {
  // 016 故障 B 根因：store 原地改数组（引用不变、长度/结构已变）——
  // 引用比较短路失效，指纹按值比较必须感知。
  const nodes = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'a' })]
  const before = nodesFingerprint(nodes)
  nodes.push(toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/a.md', content: 'b' }))
  const after = nodesFingerprint(nodes)
  assert.notEqual(after, before)
  // 同内容重复计算稳定（selector 值比较语义，不引发多余重渲染）
  assert.equal(nodesFingerprint(nodes), after)
  // 非数组输入
  assert.equal(nodesFingerprint(null), '[]')
  assert.equal(nodesFingerprint(undefined), '[]')
})

test('nodesFingerprint tracks structure identity only, ignoring content text', () => {
  // content 文本变化（流式 token 增长）不改变指纹——避免每个 token 都重算快照
  const a = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'x'.repeat(100) }, { callId: 'c1' })]
  const b = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'y'.repeat(50) }, { callId: 'c1' })]
  assert.equal(nodesFingerprint(a), nodesFingerprint(b))
  // 结构身份差异会变指纹：callId
  const otherCall = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: 'x' }, { callId: 'c2' })]
  assert.notEqual(nodesFingerprint(a), nodesFingerprint(otherCall))
  // 结构身份差异会变指纹：isError
  const errored = [toolResultNode('mindmap_open', 'oops', { isError: true, callId: 'c1' })]
  assert.notEqual(nodesFingerprint(a), nodesFingerprint(errored))
  // 结构身份差异会变指纹：subCalls 数量（嵌套调用树）
  const nested = [toolResultWithSubCalls('code', 'ignored', [
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/n.md', content: '' }, { callId: 'c1' }),
  ], { callId: 'c9' })]
  const nestedMore = [toolResultWithSubCalls('code', 'ignored', [
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/n.md', content: '' }, { callId: 'c1' }),
    toolResultNode('mindmap_get', { ok: true, op: 'get', path: '/w/n.md', content: '' }, { callId: 'c2' }),
  ], { callId: 'c9' })]
  assert.notEqual(nodesFingerprint(nested), nodesFingerprint(nestedMore))
})

test('reduceDocuments collects errored mindmap results as error signals without polluting docs', () => {
  // S2 成因：host 工具抛错 → isError 纯文本结果。不进文档集（语义不变），
  // 但记为 latestError（无路径归因，message 取原文）。
  const docs = reduceDocuments([
    toolResultNode('mindmap_open', 'Mindmap not found: "/w/a.md".', { isError: true, callId: 'err-1' }),
  ])
  assert.deepEqual([...docs.order], [])
  assert.equal(docs.byPath['/w/a.md'], undefined)
  assert.equal(docs.latestError.message, 'Mindmap not found: "/w/a.md".')
  assert.equal(docs.latestError.op, 'mindmap_open')
  assert.equal(docs.latestError.eventKey, 'call:err-1')
  assert.equal(Object.keys(docs.errorByPath).length, 0)
})

test('reduceDocuments attributes path-carrying failures to errorByPath and success clears them', () => {
  // 有 JSON 信封但 ok!==true：可归因路径的进 errorByPath
  const failed = reduceDocuments([
    toolResultNode('mindmap_open', { ok: false, op: 'open', path: '/w/a.md', error: { message: 'not found' } }, { callId: 'err-1' }),
  ])
  assert.equal(failed.errorByPath['/w/a.md'].message, 'not found')
  assert.equal(failed.errorByPath['/w/a.md'].eventKey, 'call:err-1')
  assert.equal(failed.byPath['/w/a.md'], undefined)
  assert.equal(failed.latestError.eventKey, 'call:err-1')

  // 成功结果清除同路径历史错误；latestError 保留最近一次失败（日志语义，
  // 面板按「点击时刻基线」过滤旧错误）
  const recovered = reduceDocuments([
    toolResultNode('mindmap_open', { ok: false, op: 'open', path: '/w/a.md', error: { message: 'not found' } }, { callId: 'err-1' }),
    toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: '# A\n' }, { callId: 'ok-1' }),
  ])
  assert.equal(recovered.errorByPath['/w/a.md'], undefined)
  assert.equal(recovered.byPath['/w/a.md'].content, '# A\n')
  assert.equal(recovered.latestError.eventKey, 'call:err-1')
})

test('mergeDocuments drops a local placeholder that matches a snapshot doc case-insensitively', () => {
  // S5 成因：macOS 大小写不敏感 FS 上，AI 回传的规范 path（/w/Docs/Plan.md）
  // 与树点击 key（/w/docs/plan.md）仅大小写不同——占位被丢弃、保留规范 path，
  // 加载态随之解除（auto-open / 焦点同步照常接管）。
  const snapshot = {
    order: ['/w/Docs/Plan.md'],
    byPath: {
      '/w/Docs/Plan.md': { path: '/w/Docs/Plan.md', rootTitle: 'Plan', content: '# A\n', op: 'open', callId: 'c1', renamedFrom: null },
    },
    latestOpeningPath: '/w/Docs/Plan.md',
    latestOpeningEventKey: 'call:c1',
  }
  const merged = mergeDocuments(snapshot, {
    '/w/docs/plan.md': { path: '/w/docs/plan.md', rootTitle: 'plan', content: '', op: 'local', callId: null, renamedFrom: null },
  })
  assert.equal(merged.byPath['/w/docs/plan.md'], undefined)
  assert.equal(merged.byPath['/w/Docs/Plan.md'].content, '# A\n')
  assert.deepEqual([...merged.order], ['/w/Docs/Plan.md'])
  // 错误信号透传 + 容缺（旧快照无错误字段）。errorByPath 是 vm 域对象，
  // deepEqual 会因跨 realm 原型不等而失败（012 同款坑）——断言键数。
  assert.equal(Object.keys(merged.errorByPath).length, 0)
  assert.equal(merged.latestError, null)

  // 小写不碰撞的其它本地占位不受影响
  const distinct = mergeDocuments(snapshot, {
    '/w/docs/other.md': { path: '/w/docs/other.md', rootTitle: 'other', content: '', op: 'local', callId: null, renamedFrom: null },
  })
  assert.equal(distinct.byPath['/w/docs/other.md'].op, 'local')
  assert.deepEqual([...distinct.order], ['/w/Docs/Plan.md', '/w/docs/other.md'])
})

test('mergeDocuments keeps a live snapshot doc when another doc renamedFrom its path', () => {
  // A 改名 B（B.renamedFrom=A）后，A 又被重建为快照文档，且本地还有 A 占位：
  // 丢弃只应移除本地旧名条目，不能把新快照 A 一起删掉
  // （旧代码 order 有 A、byPath 无 A，面板打不开）。
  const snapshot = {
    order: ['/w/a.md', '/w/b.md'],
    byPath: {
      '/w/a.md': { path: '/w/a.md', rootTitle: 'a', content: '重生', op: 'create', callId: 'c2', renamedFrom: null },
      '/w/b.md': { path: '/w/b.md', rootTitle: 'b', content: '改名', op: 'update', callId: 'c1', renamedFrom: '/w/a.md' },
    },
  }
  const merged = mergeDocuments(snapshot, {
    '/w/a.md': { path: '/w/a.md', rootTitle: 'a', content: '本地占位', op: 'local', callId: null, renamedFrom: null },
  })
  assert.equal(merged.byPath['/w/a.md'].content, '重生')
  assert.deepEqual([...merged.order], ['/w/a.md', '/w/b.md'])
})

test('matchDocError matches exact and case-insensitive paths and honors the since baseline', () => {
  const base = reduceDocuments([
    toolResultNode('mindmap_open', { ok: false, op: 'open', path: '/w/Docs/Plan.md', error: { message: 'not found' } }, { callId: 'err-1' }),
    toolResultNode('mindmap_update', 'write failed', { isError: true, callId: 'err-2' }),
  ])
  // 精确匹配
  assert.equal(matchDocError(base, '/w/Docs/Plan.md').eventKey, 'call:err-1')
  // 小写 fallback（本地占位路径与快照规范 path 仅大小写不同）
  assert.equal(matchDocError(base, '/w/docs/plan.md').eventKey, 'call:err-1')
  // 无匹配路径 → null（无基线时不回落 latestError）
  assert.equal(matchDocError(base, '/w/none.md'), null)

  // 基线（openMindmap 点击时刻 errorEventKeys）过滤旧错误：不归因
  const since = errorEventKeys(base)
  assert.ok(since.has('call:err-1'))
  assert.ok(since.has('call:err-2'))
  assert.equal(matchDocError(base, '/w/Docs/Plan.md', since), null)

  // 基线之后新出现的 latestError（无路径归因）兜底命中——host 抛错的
  // 纯文本结果没有 path，靠这条路径归因到在途的打开请求
  const next = reduceDocuments([
    toolResultNode('mindmap_open', { ok: false, op: 'open', path: '/w/Docs/Plan.md', error: { message: 'not found' } }, { callId: 'err-1' }),
    toolResultNode('mindmap_update', 'write failed', { isError: true, callId: 'err-2' }),
    toolResultNode('mindmap_open', 'read timeout', { isError: true, callId: 'err-3' }),
  ])
  assert.equal(matchDocError(next, '/w/Docs/Plan.md', since).eventKey, 'call:err-3')

  // 容缺：空快照 / 旧结构
  assert.equal(matchDocError({}, '/w/a.md'), null)
  assert.deepEqual([...errorEventKeys(null)], [])
})

test('reduceDocuments ignores error results and derives rootTitle from the path', () => {
  const nodes = [
    toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/a.md', content: '' }),
    toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/a.md', content: 'x' }, { isError: true }),
  ]
  const docs = reduceDocuments(nodes)
  assert.equal(docs.byPath['/w/a.md'].content, '')
  const bare = reduceDocuments([toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/deep/my map.md', content: 'c' })])
  assert.equal(bare.byPath['/w/deep/my map.md'].rootTitle, 'my map')
})

test('stemOf and resultTextOfBlocks helpers', () => {
  assert.equal(stemOf('/w/sub/name.md'), 'name')
  assert.equal(stemOf('name'), 'name')
  assert.equal(resultTextOfBlocks([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]), 'a\nb')
  assert.equal(resultTextOfBlocks(undefined), '')
})

test('buildExportSvg renders the tree with connectors and placeholder labels', () => {
  const tree = parseMarkdownToTree('# A & <b>\n- x\n- \n- y', '导出&测试')
  const { svg, width, height } = buildExportSvg(tree)
  assert.ok(svg.startsWith('<svg'))
  assert.ok(svg.includes('导出&amp;测试'))
  assert.ok(svg.includes('A &amp; &lt;b&gt;'))
  assert.ok(svg.includes('待填写'))
  assert.ok(svg.includes('<path'))
  assert.ok(width > 0 && height > 0)
})

test('buildExportSvg renders any subtree as its own rooted export', () => {
  // 017 节点右键「复制/导出为图片」：buildExportSvg 以任意节点为根重排——
  // 子树根照常渲染、子树外的兄弟不出现、叶子子树无连线。
  const tree = parseMarkdownToTree('# A\n- x\n  - deep\n# Z\n- y', 'doc')
  const sub = buildExportSvg(tree.children[0])
  assert.ok(sub.svg.includes('>A<'))
  assert.ok(sub.svg.includes('>x<'))
  assert.ok(sub.svg.includes('>deep<'))
  assert.ok(sub.svg.includes('<path'))
  assert.ok(!sub.svg.includes('>y<'))
  assert.ok(sub.width > 0 && sub.height > 0)
  const leaf = buildExportSvg(tree.children[0].children[0].children[0])
  assert.ok(leaf.svg.includes('>deep<'))
  assert.ok(!leaf.svg.includes('<path'))
})

// —— 025 草稿保护 ——

test('readDraftText probes the known draft shapes and reports unknown as null', () => {
  assert.equal(readDraftText({ getDraft: () => '写到一半' }), '写到一半')
  assert.equal(readDraftText({ draft: '写到一半' }), '写到一半')
  assert.equal(readDraftText({ getState: () => ({ draft: '写到一半' }) }), '写到一半')
  // 宿主没有暴露草稿：不可知，必须是 null 而不是空串
  assert.equal(readDraftText({ setDraft() {}, submit() {} }), null)
  assert.equal(readDraftText(null), null)
  // 读取抛错同样按不可知处理
  assert.equal(readDraftText({ getDraft() { throw new Error('nope') } }), null)
})

test('draftBlocksAutoSend preserves unreadable drafts while local file opening stays independent', () => {
  assert.equal(draftBlocksAutoSend({ setDraft() {}, submit() {} }), true)
  assert.equal(draftBlocksAutoSend(undefined), true)
  // 可读且为空 → 放行；可读且非空 → 拦截
  assert.equal(draftBlocksAutoSend({ getDraft: () => '   ' }), false)
  assert.equal(draftBlocksAutoSend({ getDraft: () => '写到一半' }), true)
})

test('037 submitNodeFocusMessage writes the prompt before submitting and protects drafts', () => {
  const calls = []
  const actions = {
    getDraft: () => '',
    setDraft(value) { calls.push(['draft', value]) },
    submit() { calls.push(['submit']) },
  }
  assert.equal(submitNodeFocusMessage(actions, '节点焦点消息'), true)
  assert.deepEqual(calls, [['draft', '节点焦点消息'], ['submit']])

  assert.throws(
    () => submitNodeFocusMessage({ getDraft: () => '用户正在输入', setDraft() {}, submit() {} }, '不能覆盖'),
    /未发送内容/,
  )
  assert.throws(() => submitNodeFocusMessage(null, '无法发送'), /不支持自动发送/)
})

test('host input snapshots protect text, inline references, attachments, and unknown state', () => {
  const calls = []
  const actions = { setDraft: text => calls.push(text), submit: () => calls.push('submit') }
  for (const state of [null, {}, { draft: '' }, { draft: '写到一半', attachmentIds: [] }, { draft: '文件引用', attachmentIds: [] }, { draft: '', attachmentIds: ['attachment-1'] }]) {
    assert.equal(draftBlocksAutoSend(actions, () => state), true)
    assert.throws(() => submitNodeFocusMessage(actions, '不能覆盖', () => state), /未发送内容|无法读取/)
  }
  assert.deepEqual(calls, [])
  assert.equal(readDraftText(actions, () => ({ draft: '正式快照', attachmentIds: [] })), '正式快照')
  assert.equal(draftBlocksAutoSend(actions, () => ({ draft: '', attachmentIds: [] })), false)
  assert.equal(submitNodeFocusMessage(actions, '节点讨论', () => ({ draft: '', attachmentIds: [] })), true)
  assert.deepEqual(calls, ['节点讨论', 'submit'])
  assert.equal(draftBlocksAutoSend({ getDraft: () => '' }, () => { throw new Error('disconnected') }), true)
})

test('disk reads replace their baseline snapshot until a newer tool event arrives', () => {
  const path = '/w/plan.md'
  const old = toolResultNode('mindmap_open', { ok: true, op: 'open', path, content: '# Old', revision: 'old' }, { callId: 'read-baseline' })
  const snapshot = reduceDocuments([old])
  const local = { path, rootTitle: 'plan', op: 'local-read', content: '# Disk', revision: 'disk', snapshotEventKey: snapshot.byPath[path].eventKey }
  assert.equal(mergeDocuments(snapshot, { [path]: local }).byPath[path], local)
  assert.equal(snapshot.byPath[path].revision, 'old')
  const next = reduceDocuments([old, toolResultNode('mindmap_update', { ok: true, op: 'update', path, content: '# New tool', revision: 'next' }, { callId: 'after-disk' })])
  assert.equal(mergeDocuments(next, { [path]: local }).byPath[path].content, '# New tool')
  const renamed = reduceDocuments([old, toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/new.md', renamedFrom: path, content: '# Renamed' })])
  assert.equal(mergeDocuments(renamed, { [path]: local }).byPath[path], undefined)
})

test('session replay caches finished JSON results and invalidates changed or newly appended results', () => {
  const originalJson = vm.runInContext('JSON', sandboxContext)
  let parses = 0
  sandboxContext.JSON = { parse(value) { parses += 1; return originalJson.parse(value) }, stringify: originalJson.stringify }
  try {
    const reducer = runtime.internals.createDocumentReducer()
    const nodes = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/plan.md', content: '# A' }, { callId: 'cache-a' })]
    reducer(nodes)
    assert.equal(parses, 1)
    reducer(nodes)
    assert.equal(parses, 1, 'unchanged history is not parsed again')
    nodes[0].content[0].text = JSON.stringify({ ok: true, op: 'open', path: '/w/plan.md', content: '# Changed' })
    assert.equal(reducer(nodes).byPath['/w/plan.md'].content, '# Changed')
    assert.equal(parses, 2)
    nodes.push(toolResultNode('code', {}, { callId: 'outer' }))
    nodes[1].subCalls = [toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/plan.md', content: '# Nested' }, { callId: 'cache-b' })]
    const cached = reducer(nodes)
    assert.equal(parses, 3, 'only the new nested mindmap result is parsed')
    assert.equal(cached.byPath['/w/plan.md'].content, '# Nested')
    sandboxContext.JSON = originalJson
    assert.deepEqual(JSON.parse(JSON.stringify(cached)), JSON.parse(JSON.stringify(reduceDocuments(nodes))))
  } finally {
    sandboxContext.JSON = originalJson
  }
})

// —— 025 子树折叠 ——

test('toggleCollapsed adds and removes ids without mutating the input set', () => {
  const base = new Set(['a'])
  const added = toggleCollapsed(base, 'b')
  assert.deepEqual([...added].sort(), ['a', 'b'])
  assert.deepEqual([...base], ['a'], '入参集合不可被就地改写')
  const removed = toggleCollapsed(added, 'a')
  assert.deepEqual([...removed], ['b'])
  // 缺省入参（首次折叠）照常成集
  assert.deepEqual([...toggleCollapsed(undefined, 'x')], ['x'])
})

test('countDescendants counts the whole subtree below a node', () => {
  const tree = parseMarkdownToTree('# A\n- x\n  - deep\n- y', 'doc')
  const heading = tree.children[0]
  assert.equal(countDescendants(heading), 3)
  assert.equal(countDescendants(heading.children[0]), 1)
  assert.equal(countDescendants(heading.children[1]), 0)
  assert.equal(countDescendants(null), 0)
})

test('pruneCollapsed drops ids the reparsed tree no longer has', () => {
  const before = parseMarkdownToTree('# A\n- x\n- gone', 'doc')
  const after = parseMarkdownToTree('# A\n- x', 'doc')
  const kept = before.children[0].children[0].id
  const dropped = before.children[0].children[1].id
  const pruned = pruneCollapsed(new Set([kept, dropped]), after)
  assert.deepEqual([...pruned], [kept])
  // 无变化时返回同一引用，避免制造多余重渲染
  const stable = new Set([kept])
  assert.equal(pruneCollapsed(stable, after), stable)
  const empty = new Set()
  assert.equal(pruneCollapsed(empty, after), empty)
})

// TreeRow 用 jsx 桩渲染：子组件不递归执行，直接检查本行返回的 props 树。
function treeRowParts(node, collapsed, onToggleCollapse) {
  const row = TreeRow({ node, theme: null, collapsed, onToggleCollapse })
  const children = row.props.children.filter(Boolean)
  return {
    toggle: children.find((el) => el.props && el.props['data-mindmap-collapse'] !== undefined) ?? null,
    childrenColumn: children.find((el) => el.props && el.props['data-mindmap-children'] !== undefined) ?? null,
  }
}

test('TreeRow renders a collapse toggle only for parents and hides the subtree when collapsed', () => {
  const tree = parseMarkdownToTree('# A\n- x\n  - deep', 'doc')
  const heading = tree.children[0]
  const leaf = heading.children[0].children[0]

  const expanded = treeRowParts(heading, new Set(), () => {})
  assert.ok(expanded.toggle, '有子节点的行应渲染折叠开关')
  assert.equal(expanded.toggle.props.children, '−')
  assert.ok(expanded.childrenColumn, '展开态应渲染子列')

  const folded = treeRowParts(heading, new Set([heading.id]), () => {})
  assert.equal(folded.toggle.props.children, '+')
  assert.equal(folded.childrenColumn, null, '折叠态不得渲染子列')
  assert.ok(folded.toggle.props.title.includes('2'), '提示应说明隐藏了多少节点')

  // 叶子没有开关
  assert.equal(treeRowParts(leaf, new Set(), () => {}).toggle, null)
})

test('TreeRow collapse toggle reports the node id and never reaches the canvas click handler', () => {
  const tree = parseMarkdownToTree('# A\n- x', 'doc')
  const heading = tree.children[0]
  const toggled = []
  const { toggle } = treeRowParts(heading, new Set(), (id) => toggled.push(id))
  let stopped = 0
  let prevented = 0
  toggle.props.onClick({ stopPropagation: () => { stopped += 1 }, preventDefault: () => { prevented += 1 } })
  assert.deepEqual(toggled, [heading.id])
  assert.equal(stopped, 1, '必须阻断冒泡，否则会连带触发聚焦/取消选中')
  assert.equal(prevented, 1)
})

// —— 布局方向：横向（默认）/ 纵向（根在顶） ——

test('normalizeLayoutDirection falls back to horizontal for anything unknown', () => {
  assert.equal(normalizeLayoutDirection('vertical'), 'vertical')
  assert.equal(normalizeLayoutDirection('horizontal'), 'horizontal')
  // 旧设置读不到 / 未知值：行为必须与历史版本完全一致（横向）。
  assert.equal(normalizeLayoutDirection(undefined), 'horizontal')
  assert.equal(normalizeLayoutDirection(null), 'horizontal')
  assert.equal(normalizeLayoutDirection(''), 'horizontal')
  assert.equal(normalizeLayoutDirection('VERTICAL'), 'horizontal')
  assert.equal(normalizeLayoutDirection('diagonal'), 'horizontal')
  assert.equal(normalizeLayoutDirection(1), 'horizontal')
})

test('isVerticalLayout reads the theme flag and treats a missing theme as horizontal', () => {
  assert.equal(isVerticalLayout({ layoutDirection: 'vertical' }), true)
  assert.equal(isVerticalLayout({ layoutDirection: 'horizontal' }), false)
  assert.equal(isVerticalLayout({}), false)
  assert.equal(isVerticalLayout(null), false)
  assert.equal(isVerticalLayout(undefined), false)
})

/** 抽取导出 SVG 里的节点盒（节点盒带 rx="7"，表格单元格与背景矩形都不带）。 */
function exportBoxes(svg) {
  return [...svg.matchAll(/<rect x="([\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="7"/g)]
    .map((m) => {
      const x = Number(m[1])
      const y = Number(m[2])
      const w = Number(m[3])
      const h = Number(m[4])
      return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 }
    })
}

/** 抽取导出 SVG 的三次贝塞尔连线，拆成起点/控制点/终点。 */
function exportPaths(svg) {
  return [...svg.matchAll(/<path d="M ([\d.-]+) ([\d.-]+) C ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+)"/g)]
    .map((m) => ({
      x1: Number(m[1]), y1: Number(m[2]),
      c1x: Number(m[3]), c1y: Number(m[4]),
      c2x: Number(m[5]), c2y: Number(m[6]),
      x2: Number(m[7]), y2: Number(m[8]),
    }))
}

test('TreeRow flips the flex axis with the layout direction', () => {
  const tree = parseMarkdownToTree('# A\n- x', 'doc')
  const heading = tree.children[0]
  const render = (theme) => {
    const row = TreeRow({ node: heading, theme, collapsed: new Set(), onToggleCollapse: () => {} })
    const children = row.props.children.filter(Boolean)
    return {
      rowStyle: row.props.style,
      childContainer: children.find((el) => el.props && el.props['data-mindmap-children'] !== undefined) ?? null,
    }
  }

  const horizontal = render({ layoutDirection: 'horizontal', lineStyle: 'elbow' })
  assert.equal(horizontal.rowStyle.flexDirection, undefined, '横向沿用 S.row 的默认主轴')
  assert.equal(horizontal.childContainer.props.style.flexDirection, 'column')
  assert.equal(horizontal.childContainer.props.style.marginLeft, '16px')
  assert.equal(horizontal.childContainer.props.style.marginTop, undefined)

  const vertical = render({ layoutDirection: 'vertical', lineStyle: 'elbow' })
  assert.equal(vertical.rowStyle.flexDirection, 'column', '纵向：节点盒与其子行竖排')
  assert.equal(vertical.childContainer.props.style.flexDirection, 'row', '纵向：子节点横向平铺')
  assert.equal(vertical.childContainer.props.style.marginTop, '16px')
  assert.equal(vertical.childContainer.props.style.marginLeft, undefined)

  // 旧设置（theme 上没有该字段）必须仍然渲染成横向。
  const legacy = render({ lineStyle: 'elbow' })
  assert.equal(legacy.rowStyle.flexDirection, undefined)
  assert.equal(legacy.childContainer.props.style.flexDirection, 'column')
})

test('horizontal export stays the default and is byte-identical to the explicit option', () => {
  const tree = parseMarkdownToTree('# A\n- x\n- y', 'doc')
  assert.equal(buildExportSvg(tree).svg, buildExportSvg(tree, 'ocean', 'horizontal').svg)
  assert.equal(buildExportSvg(tree, undefined, undefined).svg, buildExportSvg(tree, undefined, 'horizontal').svg)
})

test('horizontal export keeps growing left to right with connectors leaving the parent right edge', () => {
  const tree = parseMarkdownToTree('# A\n- x\n- y', 'doc')
  const { svg } = buildExportSvg(tree, 'ocean', 'horizontal')
  const boxes = exportBoxes(svg)
  const root = boxes[0]
  for (const box of boxes.slice(1)) {
    assert.ok(box.cx > root.cx, '横向：后代必须排在根节点右侧')
  }
  const paths = exportPaths(svg)
  assert.ok(paths.length > 0)
  for (const p of paths) {
    assert.equal(p.c1y, p.y1, '横向：曲线需水平切出（首控制点与起点同 y）')
    assert.equal(p.c2y, p.y2, '横向：曲线需水平切入（末控制点与终点同 y）')
  }
})

test('vertical export puts the root at the top and stacks every level downwards', () => {
  const tree = parseMarkdownToTree('# A\n- x\n- y\n- z', 'doc')
  const { svg, width, height } = buildExportSvg(tree, 'ocean', 'vertical')
  const boxes = exportBoxes(svg)
  assert.equal(boxes.length, 5, '根 + 标题 A + 三个列表节点')

  // 前序：根 → A → x/y/z。逐层下移就是「根节点在最顶」。
  const [root, heading, ...leaves] = boxes
  assert.ok(heading.cy > root.cy, '标题层必须位于根节点下方')
  for (const leaf of leaves) assert.ok(leaf.cy > heading.cy, '叶子层必须位于标题层下方')

  // 叶子改为横向占列：同一水平带、cx 递增。
  assert.equal(new Set(leaves.map((b) => b.cy.toFixed(1))).size, 1, '纵向：同层叶子共享同一水平带')
  const cxs = leaves.map((b) => b.cx)
  assert.deepEqual(cxs, [...cxs].sort((a, b) => a - b))

  // 父节点沿生长轴居中于其子块（A 居中于三片叶子；根只有 A 一个子节点，故与 A 同轴）。
  assert.ok(Math.abs(heading.cx - (leaves[0].cx + leaves[2].cx) / 2) < 1)
  assert.ok(Math.abs(root.cx - heading.cx) < 1)

  // 纵向：宽度由叶子数量决定、高度由层数决定——此处明显更宽而非更高。
  assert.ok(width > height, `纵向 3 叶应比 3 层更宽（w=${width}, h=${height}）`)
})

test('vertical export draws connectors from the parent bottom edge, not the right edge', () => {
  const tree = parseMarkdownToTree('# A\n- x\n- y', 'doc')
  const { svg } = buildExportSvg(tree, 'ocean', 'vertical')
  const boxes = exportBoxes(svg)
  const paths = exportPaths(svg)
  assert.equal(paths.length, 3, '根→A 与 A→x、A→y 共三条连线')
  for (const p of paths) {
    assert.equal(p.c1x, p.x1, '纵向：曲线需竖直切出（首控制点与起点同 x）')
    assert.equal(p.c2x, p.x2, '纵向：曲线需竖直切入（末控制点与终点同 x）')
    assert.ok(p.y2 > p.y1, '纵向：连线自上而下')
  }
  // 起点必须落在某个父盒的下缘中点上。
  const starts = paths.map((p) => `${p.x1.toFixed(1)},${p.y1.toFixed(1)}`)
  const bottoms = boxes.map((b) => `${b.cx.toFixed(1)},${(b.y + b.h).toFixed(1)}`)
  for (const s of starts) assert.ok(bottoms.includes(s), `连线起点 ${s} 应位于父盒下缘`)
})

test('vertical export handles a childless root without inventing connectors', () => {
  const tree = { id: 'r', kind: 'heading', topic: 'solo', children: [] }
  const { svg, width, height } = buildExportSvg(tree, 'ocean', 'vertical')
  const boxes = exportBoxes(svg)
  assert.equal(boxes.length, 1)
  assert.equal(boxes[0].x, 20, '起点仍是 EXPORT.pad')
  assert.equal(boxes[0].y, 20, '纵向从页顶起排')
  assert.ok(!svg.includes('<path'), '单节点不应产生连线')
  assert.ok(width > 0 && height > 0)
})

test('vertical export still renders any subtree as its own rooted export', () => {
  const tree = parseMarkdownToTree('# A\n- x\n  - deep\n# Z\n- y', 'doc')
  const sub = buildExportSvg(tree.children[0], 'ocean', 'vertical')
  assert.ok(sub.svg.includes('>A<'))
  assert.ok(sub.svg.includes('>deep<'))
  assert.ok(!sub.svg.includes('>y<'))
  const leaf = buildExportSvg(tree.children[0].children[0].children[0], 'ocean', 'vertical')
  assert.ok(leaf.svg.includes('>deep<'))
  assert.ok(!leaf.svg.includes('<path'))
})

test('apply registers the header M slot and the settings section, and takes no other slot', () => {
  const registered = []
  const ctx = {
    get() { return undefined },
    slots: {
      inject(key, factory) {
        factory()
      },
      register(options, component) {
        registered.push({ key: options.name, options, component })
        return () => {}
      },
    },
  }
  runtime.apply(ctx)
  const button = registered.find((r) => r.key === 'conversation.session.header.actions')
  const settings = registered.find((r) => r.key === 'settings.section')
  assert.ok(button, 'header actions registration missing')
  assert.ok(settings, 'settings.section registration missing')
  // 014/015：details 槽归还官方、shell.overlay 方案弃用，均不再注册
  assert.equal(registered.find((r) => r.key === 'details'), undefined)
  assert.equal(registered.find((r) => r.key === 'shell.overlay'), undefined)
  assert.equal(registered.length, 2)
  assert.equal(button.options.id, 'dsh-mindmap')
  assert.equal(typeof button.component, 'function')
  // 015 设置面板：左栏导航项
  assert.equal(settings.options.id, 'dsh-mindmap')
  // 动态 label 用 thunk：每次解析读取当前语言。
  assert.equal(typeof settings.options.label, 'function')
  assert.equal(settings.options.label(), '思维脑图')
  assert.equal(typeof settings.component, 'function')
  const face = button.options.inject()
  assert.equal(typeof face.mindmapFace.listTree, 'function')
  assert.equal(typeof face.mindmapFace.readSettings, 'function')
  assert.equal(typeof face.mindmapFace.updateSettings, 'function')
  assert.equal(typeof face.mindmapFace.readApprovalStatus, 'function')
  assert.equal(typeof face.mindmapFace.revokeApproval, 'function')
})

test('settings face looks up a late connection for direct descriptors and positional updates', async () => {
  const registered = []
  let connection
  const ctx = {
    get() { return connection },
    slots: {
      inject(_key, factory) { factory() },
      register(options) {
        registered.push(options)
        return () => {}
      },
    },
  }
  runtime.apply(ctx)
  const face = registered.find((options) => options.name === 'conversation.session.header.actions').inject().mindmapFace
  assert.equal(await face.readSettings(), null)

  const writes = []
  connection = {
    api: {
      settings: {
        async describe() {
          return [{ ns: 'mindmap', value: { colorTheme: 'forest' } }]
        },
        async update(ns, patch) {
          writes.push({ ns, patch })
        },
      },
    },
  }
  assert.equal((await face.readSettings()).colorTheme, 'forest')
  await face.updateSettings({ colorTheme: 'ocean' })
  assert.deepEqual(writes, [{ ns: 'mindmap', patch: { colorTheme: 'ocean' } }])
})

test('settings face uses the current remote settings API when connection is unavailable', async () => {
  const registered = []
  const writes = []
  // Cordis 契约：未注入的服务只能整名经 ctx.get 取。直接读 ctx.remote 会抛
  // 「without inject」；先取 remote 再读 .settings 也会抛（remote.settings 是
  // 独立服务名）。这里照实模拟这两道守卫。
  const remoteSettings = {
    async describe() {
      return { ok: true, value: { namespaces: [{ ns: 'mindmap', value: { cardStyle: 'square' } }] } }
    },
    async update(ns, patch, revision) {
      writes.push({ ns, patch, revision })
    },
  }
  const guardedRemote = new Proxy({}, {
    get(_target, prop) {
      throw new Error(`cannot get property "remote.${String(prop)}" without inject`)
    },
  })
  const ctx = {
    get(name) {
      if (name === 'remote.settings') return remoteSettings
      if (name === 'remote') return guardedRemote
      throw new Error(`cannot get property "${name}" without inject`)
    },
    get remote() {
      throw new Error('cannot get property "remote" without inject')
    },
    slots: {
      inject(_key, factory) { factory() },
      register(options) {
        registered.push(options)
        return () => {}
      },
    },
  }
  runtime.apply(ctx)
  const face = registered.find((options) => options.name === 'conversation.session.header.actions').inject().mindmapFace
  assert.equal((await face.readSettings()).cardStyle, 'square')
  await face.updateSettings({ cardStyle: 'rounded' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].ns, 'mindmap')
  assert.equal(writes[0].patch.cardStyle, 'rounded')
  assert.equal(writes[0].revision, undefined)
})

test('settings face lifts the legacy requireApproval switch when an explicit approval mode is chosen', async () => {
  const registered = []
  const writes = []
  const connection = {
    api: {
      settings: {
        async describe() { return [{ ns: 'mindmap', value: { requireApproval: false, approvalMode: 'off' } }] },
        async update(ns, patch) { writes.push({ ns, patch }) },
      },
    },
  }
  const ctx = {
    get() { return connection },
    slots: {
      inject(_key, factory) { factory() },
      register(options) { registered.push(options); return () => {} },
    },
  }
  runtime.apply(ctx)
  const face = registered.find((options) => options.name === 'conversation.session.header.actions').inject().mindmapFace
  // 引擎侧 requireApproval:false 优先于 approvalMode；面板选择显式模式时必须
  // 同时解除它，否则保存后读回仍是 off。
  await face.updateSettings({ approvalMode: 'session' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].ns, 'mindmap')
  assert.equal(writes[0].patch.approvalMode, 'session')
  assert.equal(writes[0].patch.requireApproval, true)
  await face.updateSettings({ approvalMode: 'off' })
  assert.equal(writes[1].patch.approvalMode, 'off')
  assert.equal(writes[1].patch.requireApproval, undefined)
  await face.updateSettings({ colorTheme: 'ocean' })
  assert.equal(writes[2].patch.colorTheme, 'ocean')
  assert.equal(writes[2].patch.requireApproval, undefined)
})

// 命名设置直接在内存加载实际源片段，不依赖 client.js 是否已重新生成。
function loadNamingClientSource(hooks) {
  const source = ['runtime/open.js', 'core/i18n.js', 'core/theme.js', 'core/tree.js', 'ui/styles.js', 'ui/settings.js']
    .map(path => readFileSync(new URL(`../src/client/${path}`, import.meta.url), 'utf8'))
    .join('\n')
  const close = readFileSync(new URL('../src/client/runtime/close.js', import.meta.url), 'utf8')
  return loadBrowserModule(`${source}\nexports.internals = { SettingsPanel, treeCreateDraft };\n${close}`, hooks).runtime.internals
}

for (const [label, remote, expected] of [
  ['missing', {}, true],
  ['unavailable', null, true],
  ['enabled', { includeAIToolMarker: true }, true],
  ['disabled', { includeAIToolMarker: false }, false],
]) {
  test(`default naming AI marker settings read ${label} remote values`, async () => {
    const driver = createEffectDriver()
    const { SettingsPanel } = loadNamingClientSource(driver.hooks)
    const props = { mindmapFace: { readSettings: async () => remote } }
    try {
      driver.beginRender()
      SettingsPanel(props)
      driver.flushMount()
      await new Promise(resolve => setImmediate(resolve))
      driver.beginRender()
      const panel = SettingsPanel(props)
      driver.flushUpdate()
      const row = findInTree(panel, el => el.props?.children?.[0]?.props?.children === '默认脑图命名是否添加AI工具标记')
      assert.ok(row, 'exact naming toggle label is visible')
      const control = row.props.children[1]
      assert.equal(control.props.value, expected)
      assert.equal(control.props.disabled, false)
      assert.deepEqual(Array.from(control.props.options, opt => [opt.value, opt.label]), [[true, '开'], [false, '关']])
      const hints = collectTexts(panel).join('\n')
      assert.match(hints, /开启.*YYYYMMDD-HHmmss-DSH-项目盘点\.md/)
      assert.match(hints, /关闭.*YYYYMMDD-HHmmss-项目盘点\.md/)
      assert.match(hints, /只对默认命名生效.*显式 name 不变/)
    } finally { driver.unmount() }
  })
}

for (const approvalMode of ['session', 'per-operation', 'off']) {
  test(`approval settings explain the full-access exception in ${approvalMode} mode`, async () => {
    const driver = createEffectDriver()
    const { SettingsPanel } = loadNamingClientSource(driver.hooks)
    const props = { mindmapFace: { readSettings: async () => ({ approvalMode }) } }
    try {
      driver.beginRender()
      SettingsPanel(props)
      driver.flushMount()
      await new Promise(resolve => setImmediate(resolve))
      driver.beginRender()
      const panel = SettingsPanel(props)
      driver.flushUpdate()
      const hints = collectTexts(panel).join('\n')
      assert.match(hints, /非完全权限时/)
      assert.match(hints, /DSH 明确授予完全文件权限时，新建、更新、重命名、清空和大范围重写均不额外请求插件确认/)
      assert.match(hints, /路径、重名和版本冲突检查仍保留/)
      assert.match(hints, /仅关闭审批弹窗不等于授予文件权限/)
      assert.match(hints, /不会绕过宿主的其他审批决定/)
    } finally { driver.unmount() }
  })
}

test('default naming AI marker toggles save only the boolean patch immediately', async () => {
  const driver = createEffectDriver()
  const { SettingsPanel } = loadNamingClientSource(driver.hooks)
  const writes = []
  let finishSave
  const props = { mindmapFace: {
    readSettings: async () => ({ lineStyle: 'curve' }),
    updateSettings(patch) {
      writes.push({ ...patch })
      return new Promise(resolve => { finishSave = resolve })
    },
  } }
  const render = () => {
    driver.beginRender()
    const panel = SettingsPanel(props)
    driver.flushUpdate()
    const row = findInTree(panel, el => el.props?.children?.[0]?.props?.children === '默认脑图命名是否添加AI工具标记')
    assert.ok(row)
    return { panel, control: row.props.children[1] }
  }
  try {
    driver.beginRender()
    SettingsPanel(props)
    driver.flushMount()
    await new Promise(resolve => setImmediate(resolve))
    for (const [label, expected] of [['关', false], ['开', true]]) {
      const { control } = render()
      const button = control.type(control.props).props.children.find(el => el.props.children === label)
      button.props.onClick()
      assert.deepEqual(writes.at(-1), { includeAIToolMarker: expected })
      const saving = render()
      assert.equal(saving.control.props.value, expected)
      assert.equal(saving.control.props.disabled, true)
      finishSave()
      await new Promise(resolve => setImmediate(resolve))
      const saved = render()
      assert.equal(saved.control.props.disabled, false)
      assert.ok(collectTexts(saved.panel).includes('已保存'))
    }
    assert.equal(writes.length, 2)
  } finally { driver.unmount() }
})

test('layout direction setting sits at the top of the settings page and defaults to horizontal', async () => {
  const driver = createEffectDriver()
  const { SettingsPanel } = loadNamingClientSource(driver.hooks)
  const props = { mindmapFace: { readSettings: async () => ({ layoutDirection: 'diagonal' }) } }
  try {
    driver.beginRender()
    SettingsPanel(props)
    driver.flushMount()
    await new Promise(resolve => setImmediate(resolve))
    driver.beginRender()
    const panel = SettingsPanel(props)
    driver.flushUpdate()
    const texts = collectTexts(panel)
    assert.ok(texts.indexOf('布局') >= 0, 'layout section title is visible')
    assert.ok(texts.indexOf('布局') < texts.indexOf('节点主题'), 'layout section appears above the node theme section')
    assert.ok(texts.includes('方向'), 'direction row label is visible')
    const row = findInTree(panel, el => el.props?.children?.[0]?.props?.children === '方向')
    assert.ok(row, 'direction control row exists')
    const control = row.props.children[1]
    assert.equal(control.props.value, 'horizontal', 'unknown persisted values fall back to horizontal')
    assert.deepEqual(Array.from(control.props.options, opt => [opt.value, opt.label]), [['horizontal', '横向'], ['vertical', '纵向']])
  } finally { driver.unmount() }
})

test('layout direction control saves only the layoutDirection patch immediately', async () => {
  const driver = createEffectDriver()
  const { SettingsPanel } = loadNamingClientSource(driver.hooks)
  const writes = []
  const props = { mindmapFace: {
    readSettings: async () => ({ layoutDirection: 'horizontal' }),
    updateSettings: async (patch) => { writes.push({ ...patch }) },
  } }
  const render = () => {
    driver.beginRender()
    const panel = SettingsPanel(props)
    driver.flushUpdate()
    const row = findInTree(panel, el => el.props?.children?.[0]?.props?.children === '方向')
    assert.ok(row)
    return row.props.children[1]
  }
  try {
    driver.beginRender()
    SettingsPanel(props)
    driver.flushMount()
    await new Promise(resolve => setImmediate(resolve))
    const control = render()
    const verticalButton = control.type(control.props).props.children.find(el => el.props.children === '纵向')
    verticalButton.props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(writes, [{ layoutDirection: 'vertical' }])
    const saved = render()
    assert.equal(saved.props.value, 'vertical')
    assert.equal(saved.props.disabled, false)
  } finally { driver.unmount() }
})

test('visibleTreeRows walks only expanded directories in pre-order', () => {
  const nodes = {
    '/w': { path: '/w', name: 'w', parentPath: null, entries: [
      { name: 'a.md', path: '/w/a.md', isDir: false, hidden: false },
      { name: 'sub', path: '/w/sub', isDir: true, hidden: false },
      { name: 'b.md', path: '/w/b.md', isDir: false, hidden: false },
    ] },
    '/w/sub': { path: '/w/sub', name: 'sub', parentPath: '/w', entries: [
      { name: 'c.md', path: '/w/sub/c.md', isDir: false, hidden: false },
    ] },
  }
  // 根未展开：只有根节点本身（面板挂载时会自动展开根，见 loadTree）
  const collapsed = visibleTreeRows(nodes, {})
  assert.deepEqual([...collapsed.map((r) => r.kind)], ['dir'])
  assert.equal(collapsed[0].node.name, 'w')
  assert.equal(collapsed[0].depth, 0)
  // 只展开根：根 + 一层条目（sub 已加载但未展开 → 仍是 entry 行，不重复渲染）
  const rootOnly = visibleTreeRows(nodes, { '/w': true })
  assert.deepEqual([...rootOnly.map((r) => r.kind)], ['dir', 'entry', 'entry', 'entry'])
  assert.equal(rootOnly[2].entry.name, 'sub')
  // 展开根 + sub：sub 只渲染为节点行（不重复），先序遍历里 c.md 紧跟其后
  const expanded = visibleTreeRows(nodes, { '/w': true, '/w/sub': true })
  assert.equal(expanded.length, 5)
  assert.equal(expanded[1].entry.name, 'a.md')
  assert.equal(expanded[1].depth, 1)
  assert.equal(expanded[2].kind, 'dir')
  assert.equal(expanded[2].depth, 1)
  assert.equal(expanded[2].node.name, 'sub')
  assert.equal(expanded[3].entry.name, 'c.md')
  assert.equal(expanded[3].depth, 2)
  assert.equal(expanded[4].entry.name, 'b.md')
  assert.equal(expanded[4].depth, 1)
})

test('visibleTreeRows returns nothing without a root node', () => {
  assert.deepEqual([...visibleTreeRows({}, {})], [])
  assert.deepEqual([...visibleTreeRows({ '/w': { parentPath: '/x' } }, {})], [])
})

test('relPathWithin strips the cwd prefix and falls back to the entry name outside it', () => {
  assert.equal(relPathWithin('/w', '/w/sub/x.md', 'x.md'), 'sub/x.md')
  assert.equal(relPathWithin('/w/', '/w/a.md', 'a.md'), 'a.md')
  assert.equal(relPathWithin('/w', '/elsewhere/x.md', 'x.md'), 'x.md')
  assert.equal(relPathWithin('', 'a.md', 'a.md'), 'a.md')
  // Windows 分隔符折算
  assert.equal(relPathWithin('C:\\w', 'C:\\w\\a.md', 'a.md'), 'a.md')
})

test('treeDirLabel renames only the mindmap inbox, and the create entry follows the directory context', () => {
  assert.equal(treeDirLabel(DEFAULT_MINDMAP_DIR), '脑图收件箱（.mindmaps）')
  assert.equal(treeDirLabel('docs'), 'docs')
  assert.equal(treeDirLabel('.git'), '.git')
  assert.equal(treeDirLabel(undefined), '')
  // 有目录上下文 = 尊重用户选的位置；没有才交给默认收件箱。
  assert.match(treeCreateDraft('planning'), /mindmap_create.*planning.*Markdown 脑图/)
  assert.equal(treeCreateLabel('planning'), '在此目录新建 Markdown 脑图')
  assert.match(treeCreateDraft(''), new RegExp(DEFAULT_MINDMAP_DIR))
  assert.equal(treeCreateLabel(''), '在脑图收件箱新建脑图')
  // 根目录右键的 rel 恒为空串，与「无目录上下文」同义。
  assert.equal(treeCreateDraft(undefined), treeCreateDraft(''))
})

test('create entry explicitly uses native mindmap tools without skill discovery', () => {
  for (const directory of ['', 'planning']) {
    const draft = treeCreateDraft(directory)
    assert.match(draft, /mindmap_create/)
    assert.match(draft, /只使用 mindmap_.*原生工具/)
    assert.match(draft, /不查找或加载技能/)
    assert.match(draft, /不运行.*脚本/)
  }
})

test('default naming create entry leaves filenames timestamps and DSH markers to the host settings', () => {
  const { treeCreateDraft: createDraft } = loadNamingClientSource()
  for (const directory of ['', 'planning']) {
    const draft = createDraft(directory)
    assert.match(draft, /默认命名时只传 description，不传 name/)
    assert.match(draft, /文件名、时间戳和 AI 工具标记由宿主 DSH 按设置自动处理/)
    assert.match(draft, /不要自行拼接名字、时间戳或标记/)
    assert.match(draft, /只使用 mindmap_.*原生工具/)
    assert.match(draft, /不查找或加载技能/)
    assert.match(draft, /不运行外部脚本/)
  }
})

test('the client inbox constant matches the host default directory', async () => {
  // 两端各写一份常量最容易漂：host 改了目录名，客户端标签就得跟着改。
  const { internals: host } = await import('../index.js')
  assert.equal(DEFAULT_MINDMAP_DIR, host.DEFAULT_MINDMAP_DIR)
})

test('resolveToken walks override → fallback chain → registry default', () => {
  // 直查覆写
  assert.equal(resolveToken('color.accent.heading.strong', COLOR_THEMES.sunset), '#d96b2a')
  // 覆写缺失 → 沿回退链命中上级覆写 / 登记默认值
  assert.equal(resolveToken('color.accent.heading.medium', { 'color.accent.heading.strong': '#111111' }), '#111111')
  assert.equal(resolveToken('color.text.primary', {}), 'var(--dsw-alias-label-primary)')
  // 未登记令牌返回 null，主题名非法回落海洋蓝
  assert.equal(resolveToken('no.such.token', {}), null)
  const themes = ['ocean', 'sunset', 'forest'].map((n) => resolveToken('color.accent.root', COLOR_THEMES[n]))
  assert.equal(new Set(themes).size, 3)
})

test('resolveNodeStyle maps block identity and states to styles (pure function)', () => {
  const rootStyle = resolveNodeStyle({ kind: 'root' }, { colorTheme: 'ocean' })
  assert.equal(rootStyle.fontWeight, 700)
  assert.ok(rootStyle.background.includes('59,91,219'))
  // 标题分档：H1-H2 强 / H3-H4 中 / H5-H6 弱
  assert.equal(resolveNodeStyle({ kind: 'heading', data: { level: 1 } }, { colorTheme: 'forest' }).color, '#2a9d68')
  assert.equal(resolveNodeStyle({ kind: 'heading', data: { level: 5 } }, { colorTheme: 'forest' }).color, '#6fcf9f')
  // 血肉配方：引用左竖条、代码等宽、占位无底虚线框
  assert.ok(resolveNodeStyle({ kind: 'quote' }, {}).borderLeft.includes('solid'))
  assert.equal(resolveNodeStyle({ kind: 'code' }, {}).fontFamily, 'Menlo, monospace')
  assert.equal(resolveNodeStyle({ kind: 'placeholder' }, {}).background, 'none')
  // 直角卡片偏好 → 圆角归零；同输入同输出（纯函数性）
  assert.equal(resolveNodeStyle({ kind: 'text' }, { cardStyle: 'square' }).borderRadius, 0)
  const a = resolveNodeStyle({ kind: 'text' }, { states: { selected: true, hovered: true } })
  const b = resolveNodeStyle({ kind: 'text' }, { states: { selected: true, hovered: true } })
  assert.deepEqual(a, b)
  assert.ok(a.boxShadow.includes('0 0 0 2px'))
})

test('exportPalette gives a static light snapshot per theme', () => {
  const p = exportPalette('sunset')
  assert.equal(p.rootBorder, '#d96b2a')
  assert.equal(p.canvasBg, '#ffffff')
  // 未知名回落海洋蓝
  assert.equal(exportPalette('nope').heading, exportPalette('ocean').heading)
})

test('renderInline linkifies bare URLs and markdown links in full (no truncation)', () => {
  assert.equal(renderInline('plain'), 'plain')
  const out = renderInline('go https://example.com/very/long/path now', 'k')
  assert.ok(Array.isArray(out))
  const link = out.find((el) => el && el.props && el.props.href)
  assert.equal(link.props.href, 'https://example.com/very/long/path')
  // 完整呈现、永不缩减
  assert.equal(link.props.children, 'https://example.com/very/long/path')
  assert.equal(link.props.target, '_blank')
  // [文字](url) 与图片语法（暂缓期退化为链接）
  const named = renderInline('see [doc](https://a.b) and ![alt](https://img.c/d.png)', 'k')
  const links = named.filter((el) => el && el.props && el.props.href)
  assert.equal(links.length, 2)
  assert.equal(links[0].props.children, 'doc')
  assert.ok(String(links[1].props.children).includes('https://img.c/d.png'))
  // 导出剥离格式但保留完整 URL（PNG 不可点击，文本不缩减）
  assert.equal(stripInlineForExport('**b** and [doc](https://a.b)'), 'b and doc(https://a.b)')
})

test('renderInline markdown links keep balanced nested parens in the URL (038 regression)', () => {
  // 维基式带括号 URL：配平的括号属于 URL，md 链接形态与裸链接分支同语义。
  const out = renderInline('see [t](https://a.com/x_(y)) end', 'k')
  const link = out.find((el) => el && el.props && el.props.href)
  assert.equal(link.props.href, 'https://a.com/x_(y)')
  // hasInlineFormat 同步认得带括号链接（md 块判定）。
  assert.equal(hasInlineFormat('see [t](https://a.com/x_(y))'), true)
  // 导出剥离同款配平，URL 完整保留。
  assert.equal(stripInlineForExport('[t](https://a.com/x_(y))'), 't(https://a.com/x_(y))')
  // 未配平的括号：md 链接形态整体不命中，URL 退回裸链接渲染（完整可点），
  // 方括号与前缀保留为文本——可见文本不丢字符。
  const broken = renderInline('see [t](https://a.com/x_(y) end', 'k')
  const brokenParts = Array.isArray(broken) ? broken : [broken]
  const brokenLink = brokenParts.find((el) => el && el.props && el.props.href)
  assert.equal(brokenLink.props.href, 'https://a.com/x_(y)')
  assert.ok(brokenParts.some((p) => typeof p === 'string' && p === 'see [t]('))
  assert.ok(brokenParts.some((p) => typeof p === 'string' && p === ' end'))
})

test('renderInline bare links stop at CJK punctuation and never swallow trailing prose', () => {
  // 中文标点不再进 URL：， 是句读不是链接的一部分
  const cjk = renderInline('详见 https://a.com/x，然后继续', 'k')
  const cjkLink = cjk.find((el) => el && el.props && el.props.href)
  assert.equal(cjkLink.props.href, 'https://a.com/x')
  assert.ok(cjk.some((part) => typeof part === 'string' && part.includes('，然后继续')))
  // 、 分隔两个裸链接（旧正则把两个 URL 合并成一个坏链）
  const duo = renderInline('https://a.com、https://b.com', 'k')
  const duoLinks = duo.filter((el) => el && el.props && el.props.href)
  assert.deepEqual([...duoLinks.map((l) => l.props.href)], ['https://a.com', 'https://b.com'])
})

test('renderInline bare links keep balanced parens and return unbalanced tail to prose', () => {
  // 维基式括号配平：完整保留（链接永不缩减）
  const wiki = renderInline('go https://en.wikipedia.org/wiki/Foo_(bar) now', 'k')
  const wikiLink = wiki.find((el) => el && el.props && el.props.href)
  assert.equal(wikiLink.props.href, 'https://en.wikipedia.org/wiki/Foo_(bar)')
  assert.equal(wikiLink.props.children, 'https://en.wikipedia.org/wiki/Foo_(bar)')
  // 未配平的尾 )：退回正文（可见文本不丢字符，href 不带坏尾巴）
  const tail = renderInline('(见 https://a.com/x) 完', 'k')
  const tailLink = tail.find((el) => el && el.props && el.props.href)
  assert.equal(tailLink.props.href, 'https://a.com/x')
  assert.equal(tail.map((p) => (typeof p === 'string' ? p : p.props.children)).join(''), '(见 https://a.com/x) 完')
})

test('renderInline only linkifies allowlisted schemes (http/https/mailto)', () => {
  // javascript:/data: 不进 href——整串退化为纯文本（无锚点）
  const evil = renderInline('点我 [x](javascript:alert(1)) 和 [y](data:text/html,z)', 'k')
  const parts = Array.isArray(evil) ? evil : [evil]
  assert.ok(!parts.some((el) => el && el.type === 'a'))
  assert.equal(parts.map((p) => (typeof p === 'string' ? p : p.props.children)).join(''), '点我 [x](javascript:alert(1)) 和 [y](data:text/html,z)')
  // mailto 在白名单内
  const mail = renderInline('写信 [me](mailto:a@b.c)', 'k')
  const mailLink = mail.find((el) => el && el.props && el.props.href)
  assert.equal(mailLink.props.href, 'mailto:a@b.c')
})

test('parseMarkdownToTree survives pathological quote nesting without stack overflow (038 regression)', () => {
  // 一行内海量 > 逐层递归会栈溢出（实测 2000 层即崩）；深度上限后剩余 > 前缀
  // 按字面文本处理，树始终可解析。
  const deep = '>'.repeat(5000) + ' deep'
  const tree = parseMarkdownToTree(deep, 'doc')
  assert.equal(tree.kind, 'root')
  assert.ok(tree.children.length >= 1)
  // 正常多层引用不受影响（远低于上限）。
  const normal = parseMarkdownToTree('> a\n>> b\n>>> c', 'doc')
  assert.equal(normal.children[0].kind, 'quote')
})

test('quote depth cap degrades only past the limit and keeps every character (038 boundary)', () => {
  // 边界钉死：<=32 层正常成 quote；33 层起多余 `>` 前缀降级为字面文本（内容不丢，
  // 只是引用标记泄漏）。旧用例只覆盖「5000 层不崩」与「3 层正常」，中间边界无守护。
  const deepest = (tree) => {
    let node = tree
    let quotes = 0
    while (node.children && node.children.length) {
      node = node.children[0]
      if (node.kind === 'quote') quotes += 1
    }
    return { quotes, topic: String(node.topic) }
  }
  const atLimit = deepest(parseMarkdownToTree('>'.repeat(32) + ' deep', 'doc'))
  assert.equal(atLimit.quotes, 32)
  assert.equal(atLimit.topic, 'deep')
  const past = deepest(parseMarkdownToTree('>'.repeat(33) + ' deep', 'doc'))
  assert.equal(past.quotes, 32)
  assert.equal(past.topic, '> deep')
  const far = deepest(parseMarkdownToTree('>'.repeat(40) + ' deep', 'doc'))
  assert.equal(far.topic, '>>>>>>>> deep')
})

test('parseInlineLinkToken splits [..](..) / ![..](..) and rejects unexpected shapes (038)', () => {
  // 拆分从「第二个正则重解析」改成纯切片：这里锁定切片契约，形态意外必须返回 null
  // 而不是抛错（旧版正则不同步时 parsed[3] 会 TypeError 炸整个渲染）。
  assert.deepEqual({ ...parseInlineLinkToken('[文字](https://a.com/x_(y))') }, { bang: false, label: '文字', url: 'https://a.com/x_(y)' })
  assert.deepEqual({ ...parseInlineLinkToken('![alt](https://a.com/i_(1).png)') }, { bang: true, label: 'alt', url: 'https://a.com/i_(1).png' })
  assert.deepEqual({ ...parseInlineLinkToken('[](https://a.com)') }, { bang: false, label: '', url: 'https://a.com' })
  // label 里混入 `]`（与 INLINE_PATTERN 的 [^\]]* 契约不符）
  assert.equal(parseInlineLinkToken('[a]b](https://a.com)'), null)
  // 未闭合 / 无 `](` / 非字符串
  assert.equal(parseInlineLinkToken('[a](https://a.com'), null)
  assert.equal(parseInlineLinkToken('plain text'), null)
  assert.equal(parseInlineLinkToken(null), null)
  assert.equal(parseInlineLinkToken(42), null)
})

test('renderInline never throws and never drops visible characters on malformed links (038)', () => {
  // 病理/畸形链接只允许两种结局：正常渲染，或退化为纯文本——绝不抛异常（面板不炸）。
  const flatten = (out) => (Array.isArray(out) ? out : [out]).map((el) => {
    if (typeof el === 'string') return el
    if (el && el.props && typeof el.props.children === 'string') return el.props.children
    return ''
  }).join('')
  const malformed = [
    '[a]b](https://a.com/x)',
    '[](x',
    '![alt](',
    '[](  )',
    '前文 ](https://a.com) 后文',
    '[标签](https://a.com/a_(b_(c)))',
    '[t](https://a.com/x_(y)',
  ]
  for (const text of malformed) {
    let out
    assert.doesNotThrow(() => { out = renderInline(text, 'k') }, `renderInline 抛错：${text}`)
    const visible = flatten(out)
    // 关键字面不丢（`]`、`(`、文字标签等原样可见或作为链接文字呈现）
    for (const chunk of text.split(/https?:\/\/\S+/)) {
      const piece = chunk.trim()
      if (piece) assert.ok(visible.includes(piece) || visible.includes(piece.replace(/[[\]()!]/g, '')), `字符丢失：${text} → ${visible}`)
    }
  }
})

test('parseTreeResult never throws: null in → empty out, parser failure → error + warn (038)', () => {
  // 旧版解析兜底直接返 null，渲染层静默走目录分支；新版回传 error 并在控制台留痕。
  const ok = parseTreeResult('# 标题\n正文', 'doc')
  assert.equal(ok.tree.kind, 'root')
  assert.equal(ok.error, null)
  const empty = parseTreeResult(null, 'doc')
  assert.equal(empty.tree, null)
  assert.equal(empty.error, null)
  assert.equal(parseTreeResult(undefined, 'doc').tree, null)
  // 畸形入参（宿主给了非字符串且 toString 抛错）→ 不抛、回传 error、留痕一次
  const before = sandboxWarnCalls.length
  const boom = { toString() { throw new Error('病理输入') } }
  const failed = parseTreeResult(boom, 'doc')
  assert.equal(failed.tree, null)
  assert.equal(failed.error, '病理输入')
  assert.equal(sandboxWarnCalls.length, before + 1, '解析失败必须留痕（非静默降级）')
  assert.ok(String(sandboxWarnCalls[before][0]).includes('[dsh-mindmap]'))
})

test('mindmapBodyMode gives parse failure its own state instead of silently falling back (038)', () => {
  const TREE = '__tree__'
  const doc = { op: 'open', path: '/w/a.md' }
  const tree = { kind: 'root', topic: 'a', children: [] }
  assert.equal(mindmapBodyMode(TREE, TREE, null, null, null), 'tree')
  assert.equal(mindmapBodyMode('/w/a.md', TREE, { op: 'local' }, null, null), 'loading')
  assert.equal(mindmapBodyMode('/w/a.md', TREE, doc, tree, null), 'canvas')
  // 解析失败优先于「树的缺失兜底」：必须是 error，不能退回 tree（tab 与内容自相矛盾）
  assert.equal(mindmapBodyMode('/w/a.md', TREE, doc, null, 'boom'), 'error')
  assert.equal(mindmapBodyMode('/w/a.md', TREE, doc, null, null), 'tree')
  // 目录 tab 与本地加载态优先级高于解析失败
  assert.equal(mindmapBodyMode(TREE, TREE, doc, null, 'boom'), 'tree')
  assert.equal(mindmapBodyMode('/w/a.md', TREE, { op: 'local' }, null, 'boom'), 'loading')
})

test('all four inline-link sources agree on nested-paren URLs (038 drift guard)', () => {
  // 同源正则在四处各存一份（render INLINE_PATTERN / markdown hasInlineFormat /
  // export 剥离 / 渲染内切片）。任一处亲缘度被改歪，这里就会有断言失败。
  const cases = [
    // 一层括号嵌套：md 形态命中的 URL 完整保留
    { text: '[t](https://a.com/x_(y))', hasFormat: true, href: 'https://a.com/x_(y)', exported: 't(https://a.com/x_(y))' },
    { text: '![p](https://a.com/i_(1).png)', hasFormat: true, href: 'https://a.com/i_(1).png', exported: 'https://a.com/i_(1).png' },
    // 两层嵌套：md 形态不命中（超出亲缘度），URL 仍由裸链接分支完整呈现、导出保留原文
    { text: '[t](https://a.com/a_(b_(c)))', hasFormat: false, href: 'https://a.com/a_(b_(c))', exported: '[t](https://a.com/a_(b_(c)))' },
  ]
  for (const c of cases) {
    assert.equal(hasInlineFormat(c.text), c.hasFormat, `hasInlineFormat 不一致：${c.text}`)
    const out = renderInline(c.text, 'k')
    const list = Array.isArray(out) ? out : [out]
    const link = list.find((el) => el && el.props && el.props.href)
    assert.equal(link && link.props.href, c.href, `href 不一致：${c.text}`)
    assert.equal(stripInlineForExport(c.text), c.exported, `导出一致性：${c.text}`)
  }
})

test('openLink preventDefaults only when window.open succeeds (blocked falls back to native navigation)', () => {
  const mkEvent = () => ({ prevented: false, stopped: false, preventDefault() { this.prevented = true }, stopPropagation() { this.stopped = true } })
  // 成功开窗：拦默认行为（避免锚点再跳一次），事件已消费
  fakeWindow.open = (...args) => {
    fakeWindow.__openArgs = args
    return {}
  }
  const okEvent = mkEvent()
  openLink(okEvent, 'https://a.b/c')
  assert.deepEqual([...fakeWindow.__openArgs], ['https://a.b/c', '_blank', 'noopener'])
  assert.equal(okEvent.prevented, true)
  assert.equal(okEvent.stopped, true)
  // 宿主拦截（返回 null）：不拦默认行为，原生 <a target=_blank> 导航接管
  fakeWindow.open = () => null
  const blockedEvent = mkEvent()
  openLink(blockedEvent, 'https://a.b/c')
  assert.equal(blockedEvent.prevented, false)
  // 宿主抛异常：吞掉异常，同样退回原生导航
  fakeWindow.open = () => { throw new Error('blocked') }
  const thrownEvent = mkEvent()
  openLink(thrownEvent, 'https://a.b/c')
  assert.equal(thrownEvent.prevented, false)
})

test('wrapExportText wraps long content and keeps explicit newlines', () => {
  const lines = wrapExportText('a'.repeat(100), 220 - 24, 13)
  assert.ok(lines.length > 1)
  assert.equal(wrapExportText('l1\nl2', 100, 13).length, 2)
  assert.equal(wrapExportText('a'.repeat(100), 220 - 24, 13).join('').length, 100)
})

test('buildExportSvg measures wide-table height with the same clamped column width as rendering', () => {
  // 022 #12：6 列宽表被钳到 480（列宽 80 < tableCellW 110）。
  // 旧病：测量按 110 折行、渲染按 80 折行 → 盒高不足，文字画出盒外。
  const long = '字'.repeat(42)
  const table = {
    id: 't', kind: 'table', topic: '2×6 表格', children: [],
    data: { rows: [['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], [long, 'x', 'x', 'x', 'x', 'x']] },
  }
  const tree = { id: 'r', kind: 'heading', topic: 'root', children: [table] }
  const { svg } = buildExportSvg(tree, 'ocean')
  const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="7"/g)]
  assert.equal(rects.length, 2)
  const box = rects[1]
  const bx = Number(box[1])
  const by = Number(box[2])
  const bw = Number(box[3])
  const bottom = by + Number(box[4])
  const texts = [...svg.matchAll(/<text x="([\d.]+)" y="(-?[\d.]+)"/g)]
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
    .filter((t) => t.x >= bx && t.x <= bx + bw)
  assert.ok(texts.length > 6)
  for (const t of texts) {
    assert.ok(t.y <= bottom, `text baseline y=${t.y} overflows table box bottom ${bottom}`)
  }
})

test('measureExportBox clamps the cell inner width so giant tables never degenerate', () => {
  // 60 列表格：列盒仅 8px 宽（480/60），减内距 16px 后 cellInner 为负——
  // 负宽会让每个字符独立成行，表格高度爆炸；钳到 12（一个全角字符宽）后
  // 每格 8 个半角字符 = 8 行，2 行数据 = 16 行 × 18px = 288px，高度归一。
  const cell = 'abcdefgh'
  const rows = [Array(60).fill(cell), Array(60).fill(cell)]
  const table = { id: 't', kind: 'table', topic: '60×2 表格', children: [], data: { rows } }
  const box = measureExportBox(table)
  assert.equal(box.w, 480) // 60×110 → 钳到 tableMaxW
  assert.equal(box.h, 288)
  // 渲染与测量共用同一钳制宽度：文字基线不越过表格盒底
  const tree = { id: 'r', kind: 'heading', topic: 'root', children: [table] }
  const { svg } = buildExportSvg(tree, 'ocean')
  const rects = [...svg.matchAll(/<rect x="([\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="7"/g)]
  assert.equal(rects.length, 2)
  const boxEl = rects[1]
  const bx = Number(boxEl[1])
  const by = Number(boxEl[2])
  const bw = Number(boxEl[3])
  const bottom = by + Number(boxEl[4])
  const texts = [...svg.matchAll(/<text x="([\d.]+)" y="(-?[\d.]+)"/g)]
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
    .filter((t) => t.x >= bx && t.x <= bx + bw)
  assert.ok(texts.length > 60)
  for (const t of texts) {
    assert.ok(t.y <= bottom, `text baseline y=${t.y} overflows table box bottom ${bottom}`)
  }
})

test('exportCanvasSize rejects image dimensions that exceed the memory budget', () => {
  assert.deepEqual({ ...exportCanvasSize(320, 200) }, { width: 320, height: 200 })
  assert.throws(() => exportCanvasSize(8193, 1), /图片过大/)
  assert.throws(() => exportCanvasSize(4096, 4097), /图片过大/)
})

// —— 039 导出版式：断词 / 贴边 / 疏密失衡 ——

// 039 复现样例：四阶段工作进度（内容为通用技术词，不含任何真实环境标识）。
const EXPORT_SAMPLE_MD = `# 阶段一（阶段性完成）
- 【完成】AIOPS基建：AI内网身份认证与发放
- 【完成】AIOPS基建：审计链路全链路追踪
- 【完成】AIOPS基建：AI身份追踪与已有负载均衡及独立基建之间全流程打通

# 阶段二（阶段性完成）
- 【完成】AI代替开发者：读写Apollo
- 【完成】AI代替开发者：读写RabbitMQ
- 【完成】AI代替开发者：只读线下环境MySQL【DDL、DML】等关键决策信息
  - DML多环境多集群可查
  - DDL多环境多集群可查
- 【完成】AI代替开发者：只读线下环境MongoDB【DML】等关键决策信息
- 【完成】AI代替开发者：检查SQL语句合法性与规则冲突

# 阶段三
- 【完成】AI代替开发者：创建一个即将发布的应用，含跨环境预先创建各种环境变量及资源配置
- 【未启动】AI代替开发者：触发CICD发布状态机校验与循环
- 【未启动】AI代替开发者：观测发布过程中各种实时工具日志流及状态值
- 【未启动】AI代替开发者：确认发布完整性及该生命周期中的各种细节信息

# 阶段四
- 【未启动】AI代替开发者：查阅容器运行中的各种（机器或容器内运行时）自身事实状态
- 【未启动】AI代替开发者：查阅时间轴上的（监控原始机器信息 + 日志原始机器信息）
`

/** 导出 SVG 里的卡片盒（rx="7" 的圆角矩形）。 */
function exportSvgBoxes(svg) {
  return [...svg.matchAll(/<rect x="([\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="7"/g)]
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) }))
}

/** 导出 SVG 里的文字行。 */
function exportSvgTexts(svg) {
  return [...svg.matchAll(/<text x="([\d.]+)" y="(-?[\d.]+)"[^>]*>([^<]*)<\/text>/g)]
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]), text: m[3] }))
}

/**
 * 拉丁词被跨行拆开的判定：上一行行尾是拉丁字符、下一行行首也是拉丁字符，
 * 且上一行不以空白结尾（行尾空白说明断点落在词与词之间，是正常换行）。
 */
function splitsLatinWord(lines) {
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (/\s$/.test(lines[i])) continue
    if (/[0-9A-Za-z]$/.test(lines[i]) && /^[0-9A-Za-z]/.test(lines[i + 1])) return true
  }
  return false
}

/** 导出度量的字符宽度估算（与导出实现同源）：CJK 一个字号，其余 0.55 折算。 */
function exportEstimateWidth(text, fontSize = 13) {
  let w = 0
  for (const ch of String(text)) w += ch.charCodeAt(0) > 0x2e7f ? fontSize : fontSize * 0.55
  return w
}

test('039 wrapExportText breaks by word: Apollo/RabbitMQ/CICD are never split mid-word', () => {
  const cases = [
    ['【完成】AI代替开发者：读写Apollo', 'Apollo'],
    ['【完成】AI代替开发者：读写RabbitMQ', 'RabbitMQ'],
    ['【未启动】AI代替开发者：触发CICD发布状态机校验与循环', 'CICD'],
    ['【完成】AI代替开发者：检查SQL语句合法性与规则冲突', 'SQL'],
  ]
  for (const [text, word] of cases) {
    const lines = wrapExportText(text, 196, 13)
    assert.ok(lines.some((line) => line.includes(word)), `${word} 完整落在同一行：${JSON.stringify(lines)}`)
    assert.equal(lines.join(''), text, '折行不丢字符')
    assert.ok(!splitsLatinWord(lines), `${word} 未被拆开：${JSON.stringify(lines)}`)
  }
})

test('039 wrapExportText still honours explicit newlines and keeps long strings whole', () => {
  assert.equal(wrapExportText('l1\nl2', 100, 13).length, 2)
  // 超长串（长 URL）走硬断兜底：字符一个不丢
  const url = `https://example.com/${'a'.repeat(120)}`
  const lines = wrapExportText(url, 196, 13)
  assert.ok(lines.length > 1)
  assert.equal(lines.join(''), url)
  // 中文照常逐字换行，不受按词优先影响
  const cn = wrapExportText('一二三四五六七八九十一二三四五六七八九十', 40, 13)
  assert.ok(cn.length > 1)
  assert.equal(cn.join(''), '一二三四五六七八九十一二三四五六七八九十')
})

test('039 export lays out the four-stage sample: no broken words, content-fit widths, aligned columns', () => {
  const tree = parseMarkdownToTree(EXPORT_SAMPLE_MD, 'AIOPS工作进度（11月11日）')
  const { svg, width, height } = buildExportSvg(tree, 'ocean')
  const boxes = exportSvgBoxes(svg)
  const texts = exportSvgTexts(svg)
  const nodes = []
  const walk = (node) => {
    nodes.push(node)
    for (const child of node.children || []) walk(child)
  }
  walk(tree)
  assert.equal(boxes.length, nodes.length)

  nodes.forEach((node, index) => {
    const box = boxes[index]
    const lines = texts
      .filter((t) => t.x >= box.x && t.x < box.x + box.w && t.y >= box.y - 1 && t.y <= box.y + box.h)
      .sort((a, b) => a.y - b.y)
      .map((t) => t.text)
    assert.ok(lines.length > 0, `节点应有文字：${node.topic}`)
    assert.equal(lines.join(''), node.topic, `文字必须完整保留：${node.topic}`)
    assert.ok(!splitsLatinWord(lines), `不得拆词：${node.topic} → ${JSON.stringify(lines)}`)
    // 文字实际宽度落在卡片内容区内（左右各留 12px 内距）
    for (const line of lines) {
      const chrome = node.kind === "quote" ? 27 : 24
      assert.ok(
        exportEstimateWidth(line) <= box.w - chrome,
        `文字越界或贴边：${JSON.stringify(line)} 宽 ${exportEstimateWidth(line)} 盒宽 ${box.w}`,
      )
    }
  })

  // 短标题的卡片明显窄于长工作项（旧的固定 220px 一刀切已废除）
  const stageBox = boxes[nodes.findIndex((node) => node.topic === '阶段三')]
  const longBox = boxes[nodes.findIndex((node) => node.topic.includes('AI身份追踪与已有负载均衡'))]
  assert.ok(stageBox.w < 220, `短标题卡片应收窄：${stageBox.w}`)
  assert.ok(longBox.w > stageBox.w * 2, `长工作项卡片应放宽：${longBox.w} vs ${stageBox.w}`)

  // 同层节点左缘对齐成列
  const workItemXs = new Set(nodes
    .filter((node) => node.kind === 'list' && node.topic.startsWith('【'))
    .map((node) => boxes[nodes.indexOf(node)].x))
  assert.equal(workItemXs.size, 1, '同层工作项应左缘对齐')

  assert.ok(width > 0 && height > 0)
})

test('039 export node width adapts to content instead of a fixed 220px box', () => {
  const short = measureExportBox({ id: 'a', kind: 'list', topic: '阶段三', children: [] })
  const long = measureExportBox({ id: 'b', kind: 'list', topic: '【完成】AIOPS基建：AI身份追踪与已有负载均衡及独立基建之间全流程打通', children: [] })
  assert.ok(short.w < 220, `短标题应收窄：${short.w}`)
  assert.ok(long.w > short.w, `长正文应放宽：${long.w}`)
  assert.equal(short.h, 34, '单行节点高度不变')
  assert.ok(long.h > short.h, '长正文折行后高度增加')
})

test('039 wrapExportText counts the gap before deciding to break a line', () => {
  // 复查反例：词本身放得下、连同词间空白放不下时也必须断行——
  // 否则该行会顶破内容区、吃掉右内距（357.5px 挤进 356px 的内容区）。
  const input = 'a'.repeat(25) + ' ' + 'b'.repeat(24)
  const lines = wrapExportText(input, 356, 13)
  assert.equal(lines.length, 2, `必须断行：${JSON.stringify(lines)}`)
  assert.equal(lines.join(''), input, '折行不丢字符')
  for (const line of lines) {
    assert.ok(exportEstimateWidth(line) <= 356, `每行宽度必须在内容区内：${exportEstimateWidth(line)}`)
  }
  // 不含空格的同长度串仍是一行：边界只在「加上空白才超」时生效
  const tight = 'a'.repeat(25) + 'b'.repeat(24)
  assert.equal(wrapExportText(tight, 356, 13).length, 1)
})

test('039 table cells break on the gap instead of overflowing the cell', () => {
  // 两列表：列盒 110px、内容区 110-16=94px；单元格估宽 99px 必须在空白处断开。
  const cell = 'aaaaaaa bbbbbbb'
  const table = { id: 't', kind: 'table', topic: '表', children: [], data: { rows: [['h1', cell]] } }
  const tree = { id: 'r', kind: 'heading', topic: 'root', children: [table] }
  const { svg } = buildExportSvg(tree, 'ocean')
  const texts = exportSvgTexts(svg).map((t) => t.text)
  // 行尾空白保留在行末（渲染时被 SVG 折叠），故比对时按 trim 判定
  assert.ok(texts.some((t) => t.trim() === 'aaaaaaa'), `单元格应断行：${JSON.stringify(texts)}`)
  assert.ok(texts.some((t) => t.trim() === 'bbbbbbb'), `单元格应断行：${JSON.stringify(texts)}`)
  for (const text of texts) {
    assert.ok(exportEstimateWidth(text, 12) <= 94, `单元格文字越界：${JSON.stringify(text)} 宽 ${exportEstimateWidth(text, 12)}`)
  }
})

test('039 hard-broken long words keep the original whitespace order', () => {
  // 复查反例：超长词被逐字硬断时，先于该词的空白必须留在第一片，不能被搬到末片。
  const cases = ['  abcdefghij', '\tabcdefghij', 'a  b', 'a\tb', 'x\n  abcdefghij']
  for (const text of cases) {
    const lines = wrapExportText(text, 20, 13)
    // 显式换行由行边界承载（每行一个 <text>），拼接比对时去掉换行符
    assert.equal(lines.join(''), text.replace(/\n/g, ''), `空白顺序必须保持：${JSON.stringify(text)} → ${JSON.stringify(lines)}`)
  }
  assert.equal(wrapExportText('  abcdefghij', 20, 13)[0], '  ab')
  // 真实 Markdown 入口：行内代码保留前导空白，导出文本必须原样保序。
  const plain = '  ' + 'a'.repeat(60)
  const tree = parseMarkdownToTree('`' + plain + '`', 'probe')
  const { svg } = buildExportSvg(tree, 'ocean')
  const codeLines = exportSvgTexts(svg).map((t) => t.text).filter((text) => text !== 'probe')
  assert.equal(codeLines.join(''), plain, `导出文本必须保序：${JSON.stringify(codeLines)}`)
})

test('039 export measures text with real font metrics when the browser canvas is available', () => {
  // 浏览器里有 canvas：走 measureText 真实字形，字体串与 SVG 绘制同源；
  // 没有 canvas 的环境才退回字符估算兜底。
  // 注意：本用例只证明「度量分支确实被调用 + 内距约束在该度量下成立」，
  // 不能替代真实浏览器里的字形/光栅化验证。
  const fonts = []
  const fakeDoc = {
    createElement(tag) {
      if (tag !== 'canvas') return { style: {} }
      return {
        getContext() {
          return {
            font: '',
            measureText(text) {
              fonts.push(this.font)
              let w = 0
              for (const ch of String(text)) w += ch.charCodeAt(0) > 0x2e7f ? 13 : 10
              return { width: w }
            },
          }
        },
      }
    },
  }
  const { runtime: isolated, context: isolatedContext } = loadBrowserModule()
  isolatedContext.document = fakeDoc
  const tree = isolated.internals.parseMarkdownToTree('# 标题\n- Apollo', 'doc')
  const { svg } = isolated.internals.buildExportSvg(tree, 'ocean')
  assert.ok(fonts.length > 0, '导出应走 canvas 真实字形度量')
  assert.ok(fonts.every((font) => /^\d+ 13px /.test(font)), `字体串应与绘制一致：${fonts[0]}`)
  assert.ok(svg.includes('>Apollo<'), '文字内容不受度量方式影响')
  // 在本用例注入的度量下，每行文字仍必须落在卡片内容区内（左右各 12px 内距）。
  const boxes = exportSvgBoxes(svg)
  const texts = exportSvgTexts(svg)
  assert.ok(boxes.length >= 2)
  for (const box of boxes) {
    for (const text of texts) {
      if (text.x < box.x || text.x >= box.x + box.w) continue
      if (text.y < box.y - 1 || text.y > box.y + box.h) continue
      let w = 0
      for (const ch of text.text) w += ch.charCodeAt(0) > 0x2e7f ? 13 : 10
      assert.ok(w <= box.w - 24, `文字越界：${JSON.stringify(text.text)} 宽 ${w} 盒宽 ${box.w}`)
    }
  }
})

test('clampZoom clamps to [0.25, 3] and guards non-finite or non-positive input', () => {
  assert.equal(clampZoom(1), 1)
  assert.equal(clampZoom(0.5), 0.5)
  assert.equal(clampZoom(0.1), 0.25)
  assert.equal(clampZoom(5), 3)
  assert.equal(clampZoom(NaN), 1)
  assert.equal(clampZoom(Infinity), 1)
  assert.equal(clampZoom(0), 1)
  assert.equal(clampZoom(-2), 1)
})

test('stepZoom steps by 1.2 per level and saturates at the bounds', () => {
  const up = stepZoom(1, 1)
  assert.ok(Math.abs(up - 1.2) < 1e-9)
  // 往返：一级放大再一级缩小回到原值
  assert.ok(Math.abs(stepZoom(up, -1) - 1) < 1e-9)
  // 已在下限：再缩小原地踏步
  assert.equal(stepZoom(0.25, -1), 0.25)
  // 已在上限：再放大原地踏步
  assert.equal(stepZoom(3, 1), 3)
  // 非法基线回退 1 后照常步进
  assert.ok(Math.abs(stepZoom(NaN, 1) - 1.2) < 1e-9)
})

test('fitZoom keeps node text readable while fitting small maps and guarding zero sizes', () => {
  // 48px 画布余量：在可读范围内仍分别按宽、高适配。
  assert.ok(Math.abs(fitZoom(800, 500, 800, 600) - 0.94) < 1e-9)
  assert.ok(Math.abs(fitZoom(500, 580, 800, 600) - 552 / 580) < 1e-9)
  // 适配结果低于 12/13 时不再继续缩小，横向或纵向交给滚动/平移。
  assert.equal(fitZoom(1000, 500, 800, 600), READABLE_ZOOM)
  assert.equal(fitZoom(500, 1000, 800, 600), READABLE_ZOOM)
  // 小图不放大：上限 1
  assert.equal(fitZoom(200, 150, 800, 600), 1)
  assert.equal(fitZoom(100000, 100000, 800, 600), READABLE_ZOOM)
  assert.ok(Number.parseFloat(S.box.fontSize) * fitZoom(100000, 100000, 800, 600) >= 12)
  // 零/非法尺寸守卫：返回 1
  assert.equal(fitZoom(0, 500, 800, 600), 1)
  assert.equal(fitZoom(500, 0, 800, 600), 1)
  assert.equal(fitZoom(500, 500, 0, 600), 1)
  assert.equal(fitZoom(500, 500, 800, 0), 1)
  assert.equal(fitZoom(NaN, 500, 800, 600), 1)
})

test('fitAllZoom uses both viewport dimensions and respects the 25% lower bound', () => {
  // 「全图」与 fitZoom 同公式，但不夹可读下限。
  assert.ok(Math.abs(fitAllZoom(1000, 500, 800, 600) - 0.752) < 1e-9)
  // 巨图仍夹手动下限 25%，所以极大图不会真的全部进入视口。
  assert.equal(fitAllZoom(100000, 100000, 800, 600), 0.25)
  assert.ok(100000 * fitAllZoom(100000, 100000, 800, 600) > 800)
  // 小图不放大。
  assert.equal(fitAllZoom(200, 150, 800, 600), 1)
  // 窄视口不再改按高度适配：宽度也算进来。
  assert.equal(fitAllZoom(2000, 2000, 280, 800), 0.25)
  // 零/非法尺寸守卫与 fitZoom 一致。
  assert.equal(fitAllZoom(0, 500, 800, 600), 1)
  assert.equal(fitAllZoom(NaN, NaN, 800, 600), 1)
})

test('a malformed node font style at module initialization cannot poison automatic zoom', () => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  // 在缩放常量初始化前破坏 CSS 字符串；旧实现 parseFloat(invalid) 会让适配返回 NaN。
  const altered = source.replace('const ZOOM = {', 'S.box.fontSize = "invalid";\nconst ZOOM = {')
  assert.notEqual(altered, source, 'test must inject the malformed style before zoom initialization')
  const { runtime: alteredRuntime } = loadBrowserModule(altered)
  const fitted = alteredRuntime.internals.fitZoom(100000, 100000, 800, 600)
  const focused = alteredRuntime.internals.focusZoom(100000, 100000, 800, 600)
  assert.equal(fitted, READABLE_ZOOM)
  assert.equal(focused, READABLE_ZOOM)
})

test('focusZoom fits the subtree and caps zoom-in at focusMax', () => {
  // 聚焦小子树不放大到 100% 以上；大子树维持可读字号。
  assert.ok(Math.abs(focusZoom(800, 500, 800, 600) - 0.94) < 1e-9)
  assert.equal(focusZoom(1000, 500, 800, 600), READABLE_ZOOM)
  assert.equal(focusZoom(500, 1000, 800, 600), READABLE_ZOOM)
  // 小子树放大上限 100%（与全局适配一致，节点保持设计基准字号）
  assert.equal(focusZoom(200, 150, 800, 600), 1)
  assert.equal(focusZoom(100000, 100000, 800, 600), READABLE_ZOOM)
  // 零/非法尺寸守卫：返回 1
  assert.equal(focusZoom(0, 500, 800, 600), 1)
  assert.equal(focusZoom(500, 500, 800, 0), 1)
  assert.equal(focusZoom(NaN, 500, 800, 600), 1)
})

// —— 033 画布缩放/聚焦体验优化：窄视口、跳变钳制、保视野拉回 ——

test('033 narrow view (<400px) fits by height instead of width', () => {
  // sidebar 最窄 280px：宽树若按横向适配会被压得过小（(280-48)/2000=0.116
  // 不可读）；优先按高度适配，缩小到 12px 时宽高溢出都交给滚动/平移。
  // 高度充足：不放大、上限仍 1（fitZoom）。
  assert.equal(fitZoom(2000, 300, 280, 800), 1)
  // 高度约束低于 12/13 时，钳到可读下限。
  assert.equal(fitZoom(2000, 2000, 280, 800), READABLE_ZOOM)
  // focusZoom 同分支，仅放大上限换成 focusMax（同为 1）。
  assert.equal(focusZoom(2000, 300, 280, 800), 1)
  assert.equal(focusZoom(2000, 2000, 280, 800), READABLE_ZOOM)
  // 阈值边界：未触发字号下限时，窄视口按高度、宽视口按宽高较小者。
  assert.equal(fitZoom(2000, 500, 399, 800), 1)
  assert.equal(fitZoom(2000, 500, 400, 800), READABLE_ZOOM)
  // 零/非法尺寸守卫在窄视口下同样生效。
  assert.equal(fitZoom(0, 500, 280, 800), 1)
  assert.equal(focusZoom(NaN, 500, 280, 800), 1)
})

test('033 clampFocusJump limits each click to ×2 / ÷2 of the current zoom', () => {
  // 巨图 25% 点小子树（focusZoom = 1）：单次最多 ×2 → 0.5，连点渐进 drill。
  assert.equal(clampFocusJump(1, 0.25), 0.5)
  // 反向：100% 点巨子树（focusZoom = 0.25）：单次最多 ÷2 → 0.5。
  assert.equal(clampFocusJump(0.25, 1), 0.5)
  // 目标在钳制范围内：原样通过。
  assert.equal(clampFocusJump(0.8, 0.75), 0.8)
  // 目标 = 当前：不变。
  assert.equal(clampFocusJump(0.75, 0.75), 0.75)
  // 钳制结果仍受全局范围夹取（0.25 下再 ÷2 不会低于 0.25）。
  assert.equal(clampFocusJump(0.3, 0.25), 0.3)
  // 极端目标先经 clampZoom 再钳制。
  assert.equal(clampFocusJump(99, 1), 2)
  assert.equal(clampFocusJump(0.01, 1), 0.5)
})

test('033 edgePullOffsets returns minimal scroll to bring an off-view box back', () => {
  const view = { left: 0, right: 800, top: 0, bottom: 600 }
  const MARGIN = 24
  // 断属性而非 deepStrictEqual({x,y})：vm realm 造出的对象与本 realm 字面量
  // 结构相等但原型不同源，deepStrictEqual 会误报（同 settingsNamespacesOf
  // 先例）。
  const pull = (box) => edgePullOffsets(box, view, MARGIN)
  // 完全在视野内：零位移（部分可见同样不打扰）。
  assert.equal(pull({ left: 100, right: 200, top: 50, bottom: 80 }).x, 0)
  assert.equal(pull({ left: 100, right: 200, top: 50, bottom: 80 }).y, 0)
  assert.equal(pull({ left: 700, right: 900, top: 0, bottom: 100 }).x, 0)
  // 完全离开左侧：拉到左边界 + margin（负 = 向左滚）。
  assert.equal(pull({ left: -300, right: -100, top: 0, bottom: 50 }).x, -324)
  assert.equal(pull({ left: -300, right: -100, top: 0, bottom: 50 }).y, 0)
  // 完全离开右侧：拉到右边界 − margin（dx = 1100 − (800−24) = 324，向右滚）。
  assert.equal(pull({ left: 900, right: 1100, top: 0, bottom: 50 }).x, 324)
  // 完全离开上方/下方：同规则走 y（上 = −224，下 = 800−(600−24) = 224）。
  assert.equal(pull({ left: 0, right: 50, top: -200, bottom: -100 }).y, -224)
  assert.equal(pull({ left: 0, right: 50, top: -200, bottom: -100 }).x, 0)
  assert.equal(pull({ left: 0, right: 50, top: 700, bottom: 800 }).y, 224)
})

// 021 画布平移
test('shouldStartPan accepts the middle button anywhere, left only on blank or with space', () => {
  // 中键：画布惯例，压在节点上也拖
  assert.equal(shouldStartPan(1, { onNode: true }), true)
  assert.equal(shouldStartPan(1, {}), true)
  // 左键空白处：Mac 触摸板「按住拖」走这条
  assert.equal(shouldStartPan(0, { onNode: false }), true)
  // 左键压节点上：留给文字选区，不拖
  assert.equal(shouldStartPan(0, { onNode: true }), false)
  // 空格 + 左键：压节点上也能拖
  assert.equal(shouldStartPan(0, { onNode: true, spaceHeld: true }), true)
  // 右键与其它键：不拖
  assert.equal(shouldStartPan(2, { onNode: false }), false)
  assert.equal(shouldStartPan(-1, { onNode: false }), false)
  // 触摸：交还原生滚动（保住惯性），不劫持
  assert.equal(shouldStartPan(0, { onNode: false, touch: true }), false)
  // 缺参数：默认空白处左键
  assert.equal(shouldStartPan(0), true)
})

test('panScroll moves content with the pointer and flags drags past the threshold', () => {
  const start = { scrollLeft: 100, scrollTop: 40 }
  // 注：panScroll 的返回对象诞生在 vm 沙箱里，原型与外界不同，逐字段断言而不用 deepEqual。
  // 指针右移 30 → 内容右移 → scrollLeft 减小 30（跟手）
  assert.deepEqual({ ...panScroll(start, 30, 0, 4) }, { scrollLeft: 70, scrollTop: 40, moved: true })
  // 指针下移 30 → scrollTop 减小 30
  assert.deepEqual({ ...panScroll(start, 0, 30, 4) }, { scrollLeft: 100, scrollTop: 10, moved: true })
  // 指针左移/上移 → scroll 回升（反向拖回）
  assert.deepEqual({ ...panScroll(start, -50, -50, 4) }, { scrollLeft: 150, scrollTop: 90, moved: true })
  // 阈值内算点击：不吞随后的 click（保留点空白取消选中 / 点节点聚焦）
  assert.deepEqual({ ...panScroll(start, 2, -2, 4) }, { scrollLeft: 98, scrollTop: 42, moved: false })
  // 恰好 4px：越过阈值
  assert.equal(panScroll(start, 4, 0, 4).moved, true)
  assert.equal(panScroll(start, 3, 0, 4).moved, false)
  // 缺省阈值走 PAN.threshold；非法阈值回退缺省
  assert.equal(panScroll(start, PAN.threshold, 0).moved, true)
  assert.equal(panScroll(start, 3, 0, NaN).moved, false)
})

test('isTextEntry only claims spaces typed into inputs, textareas and contenteditable', () => {
  assert.equal(isTextEntry({ tagName: 'INPUT' }), true)
  assert.equal(isTextEntry({ tagName: 'TEXTAREA' }), true)
  assert.equal(isTextEntry({ tagName: 'DIV', isContentEditable: true }), true)
  // 画布/面板上的普通元素：空格归画布
  assert.equal(isTextEntry({ tagName: 'DIV', isContentEditable: false }), false)
  assert.equal(isTextEntry({ tagName: 'SPAN' }), false)
  // 无目标（keydown 落在 document 上）也归画布
  assert.equal(isTextEntry(null), false)
  assert.equal(isTextEntry(undefined), false)
  assert.equal(isTextEntry({}), false)
})

test('isActivatable spares space-activation targets when swallowing the space key', () => {
  // 选择器命中按钮 / 链接 / 自定义控件 → 空格的激活语义必须放行
  assert.equal(isActivatable({ closest: (sel) => (String(sel).includes('button') ? {} : null) }), true)
  // 普通画布元素：不在任何可激活控件里
  assert.equal(isActivatable({ closest: () => null }), false)
  // 没有 closest（keydown 落在 document / 非元素目标上）：同样不算可激活
  assert.equal(isActivatable(null), false)
  assert.equal(isActivatable({}), false)
})

// 021 冒烟：把画布组件的平移手势整体跑一遍。jsx 桩不调用子组件（TreeRow 不会
// 真的渲染），因此这里拿到的是 props 树——直接在上面驱动 pointer 处理器，
// 验证「按下 → 移动 → 松手」确实写到了 scroll 上。
function renderCanvasScroller() {
  capturedRefs.length = 0
  const canvas = MindmapCanvas({
    node: parseMarkdownToTree('# A\n## B', 'doc'),
    theme: null,
    fitKey: 'doc.md',
    reveal: null,
  })
  let scroller = null
  const walk = (el) => {
    if (!el || typeof el !== 'object' || scroller) return
    const props = el.props
    if (props && typeof props.onPointerDown === 'function' && typeof props.onPointerMove === 'function') {
      scroller = el
      return
    }
    const children = props && props.children
    if (Array.isArray(children)) children.forEach(walk)
    else walk(children)
  }
  walk(canvas)
  return scroller
}

// 021 假滚动区：只实现平移用到的三样（scroll 读写 / style / 指针捕获）。
function fakeScroller(left, top) {
  return { scrollLeft: left, scrollTop: top, style: {}, setPointerCapture() {}, releasePointerCapture() {} }
}

// 021 事件工厂：字段给全，免得漏字段误触发防御分支（buttons 尤其关键）。
// closest 按选择器区分：真实 DOM 里节点盒不会命中「button 等控件」选择器，
// 桩若一律命中会掩盖「按在控件上是否启动平移」这类判定。
const ON_NODE = { closest: (sel) => (String(sel).includes('data-mindmap-node') ? {} : null) }
const BLANK = { closest: () => null }
function pointer(overrides) {
  return {
    button: 1, buttons: 1, pointerId: 7, clientX: 0, clientY: 0,
    pointerType: 'mouse', target: ON_NODE, preventDefault() {},
    ...overrides,
  }
}

test('MindmapCanvas pans the scroller on middle-drag and swallows the trailing click', () => {
  const scroller = renderCanvasScroller()
  assert.ok(scroller, '画布里找不到带平移手势的滚动区')
  // 空白处抓手光标；滚到边时不把滚动链传给宿主页面（聊天区不跟着动）
  assert.equal(scroller.props.style.cursor, 'grab')
  assert.equal(scroller.props.style.overscrollBehavior, 'contain')
  const fake = fakeScroller(120, 60)
  capturedRefs[0].current = fake
  // 中键压在节点盒上：画布惯例，照样启动平移
  scroller.props.onPointerDown(pointer({ pointerId: 7, clientX: 300, clientY: 200 }))
  // 按下还不算拖拽：光标维持 grab（普通点击不该闪一下 grabbing）
  assert.equal(fake.style.cursor, undefined)
  scroller.props.onPointerMove(pointer({ pointerId: 7, clientX: 330, clientY: 180 }))
  // 越过阈值才上抓手光标 + 锁文本选择
  assert.equal(fake.style.cursor, 'grabbing')
  assert.equal(fake.style.userSelect, 'none')
  // 指针右移 30 → scrollLeft −30；上移 20 → scrollTop +20（内容跟手）
  assert.equal(fake.scrollLeft, 90)
  assert.equal(fake.scrollTop, 80)
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 7 }))
  assert.equal(fake.style.cursor, 'grab')
  assert.equal(fake.style.userSelect, '')
  // 拖过 → 随后那次 click 被吞：平移不该顺手把选中环清掉（closest 都不该被问）
  let asked = 0
  const clickBlank = () => scroller.props.onClick({ target: { closest: () => { asked += 1; return null } } })
  clickBlank()
  assert.equal(asked, 0)
  // 松手后浏览器补发的 lostpointercapture 不能把「吞 click」的标记洗掉：
  // 再拖一次，pointerup 与 lostpointercapture 之间不插 click。
  scroller.props.onPointerDown(pointer({ pointerId: 8, clientX: 100, clientY: 100 }))
  scroller.props.onPointerMove(pointer({ pointerId: 8, clientX: 140, clientY: 100 }))
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 8 }))
  scroller.props.onLostPointerCapture(pointer({ buttons: 0, pointerId: 8 }))
  clickBlank()
  assert.equal(asked, 0)
  // 标记只吃一次，不粘手：再点一次空白照常走「取消选中」
  clickBlank()
  assert.equal(asked, 1)
})

test('MindmapCanvas leaves left-press on nodes, touch and plain taps alone', () => {
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(10, 10)
  capturedRefs[0].current = fake
  // 左键压节点上：不平移，节点里的文字照常可选
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 1, target: ON_NODE }))
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 1, clientX: 80, clientY: 80 }))
  assert.equal(fake.scrollLeft, 10)
  assert.equal(fake.scrollTop, 10)
  // 触摸：交还原生滚动（保住惯性），不劫持
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 2, pointerType: 'touch', target: BLANK }))
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 2, pointerType: 'touch', clientX: 80, clientY: 80 }))
  assert.equal(fake.scrollLeft, 10)
  assert.equal(fake.scrollTop, 10)
  // 左键空白处轻点（位移 2px，未过 4px 阈值）：不吞 click，点空白取消选中照常
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 3, target: BLANK }))
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 3, clientX: 2, clientY: 0 }))
  scroller.props.onPointerUp(pointer({ button: 0, buttons: 0, pointerId: 3 }))
  // 关键：手抖不挪画布（021 遗留修复 1）
  assert.equal(fake.scrollLeft, 10)
  assert.equal(fake.scrollTop, 10)
  let asked = 0
  scroller.props.onClick({ target: { closest: () => { asked += 1; return null } } })
  assert.equal(asked, 1)
})

test('MindmapCanvas holds the canvas still and the cursor plain below the threshold', () => {
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(200, 100)
  capturedRefs[0].current = fake
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 4, target: BLANK }))
  // 3px 抖动：不写 scroll、不上 grabbing
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 4, clientX: 3, clientY: 1 }))
  assert.equal(fake.scrollLeft, 200)
  assert.equal(fake.scrollTop, 100)
  assert.equal(fake.style.cursor, undefined)
  // 第 4px 越线：这一下就把整段位移一次性补上（公式是相对按下锚点的绝对值，
  // 跳过早期写入不丢位移，仍 1:1 跟手）
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 4, clientX: 4, clientY: 1 }))
  assert.equal(fake.scrollLeft, 196)
  assert.equal(fake.style.cursor, 'grabbing')
  // 已经越过阈值后，小幅移动照常跟手
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 4, clientX: 6, clientY: 1 }))
  assert.equal(fake.scrollLeft, 194)
  scroller.props.onPointerUp(pointer({ button: 0, buttons: 0, pointerId: 4 }))
})

test('MindmapCanvas ends a hanging pan when the pointer moves with no button held', () => {
  // 捕获失败 + 指针在滚动区外松手 → pointerup 收不到，panRef 会悬挂；
  // 之后不按键移动就会变成「无键拖画布」。
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(50, 50)
  fake.setPointerCapture = () => { throw new Error('capture failed') }
  capturedRefs[0].current = fake
  scroller.props.onPointerDown(pointer({ pointerId: 9, clientX: 100, clientY: 100 }))
  scroller.props.onPointerMove(pointer({ pointerId: 9, clientX: 160, clientY: 100 }))
  assert.equal(fake.scrollLeft, -10)
  assert.equal(fake.style.cursor, 'grabbing')
  // 不按任何按键的移动 = 早已松手：自动收尾，且不写 scroll
  scroller.props.onPointerMove(pointer({ buttons: 0, pointerId: 9, clientX: 400, clientY: 400 }))
  assert.equal(fake.style.cursor, 'grab')
  assert.equal(fake.style.userSelect, '')
  assert.equal(fake.scrollLeft, -10)
  assert.equal(fake.scrollTop, 50)
  // 收尾后继续晃也不再拖动画布
  scroller.props.onPointerMove(pointer({ buttons: 0, pointerId: 9, clientX: 900, clientY: 900 }))
  assert.equal(fake.scrollLeft, -10)
})

test('MindmapCanvas clears the click suppression at the top of every gesture', () => {
  // 遗留修复 3：拖完画布后若下一个手势走「不启动平移」的早退路径（触摸点按 /
  // 左键压节点），残留的 true 会白吞掉那次点击。
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(0, 0)
  capturedRefs[0].current = fake
  // 走一遍「触摸点按」残留路径
  scroller.props.onPointerDown(pointer({ pointerId: 11 }))
  scroller.props.onPointerMove(pointer({ pointerId: 11, clientX: 60 }))
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 11 }))
  // 故意不发 click，标记残留 true
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 12, pointerType: 'touch', target: BLANK }))
  scroller.props.onPointerUp(pointer({ button: 0, buttons: 0, pointerId: 12 }))
  let asked = 0
  scroller.props.onClick({ target: { closest: () => { asked += 1; return null } } })
  assert.equal(asked, 1, '触摸点按路径也应清掉残留的吞 click 标记')
  // 走一遍「左键压节点」残留路径
  scroller.props.onPointerDown(pointer({ pointerId: 13 }))
  scroller.props.onPointerMove(pointer({ pointerId: 13, clientX: 60 }))
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 13 }))
  scroller.props.onPointerDown(pointer({ button: 0, pointerId: 14, target: ON_NODE }))
  scroller.props.onPointerUp(pointer({ button: 0, buttons: 0, pointerId: 14 }))
  asked = 0
  scroller.props.onClick({ target: { closest: () => { asked += 1; return null } } })
  assert.equal(asked, 1, '左键压节点路径也应清掉残留的吞 click 标记')
})

test('MindmapCanvas ignores a second pointer driving an existing pan', () => {
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(0, 0)
  capturedRefs[0].current = fake
  scroller.props.onPointerDown(pointer({ pointerId: 21, clientX: 100, clientY: 100 }))
  scroller.props.onPointerMove(pointer({ pointerId: 21, clientX: 140, clientY: 100 }))
  assert.equal(fake.scrollLeft, -40)
  // 第二根指头（另一个 pointerId）的移动不该驱动第一根指头的锚点
  scroller.props.onPointerMove(pointer({ pointerId: 22, clientX: 900, clientY: 900 }))
  assert.equal(fake.scrollLeft, -40)
  assert.equal(fake.scrollTop, 0)
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 21 }))
})

test('MindmapCanvas leaves canvas controls alone so their click is not captured by panning', () => {
  // 回归：折叠开关按下若被平移接管，setPointerCapture 会把 click 改派到滚动区，
  // 按钮永远收不到点击（实测「折叠按钮点了没反应」）。
  const scroller = renderCanvasScroller()
  const fake = fakeScroller(10, 10)
  let captured = 0
  fake.setPointerCapture = () => { captured += 1 }
  capturedRefs[0].current = fake
  const onControl = { closest: (sel) => (String(sel).includes('button') ? {} : null) }
  let prevented = 0
  scroller.props.onPointerDown(pointer({
    button: 0, pointerId: 41, target: onControl, preventDefault: () => { prevented += 1 },
  }))
  scroller.props.onPointerMove(pointer({ button: 0, pointerId: 41, clientX: 90, clientY: 90 }))
  assert.equal(fake.scrollLeft, 10, '按在控件上不得平移画布')
  assert.equal(fake.scrollTop, 10)
  assert.equal(captured, 0, '不得抢占指针，否则 click 不会落到控件上')
  assert.equal(prevented, 0, '不得拦默认行为，否则控件的点击语义被吞')
})

test('MindmapCanvas keeps panning in both directions after native scroll reaches an edge', () => {
  const scroller = renderCanvasScroller()
  let scrollLeft = 0
  let scrollTop = 0
  const fake = {
    style: {}, clientWidth: 400, clientHeight: 300,
    get scrollLeft() { return scrollLeft },
    set scrollLeft(value) { scrollLeft = Math.max(0, Math.min(0, value)) },
    get scrollTop() { return scrollTop },
    set scrollTop(value) { scrollTop = Math.max(0, Math.min(0, value)) },
    setPointerCapture() {}, releasePointerCapture() {},
  }
  const content = { style: {} }
  capturedRefs[0].current = fake
  capturedRefs[1].current = content
  scroller.props.onPointerDown(pointer({ pointerId: 31, clientX: 100, clientY: 100 }))
  // 原生 scroll 没有余量也要横纵双向跟手。
  scroller.props.onPointerMove(pointer({ pointerId: 31, clientX: 160, clientY: 140 }))
  assert.equal(content.style.transform, 'translate(60px, 40px)')
  // 自由拖动仍有边界，防止把脑图永久拖离视野。
  scroller.props.onPointerMove(pointer({ pointerId: 31, clientX: 500, clientY: 500 }))
  assert.equal(content.style.transform, 'translate(200px, 150px)')
  scroller.props.onPointerMove(pointer({ pointerId: 31, clientX: -500, clientY: -500 }))
  assert.equal(content.style.transform, 'translate(-200px, -150px)')
  scroller.props.onPointerUp(pointer({ buttons: 0, pointerId: 31 }))
})

test('settings face keeps the legacy update envelope for legacy connections', async () => {
  const registered = []
  const writes = []
  const ctx = {
    get() {
      return {
        api: {
          settings: {
            async describe() {
              return { result: { value: { namespaces: [{ ns: 'mindmap', value: {} }] } } }
            },
            async update(payload) {
              writes.push(payload)
            },
          },
        },
      }
    },
    slots: {
      inject(_key, factory) { factory() },
      register(options) {
        registered.push(options)
        return () => {}
      },
    },
  }
  runtime.apply(ctx)
  const face = registered.find((options) => options.name === 'conversation.session.header.actions').inject().mindmapFace
  await face.readSettings()
  await face.updateSettings({ lineStyle: 'curve' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].ns, 'mindmap')
  assert.equal(writes[0].patch.lineStyle, 'curve')
})

test('apply wires listTree and settings faces through the mindmapFace (header slot inject)', () => {
  const registered = []
  const ctx = {
    get() { return undefined },
    slots: {
      inject(key, factory) {
        factory()
      },
      register(options, component) {
        registered.push({ key: options.name, options, component })
        return () => {}
      },
    },
  }
  runtime.apply(ctx)
  const button = registered.find((r) => r.key === 'conversation.session.header.actions')
  const face = button.options.inject()
  assert.equal(typeof face.mindmapFace.listTree, 'function')
  // 014：face 不再携带 layout（details 时代的遗留）
  assert.equal(face.mindmapFace.layout, undefined)
  // 015：connection 缺失时 readSettings 返回 null、updateSettings 抛错（降级语义）
  return face.mindmapFace.readSettings().then((v) => {
    assert.equal(v, null)
    // i18n：无 locale 服务时回退内置中文词典。
    return assert.rejects(() => face.mindmapFace.updateSettings({ requireApproval: true }), /设置服务不可用/)
  })
})

// —— 026 better-sidebar 共存：sidebarBus + sessionStore + apply 双模式 ——

// 026 测试用桩：构造一个 apply() 调用环境，收集 slot 注册 / ctx.effect /
// ctx.inject / betterSidebar.registerTab 调用。effects 数组按声明顺序保留，
// disposer 在插件卸载时逆序调用。document 桩记录 style 元素的插入与移除。
// 每个测试创建独立 fakeDoc 并注入 vm 沙箱的 context.document（apply 里
// typeof document !== "undefined" 判断据此走浏览器分支）。
// 029 ctx.inject 模拟 Cordis 语义：服务已存在时回调立即执行并返回 disposer；
// 服务不存在时记录回调，供 injectDisposers 在「服务消失」时调用。
function applySandbox(options = {}) {
  const { betterSidebar } = options
  const registered = []
  const effects = []
  const injectDisposers = [] // ctx.inject 回调返回的 disposer（BS 依赖消失时执行）
  const headChildren = []
  const fakeDoc = {
    createElement(tag) {
      const el = { tagName: tag, _removed: false, attributes: {}, textContent: '', remove() { this._removed = true } }
      Object.defineProperty(el, 'setAttribute', { value(k, v) { this.attributes[k] = v } })
      return el
    },
    head: { appendChild(el) { headChildren.push(el) } },
    querySelectorAll(sel) { return headChildren.filter((el) => !el._removed) },
  }
  const ctx = {
    get(name) {
      if (name === 'betterSidebar') return betterSidebar || undefined
      return undefined
    },
    effect(fn) { effects.push(fn) },
    // 029 模拟 Cordis ctx.inject：服务已存在 → 回调立即执行，返回 disposer；
    // 服务不存在 → 记录回调（不执行），返回 noop（等服务到达再执行）。
    // Cordis 语义：inject 回调接收的 ctx2 带有注入的服务属性（ctx2.betterSidebar）。
    inject(deps, callback) {
      if (deps.includes('betterSidebar') && betterSidebar) {
        const ctx2 = { ...ctx, betterSidebar }
        const dispose = callback(ctx2)
        if (typeof dispose === 'function') injectDisposers.push(dispose)
        return dispose || (() => {})
      }
      return () => {}
    },
    slots: {
      inject(_key, factory) { factory() },
      register(opts, component) { registered.push({ key: opts.name, options: opts, component }); return () => {} },
    },
  }
  return { ctx, registered, effects, injectDisposers, headChildren, fakeDoc }
}

// 在 vm 沙箱里设 document，执行 fn，结束后恢复。
function withSandboxDoc(fakeDoc, fn) {
  const prev = sandboxContext.document
  sandboxContext.document = fakeDoc
  try { return fn() } finally { sandboxContext.document = prev }
}

test('sidebarBus reports null initially and updates on set', () => {
  assert.equal(sidebarBus.get(), null)
  const svc = { registerTab() { return () => {} } }
  let notified = false
  const unsub = sidebarBus.subscribe(() => { notified = true })
  sidebarBus.set(svc)
  assert.equal(sidebarBus.get(), svc)
  assert.equal(notified, true)
  sidebarBus.set(null)
  assert.equal(sidebarBus.get(), null)
  unsub()
})

test('sessionStore isolates data by sessionId and notifies subscribers', () => {
  const s1 = { nodes: [], mindmapFace: {} }
  const s2 = { nodes: [], mindmapFace: {} }
  let s1Notifs = 0
  const unsub1 = sessionStore.subscribe('sess-1', () => { s1Notifs += 1 })
  sessionStore.set('sess-1', s1)
  sessionStore.set('sess-2', s2)
  assert.equal(sessionStore.get('sess-1'), s1)
  assert.equal(sessionStore.get('sess-2'), s2)
  assert.equal(sessionStore.get('sess-3'), null)
  // sess-1 的订阅不应被 sess-2 的写入触发
  assert.equal(s1Notifs, 1)
  sessionStore.delete('sess-1')
  assert.equal(sessionStore.get('sess-1'), null)
  assert.equal(s1Notifs, 2)
  unsub1()
})

// issue #4 焦点同步防振荡记忆：模块级（跨重挂载存活）、按会话隔离、按
// 「显示文档 vs AI 焦点」组合防重、总量硬上限 + 一次性提示。
test('focusGuard dedupes per event pair, caps per session, and isolates sessions (issue #4)', () => {
  focusGuard.clear()
  assert.equal(FOCUS_SYNC_SESSION_CAP, 5, 'session cap is a small fixed budget')
  const session = 'focus-session'
  // 同一组合只允许一次；组合反转（显示 B 焦点 A）是另一事件，各一次。
  assert.equal(focusGuard.maySend(session, '/w/a.md', '/w/b.md'), true)
  focusGuard.record(session, '/w/a.md', '/w/b.md')
  assert.equal(focusGuard.maySend(session, '/w/a.md', '/w/b.md'), false, 'same display/focus pair never resends')
  assert.equal(focusGuard.maySend(session, '/w/b.md', '/w/a.md'), true, 'the mirrored pair is a distinct event')
  // 会话隔离：另一会话从零开始。
  assert.equal(focusGuard.maySend('focus-session-2', '/w/a.md', '/w/b.md'), true)
  // 新组合持续放行直到总量到上限；记录到上限后一切组合静默拒绝。
  for (const doc of ['c', 'd', 'e', 'f']) {
    assert.equal(focusGuard.maySend(session, `/w/${doc}.md`, '/w/b.md'), true)
    focusGuard.record(session, `/w/${doc}.md`, '/w/b.md')
  }
  assert.equal(focusGuard.maySend(session, '/w/g.md', '/w/b.md'), false, 'over the session cap everything is refused')
  assert.equal(focusGuard.shouldNotify(session), true, 'cap trip asks for a one-time notice')
  focusGuard.markNotified(session)
  assert.equal(focusGuard.shouldNotify(session), false, 'the notice fires only once per session')
  assert.equal(focusGuard.shouldNotify('focus-session-2'), false, 'uncapped sessions need no notice')
  // 提示标记只随上限而来：未超限的会话即使有已发组合也不提示。
  assert.equal(focusGuard.shouldNotify('focus-session-3'), false)
  focusGuard.clear()
  assert.equal(focusGuard.maySend(session, '/w/a.md', '/w/b.md'), true, 'clear resets the memory for tests')
})

test('apply standalone: no betterSidebar → registers header slot + settings, injects layout-push CSS, no Tab registration', () => {
  const sb = applySandbox({ betterSidebar: undefined })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    // ctx.effect 声明了 layout-push + growth-anim，需执行才插入
    sb.effects.forEach((fn) => fn())
  })
  const button = sb.registered.find((r) => r.key === 'conversation.session.header.actions')
  assert.ok(button, 'header slot registered in standalone')
  assert.equal(sidebarBus.get(), null, 'sidebarBus stays null in standalone')
  const layoutPush = sb.headChildren.find((el) => el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS injected in standalone')
  const growthAnim = sb.headChildren.find((el) => el.attributes['data-dsh-mindmap'] === 'growth-anim')
  assert.ok(growthAnim, 'growth-anim CSS injected in standalone')
})

test('apply standalone: ctx.effect cleanup removes layout-push and growth-anim CSS from <head>', () => {
  const sb = applySandbox({ betterSidebar: undefined })
  let disposers
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    disposers = sb.effects.map((fn) => fn())
    assert.equal(sb.headChildren.length, 2, 'two style nodes inserted')
  })
  disposers.forEach((d) => typeof d === 'function' && d())
  assert.equal(sb.headChildren.filter((el) => !el._removed).length, 0, 'all style nodes removed on cleanup')
})

test('apply sidebar mode: betterSidebar available → registers Tab via ctx.inject, sets sidebarBus, does NOT inject layout-push CSS', () => {
  sidebarBus.set(null) // 重置前序测试残留
  const registrations = []
  const svc = {
    registerTab(descriptor) {
      registrations.push(descriptor)
      return () => { registrations.pop() }
    },
  }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    // 029 ctx.inject 在 apply 执行时立即执行回调（服务已存在）——sidebar 注册
    // 已完成，不需要 effects 触发。但 layout-push effect 仍需执行。
    sb.effects.forEach((fn) => fn())
  })
  // Tab 注册
  assert.equal(registrations.length, 1, 'registerTab called exactly once')
  assert.equal(registrations[0].id, 'dsh-mindmap:mindmap')
  assert.equal(registrations[0].single, true)
  assert.equal(typeof registrations[0].component, 'function')
  // sidebarBus 已设
  assert.equal(sidebarBus.get(), svc, 'sidebarBus set to service')
  // layout-push CSS 未注入
  const layoutPush = sb.headChildren.find((el) => el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.equal(layoutPush, undefined, 'layout-push CSS NOT injected in sidebar mode')
  // growth-anim CSS 仍注入（与布局无关，两种模式都需要）
  const growthAnim = sb.headChildren.find((el) => el.attributes['data-dsh-mindmap'] === 'growth-anim')
  assert.ok(growthAnim, 'growth-anim CSS still injected in sidebar mode')
  // header slot 仍注册（M 按钮始终需要）
  const button = sb.registered.find((r) => r.key === 'conversation.session.header.actions')
  assert.ok(button, 'header slot still registered in sidebar mode')
})

test('apply sidebar mode: BS-only dispose (inject disposer) unregisters Tab and resets sidebarBus to null', () => {
  sidebarBus.set(null) // 重置前序测试残留
  const disposed = []
  const svc = {
    registerTab() { return () => { disposed.push(true) } },
  }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn()) // layout-push effect
  })
  assert.equal(sidebarBus.get(), svc)
  // 029 只调 injectDisposers（模拟只卸载 BS，不卸载 dsh-mindmap）
  sb.injectDisposers.forEach((d) => d())
  assert.equal(sidebarBus.get(), null, 'sidebarBus reset to null after BS-only dispose')
  assert.equal(disposed.length, 1, 'Tab disposer called via inject lifecycle')
})

test('apply sidebar mode: duplicate registration is prevented (first inject disposer runs before second register)', () => {
  sidebarBus.set(null) // 重置前序测试残留
  // 模拟 HMR：apply 被调用两次。strict mock 在重复 id 注册时抛错——
  // 只有第一次的 inject disposer 真正在第二次注册前执行，第二次才不会抛。
  const registeredIds = new Set()
  let registerCount = 0
  let disposedCount = 0
  const svc = {
    registerTab(descriptor) {
      if (registeredIds.has(descriptor.id)) {
        throw new Error(`Tab "${descriptor.id}" already registered`)
      }
      registeredIds.add(descriptor.id)
      registerCount += 1
      return () => { disposedCount += 1; registeredIds.delete(descriptor.id) }
    },
  }
  const sb1 = applySandbox({ betterSidebar: svc })
  const sb2 = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb1.fakeDoc, () => {
    runtime.apply(sb1.ctx)
    sb1.effects.forEach((fn) => fn())
  })
  assert.equal(registerCount, 1, 'first registerTab called')
  // 模拟 HMR：第一次的 inject disposer 必须在第二次 apply 前执行
  sb1.injectDisposers.forEach((d) => d())
  assert.equal(disposedCount, 1, 'first inject disposer executed before second apply')
  assert.equal(sidebarBus.get(), null, 'sidebarBus cleared after first dispose')
  withSandboxDoc(sb2.fakeDoc, () => {
    runtime.apply(sb2.ctx)
    sb2.effects.forEach((fn) => fn())
  })
  assert.equal(registerCount, 2, 'second registerTab called')
  assert.equal(disposedCount, 1, 'second register succeeded without throwing "already registered"')
  // 清理
  sb2.injectDisposers.forEach((d) => d())
})

test('MindmapSidebarTab reads sessionStore data and renders workspace with visible prop', () => {
  // MindmapSidebarTab 从 sessionStore 读数据；没有数据时显示等待态。
  const ctx = { betterSidebar: { openTab() {} } }
  const scope = { sessionId: 'sidebar-test-1' }
  // 无数据：渲染等待态
  const waiting = MindmapSidebarTab({ ctx, scope, visible: true })
  assert.equal(waiting.type, 'div')
  const waitingText = typeof waiting.props.children.props.children === 'string'
    ? waiting.props.children.props.children
    : String(waiting.props.children.props.children)
  assert.ok(waitingText.includes('等待'), 'shows waiting state without data')
  // 写入数据：渲染 MindmapWorkspace（jsx 桩返回元素，type = MindmapWorkspace 函数）
  sessionStore.set('sidebar-test-1', { nodes: [], nodesVersion: '', inputActions: null, mindmapFace: null })
  const rendered = MindmapSidebarTab({ ctx, scope, visible: true })
  assert.equal(typeof rendered.type, 'function', 'renders MindmapWorkspace component')
  assert.equal(rendered.type.name, 'MindmapWorkspace', 'component is MindmapWorkspace')
  // 清理
  sessionStore.delete('sidebar-test-1')
})

test('MindmapSidebarTab onAutoOpen is wired to betterSidebar.openTab via component callback', () => {
  let openedTab = null
  const ctx = {
    betterSidebar: {
      openTab(seed, scope) { openedTab = { seed, scope } },
    },
  }
  const scope = { sessionId: 'auto-open-test' }
  sessionStore.set('auto-open-test', { nodes: [], nodesVersion: '', inputActions: null, mindmapFace: null })
  // MindmapSidebarTab 用 useCallback 缓存 onAutoOpen，传给 MindmapWorkspace。
  // visible=false → MindmapWorkspace 返回 null（hooks 照跑），但 jsx 桩仍
  // 返回 { type: MindmapWorkspace, props: { onAutoOpen, ... } }。
  const rendered = MindmapSidebarTab({ ctx, scope, visible: false })
  // 从组件 props 拿到 onAutoOpen 回调（不是直接调 mock 的 openTab）。
  const onAutoOpen = rendered.props.onAutoOpen
  assert.equal(typeof onAutoOpen, 'function', 'onAutoOpen callback present in workspace props')
  onAutoOpen()
  // 验证组件回调确实调了 betterSidebar.openTab，且参数正确。
  assert.ok(openedTab, 'openTab was called via component callback')
  assert.equal(openedTab.seed.type, 'dsh-mindmap:mindmap')
  // 031：seed 附惰性 url，让 BS 把它当「内容型 open」自动展开右栏面板。
  assert.equal(openedTab.seed.url, 'dsh-mindmap://mindmap')
  assert.equal(openedTab.scope.sessionId, 'auto-open-test')
  sessionStore.delete('auto-open-test')
})

// —— 027 内嵌头部视觉对齐：sidebar 单行工具栏 + standalone 双层头部 ——

// 027 渲染 MindmapWorkspace 并从 JSX 树里找头部结构的辅助函数。
// jsx 桩返回 { type, props, key }；递归遍历 children 找匹配节点。
function renderWorkspace(variant) {
  const nodes = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/test.md', content: '# A\n- x', rootTitle: '测试脑图' }, { callId: 'ws-open' })]
  const ws = MindmapWorkspace({
    mindmapFace: null,
    visible: true,
    sessionId: `ws-${variant}`,
    inputActions: null,
    nodes,
    nodesVersion: '',
    onAutoOpen: () => {},
    onClose: variant === 'standalone' ? () => {} : undefined,
    headerHeight: variant === 'standalone' ? 76 : null,
    variant,
  })
  return ws
}

// 从 JSX 树里递归找第一个 type === tag 且含指定 prop 的节点。
function findInTree(el, testFn) {
  if (!el || typeof el !== 'object') return null
  if (testFn(el)) return el
  const children = el.props && el.props.children
  if (Array.isArray(children)) {
    for (const child of children) {
      const found = findInTree(child, testFn)
      if (found) return found
    }
  } else if (children && typeof children === 'object') {
    return findInTree(children, testFn)
  }
  return null
}

// 收集 JSX 树里所有文本节点（字符串子节点），用于检查标签文案。
function collectTexts(el, out = []) {
  if (!el) return out
  if (typeof el === 'string') { out.push(el); return out }
  if (typeof el !== 'object') return out
  const children = el.props && el.props.children
  if (Array.isArray(children)) {
    for (const child of children) collectTexts(child, out)
  } else if (children && typeof children === 'object') {
    collectTexts(children, out)
  } else if (typeof children === 'string') {
    out.push(children)
  }
  return out
}

test('sidebar variant: toolbar is a single row with "脑图列表" label and export button on the same line', () => {
  const ws = renderWorkspace('sidebar')
  assert.ok(ws, 'workspace renders')
  // 027 sidebar 模式的工具栏 = sbToolbar 样式的 div。
  // 渲染树是 { type: 'div', props: { children: [toolbarDiv, contentDiv, ...] } }
  const texts = collectTexts(ws)
  assert.ok(texts.includes('脑图列表'), 'sidebar shows "脑图列表" label')
  assert.ok(texts.includes('导出图片'), 'export button present')
  // 032 复制全文按钮也在同一行，且位于导出按钮左侧。
  assert.ok(texts.includes('复制全文'), '032 copy-text button present')
  assert.ok(texts.indexOf('复制全文') < texts.indexOf('导出图片'), 'copy button sits left of export')
  // 不得出现 standalone 的 "目录" 文案
  assert.ok(!texts.includes('目录'), 'sidebar must NOT show "目录" label')
})

test('sidebar header matches the 38px terminal row and keeps the 3px tab gap inside its height', () => {
  const ws = renderWorkspace('sidebar')
  const toolbar = findInTree(ws, (el) => el.props?.['data-mindmap-toolbar'] !== undefined)
  const tabs = findInTree(ws, (el) => el.props?.['data-mindmap-tabs'] !== undefined)
  assert.equal(toolbar.props.style.height, '38px')
  assert.equal(toolbar.props.style.boxSizing, 'border-box')
  assert.equal(toolbar.props.style.flex, 'none')
  assert.equal(toolbar.props.style.borderBottom, '0.5px solid var(--dsw-alias-border-l3)')
  assert.equal(tabs.props.style.paddingTop, '3px')
  assert.equal(tabs.props.style.boxSizing, 'border-box')
  assert.equal(tabs.props.style.overflowX, 'auto')
  assert.equal(tabs.props.style.minWidth, 0)
})

test('sidebar tabs use square terminal-style tabs with a top accent and preserve document close', () => {
  const ws = renderWorkspace('sidebar')
  const tabs = findInTree(ws, (el) => el.props?.['data-mindmap-tabs'] !== undefined)
  const list = findInTree(tabs, (el) => el.type === 'button' && el.props.children === '脑图列表')
  assert.equal(list.props.style.borderRadius, 0)
  assert.equal(list.props.style.borderTop, '2px solid transparent')
  assert.equal(list.props.style.borderTopColor, 'var(--dsw-alias-state-business-primary)')
  assert.equal(list.props.style.boxShadow, undefined)
  const close = findInTree(tabs, (el) => el.props?.title === '关闭脑图')
  assert.ok(close)
  assert.equal(typeof close.props.onClick, 'function')
  assert.equal(close.props.style.height, '100%')
  const docTab = tabs.props.children[1]
  assert.equal(docTab.props.style.borderRadius, 0)
  assert.equal(docTab.props.style.borderTop, '2px solid transparent')
  assert.equal(typeof docTab.props.onContextMenu, 'function')
})

test('sidebar actions remain in a separate bounded scroll area without growing the tab row', () => {
  const ws = renderWorkspace('sidebar')
  const actions = findInTree(ws, (el) => el.props?.['data-mindmap-actions'] !== undefined)
  assert.equal(actions.props.style.maxWidth, '65%')
  assert.equal(actions.props.style.minWidth, 0)
  assert.equal(actions.props.style.overflowX, 'auto')
  assert.equal(actions.props.style.whiteSpace, 'nowrap')
  const texts = collectTexts(actions)
  for (const label of ['刷新脑图', '复制全文', '导出图片']) assert.ok(texts.includes(label))
})

test('standalone header includes the border without subtracting another pixel', () => {
  const ws = renderWorkspace('standalone')
  const header = ws.props.children[0]
  assert.equal(header.props.style.height, '76px')
  assert.equal(header.props.style.boxSizing, 'border-box')
  assert.equal(header.props.style.borderBottom, '0.5px solid var(--dsw-alias-border-l3)')
  assert.equal(S.tabRow.paddingTop, '3px')
  assert.equal(S.tabActive.borderTopColor, 'var(--dsw-alias-state-business-primary)')
})

test('sidebar variant: no standalone headerTop row (no spacer + export + close split across two rows)', () => {
  const ws = renderWorkspace('sidebar')
  // sidebar 模式的第一个子节点是 sbToolbar（单行），不应该有 headerTop 样式的 div。
  // headerTop 是 standalone 独有的「spacer + 导出 + 关闭」行。
  const hasHeaderTop = findInTree(ws, (el) => el.props && el.props.style === S.headerTop)
  assert.equal(hasHeaderTop, null, 'sidebar must not render standalone headerTop row')
  // sidebar 不应有关闭按钮（BS 自带关闭）
  const hasCloseBtn = findInTree(ws, (el) => el.props && el.props.title === '收起脑图面板')
  assert.equal(hasCloseBtn, null, 'sidebar must not render close button')
})

test('standalone variant: shows "目录" label and preserves two-row header with close button', () => {
  const ws = renderWorkspace('standalone')
  assert.ok(ws, 'workspace renders')
  const texts = collectTexts(ws)
  assert.ok(texts.includes('目录'), 'standalone shows "目录" label')
  // 不得出现 sidebar 的 "脑图列表" 文案
  assert.ok(!texts.includes('脑图列表'), 'standalone must NOT show "脑图列表" label')
  // 032 复制全文按钮也在 headerTop 行，且位于导出按钮左侧。
  assert.ok(texts.includes('复制全文'), '032 copy-text button present')
  assert.ok(texts.indexOf('复制全文') < texts.indexOf('导出图片'), 'copy button sits left of export')
  // standalone 有 headerTop 行（spacer + 导出 + 关闭）
  const hasHeaderTop = findInTree(ws, (el) => el.props && el.props.style === S.headerTop)
  assert.ok(hasHeaderTop, 'standalone renders headerTop row')
  // standalone 有关闭按钮
  const hasCloseBtn = findInTree(ws, (el) => el.props && el.props.title === '收起脑图面板')
  assert.ok(hasCloseBtn, 'standalone renders close button')
})

test('sidebar variant: MindmapSidebarTab passes variant="sidebar" to MindmapWorkspace', () => {
  // 通过 MindmapSidebarTab 渲染的 workspace 应该是 sidebar variant。
  const ctx = { betterSidebar: { openTab() {} } }
  const scope = { sessionId: 'variant-check' }
  sessionStore.set('variant-check', { nodes: [], nodesVersion: '', inputActions: null, mindmapFace: null })
  const tab = MindmapSidebarTab({ ctx, scope, visible: true })
  // jsx 桩返回 { type: MindmapWorkspace, props: { variant: 'sidebar', ... } }
  assert.equal(tab.props.variant, 'sidebar', 'MindmapSidebarTab passes variant="sidebar"')
  sessionStore.delete('variant-check')
})

// —— 028 生命周期收口：BS 晚到/消失的 layout-push CSS 可逆翻转 ——

test('BS late arrival: standalone layout-push CSS is removed when sidebar service activates via bus', () => {
  sidebarBus.set(null)
  // 初始无 betterSidebar → standalone 模式，layout-push CSS 注入。
  const sb = applySandbox({ betterSidebar: undefined })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  let layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS present in standalone mode')
  // 模拟 BS 服务晚到：sidebarBus.set 触发 layout-push effect 移除 CSS。
  // 真正的晚到路径由 ctx.inject 回调执行 set（下面的生命周期测试覆盖）。
  withSandboxDoc(sb.fakeDoc, () => {
    sidebarBus.set({ registerTab() { return () => {} }, openTab() {} })
  })
  layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.equal(layoutPush, undefined, 'layout-push CSS removed after BS service activates')
  // 清理
  withSandboxDoc(sb.fakeDoc, () => { sidebarBus.set(null) })
})

test('BS disappearance: layout-push CSS is restored when BS inject disposer runs (BS-only unload)', () => {
  sidebarBus.set(null)
  const svc = { registerTab() { return () => {} }, openTab() {} }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn()) // layout-push effect
  })
  // sidebar 模式：layout-push CSS 不存在。
  assert.equal(sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push'), undefined,
    'layout-push CSS absent in sidebar mode')
  // 029 模拟只卸载 BS（不卸载 dsh-mindmap）：调 injectDisposers。
  withSandboxDoc(sb.fakeDoc, () => {
    sb.injectDisposers.forEach((d) => d())
  })
  assert.equal(sidebarBus.get(), null, 'sidebarBus cleared after BS-only dispose')
  // disposer 后 standalone 恢复：layout-push effect 监听到 bus 变化，重新注入。
  const layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS restored after BS service disappears')
})

test('sessionStore snapshot is cleaned up when sessionId changes', () => {
  // 028 会话切换清理：MindmapSlot 的 effect 在 sessionId 变化时删旧快照。
  // 这里直接测 sessionStore 的 delete 语义——组件层通过 effect 调它。
  const sid = 'cleanup-test-1'
  sessionStore.set(sid, { nodes: [], nodesVersion: '', inputActions: null, mindmapFace: null })
  assert.ok(sessionStore.get(sid), 'snapshot exists')
  sessionStore.delete(sid)
  assert.equal(sessionStore.get(sid), null, 'snapshot deleted')
})

test('sessionStore does not leak data across session switches', () => {
  // 模拟 MindmapSlot 的会话切换清理：写新 sessionId 前删旧 sessionId。
  const sidA = 'leak-test-a'
  const sidB = 'leak-test-b'
  sessionStore.set(sidA, { nodes: ['a'], nodesVersion: '1', inputActions: null, mindmapFace: null })
  // 切换到 B：先删 A 再写 B（与 slot.js 的 lastSessionRef effect 一致）
  sessionStore.delete(sidA)
  sessionStore.set(sidB, { nodes: ['b'], nodesVersion: '2', inputActions: null, mindmapFace: null })
  assert.equal(sessionStore.get(sidA), null, 'old session data cleaned')
  assert.ok(sessionStore.get(sidB), 'new session data present')
  assert.equal(sessionStore.get(sidB).nodes[0], 'b', 'new session has its own data')
  sessionStore.delete(sidB)
})

// —— 029 真实 ctx.inject 生命周期：BS 单独卸载（不卸载 dsh-mindmap）——

// 029 支持延迟到达的 applySandbox：服务初始不存在，后续 arrive(svc) 触发
// ctx.inject 回调执行并收集 disposer；depart() 调 disposer 模拟 BS 卸载。
function applySandboxDelayed() {
  const registered = []
  const effects = []
  const injectDisposers = []
  const headChildren = []
  const fakeDoc = {
    createElement(tag) {
      const el = { tagName: tag, _removed: false, attributes: {}, textContent: '', remove() { this._removed = true } }
      Object.defineProperty(el, 'setAttribute', { value(k, v) { this.attributes[k] = v } })
      return el
    },
    head: { appendChild(el) { headChildren.push(el) } },
    querySelectorAll(sel) { return headChildren.filter((el) => !el._removed) },
  }
  let pendingInjectCb = null
  const ctx = {
    get() { return undefined },
    effect(fn) { effects.push(fn) },
    inject(deps, callback) {
      if (deps.includes('betterSidebar')) {
        pendingInjectCb = callback // 服务到达时执行
      }
      return () => {}
    },
    slots: {
      inject(_key, factory) { factory() },
      register(opts, component) { registered.push({ key: opts.name, options: opts, component }); return () => {} },
    },
  }
  return {
    ctx, registered, effects, injectDisposers, headChildren, fakeDoc,
    // 模拟 BS 服务到达：执行 inject 回调，收集 disposer。
    arrive(svc) {
      if (pendingInjectCb) {
        const ctx2 = { ...ctx, betterSidebar: svc }
        const dispose = pendingInjectCb(ctx2)
        if (typeof dispose === 'function') injectDisposers.push(dispose)
      }
    },
    // 模拟 BS 单独卸载：调 inject disposer。
    depart() { injectDisposers.forEach((d) => d()); injectDisposers.length = 0 },
  }
}

test('029 lifecycle: BS pre-existing → register Tab → BS-only unload clears bus, disposes Tab, restores layout-push', () => {
  sidebarBus.set(null)
  let tabDisposed = false
  const svc = { registerTab() { return () => { tabDisposed = true } }, openTab() {} }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  // sidebar 模式：Tab 已注册，bus 已设，layout-push 不存在。
  assert.equal(sidebarBus.get(), svc, 'sidebarBus set in sidebar mode')
  assert.ok(!tabDisposed, 'Tab not disposed while BS active')
  assert.equal(sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push'), undefined,
    'layout-push CSS absent in sidebar mode')
  // 只卸载 BS（不卸载 dsh-mindmap）：调 injectDisposers。
  withSandboxDoc(sb.fakeDoc, () => { sb.injectDisposers.forEach((d) => d()) })
  assert.equal(sidebarBus.get(), null, 'sidebarBus cleared after BS-only unload')
  assert.ok(tabDisposed, 'Tab disposed via inject lifecycle')
  // layout-push 恢复。
  const layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS restored after BS-only unload')
})

test('029 lifecycle: BS late arrival → register Tab → BS-only unload clears bus, disposes Tab, restores layout-push', () => {
  sidebarBus.set(null)
  let tabDisposed = false
  const svc = { registerTab() { return () => { tabDisposed = true } }, openTab() {} }
  const sb = applySandboxDelayed()
  // 初始无 BS：standalone 模式，layout-push 注入。
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  assert.ok(sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push'),
    'layout-push CSS present before BS arrives')
  assert.equal(sidebarBus.get(), null, 'sidebarBus null before BS arrives')
  // BS 晚到：inject 回调执行，注册 Tab，设 bus，移除 layout-push。
  withSandboxDoc(sb.fakeDoc, () => { sb.arrive(svc) })
  assert.equal(sidebarBus.get(), svc, 'sidebarBus set after BS arrives')
  assert.ok(!tabDisposed, 'Tab not disposed while BS active')
  assert.equal(sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push'), undefined,
    'layout-push CSS removed after BS arrives')
  // 只卸载 BS。
  withSandboxDoc(sb.fakeDoc, () => { sb.depart() })
  assert.equal(sidebarBus.get(), null, 'sidebarBus cleared after BS-only unload')
  assert.ok(tabDisposed, 'Tab disposed via inject lifecycle')
  const layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS restored after BS-only unload')
})

// —— 029 会话清理组件测试：渲染 MindmapSlot、切换 sessionId、验证 store 清理 ——

test('029 session cleanup: MindmapSlot renders sidebar-mode button when sidebarBus is set', () => {
  sidebarBus.set(null)
  const svc = { registerTab() { return () => {} }, openTab() {} }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  // sidebarBus 已设 → MindmapSlot 走 sidebar 模式。
  const face = sb.registered.find((r) => r.key === 'conversation.session.header.actions').options.inject().mindmapFace
  const sid = 'slot-render-test'
  // MindmapSlot 在 sidebar 模式下只渲染一个按钮（不渲染 MindmapDetailsPanel）。
  const rendered = MindmapSlot({ useSession: null, useChat: null, sessionId: sid, inputActions: null, mindmapFace: face })
  // jsx 桩的 Fragment 返回 {}（桩定义 Fragment: {}）。
  // sidebar 模式 Fragment 只有一个 child（button），standalone 模式有两个（button + panel）。
  const children = Array.isArray(rendered.props.children) ? rendered.props.children : [rendered.props.children]
  assert.equal(children.length, 1, 'sidebar mode renders only a button (no panel)')
  const btn = children[0]
  assert.ok(btn && btn.type === 'button', 'sidebar mode renders a button')
  assert.ok(btn.props.onClick, 'button has onClick handler')
  // 点击按钮应调 openTab（验证 sidebar 模式接线）。
  // 031：seed 附惰性 url，让 BS 把它当「内容型 open」自动展开右栏面板。
  let openedTab = null
  svc.openTab = (seed, scope) => { openedTab = { seed, scope } }
  btn.props.onClick()
  assert.ok(openedTab, 'sidebar button click calls betterSidebar.openTab')
  assert.equal(openedTab.seed.type, 'dsh-mindmap:mindmap')
  assert.equal(openedTab.seed.url, 'dsh-mindmap://mindmap')
  assert.equal(openedTab.scope.sessionId, sid)
  // 清理。
  sidebarBus.set(null)
})

// 031 负向用例：openTab 抛异常时按钮 onClick 不抛（helper 吞错）。
test('031 openMindmapTab swallows openTab exceptions (sidebar button click does not throw)', () => {
  sidebarBus.set(null)
  const svc = {
    registerTab() { return () => {} },
    openTab() { throw new Error('BS gone') },
  }
  const sb = applySandbox({ betterSidebar: svc })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  const face = sb.registered.find((r) => r.key === 'conversation.session.header.actions').options.inject().mindmapFace
  const rendered = MindmapSlot({ useSession: null, useChat: null, sessionId: 'throw-test', inputActions: null, mindmapFace: face })
  const children = Array.isArray(rendered.props.children) ? rendered.props.children : [rendered.props.children]
  const btn = children[0]
  // 不抛即通过。
  assert.doesNotThrow(() => btn.props.onClick(), 'sidebar button click does not throw when openTab fails')
  sidebarBus.set(null)
})

test('029 session cleanup: MindmapSlot renders standalone-mode button + panel when sidebarBus is null', () => {
  sidebarBus.set(null)
  const sb = applySandbox({ betterSidebar: undefined })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  const face = sb.registered.find((r) => r.key === 'conversation.session.header.actions').options.inject().mindmapFace
  const sid = 'slot-standalone-test'
  // standalone 模式：Fragment 包含 button + MindmapDetailsPanel。
  const rendered = MindmapSlot({ useSession: null, useChat: null, sessionId: sid, inputActions: null, mindmapFace: face })
  const children = Array.isArray(rendered.props.children) ? rendered.props.children : [rendered.props.children]
  // 第一个是 button，第二个是 MindmapDetailsPanel（jsx 桩返回 { type: Function, ... }）。
  assert.ok(children.length >= 2, 'standalone mode renders button + panel')
  assert.equal(children[0].type, 'button', 'standalone mode has button')
  assert.equal(typeof children[1].type, 'function', 'standalone mode has MindmapDetailsPanel')
  assert.equal(children[1].type.name, 'MindmapDetailsPanel', 'panel component is MindmapDetailsPanel')
})

// —— 030 真实 Cordis Context/provider/fiber 集成测试 ——
// 用真实 @deepseek-ai/cordis 的 Context、ctx.provide、ctx.inject、ctx.effect，
// 不用手写桩。证明 BS provider 到达/单独卸载时 inject disposer 和 layout-push
// effect 的真实行为。

// 创建真实 Cordis Context + 手动 slots（Cordis 没有 slots 服务）。
function createCordisCtx() {
  const ctx = new CordisContext()
  const registered = []
  // slots 是 dsh 客户端运行时提供的服务，Cordis 本身没有——手动挂。
  ctx.slots = {
    inject(_key, factory) { factory() },
    register(opts, component) { registered.push({ key: opts.name, options: opts, component }); return () => {} },
  }
  return { ctx, registered }
}

// 等待 Cordis fiber 调度稳定（effect/inject 回调是微任务 + 宏任务调度）。
function tick(ms = 20) { return new Promise((r) => setTimeout(r, ms)) }

test('030 cordis integration: BS absent → standalone; provide BS → Tab registered + bus set + layout-push removed; dispose BS → restored', async () => {
  sidebarBus.set(null)
  const headChildren = []
  const fakeDoc = {
    createElement(tag) {
      const el = { tagName: tag, _removed: false, attributes: {}, textContent: '', remove() { this._removed = true } }
      Object.defineProperty(el, 'setAttribute', { value(k, v) { this.attributes[k] = v } })
      return el
    },
    head: { appendChild(el) { headChildren.push(el) } },
    querySelectorAll() { return headChildren.filter((el) => !el._removed) },
  }

  const prev = sandboxContext.document
  sandboxContext.document = fakeDoc
  try {
    const { ctx } = createCordisCtx()
    runtime.apply(ctx)
    // Cordis ctx.effect 是同步执行的。

    // BS 不存在 → standalone：layout-push CSS 注入，bus 为 null。
    assert.equal(sidebarBus.get(), null, 'standalone: sidebarBus null')
    let layoutPush = headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
    assert.ok(layoutPush, 'standalone: layout-push CSS present')

    // provide BS → inject 回调执行：Tab 注册 + bus 设值 + layout-push 移除。
    let tabRegistered = false
    const svc = {
      registerTab() { tabRegistered = true; return () => { tabRegistered = false } },
      openTab() {},
    }
    const provideDispose = ctx.provide('betterSidebar', svc)
    await tick() // 等 inject fiber 执行

    assert.ok(tabRegistered, 'after provide: Tab registered')
    assert.equal(sidebarBus.get(), svc, 'after provide: sidebarBus set')
    layoutPush = headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
    assert.equal(layoutPush, undefined, 'after provide: layout-push CSS removed')

    // 只销毁 BS provider（不销毁 dsh-mindmap）。
    provideDispose()
    await tick() // 等 inject disposer + effect 恢复

    assert.equal(tabRegistered, false, 'after BS dispose: Tab disposed')
    assert.equal(sidebarBus.get(), null, 'after BS dispose: sidebarBus null')
    layoutPush = headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
    assert.ok(layoutPush, 'after BS dispose: layout-push CSS restored')
  } finally {
    sandboxContext.document = prev
  }
})

// —— 030 能执行 effect/cleanup 的 MindmapSlot 组件测试 ——
// 用一个能保持 hook 状态、记录 effect 回调、支持重渲染与卸载 cleanup 的
// react 桩，实际驱动 slot.js 里的 sessionStore 写入/清理逻辑。

// 030 组件 effect 驱动桩：能保持 hook 状态、按 deps 比较决定 effect 重跑、
// 支持 mount/update/unmount 生命周期。每次渲染收集新 effect 条目，渲染后
// 与上一轮的条目按调用顺序索引匹配——deps 变化时先 cleanup 再跑新 callback。
function createEffectDriver() {
  const stateValues = []
  let stateIdx = 0
  const refValues = []
  let refIdx = 0
  const memoValues = []
  let memoIdx = 0
  let prevSlots = [] // 上一轮的 effect 条目（含 cleanup + deps）
  let currSlots = [] // 本轮新收集的 effect 条目
  const hooks = {
    useState(initial) {
      const idx = stateIdx++
      if (stateValues[idx] === undefined) stateValues[idx] = typeof initial === 'function' ? initial() : initial
      return [stateValues[idx], (v) => { stateValues[idx] = typeof v === 'function' ? v(stateValues[idx]) : v }]
    },
    useEffect(callback, deps) { currSlots.push({ callback, deps, cleanup: null }) },
    useLayoutEffect(callback, deps) { currSlots.push({ callback, deps, cleanup: null }) },
    useMemo(factory, deps) {
      const idx = memoIdx++
      const prev = memoValues[idx]
      if (!prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((dep, i) => !Object.is(dep, prev.deps[i]))) {
        memoValues[idx] = { deps, value: factory() }
      }
      return memoValues[idx].value
    },
    useRef(v) {
      const idx = refIdx++
      if (refValues[idx] === undefined) refValues[idx] = { current: v }
      return refValues[idx]
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      if (typeof subscribe === 'function') subscribe(() => {})
      return typeof getSnapshot === 'function' ? getSnapshot() : undefined
    },
    useCallback(fn, deps) { return hooks.useMemo(() => fn, deps) },
  }
  // 渲染前重置 hook 索引（不清 state/refs——它们跨渲染保持）。
  function beginRender() { stateIdx = 0; refIdx = 0; memoIdx = 0; currSlots = [] }
  // mount：执行所有 effect，保存为本轮的 prev。
  function flushMount() {
    for (const s of currSlots) {
      const result = s.callback()
      s.cleanup = typeof result === 'function' ? result : null
    }
    prevSlots = currSlots
  }
  // update：按索引匹配 prev/curr，deps 变化时执行新 callback。
  function flushUpdate() {
    const next = []
    for (let i = 0; i < currSlots.length; i++) {
      const curr = currSlots[i]
      const prev = prevSlots[i]
      // 上一轮的 deps（用于比较）。
      const prevDeps = prev ? prev.deps : null
      const changed = !prev || !prevDeps || !curr.deps ||
        curr.deps.length !== prevDeps.length ||
        curr.deps.some((d, j) => !Object.is(d, prevDeps[j]))
      if (changed) {
        if (prev && prev.cleanup) prev.cleanup()
        const result = curr.callback()
        curr.cleanup = typeof result === 'function' ? result : null
      } else {
        // deps 不变：继承上一轮的 cleanup，不重跑 callback。
        curr.cleanup = prev ? prev.cleanup : null
      }
      next.push(curr)
    }
    prevSlots = next
  }
  // 卸载：执行所有 effect 的 cleanup。
  function unmount() {
    for (const s of prevSlots) {
      if (s.cleanup) { s.cleanup(); s.cleanup = null }
    }
  }
  // issue #4 重挂载模拟：清空组件级 hook 状态（state/refs/memos/effects），
  // 保留模块级 store（focusGuard 等）——等价于 Better Sidebar 卸载不可见
  // Tab 后重新挂载：组件 state 归零，模块级防重记忆必须活过这一步。
  function resetHooks() {
    unmount()
    stateValues.length = 0
    refValues.length = 0
    memoValues.length = 0
    prevSlots = []
    currSlots = []
  }
  return { hooks, beginRender, flushMount, flushUpdate, unmount, resetHooks }
}

// issue #6：沙箱里的 CustomEvent 桩，只保留 type 与 detail，足够断言布局事件载荷。
class FakeCustomEvent {
  constructor(type, init = {}) {
    this.type = type
    this.detail = init.detail
  }
}

// 030 组件 effect 测试公共设施：重新加载 client.js 到独立 vm 沙箱，
// 注入能保持 hook 状态、执行 effect/cleanup 的 driver，返回沙箱内的组件和 store。
// 034：window 加监听器桩（MindmapCanvas 的空格键/菜单 effect 需要）；rAF 换
// 手动队列（测试逐帧驱动缩放动画，不真等时钟），cancel 按入队序号打洞。
function loadClientWithEffectDriver() {
  const driver = createEffectDriver()
  let def
  // 035：window 监听器改记录式桩——组件测试可捕获画布注册的 Cmd/Ctrl+F、
  // Escape 等全局键盘监听并直接派发假事件（remove 按引用移除，模拟真实
  // add/remove 配对，可断言无僵尸监听）。
  const winListeners = []
  const win = {
    __ModuleLoader__: { load(v) { def = v } },
    addEventListener(type, fn) { winListeners.push({ type, fn }) },
    dispatchEvent() { return true },
    removeEventListener(type, fn) {
      const i = winListeners.findIndex((l) => l.type === type && l.fn === fn)
      if (i >= 0) winListeners.splice(i, 1)
    },
  }
  const rafQueue = []
  const ctx = vm.createContext({
    URL,
    window: win,
    setTimeout,
    clearTimeout,
    CustomEvent: FakeCustomEvent,
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length },
    cancelAnimationFrame(id) { if (Number.isInteger(id) && id >= 1 && id <= rafQueue.length) rafQueue[id - 1] = null },
  })
  vm.runInContext(readFileSync(new URL('../client.js', import.meta.url), 'utf8'), ctx)
  const rt = def.factory((id) => {
    if (id === 'react/jsx-runtime') return { jsx(t,p,k){return{type:t,props:p||{},key:k}}, jsxs(t,p,k){return{type:t,props:p||{},key:k}}, Fragment:{} }
    if (id === 'react') return driver.hooks
    if (id === 'react-dom') return { createPortal: createTestPortal }
    throw new Error('unexpected:'+id)
  })
  return { driver, ctx, win, rafQueue, winListeners, internals: rt.internals, MindmapSlot: rt.internals.MindmapSlot, MindmapWorkspace: rt.internals.MindmapWorkspace, MindmapDetailsPanel: rt.internals.MindmapDetailsPanel, MindmapCanvas: rt.internals.MindmapCanvas, sessionStore: rt.internals.sessionStore, sidebarBus: rt.internals.sidebarBus }
}

test('standalone panel portals to body and close keeps the workspace mounted but hidden (issue #5)', () => {
  const harness = loadClientWithEffectDriver()
  const cssValues = new Map()
  const body = { tagName: 'BODY' }
  harness.ctx.document = {
    body,
    documentElement: { style: {
      setProperty(key, value) { cssValues.set(key, value) },
      removeProperty(key) { cssValues.delete(key) },
    }, classList: fakeClassList() },
    querySelector() { return null },
  }
  harness.ctx.localStorage = { getItem() { return '504' }, setItem() {} }
  harness.win.innerWidth = 1200
  const props = {
    mindmapFace: null,
    sessionId: 'portal-test',
    inputActions: null,
    readInputState: () => null,
    nodes: [],
    nodesVersion: 0,
    documents: {},
    onOpen() {},
    onClose() {},
  }
  const render = (open, mounting = false) => {
    harness.driver.beginRender()
    const portal = harness.MindmapDetailsPanel({ ...props, open })
    if (mounting) harness.driver.flushMount()
    else harness.driver.flushUpdate()
    return portal
  }
  try {
    const opened = render(true, true)
    assert.equal(opened.type, 'portal')
    assert.equal(opened.containerInfo, body, 'portal target is body, not the header actions slot')
    const openedHost = opened.props.children
    assert.equal(openedHost.type, 'div')
    assert.equal(openedHost.props.style.position, 'fixed')
    assert.equal(openedHost.props.style.pointerEvents, 'none')
    // issue #8：顶边让出宿主安全内边距（Windows 桌面标题栏），其它环境回退 0px。
    assert.equal(openedHost.props.style.top, 'var(--dsh-frame-chrome-top, 0px)')
    assert.equal(openedHost.props.style.bottom, 0)
    assert.notEqual(openedHost.props.children.props.style.display, 'none')
    assert.equal(cssValues.get('--dsh-mindmap-width'), '504px')

    const closed = render(false)
    assert.equal(closed.containerInfo, body, 'closing does not move the portal away from body')
    assert.equal(closed.props.children.props.style.display, 'none')
    assert.equal(closed.props.children.props.children.props.style.display, 'none')
    const workspace = closed.props.children.props.children.props.children[1]
    assert.equal(workspace.type.name, 'MindmapWorkspace')
    assert.equal(workspace.props.visible, false, 'close hides the existing workspace instead of unmounting it')
    assert.equal(cssValues.has('--dsh-mindmap-width'), false)

    render(true)
    assert.equal(cssValues.has('--dsh-mindmap-width'), true)
    harness.driver.unmount()
    assert.equal(cssValues.has('--dsh-mindmap-width'), false, 'unmount still cleans the layout variable')
  } finally {
    harness.driver.unmount()
  }
})

// issue #6（共享契约 v1 L1/L2/L3/L5）：layout-push 样式归属、动画临时类与布局事件。
const SHARED_LAYOUT_RULE = [
  '#root{',
  '  margin-right:calc(var(--dsh-mindmap-width,0px) + var(--dsh-zterm-width,0px) + var(--dsh-sidebar-width,0px))!important;',
  '  width:calc(100% - var(--dsh-mindmap-width,0px) - var(--dsh-zterm-width,0px) - var(--dsh-sidebar-width,0px))!important;',
  '}',
].join('\n')

// <html> 的 classList 桩：动画临时类的挂载与摘除可以直接断言。
function fakeClassList() {
  const names = new Set()
  return {
    add(name) { names.add(name) },
    remove(name) { names.delete(name) },
    contains(name) { return names.has(name) },
  }
}

// 手动计时器：逐个触发到期回调，不真等 320ms；clearTimeout 只做标记。
function installManualTimers(ctx) {
  const timers = []
  ctx.setTimeout = (fn, ms) => {
    const timer = { fn, ms, cleared: false }
    timers.push(timer)
    return timer
  }
  ctx.clearTimeout = (timer) => { if (timer) timer.cleared = true }
  return {
    pending: () => timers.filter((timer) => !timer.cleared),
    fireAll() {
      for (const timer of timers.filter((item) => !item.cleared)) {
        timer.cleared = true
        timer.fn()
      }
    },
  }
}

// 独立面板的布局沙箱：记录 <html> 的 CSS 变量与类；window.dispatchEvent 记录派发时刻的
// 快照（变量是否已写入、动画类是否在场），用来断言「先更新变量、后派发」。
function layoutPanelHarness() {
  const harness = loadClientWithEffectDriver()
  const cssValues = new Map()
  const classes = fakeClassList()
  const dispatched = []
  harness.ctx.document = {
    body: { tagName: 'BODY' },
    documentElement: {
      style: {
        setProperty(key, value) { cssValues.set(key, value) },
        removeProperty(key) { cssValues.delete(key) },
      },
      classList: classes,
    },
    querySelector() { return null },
  }
  harness.ctx.localStorage = { getItem() { return '504' }, setItem() {} }
  harness.win.innerWidth = 1200
  harness.win.dispatchEvent = (event) => {
    // detail 在 vm 沙箱里创建（原型属于沙箱 realm）：复制成外层普通对象再比较。
    dispatched.push({
      type: event.type,
      detail: { id: event.detail.id, width: event.detail.width },
      cssAtDispatch: cssValues.get('--dsh-mindmap-width') ?? null,
      animating: classes.contains('dsh-layout-animating'),
    })
    return true
  }
  const timers = installManualTimers(harness.ctx)
  const props = {
    mindmapFace: null,
    sessionId: 'layout-test',
    inputActions: null,
    readInputState: () => null,
    nodes: [],
    nodesVersion: 0,
    documents: {},
    onOpen() {},
    onClose() {},
  }
  const render = (open, mounting = false) => {
    harness.driver.beginRender()
    const portal = harness.MindmapDetailsPanel({ ...props, open })
    if (mounting) harness.driver.flushMount()
    else harness.driver.flushUpdate()
    return portal
  }
  return { harness, cssValues, classes, dispatched, timers, render }
}

test('issue #6 L1: standalone layout-push carries the shared rule verbatim, and its base block declares no transition', () => {
  sidebarBus.set(null)
  const sb = applySandbox({ betterSidebar: undefined })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  const layoutPush = sb.headChildren.find((el) => !el._removed && el.attributes['data-dsh-mindmap'] === 'layout-push')
  assert.ok(layoutPush, 'layout-push CSS injected in standalone')
  const css = layoutPush.textContent
  const baseBlock = css.slice(0, css.indexOf('}') + 1)
  assert.equal(baseBlock, SHARED_LAYOUT_RULE, 'base block is the shared L1 rule, byte for byte')
  assert.equal(/transition/.test(baseBlock), false, 'base block declares no transition')
  assert.ok(css.includes('html.dsh-layout-animating #root{transition:margin-right .3s ease-in-out,width .3s ease-in-out}'),
    'the animation lives in the class-scoped companion rule')
  assert.equal(css.match(/transition/g).length, 1, 'transition appears exactly once')
})

test('issue #6 L2/L3: open and close dispatch dsh:panel-layout after the CSS variable, and only the toggle pulses the animation class', () => {
  const { harness, cssValues, classes, dispatched, timers, render } = layoutPanelHarness()
  try {
    render(false, true)
    assert.deepEqual(dispatched.map((e) => [e.type, e.detail]), [['dsh:panel-layout', { id: 'dsh-mindmap', width: 0 }]],
      'mounting while closed announces width 0')
    assert.equal(timers.pending().length, 0, 'mounting never pulses the animation class')
    dispatched.length = 0

    render(true)
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 504 }], 'open announces the pixel width')
    assert.equal(dispatched[0].cssAtDispatch, '504px', 'the variable is already written when the event fires')
    assert.equal(dispatched[0].animating, true, 'opening pulses the animation class')
    assert.equal(timers.pending().length, 1)
    assert.equal(timers.pending()[0].ms, 320)
    timers.fireAll()
    assert.equal(classes.contains('dsh-layout-animating'), false, 'the class is removed after the pulse')

    dispatched.length = 0
    render(false)
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 0 }], 'close announces width 0')
    assert.equal(dispatched[0].cssAtDispatch, null, 'the variable is already removed when the event fires')
    assert.equal(dispatched[0].animating, true, 'closing pulses the animation class')
    timers.fireAll()
    assert.equal(cssValues.has('--dsh-mindmap-width'), false)
    assert.equal(classes.contains('dsh-layout-animating'), false)
  } finally {
    harness.driver.unmount()
  }
})

test('issue #6 L2: dragging the panel edge moves the width and announces it without pulsing the animation class', () => {
  const { harness, dispatched, timers, render } = layoutPanelHarness()
  try {
    const opened = render(true, true)
    // 挂载即开会播放一次开合动画（issue #6 首挂修正）：先清掉这次挂载脉冲，
    // 再验证拖动本身不挂类、不起计时器。
    timers.fireAll()
    dispatched.length = 0
    // 面板树：portal → 宿主 div → 面板根（children = [拖拽把手, 工作区]）。
    const handle = opened.props.children.props.children.props.children[0]
    handle.props.onMouseDown({ clientX: 800, preventDefault() {} })
    harness.winListeners.find((l) => l.type === 'mousemove').fn({ clientX: 700 })
    render(true)
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 604 }], 'the dragged width is announced')
    assert.equal(dispatched[0].cssAtDispatch, '604px')
    assert.equal(dispatched[0].animating, false, 'dragging never pulses the animation class')
    assert.equal(timers.pending().length, 0, 'dragging schedules no pulse timer')
    harness.winListeners.find((l) => l.type === 'mouseup').fn()
  } finally {
    harness.driver.unmount()
  }
})

test('issue #6 L2: rapid open/close restarts the 320ms pulse, so only the latest timer clears the class', () => {
  const { harness, classes, timers, render } = layoutPanelHarness()
  try {
    render(false, true)
    render(true)
    render(false)
    const pending = timers.pending()
    assert.equal(pending.length, 1, 'the earlier pulse timer was cancelled')
    assert.equal(pending[0].ms, 320)
    assert.equal(classes.contains('dsh-layout-animating'), true)
    timers.fireAll()
    assert.equal(classes.contains('dsh-layout-animating'), false)
  } finally {
    harness.driver.unmount()
  }
})

test('issue #6 L5: unmounting clears the animation class and pending timer, announces width 0, and leaves no panel listeners', () => {
  const { harness, cssValues, classes, dispatched, timers, render } = layoutPanelHarness()
  render(false, true)
  render(true)
  assert.equal(classes.contains('dsh-layout-animating'), true)
  assert.equal(timers.pending().length, 1)
  dispatched.length = 0
  harness.driver.unmount()
  assert.equal(classes.contains('dsh-layout-animating'), false, 'unmount removes the class')
  assert.equal(timers.pending().length, 0, 'unmount cancels the pending pulse')
  assert.equal(cssValues.has('--dsh-mindmap-width'), false, 'unmount removes our own width variable')
  assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 0 }], 'unmount announces width 0')
  const leftovers = harness.winListeners.filter((l) => ['resize', 'mousemove', 'mouseup'].includes(l.type))
  assert.deepEqual(leftovers, [], 'the panel leaves no window listeners behind')
})

// issue #6 首挂修正：面板随 Better Sidebar 退出 sidebar 模式重新挂载时，MindmapSlot 的
// open 状态仍为 true。挂载即开应与手动打开一样播放一次开合动画，之后的关闭仍是普通切换。
test('issue #6 follow-up: mounting already open plays the open pulse once, and the next close still pulses', () => {
  const { harness, cssValues, classes, dispatched, timers, render } = layoutPanelHarness()
  try {
    render(true, true)
    assert.equal(classes.contains('dsh-layout-animating'), true, 'mounting open pulses the animation class')
    assert.equal(timers.pending().length, 1, 'exactly one pulse timer is scheduled')
    assert.equal(timers.pending()[0].ms, 320)
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 504 }], 'the open width is still announced')
    assert.equal(dispatched[0].cssAtDispatch, '504px', 'the variable is written before the event, as on a manual open')
    assert.equal(dispatched[0].animating, true, 'the class is already present when the event fires')
    timers.fireAll()
    assert.equal(classes.contains('dsh-layout-animating'), false, 'the class is removed when the pulse ends')
    assert.equal(cssValues.get('--dsh-mindmap-width'), '504px', 'the open width stays applied after the pulse')

    dispatched.length = 0
    render(false)
    assert.equal(classes.contains('dsh-layout-animating'), true, 'closing after a mount-open is still a toggle')
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 0 }], 'close announces width 0')
    timers.fireAll()
    assert.equal(cssValues.has('--dsh-mindmap-width'), false)
  } finally {
    harness.driver.unmount()
  }
})

test('issue #6 follow-up: mounting closed never pulses the animation class', () => {
  const { harness, classes, dispatched, timers, render } = layoutPanelHarness()
  try {
    render(false, true)
    assert.equal(classes.contains('dsh-layout-animating'), false, 'a closed mount adds no class')
    assert.equal(timers.pending().length, 0, 'a closed mount schedules no pulse timer')
    assert.deepEqual(dispatched.map((e) => e.detail), [{ id: 'dsh-mindmap', width: 0 }], 'a closed mount still announces width 0')
  } finally {
    harness.driver.unmount()
  }
})

// 驱动工作区的 effect，再重渲染一次读取最终画布；只调用 openTab 并不代表
// 内层已经选中脑图，必须检查实际渲染结果，才能捕获会话清理覆盖自动打开。
function renderWorkspaceAfterEffects(harness, props, mounting = false) {
  const { driver, MindmapWorkspace } = harness
  driver.beginRender()
  MindmapWorkspace(props)
  if (mounting) driver.flushMount()
  else driver.flushUpdate()
  driver.beginRender()
  const rendered = MindmapWorkspace(props)
  driver.flushUpdate()
  return rendered
}

function workspaceCanvas(rendered) {
  return findInTree(rendered, el => el.type?.name === 'MindmapCanvas')
}

test('header input bridge reads current useInput state and refuses stale session readers', () => {
  const harness = loadClientWithEffectDriver()
  let state = { draft: '', attachmentIds: [] }
  const props = { sessionId: 'input-a', useInput: selector => selector(state), inputActions: { setDraft() {}, submit() {} } }
  try {
    harness.driver.beginRender()
    const rendered = harness.MindmapSlot(props)
    harness.driver.flushMount()
    const panel = findInTree(rendered, el => el.type?.name === 'MindmapDetailsPanel')
    const read = panel.props.readInputState
    assert.equal(read().draft, '')
    state = { draft: '读取文件时刚输入的草稿', attachmentIds: [] }
    harness.driver.beginRender()
    harness.MindmapSlot(props)
    harness.driver.flushUpdate()
    assert.equal(read().draft, state.draft, 'the existing child callback reads the latest snapshot')
    harness.driver.beginRender()
    harness.MindmapSlot({ ...props, sessionId: 'input-b' })
    harness.driver.flushUpdate()
    assert.equal(read(), null, 'an A reader cannot authorize sending through old A actions after switching to B')
  } finally { harness.driver.unmount() }
})

for (const variant of ['sidebar', 'standalone']) {
  test(`${variant}: refresh shows newer disk content, preserves drafts, and yields to later tool updates`, async () => {
    const harness = loadClientWithEffectDriver()
    const sent = []
    const path = '/w/plan.md'
    const baseline = toolResultNode('mindmap_open', { ok: true, op: 'open', path, content: '# Old' }, { callId: 'refresh-old' })
    const props = {
      variant, visible: true, sessionId: 'refresh-session', nodes: [baseline], onAutoOpen() {},
      inputActions: { setDraft: text => sent.push(text), submit: () => sent.push('submit') },
      readInputState: () => ({ draft: '保留草稿', attachmentIds: ['attachment-1'] }),
      mindmapFace: { readDocument: async () => ({ path, content: '# Disk', revision: 'disk' }) },
    }
    try {
      const rendered = renderWorkspaceAfterEffects(harness, props, true)
      const refresh = findInTree(rendered, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿')
      assert.ok(refresh)
      await refresh.props.onClick()
      const refreshed = renderWorkspaceAfterEffects(harness, props)
      assert.equal(workspaceCanvas(refreshed).props.node.children[0].topic, 'Disk')
      assert.deepEqual(sent, [])
      const next = { ...props, nodes: [...props.nodes, toolResultNode('mindmap_update', { ok: true, op: 'update', path, content: '# Next' }, { callId: 'refresh-next' })] }
      assert.equal(workspaceCanvas(renderWorkspaceAfterEffects(harness, next)).props.node.children[0].topic, 'Next')
    } finally { harness.driver.unmount() }
  })
}

test('refresh errors keep the previous document visible and expose a retryable error', async () => {
  const harness = loadClientWithEffectDriver()
  const props = {
    variant: 'sidebar', visible: true, sessionId: 'refresh-error', onAutoOpen() {},
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/plan.md', content: '# Keep' })],
    mindmapFace: { readDocument: async () => { throw new Error('read denied') } },
  }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    await findInTree(rendered, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.onClick()
    const next = renderWorkspaceAfterEffects(harness, props)
    assert.equal(workspaceCanvas(next).props.node.children[0].topic, 'Keep')
    assert.ok(collectTexts(next).some(text => String(text).includes('read denied')))
    assert.equal(findInTree(next, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.disabled, false)
  } finally { harness.driver.unmount() }
})

test('pending disk reads cannot send or replace content after a session switch', async () => {
  const harness = loadClientWithEffectDriver()
  let resolveRead
  const sent = []
  const props = {
    variant: 'sidebar', visible: true, sessionId: 'read-a', onAutoOpen() {},
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: '# A' })],
    inputActions: { getDraft: () => '', setDraft: text => sent.push(text), submit: () => sent.push('submit') },
    mindmapFace: { readDocument: () => new Promise(resolve => { resolveRead = resolve }) },
  }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    const pending = findInTree(rendered, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.onClick()
    const next = { ...props, sessionId: 'read-b', nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/b.md', content: '# B' })] }
    renderWorkspaceAfterEffects(harness, next)
    resolveRead({ content: '# Late A', revision: 'late' })
    await pending
    assert.equal(workspaceCanvas(renderWorkspaceAfterEffects(harness, next)).props.fitKey, '/w/b.md')
    assert.deepEqual(sent, [])
  } finally { harness.driver.unmount() }
})

for (const variant of ['sidebar', 'standalone']) {
  test(`${variant}: opening from the directory sends a native-tools-only instruction`, async () => {
    const harness = loadClientWithEffectDriver()
    const sent = []
    const path = '/w/plan.md'
    const props = {
      variant, visible: true, sessionId: 'native-open', nodes: [], onAutoOpen() {},
      inputActions: { setDraft: text => sent.push(text), submit: () => sent.push('submit') },
      readInputState: () => ({ draft: '', attachmentIds: [] }),
      mindmapFace: {
        listTree: async () => ({ path: '/w', cwd: '/w', entries: [{ name: 'plan.md', path, isDir: false }] }),
        readDocument: async () => ({ path, content: '# Plan', revision: 'plan' }),
      },
    }
    try {
      renderWorkspaceAfterEffects(harness, props, true)
      await new Promise(resolve => setImmediate(resolve))
      const list = renderWorkspaceAfterEffects(harness, props)
      const entry = findInTree(list, el => (el.key ?? el.props?.key) === path && typeof el.props?.onClick === 'function')
      assert.ok(entry)
      await entry.props.onClick()
      assert.equal(sent.length, 2)
      assert.match(sent[0], /mindmap_open.*plan\.md/)
      assert.match(sent[0], /只使用 mindmap_.*原生工具/)
      assert.match(sent[0], /不查找或加载技能/)
      assert.equal(sent[1], 'submit')
    } finally { harness.driver.unmount() }
  })
}

test('directory reads use the latest draft state and ignore older overlapping requests', async () => {
  const harness = loadClientWithEffectDriver()
  const pending = []
  const sent = []
  let state = { draft: '', attachmentIds: [] }
  const entries = ['a.md', 'b.md'].map(name => ({ name, path: `/w/${name}`, isDir: false }))
  const props = {
    variant: 'sidebar', visible: true, sessionId: 'directory-read', nodes: [], onAutoOpen() {},
    inputActions: { setDraft: text => sent.push(text), submit: () => sent.push('submit') },
    readInputState: () => state,
    mindmapFace: {
      listTree: async () => ({ path: '/w', cwd: '/w', entries }),
      readDocument: (_session, path) => new Promise(resolve => pending.push({ path, resolve })),
    },
  }
  try {
    renderWorkspaceAfterEffects(harness, props, true)
    await new Promise(resolve => setImmediate(resolve))
    const list = renderWorkspaceAfterEffects(harness, props)
    const a = findInTree(list, el => (el.key ?? el.props?.key) === '/w/a.md' && typeof el.props?.onClick === 'function')
    const b = findInTree(list, el => (el.key ?? el.props?.key) === '/w/b.md' && typeof el.props?.onClick === 'function')
    assert.ok(a && b, collectTexts(list).join(' '))
    const first = a.props.onClick()
    const second = b.props.onClick()
    state = { draft: '等待文件读取时输入的新草稿', attachmentIds: ['draft-file'] }
    pending[1].resolve({ content: '# Latest B', revision: 'b' })
    await second
    pending[0].resolve({ content: '# Late A', revision: 'a' })
    await first
    const canvas = workspaceCanvas(renderWorkspaceAfterEffects(harness, props))
    assert.equal(canvas.props.fitKey, '/w/b.md')
    assert.equal(canvas.props.node.children[0].topic, 'Latest B')
    assert.deepEqual(sent, [], 'the old empty state cannot authorize overwriting the newly typed draft')
  } finally { harness.driver.unmount() }
})

test('closing a mindmap invalidates its pending refresh', async () => {
  const harness = loadClientWithEffectDriver()
  let resolveRead
  const props = {
    variant: 'sidebar', visible: true, sessionId: 'close-read', onAutoOpen() {},
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/plan.md', content: '# A' })],
    mindmapFace: { readDocument: () => new Promise(resolve => { resolveRead = resolve }) },
  }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    const pending = findInTree(rendered, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.onClick()
    findInTree(rendered, el => el.props?.title === '关闭脑图').props.onClick()
    resolveRead({ content: '# Late refresh' })
    await pending
    assert.equal(workspaceCanvas(renderWorkspaceAfterEffects(harness, props)), null)
  } finally { harness.driver.unmount() }
})

test('a newer tool open cancels the pending disk read for a different document', async () => {
  const harness = loadClientWithEffectDriver()
  let resolveRead
  const props = {
    variant: 'sidebar', visible: true, sessionId: 'new-intent', onAutoOpen() {},
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/a.md', content: '# A' }, { callId: 'intent-a' })],
    mindmapFace: { readDocument: () => new Promise(resolve => { resolveRead = resolve }) },
  }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    const pending = findInTree(rendered, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.onClick()
    const next = { ...props, nodes: [...props.nodes, toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/b.md', content: '# B' }, { callId: 'intent-b' })] }
    renderWorkspaceAfterEffects(harness, next)
    resolveRead({ content: '# Late A' })
    await pending
    const settled = renderWorkspaceAfterEffects(harness, next)
    assert.equal(workspaceCanvas(settled).props.fitKey, '/w/b.md')
    assert.equal(findInTree(settled, el => el.props?.title === '从磁盘重新读取当前脑图，保留聊天草稿').props.disabled, false)
  } finally { harness.driver.unmount() }
})

for (const variant of ['sidebar', 'standalone']) {
  test(`${variant}: mounting after AI create selects the new mindmap canvas`, () => {
    const harness = loadClientWithEffectDriver()
    let opened = 0
    const props = {
      variant, visible: true, sessionId: 'created-session',
      onAutoOpen: () => { opened += 1 },
      nodes: [
        toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/new.md', content: '' }, { callId: 'create-new' }),
        toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/new.md', content: '# First branch' }, { callId: 'update-new' }),
      ],
    }
    try {
      const canvas = workspaceCanvas(renderWorkspaceAfterEffects(harness, props, true))
      assert.equal(opened, 1, 'opens the outer panel once')
      assert.ok(canvas, 'inner workspace must show the canvas instead of the directory')
      assert.equal(canvas.props.fitKey, '/w/new.md')
      assert.equal(canvas.props.node.children[0].topic, 'First branch')
    } finally {
      harness.driver.unmount()
    }
  })
}

// —— 032 复制全文：整篇 Markdown 原文写入系统剪贴板 ——

test('032 copy-text button: writes the raw markdown source to the clipboard', async () => {
  // 030 effect 驱动设施：mount 跑完 auto-open effect 后 doc/tree 才就位
  //（无状态 react 桩的 renderWorkspace 停在目录视图，doc 为 null）。
  const harness = loadClientWithEffectDriver()
  const props = {
    variant: 'standalone', visible: true, sessionId: 'copy-text', onAutoOpen() {},
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/test.md', content: '# A\n- x', rootTitle: '测试脑图' }, { callId: 'copy-open' })],
  }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    const copyBtn = findInTree(rendered, (el) => el.props && el.props.title === '把当前脑图的 Markdown 原文复制到剪贴板')
    assert.ok(copyBtn, 'copy button rendered')
    assert.equal(copyBtn.props.disabled, false, 'enabled for an opened document')
    // 沙箱无 navigator：注入剪贴板桩；setTimeout 换捕获桩——既能断言 2s
    // 复位有被调度，又不给测试进程留挂起的真实定时器。
    let captured = null
    const scheduled = { ms: null }
    harness.ctx.navigator = { clipboard: { writeText: async (t) => { captured = t } } }
    const realSetTimeout = harness.ctx.setTimeout
    harness.ctx.setTimeout = (fn, ms) => { scheduled.ms = ms; return 0 }
    try {
      await copyBtn.props.onClick()
    } finally {
      harness.ctx.setTimeout = realSetTimeout
      delete harness.ctx.navigator
    }
    // 写入内容 = 文档状态里的 Markdown 原文（不从树结构反向序列化）。
    assert.equal(captured, '# A\n- x', 'clipboard receives the raw markdown source')
    assert.equal(scheduled.ms, 2000, 'success branch schedules the 2s label reset')
  } finally {
    harness.driver.unmount()
  }
})

function openNodePathMenu(harness, root, target, inputCalls = []) {
  const props = {
    node: root, theme: null, fitKey: 'node-path.md', reveal: null,
    inputActions: { setDraft: value => inputCalls.push(value), submit: () => inputCalls.push('submit') },
    readInputState: () => ({ draft: '保留聊天草稿', attachmentIds: ['draft-attachment'] }),
  }
  const render = (mounting = false) => {
    harness.driver.beginRender()
    const canvas = harness.MindmapCanvas(props)
    if (mounting) harness.driver.flushMount()
    else harness.driver.flushUpdate()
    return canvas
  }
  const canvas = render(true)
  const treeRow = findInTree(canvas, element => typeof element.props?.onNodeContextMenu === 'function')
  assert.ok(treeRow)
  treeRow.props.onNodeContextMenu({ clientX: 100, clientY: 80 }, target)
  const opened = render()
  const button = findInTree(opened, element => element.type === 'button' && element.props?.children === '复制节点路径')
  assert.ok(button, 'the node context menu exposes the exact requested action')
  return { button, render, opened }
}

test('copy current node text appears directly above copy path and excludes ancestors and descendants', async () => {
  const harness = loadClientWithEffectDriver()
  const own = '当前节点的完整文本\n第二行保持换行\n' + '长内容'.repeat(60)
  const target = { id: 'current', kind: 'text', topic: '截断的标题…', data: { raw: own }, children: [{ id: 'child', kind: 'text', topic: '不能复制的子节点', children: [] }] }
  const root = { id: 'root', kind: 'root', topic: '不能复制的父节点', children: [target] }
  const before = JSON.stringify(root)
  const inputCalls = []
  const copied = []
  let finishCopy
  harness.ctx.navigator = { clipboard: { writeText(text) {
    copied.push(text)
    return new Promise(resolve => { finishCopy = resolve })
  } } }
  try {
    const { render, opened } = openNodePathMenu(harness, root, target, inputCalls)
    const texts = collectTexts(opened)
    assert.ok(texts.includes('复制当前节点文本内容'))
    assert.equal(texts.indexOf('复制当前节点文本内容') + 1, texts.indexOf('复制节点路径'), 'the new action sits immediately above copy path')
    const button = findInTree(opened, element => element.props?.children === '复制当前节点文本内容')
    const pending = button.props.onClick()
    assert.deepEqual(copied, [own], 'copy full node text without truncation, path, or children')
    const busy = render()
    assert.equal(findInTree(busy, element => element.props?.children === '复制中…').props.disabled, true)
    assert.equal(findInTree(busy, element => element.props?.children === '复制节点路径').props.disabled, true)
    finishCopy()
    await pending
    assert.equal(findInTree(render(), element => element.props?.children === '复制当前节点文本内容'), null)
    assert.deepEqual(inputCalls, [], 'copy leaves the chat draft and attachments untouched')
    assert.equal(JSON.stringify(root), before, 'copy does not modify the mindmap')
  } finally { harness.driver.unmount() }
})

for (const [kind, target, expected] of [
  ['code', { id: 'code', kind: 'code', topic: '[js] first line', data: { code: 'first line\nsecond line' }, children: [] }, 'first line\nsecond line'],
  ['table', { id: 'table', kind: 'table', topic: '表格', data: { rows: [['标题'], ['内容']] }, children: [] }, '| 标题 |\n| --- |\n| 内容 |'],
  ['empty', { id: 'empty', kind: 'placeholder', topic: '', data: {}, children: [] }, ''],
  ['root', { id: 'root', kind: 'root', topic: '根节点自身', children: [{ id: 'child', topic: '不能复制的子节点', children: [] }] }, '根节点自身'],
]) {
  test(`copy current node text preserves the complete ${kind} node content`, async () => {
    const harness = loadClientWithEffectDriver()
    const copied = []
    harness.ctx.navigator = { clipboard: { writeText: async text => { copied.push(text) } } }
    const root = kind === 'root' ? target : { id: 'root', topic: '父节点', children: [target] }
    try {
      const { opened } = openNodePathMenu(harness, root, target)
      const button = findInTree(opened, element => element.props?.children === '复制当前节点文本内容')
      assert.ok(button)
      await button.props.onClick()
      assert.deepEqual(copied, [expected])
    } finally { harness.driver.unmount() }
  })
}

test('copy current node text keeps its menu and reports clipboard rejection', async () => {
  const harness = loadClientWithEffectDriver()
  const root = parseMarkdownToTree('# 当前节点', '根节点')
  const inputCalls = []
  harness.ctx.navigator = { clipboard: { writeText: async () => { throw new Error('Clipboard denied') } } }
  try {
    const { opened, render } = openNodePathMenu(harness, root, root.children[0], inputCalls)
    const button = findInTree(opened, element => element.props?.children === '复制当前节点文本内容')
    assert.ok(button)
    await button.props.onClick()
    const failed = render()
    assert.equal(findInTree(failed, element => element.props?.children === '复制当前节点文本内容').props.disabled, false)
    assert.ok(collectTexts(failed).includes('Clipboard denied'))
    assert.deepEqual(inputCalls, [])
  } finally { harness.driver.unmount() }
})

test('copy node path writes only the complete path, preserves chat drafts, and closes after success', async () => {
  const harness = loadClientWithEffectDriver()
  const root = parseMarkdownToTree('# 节点2\n## 节点3\n### 节点4\n#### 不应复制的子节点', '节点1')
  const target = root.children[0].children[0].children[0]
  const inputCalls = []
  const copied = []
  let finishCopy
  harness.ctx.navigator = { clipboard: { writeText(text) {
    copied.push(text)
    return new Promise(resolve => { finishCopy = resolve })
  } } }
  try {
    const { button, render } = openNodePathMenu(harness, root, target, inputCalls)
    const pending = button.props.onClick()
    assert.deepEqual(copied, ['节点1--->节点2--->节点3--->节点4'])
    const busy = render()
    assert.equal(findInTree(busy, element => element.props?.children === '复制中…').props.disabled, true)
    assert.equal(findInTree(busy, element => element.props?.children === '复制节点及子节点为文本').props.disabled, true)
    finishCopy()
    await pending
    assert.equal(findInTree(render(), element => element.props?.children === '复制节点路径'), null)
    assert.deepEqual(inputCalls, [], 'copy never overwrites or submits a chat draft')
    assert.equal(nodePathText(root, target), copied[0], 'copying leaves the document tree intact')
  } finally { harness.driver.unmount() }
})

test('copy node path keeps the menu available and reports clipboard rejection', async () => {
  const harness = loadClientWithEffectDriver()
  const root = parseMarkdownToTree('# 当前节点', '根节点')
  const inputCalls = []
  harness.ctx.navigator = { clipboard: { writeText: async () => { throw new Error('Clipboard denied') } } }
  try {
    const { button, render } = openNodePathMenu(harness, root, root.children[0], inputCalls)
    await button.props.onClick()
    const failed = render()
    assert.equal(findInTree(failed, element => element.props?.children === '复制节点路径').props.disabled, false)
    assert.ok(collectTexts(failed).includes('Clipboard denied'))
    assert.deepEqual(inputCalls, [])
  } finally { harness.driver.unmount() }
})

test('copy node path uses the existing text clipboard fallback without changing the path', async () => {
  const harness = loadClientWithEffectDriver()
  const root = parseMarkdownToTree('# 当前节点', '根节点')
  const textarea = { style: {}, select() {}, remove() { this.removed = true } }
  let command
  harness.ctx.navigator = {}
  harness.ctx.document = {
    createElement(tag) { assert.equal(tag, 'textarea'); return textarea },
    body: { appendChild(element) { assert.equal(element, textarea) } },
    execCommand(value) { command = value; return true },
  }
  try {
    const { button } = openNodePathMenu(harness, root, root.children[0])
    await button.props.onClick()
    assert.equal(command, 'copy')
    assert.equal(textarea.value, '根节点--->当前节点')
    assert.equal(textarea.removed, true)
  } finally { harness.driver.unmount() }
})

// —— 033 画布缩放/聚焦体验优化：交互层行为 ——

test('033 canvas scroll style reserves a stable scrollbar gutter', () => {
  // 样式对象直接断言：scrollbar-gutter: stable 让滚动条槽位常驻，
  // clientWidth 不随滚动条出现/消失变化，从源头掐掉适配抖动循环。
  assert.equal(S.canvasScroll.scrollbarGutter, 'stable')
})

test('MindmapCanvas focus click without rAF never leaves the text below the readable floor', () => {
  // 主沙箱无 requestAnimationFrame（老宿主 webview 兜底路径）：点击聚焦的
  // animateZoomTo 走瞬时分支——zoomRef 直写目标值。验证方式：两次点击同一
  // 巨子树行，第二次点击的输入换算（rowRect.width / current）会用到第一次
  // 落下的 zoomRef 值；大子树不再缩小到不可读。
  const scroller = renderCanvasScroller()
  assert.ok(scroller, 'canvas scroller present')
  const fake = fakeScroller(0, 0)
  fake.clientWidth = 800
  fake.clientHeight = 600
  fake.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 })
  capturedRefs[0].current = fake
  // 行自然尺寸 100000×750（巨子树）。两次点击都不能把节点文字压到 12px 以下。
  const rowRect = { width: 100000, height: 750, left: 0, top: 0, right: 100000, bottom: 750 }
  // onCanvasClick 的链条：target.closest(node) 返回的盒子还要再被 .closest(row)
  // 找 rowEl——盒对象必须自带 closest（指向同一行）。
  const boxEl = {
    isConnected: true,
    getAttribute: () => 'n1',
    getBoundingClientRect: () => rowRect,
    closest: (sel) => (String(sel).includes('data-mindmap-row') ? rowEl : null),
  }
  const rowEl = { getBoundingClientRect: () => rowRect }
  const CLICK_TARGET = {
    closest(sel) {
      if (String(sel).includes('data-mindmap-node')) return boxEl;
      return null;
    },
  }
  scroller.props.onClick({ target: CLICK_TARGET, stopPropagation() {} })
  scroller.props.onClick({ target: CLICK_TARGET, stopPropagation() {} })
  const zoomRefFound = capturedRefs.find((r) => r.current === READABLE_ZOOM)
  assert.ok(zoomRefFound, 'zoomRef stays at the 12px readable floor after both clicks')
  // 手动缩到 25% 后点击节点，聚焦应一次恢复可读字号（此时可突破 ×2 上限）。
  zoomRefFound.current = 0.25
  scroller.props.onClick({ target: CLICK_TARGET, stopPropagation() {} })
  assert.equal(zoomRefFound.current, READABLE_ZOOM)
})

test('全图 button fits a larger map below the readable floor and 适配 restores it', () => {
  capturedRefs.length = 0
  const canvas = MindmapCanvas({
    node: parseMarkdownToTree('# A\n## B', 'doc'),
    theme: null,
    fitKey: 'all.md',
    reveal: null,
  })
  let scrollerEl = null
  let fitBtn = null
  let fitAllBtn = null
  const walk = (el) => {
    if (!el || typeof el !== 'object') return
    const props = el.props
    if (props && typeof props.onPointerDown === 'function' && typeof props.onPointerMove === 'function') scrollerEl = el
    if (props && props.type === 'button' && props.children === '全图') fitAllBtn = el
    if (props && props.type === 'button' && props.children === '适配') fitBtn = el
    const children = props && props.children
    if (Array.isArray(children)) children.forEach(walk)
    else walk(children)
  }
  walk(canvas)
  assert.ok(scrollerEl, 'canvas scroller present')
  assert.ok(fitAllBtn, '全图 button rides next to 适配')
  assert.ok(fitBtn, '适配 button rendered')
  assert.match(fitAllBtn.props.title, /最低 25%.*仍需滚动/)
  // 视口 800×600，1000×500 的图可在 75.2% 全部放入，适配则停在可读下限。
  const fake = fakeScroller(0, 0)
  fake.clientWidth = 800
  fake.clientHeight = 600
  const content = { style: {}, getBoundingClientRect: () => ({ width: 1000, height: 500 }) }
  capturedRefs[0].current = fake
  capturedRefs[1].current = content
  fitAllBtn.props.onClick()
  assert.ok(capturedRefs.some((r) => r.current === fitAllZoom(1000, 500, 800, 600)), '全图 fits when the minimum allows it')
  // 再点「适配」回到自动模式，重新受可读下限约束。
  fitBtn.props.onClick()
  assert.ok(capturedRefs.some((r) => r.current === READABLE_ZOOM), '适配 restores the readable floor')
})

test('mount auto-fit honors an early 全图 click without treating the rAF timestamp as a mode', () => {
  for (const clickWholeFirst of [false, true]) {
    const { driver, rafQueue, MindmapCanvas: Canvas } = loadClientWithEffectDriver()
    const props = { node: parseMarkdownToTree('# A', 'doc'), theme: null, fitKey: 'early.md', reveal: null }
    try {
      driver.beginRender()
      const canvas = Canvas(props)
      driver.flushMount()
      let scrollerEl, contentEl, wholeBtn
      const visit = (el) => {
        if (!el || typeof el !== 'object') return
        const p = el.props
        if (p?.ref && typeof p.onPointerDown === 'function') scrollerEl = el
        if (p?.ref && p.style?.margin === 'auto') contentEl = el
        if (p?.type === 'button' && p.children === '全图') wholeBtn = el
        const children = p?.children
        if (Array.isArray(children)) children.forEach(visit)
        else visit(children)
      }
      visit(canvas)
      assert.ok(scrollerEl && contentEl && wholeBtn)
      let domZoom = 1
      scrollerEl.props.ref.current = { clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0, style: {} }
      contentEl.props.ref.current = {
        style: {},
        getBoundingClientRect: () => ({ width: 1200 * domZoom, height: 700 * domZoom }),
      }
      assert.equal(rafQueue.length, 1)
      if (clickWholeFirst) {
        wholeBtn.props.onClick()
        driver.beginRender()
        const afterClick = Canvas(props)
        driver.flushUpdate()
        contentEl = undefined
        visit(afterClick)
        domZoom = contentEl.props.style.zoom
        assert.ok(Math.abs(domZoom - fitAllZoom(1200, 700, 800, 600)) < 1e-9)
      }
      const frame = rafQueue[0]
      frame(12345) // 浏览器 rAF 回调会收到时间戳。
      driver.beginRender()
      const afterFrame = Canvas(props)
      driver.flushUpdate()
      contentEl = undefined
      visit(afterFrame)
      const expected = clickWholeFirst ? fitAllZoom(1200, 700, 800, 600) : fitZoom(1200, 700, 800, 600)
      assert.ok(Math.abs(contentEl.props.style.zoom - expected) < 1e-9, `early click=${clickWholeFirst}`)
    } finally {
      driver.unmount()
    }
  }
})

// —— 034 聚焦动画跳闪修复：首帧零跳变 + 锚位插值 + DOM 直写 + 结束同步 ——

test('034 focus animation: no first-frame jump, interpolated anchor, DOM-direct zoom, final sync', () => {
  const harness = loadClientWithEffectDriver()
  const { driver, ctx, rafQueue, MindmapCanvas } = harness
  const props = { node: parseMarkdownToTree('# A\n## B', 'doc'), theme: null, fitKey: '034.md', reveal: null }
  // 视口 800×600；点击时节点中心在 (300, 400) → startAnchor = (0.375, 2/3)。
  // rowRect 100000×750 → focusZoom 限为 12/13，确保节点字号不小于 12px。
  try {
    driver.beginRender()
    const canvas = MindmapCanvas(props)
    driver.flushMount()
    // 排空 mount 期的 rAF（fitKey effect 的 applyFit）：此刻 refs 尚未挂，
    // contentRef 为 null → applyFit 无害早退（先排空再挂桩，防其 cancel 动画）。
    for (const fn of rafQueue.splice(0)) if (fn) fn()
    assert.equal(rafQueue.length, 0, 'mount rAF drained')
    // 挂 fake DOM：scroller / content / 点击目标（盒子位置随滚动位移，模拟
    // 真实 getBoundingClientRect 的视口语义——静态桩会让每帧校正重复累加）。
    let scrollEl = null
    let contentEl = null
    const walk = (el) => {
      if (!el || typeof el !== 'object' || (scrollEl && contentEl)) return
      const p = el.props
      if (p) {
        if (!scrollEl && typeof p.onClick === 'function' && typeof p.onPointerDown === 'function' && p.ref && typeof p.ref === 'object') scrollEl = el
        if (!contentEl && p.ref && typeof p.ref === 'object' && p.style && p.style.margin === 'auto') contentEl = el
      }
      const children = p && p.children
      if (Array.isArray(children)) children.forEach(walk)
      else walk(children)
    }
    walk(canvas)
    assert.ok(scrollEl, 'scroller element found')
    assert.ok(contentEl, 'content element found')
    const fake = {
      clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0, style: {},
      setPointerCapture() {}, releasePointerCapture() {}, querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    }
    const fakeContent = { style: {} }
    scrollEl.props.ref.current = fake
    contentEl.props.ref.current = fakeContent
    const rowRect = { width: 100000, height: 750 }
    const boxRect = () => ({ left: 250 - fake.scrollLeft, top: 380 - fake.scrollTop, right: 350 - fake.scrollLeft, bottom: 420 - fake.scrollTop, width: 100, height: 40 })
    const rowEl = { getBoundingClientRect: () => rowRect }
    const boxEl = { isConnected: true, getAttribute: () => 'n1', getBoundingClientRect: boxRect, closest: (sel) => (String(sel).includes('data-mindmap-row') ? rowEl : null) }
    // 可控时钟：frame 的进度（t = (now-start)/250ms）由这里的 clock 决定。
    let clock = 1000
    const realDate = ctx.Date
    ctx.Date = { now: () => clock }
    const step = () => { for (const fn of rafQueue.splice(0)) if (fn) fn() }
    try {
      scrollEl.props.onClick({ target: { closest: (sel) => (String(sel).includes('data-mindmap-node') ? boxEl : null) }, stopPropagation() {} })
      assert.equal(rafQueue.length, 1, 'one animation frame scheduled')
      // 第一帧（t=0）：期望锚位 = 点击位置 → 零滚动跳变（034 根因一的回归测试）。
      clock = 1000
      step()
      assert.equal(rafQueue.length, 1, 'next frame scheduled')
      assert.ok(Math.abs(fake.scrollLeft) < 1e-6, `first frame: no horizontal jump (got ${fake.scrollLeft})`)
      assert.ok(Math.abs(fake.scrollTop) < 1e-6, `first frame: no vertical jump (got ${fake.scrollTop})`)
      // 中间帧（t=0.5，eased=0.75）：zoom 1→49/52（DOM 直写，非 React state）；
      // 锚位 x = 0.375−0.125×0.75 = 0.28125 → scrollLeft 75（渐进，非全量跳变）。
      clock = 1125
      step()
      assert.ok(Math.abs(fakeContent.style.zoom - 49 / 52) < 1e-9, `mid frame DOM zoom = 49/52 (got ${fakeContent.style.zoom})`)
      assert.ok(Math.abs(fake.scrollLeft - 75) < 1e-6, `mid frame scrollLeft = 75 (got ${fake.scrollLeft})`)
      assert.ok(Math.abs(fake.scrollTop - 75) < 1e-6, `mid frame scrollTop = 75 (got ${fake.scrollTop})`)
      // 结束帧（t=1）：DOM 落 target 12/13，锚位到 25%/50% → scroll (100, 100)，
      // 不再排帧；setZoomState 触发重渲染后百分比同步 92%，最后全量锚位终校 ≈ no-op。
      clock = 1250
      step()
      assert.equal(rafQueue.length, 0, 'animation finished, no more frames')
      assert.ok(Math.abs(fakeContent.style.zoom - READABLE_ZOOM) < 1e-9, `final DOM zoom = readable floor (got ${fakeContent.style.zoom})`)
      assert.ok(Math.abs(fake.scrollLeft - 100) < 1e-6, `final scrollLeft = 100 = node at 25% (got ${fake.scrollLeft})`)
      driver.beginRender()
      const rendered = MindmapCanvas(props)
      driver.flushUpdate()
      const texts = collectTexts(rendered)
      assert.ok(texts.some((s) => String(s).includes('92%')), `zoom label synced to 92% (got ${JSON.stringify(texts.filter((t) => String(t).includes('%')))})`)
      assert.ok(Math.abs(fake.scrollLeft - 100) < 1e-6, `final anchor correction is a no-op (got ${fake.scrollLeft})`)
      assert.ok(Math.abs(fake.scrollTop - 100) < 1e-6, `final anchor correction is a no-op (got ${fake.scrollTop})`)
    } finally {
      ctx.Date = realDate
    }
  } finally {
    harness.driver.unmount()
  }
})

test('workspace session switch resets opening events and selects the new session document', () => {
  const harness = loadClientWithEffectDriver()
  const props = sessionId => ({
    variant: 'sidebar', visible: true, sessionId, onAutoOpen() {},
    // 调用标识只属于各自会话；同名事件不能阻止新会话恢复脑图。
    nodes: [toolResultNode('mindmap_open', { ok: true, op: 'open', path: `/w/${sessionId}.md`, content: '# Branch' }, { callId: 'open-1' })],
  })
  try {
    renderWorkspaceAfterEffects(harness, props('session-a'), true)
    const canvas = workspaceCanvas(renderWorkspaceAfterEffects(harness, props('session-b')))
    assert.ok(canvas, 'session cleanup must not leave the new workspace on the directory')
    assert.equal(canvas.props.fitKey, '/w/session-b.md')
  } finally {
    harness.driver.unmount()
  }
})

test('workspace preserves manual directory selection on updates and switches for a new create', () => {
  const harness = loadClientWithEffectDriver()
  const nodes = [toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/first.md', content: '' }, { callId: 'create-first' })]
  const props = { variant: 'sidebar', visible: true, sessionId: 'same-session', nodes, onAutoOpen() {} }
  try {
    const rendered = renderWorkspaceAfterEffects(harness, props, true)
    const directory = findInTree(rendered, el => typeof el.props?.onClick === 'function' && el.props.children === '脑图列表')
    assert.ok(directory)
    directory.props.onClick()
    const updated = { ...props, nodes: [...nodes, toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/first.md', content: '# Updated' })] }
    assert.equal(workspaceCanvas(renderWorkspaceAfterEffects(harness, updated)), null, 'ordinary updates do not override manual directory selection')
    const created = { ...updated, nodes: [...updated.nodes, toolResultNode('mindmap_create', { ok: true, op: 'create', path: '/w/second.md', content: '' }, { callId: 'create-second' })] }
    const canvas = workspaceCanvas(renderWorkspaceAfterEffects(harness, created))
    assert.ok(canvas)
    assert.equal(canvas.props.fitKey, '/w/second.md')
  } finally {
    harness.driver.unmount()
  }
})

// —— issue #4 焦点同步死循环回归（自发消息振荡器）——
// 报告人场景：同会话两份脑图、聊天输入为空、面板可见、静置，面板每 ~3 秒
// 自发一条「用 mindmap_open 打开 X」在两文档间交替（实测 43 条）。三层修复
// 的回归锚点：比较基准事件驱动（真实失配 ≤1 条且收敛）、防重记忆活过重挂载、
// 会话总量硬上限（超限静默 + 一次性提示）。
const ISSUE4_IDLE_NODES = extra => [
  toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/older.md', content: '# Older' }, { callId: 'open-older-1' }),
  ...extra,
]
const ISSUE4_SENT_PROPS = (sent, sessionId, nodes) => ({
  variant: 'sidebar', visible: true, sessionId, onAutoOpen() {}, nodes,
  // 生产路径（MindmapSidebarTab）总是同时传 nodes + nodesVersion：宿主 store
  // 会原地改数组，光靠引用判不了变化。每阶段追加一个节点，长度即指纹。
  nodesVersion: String(nodes.length),
  inputActions: { setDraft: text => sent.push(text), submit: () => {} },
  readInputState: () => ({ draft: '', attachmentIds: [] }),
})

test('issue #4: two documents idle send at most one open and converge', () => {
  const harness = loadClientWithEffectDriver()
  const sent = []
  const props = extra => ISSUE4_SENT_PROPS(sent, 'issue4-idle', ISSUE4_IDLE_NODES(extra))
  const updNewer = id => toolResultNode('mindmap_update', { ok: true, op: 'update', path: '/w/newer.md', content: '# Newer' }, { callId: `upd-newer-${id}` })
  const openOlder2 = toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/older.md', content: '# Older' }, { callId: 'open-older-2' })
  try {
    // 挂载：只开过旧文档——显示 = 焦点 = older，零消息（挂载首轮本就不发）。
    renderWorkspaceAfterEffects(harness, props([]), true)
    assert.equal(sent.length, 0)
    // AI 编辑了另一份文档（真实事件）：显示 older ≠ 焦点 newer → 恰好一条。
    renderWorkspaceAfterEffects(harness, props([updNewer(1)]))
    assert.equal(sent.length, 1)
    assert.ok(sent[0].includes('mindmap_open'), `unexpected message: ${sent[0]}`)
    assert.ok(sent[0].includes('older'), 'the sync asks for the displayed document')
    // 模型照办打开 older：焦点追上显示，比较可达相等 → 收敛。
    const opened = renderWorkspaceAfterEffects(harness, props([updNewer(1), openOlder2]))
    assert.equal(sent.length, 1)
    assert.equal(workspaceCanvas(opened).props.fitKey, '/w/older.md', 'display stays on the user document')
    // 静置 + AI 对 newer 的后续编辑（焦点又离开 older）：同组合已发过 → 静默。
    // 旧版在此因 order 基准永不相等 + 每事件重跑 effect 而振荡（43 条实测）。
    renderWorkspaceAfterEffects(harness, props([updNewer(1), openOlder2, updNewer(2)]))
    const settled = renderWorkspaceAfterEffects(harness, props([updNewer(1), openOlder2, updNewer(2), updNewer(3)]))
    assert.equal(sent.length, 1, 'idle churn must not resurrect the oscillator')
    assert.equal(workspaceCanvas(settled).props.fitKey, '/w/older.md')
  } finally {
    harness.driver.unmount()
  }
})

test('issue #4: remount never sends from the mount run and keeps the dedup memory', () => {
  const harness = loadClientWithEffectDriver()
  const sent = []
  const upd = (path, id) => toolResultNode('mindmap_update', { ok: true, op: 'update', path, content: `# ${id}` }, { callId: `upd-${id}` })
  const props = extra => ISSUE4_SENT_PROPS(sent, 'issue4-remount', ISSUE4_IDLE_NODES(extra))
  try {
    // 挂载即处于失配（显示 older / 焦点 newer，组合从未发过）：挂载首轮不发
    // ——重挂载不是真实变化，这条闸正是「绝对路径消息 = 刚重挂载痕迹」的断点。
    renderWorkspaceAfterEffects(harness, props([upd('/w/newer.md', 'newer-1')]), true)
    assert.equal(sent.length, 0, 'a mount must not emit a spontaneous message by itself')
    // 真实新事件（AI 编辑第三份文档）→ 恰好一条，组合 older::third 入模块级记忆。
    renderWorkspaceAfterEffects(harness, props([upd('/w/newer.md', 'newer-1'), upd('/w/third.md', 'third-1')]))
    assert.equal(sent.length, 1)
    // 重挂载（BS 卸载不可见 Tab 后再挂）：组件 state 归零、模块级记忆还在——
    // 同组合不得重发。
    harness.driver.resetHooks()
    renderWorkspaceAfterEffects(harness, props([upd('/w/newer.md', 'newer-1'), upd('/w/third.md', 'third-1')]), true)
    assert.equal(sent.length, 1, 'the pair memory survives the remount')
    // 重挂载后真实新事件照常放行（新组合 older::fourth）——功能未被误伤。
    renderWorkspaceAfterEffects(harness, props([upd('/w/newer.md', 'newer-1'), upd('/w/third.md', 'third-1'), upd('/w/fourth.md', 'fourth-1')]))
    assert.equal(sent.length, 2)
    // 再次重挂载后焦点回到第三份（组合 older::third 已发过）：仍静默。
    harness.driver.resetHooks()
    renderWorkspaceAfterEffects(harness, props([upd('/w/newer.md', 'newer-1'), upd('/w/third.md', 'third-1'), upd('/w/fourth.md', 'fourth-1'), upd('/w/third.md', 'third-2')]), true)
    assert.equal(sent.length, 2, 'remount does not reset already-sent pairs')
  } finally {
    harness.driver.unmount()
  }
})

test('issue #4: session hard cap stops sends silently with a single notice', () => {
  const harness = loadClientWithEffectDriver()
  const sent = []
  const open = (path, id) => toolResultNode('mindmap_open', { ok: true, op: 'open', path, content: `# ${id}` }, { callId: `open-${id}` })
  const upd = (path, id) => toolResultNode('mindmap_update', { ok: true, op: 'update', path, content: `# ${id}` }, { callId: `upd-${id}` })
  const CAP_HINT = '自动焦点同步已达本会话上限，已静默停止；需要打开脑图请在聊天里直接说'
  // 交替「AI 打开 X / AI 编辑 Y」制造一串真实失配：每次恰一条，5 条后到顶。
  const script = [
    ['open', '/w/a.md', 'a1'], // 挂载：显示 a = 焦点 a → 0 条
    ['upd', '/w/b.md', 'b1'], // 1（a::b）
    ['open', '/w/b.md', 'b2'],
    ['upd', '/w/a.md', 'a2'], // 2（b::a）
    ['open', '/w/a.md', 'a3'],
    ['upd', '/w/c.md', 'c1'], // 3（a::c）
    ['open', '/w/c.md', 'c2'],
    ['upd', '/w/a.md', 'a4'], // 4（c::a）
    ['open', '/w/a.md', 'a5'],
    ['upd', '/w/d.md', 'd1'], // 5（a::d）→ 到达上限
    ['open', '/w/e.md', 'e1'],
    ['upd', '/w/a.md', 'a6'], // 第 6 次尝试：静默 + 一次性提示
    ['open', '/w/a.md', 'a7'],
    ['upd', '/w/e.md', 'e2'], // 仍静默（本挂载对 a 已发过）
    ['open', '/w/e.md', 'e3'],
    ['upd', '/w/a.md', 'a8'], // 仍静默（上限），且不再提示
  ]
  const expectedAfter = { a1: 0, b1: 1, b2: 1, a2: 2, a3: 2, c1: 3, c2: 3, a4: 4, a5: 4, d1: 5, e1: 5, a6: 5, a7: 5, e2: 5, e3: 5, a8: 5 }
  const nodes = []
  let cappedRender = null
  try {
    let first = true
    for (const [op, path, id] of script) {
      nodes.push(op === 'open' ? open(path, id) : upd(path, id))
      const rendered = renderWorkspaceAfterEffects(harness, ISSUE4_SENT_PROPS(sent, 'issue4-cap', [...nodes]), first)
      first = false
      if (id === 'a6') cappedRender = rendered
      assert.equal(sent.length, expectedAfter[id], `sends after ${id}`)
    }
    assert.equal(sent.length, harness.internals.FOCUS_SYNC_SESSION_CAP, 'cap reached exactly')
    // 超限那次尝试：静默停止 + 一次性提示出现在目录区。
    assert.ok(findInTree(cappedRender, el => el.props?.children === CAP_HINT), 'the cap trip surfaces a one-time notice')
    // 提示只出现一次：重挂载后（组件 state 清零、notified 已标记）不再提示、不再发送。
    harness.driver.resetHooks()
    const remounted = renderWorkspaceAfterEffects(harness, ISSUE4_SENT_PROPS(sent, 'issue4-cap', nodes), true)
    assert.equal(sent.length, 5, 'post-cap remount stays silent')
    assert.ok(!findInTree(remounted, el => el.props?.children === CAP_HINT), 'the notice never repeats')
  } finally {
    harness.driver.unmount()
  }
})

// 用 applySandbox 拿到 mindmapFace（header 槽位的 inject 返回值）。
// 用完后清理原沙箱的 sidebarBus。
function getMindmapFace() {
  sidebarBus.set(null)
  const sb = applySandbox({ betterSidebar: { registerTab() { return () => {} }, openTab() {} } })
  withSandboxDoc(sb.fakeDoc, () => {
    runtime.apply(sb.ctx)
    sb.effects.forEach((fn) => fn())
  })
  const face = sb.registered.find((r) => r.key === 'conversation.session.header.actions').options.inject().mindmapFace
  sidebarBus.set(null) // 清理原沙箱 bus
  return face
}

test('all HTTP faces preserve the page prefix and refuse a cross-origin base', async () => {
  const previousDoc = sandboxContext.document
  const previousLocation = fakeWindow.location
  const previousFetch = sandboxContext.fetch
  const requests = []
  try {
    const face = getMindmapFace()
    fakeWindow.location = { href: 'https://example.com/dsh/?token=example#session' }
    sandboxContext.document = { baseURI: 'https://example.com/dsh/' }
    sandboxContext.fetch = async (url, options) => {
      requests.push({ url, payload: JSON.parse(options.body), method: options.method })
      return { ok: true, json: async () => ({ ok: true, value: {} }) }
    }
    await face.listTree('session-1', '/w')
    await face.readDocument('session-1', 'plan.md')
    await face.readApprovalStatus('session-1')
    await face.revokeApproval('session-1')
    assert.deepEqual(requests.map(r => r.url), ['tree', 'document', 'approval', 'approval'].map(method => `https://example.com/dsh/mindmap/api/${method}`))
    assert.deepEqual(requests.map(r => r.method), ['POST', 'POST', 'POST', 'POST'])
    assert.equal(requests[3].payload.action, 'revoke')
    sandboxContext.document.baseURI = 'https://example.com/'
    assert.equal(runtime.internals.mindmapApiUrl('tree'), 'https://example.com/mindmap/api/tree')
    sandboxContext.document.baseURI = 'https://other.invalid/dsh/'
    await assert.rejects(() => face.listTree('session-1'), /必须同源/)
    assert.equal(requests.length, 4, 'rejected bases never send a request')
  } finally {
    sandboxContext.document = previousDoc
    fakeWindow.location = previousLocation
    sandboxContext.fetch = previousFetch
  }
})

test('030 component effects: A→B session switch deletes A, keeps B', () => {
  const face = getMindmapFace()
  const { driver, MindmapSlot, sessionStore, sidebarBus } = loadClientWithEffectDriver()
  const svc = { registerTab() { return () => {} }, openTab() {} }
  sidebarBus.set(svc)

  // 会话 A（mount）。
  driver.beginRender()
  MindmapSlot({ sessionId: 'sw-a', inputActions: { setDraft() {}, submit() {} }, mindmapFace: face })
  driver.flushMount()
  assert.ok(sessionStore.get('sw-a'), 'A in store after mount')

  // A→B（update）。
  driver.beginRender()
  MindmapSlot({ sessionId: 'sw-b', inputActions: { setDraft() {}, submit() {} }, mindmapFace: face })
  driver.flushUpdate()
  assert.equal(sessionStore.get('sw-a'), null, 'A deleted after switch to B')
  assert.ok(sessionStore.get('sw-b'), 'B in store after switch')
})

test('030 component effects: sidebar→standalone deletes current session snapshot', () => {
  const face = getMindmapFace()
  const { driver, MindmapSlot, sessionStore, sidebarBus } = loadClientWithEffectDriver()
  const svc = { registerTab() { return () => {} }, openTab() {} }
  sidebarBus.set(svc)

  // 会话 C（mount）。
  driver.beginRender()
  MindmapSlot({ sessionId: 'exit-c', inputActions: { setDraft() {}, submit() {} }, mindmapFace: face })
  driver.flushMount()
  assert.ok(sessionStore.get('exit-c'), 'C in store after mount')

  // sidebar→standalone：sidebarBus 设 null，同一组件实例重渲染。
  sidebarBus.set(null)
  driver.beginRender()
  MindmapSlot({ sessionId: 'exit-c', inputActions: { setDraft() {}, submit() {} }, mindmapFace: face })
  driver.flushUpdate()
  assert.equal(sessionStore.get('exit-c'), null, 'C deleted after sidebar→standalone')
})

test('030 component effects: unmount deletes current session snapshot (snapshot exists before unmount)', () => {
  const face = getMindmapFace()
  const { driver, MindmapSlot, sessionStore, sidebarBus } = loadClientWithEffectDriver()
  const svc = { registerTab() { return () => {} }, openTab() {} }
  sidebarBus.set(svc)

  // 会话 D（mount）——卸载前快照必须存在。
  driver.beginRender()
  MindmapSlot({ sessionId: 'unmount-d', inputActions: { setDraft() {}, submit() {} }, mindmapFace: face })
  driver.flushMount()
  assert.ok(sessionStore.get('unmount-d'), 'D in store before unmount')

  // 卸载：执行 cleanup。
  driver.unmount()
  assert.equal(sessionStore.get('unmount-d'), null, 'D deleted after unmount')
})

// —— 035 节点搜索与快速定位：纯函数 + 画布组件行为 ——

// 组件测试共用：渲染画布并跑完 effect，返回最新 JSX 树。
function renderCanvasAfterEffects(harness, props, mounting = false) {
  const { driver, MindmapCanvas } = harness
  driver.beginRender()
  MindmapCanvas(props)
  if (mounting) driver.flushMount()
  else driver.flushUpdate()
  // 再渲染一次：命中协调（[node] effect）等 effect 在上一轮 flush 里改的
  // state 只有下一轮 render 才进 JSX，断言要看 effect 之后的形态。
  driver.beginRender()
  const rendered = MindmapCanvas(props)
  driver.flushUpdate()
  return rendered
}

// 向捕获桩里的全部 keydown 监听派发一个假事件（同真实浏览器的事件广播）。
function dispatchWinKeyDown(harness, event) {
  for (const l of harness.winListeners) {
    if (l.type === 'keydown') l.fn(event)
  }
}

test('035 searchTreeMatches: case-insensitive substring over node topics in pre-order', () => {
  // 注意：结果是 vm 沙箱 realm 的数组，deepEqual 前先 spread 成宿主数组
  //（跨 realm 原型不同源会误报，本文件既有惯例）。结构：列表项挂在
  // heading 之下（解析器 heading 栈语义），取节点要按真实嵌套下钻。
  const tree = parseMarkdownToTree('# Payment Service\n- db pool\n  - Database Error\n- frontend', 'db notes')
  const [heading] = tree.children
  const [dbPool, frontend] = heading.children
  const dbError = dbPool.children[0]
  // 大小写不敏感 + 子串：payment 命中 "Payment Service"，database 命中 "Database Error"。
  assert.deepEqual([...searchTreeMatches(tree, 'payment')], [heading.id])
  assert.deepEqual([...searchTreeMatches(tree, 'DATABASE')], [dbError.id])
  // db 同时命中根标题与 "db pool"（先序遍历：根 → 子节点；"database" 里没有 "db" 子串）。
  assert.deepEqual([...searchTreeMatches(tree, 'db')], [tree.id, dbPool.id])
  assert.equal(searchTreeMatches(tree, 'frontend').length, 1)
  // 空查询 / 纯空白 / 无命中 → 空数组。
  assert.equal(searchTreeMatches(tree, '').length, 0)
  assert.equal(searchTreeMatches(tree, '   ').length, 0)
  assert.equal(searchTreeMatches(tree, 'zzz-not-there').length, 0)
  assert.equal(searchTreeMatches(null, 'db').length, 0)
  // 代码块按可见摘要行匹配（topic = [lang] 摘要）。
  const codeTree = parseMarkdownToTree('```bash\ndeploy --prod\n```', 'ops')
  assert.deepEqual([...searchTreeMatches(codeTree, 'deploy')], [codeTree.children[0].id])
  assert.deepEqual([...searchTreeMatches(codeTree, '--prod')], [codeTree.children[0].id])
})

test('035 stepMatchIndex: next/prev wrap in both directions; stale index normalizes; empty yields -1', () => {
  // 下一个：0→1→2→0（末尾环绕回开头）。
  assert.equal(stepMatchIndex(0, 3, 1), 1)
  assert.equal(stepMatchIndex(1, 3, 1), 2)
  assert.equal(stepMatchIndex(2, 3, 1), 0)
  // 上一个：0→2（开头环绕回末尾）→1→0。
  assert.equal(stepMatchIndex(0, 3, -1), 2)
  assert.equal(stepMatchIndex(2, 3, -1), 1)
  // 单命中：前后都是自身。
  assert.equal(stepMatchIndex(0, 1, 1), 0)
  assert.equal(stepMatchIndex(0, 1, -1), 0)
  // 无命中 / 非法入参 → -1。
  assert.equal(stepMatchIndex(0, 0, 1), -1)
  assert.equal(stepMatchIndex(0, -3, 1), -1)
  // 越界当前下标（AI 改写后命中列表已变）：归零再步进。
  assert.equal(stepMatchIndex(9, 2, 1), 1)
  assert.equal(stepMatchIndex(9, 2, -1), 1)
})

test('035 reconcileActiveMatch: keeps the node id, clamps the index, falls back to the first', () => {
  const matches = ['a', 'b', 'c']
  // 首选：按稳定结构 id 找回原命中。
  assert.equal(reconcileActiveMatch('b', 0, matches), 1)
  // 原 id 已消失（节点被删/改写）：回落最近的有效下标。
  assert.equal(reconcileActiveMatch('gone', 2, matches), 2)
  // 下标也越界：回落第一个。
  assert.equal(reconcileActiveMatch('gone', 9, matches), 0)
  assert.equal(reconcileActiveMatch(null, 9, matches), 0)
  // 无命中 → -1（显示 0 / 0）。
  assert.equal(reconcileActiveMatch('a', 0, []), -1)
  assert.equal(reconcileActiveMatch('a', 0, null), -1)
})

test('035 expandAncestorsFor: expands only the ancestor path, keeps unrelated collapses', () => {
  // A（heading，折叠）→ B（折叠）→ C → 目标；兄弟 X（折叠）→ other。
  // 解析器语义：标题栈未弹出时，后续顶层列表项仍挂在 A 下（X 与 B 同层）。
  const tree = parseMarkdownToTree('# A\n- B\n  - C\n    - target node\n- X\n  - other', 'doc')
  const a = tree.children[0]
  const [b, x] = a.children
  const c = b.children[0]
  const target = c.children[0]
  const collapsed = new Set([a.id, b.id, x.id])
  const next = expandAncestorsFor(collapsed, tree, target.id)
  // 根→目标链上的 A、B 展开；目标自身的折叠态不被触碰；无关的 X 保留。
  assert.equal(next.has(a.id), false)
  assert.equal(next.has(b.id), false)
  assert.equal(next.has(x.id), true)
  assert.equal(next.size, 1)
  // 目标不存在 / 空折叠集 → 原样返回（引用不变，React 免重渲染）。
  assert.equal(expandAncestorsFor(collapsed, tree, 'no-such-id'), collapsed)
  assert.equal(expandAncestorsFor(new Set(), tree, target.id).size, 0)
  assert.equal(expandAncestorsFor(null, tree, target.id), null)
  // 目标的祖先链上没有折叠节点：原样返回（引用不变）。
  const untouched = new Set([x.id])
  assert.equal(expandAncestorsFor(untouched, tree, target.id), untouched)
})

test('035 resolveNodeStyle: search match rings ride on theme tokens; active is stronger than plain', () => {
  // 普通命中：品牌色浅色调 2px 描边环（不占布局）。
  const matched = resolveNodeStyle({ kind: 'list' }, { states: { matched: true } })
  assert.equal(matched.outline, `2px solid ${resolveToken('color.state.match', COLOR_THEMES.ocean)}`)
  assert.equal(matched.outlineOffset, 1)
  // 活动命中：主色描边 + 3px 外扩阴影（双层强调，强于普通命中）。
  const active = resolveNodeStyle({ kind: 'list' }, { states: { matched: true, matchActive: true } })
  const ring = resolveToken('color.state.selected', COLOR_THEMES.ocean)
  assert.equal(active.outline, `2px solid ${ring}`)
  assert.equal(active.outlineOffset, 2)
  assert.ok(String(active.boxShadow).includes(`0 0 0 3px ${ring}`))
  // 选中环仍是最高优先级（与活动命中并存时叠加，不被覆盖）。
  const selected = resolveNodeStyle({ kind: 'list' }, { states: { matched: true, matchActive: true, selected: true } })
  assert.ok(String(selected.boxShadow).startsWith(`0 0 0 2px ${ring}`))
  // 无命中态：不产生任何描边/阴影残留。
  const plain = resolveNodeStyle({ kind: 'list' }, { states: {} })
  assert.equal(plain.outline, undefined)
})

test('035 canvas search: Cmd/Ctrl+F opens, typing counts, Enter/Shift+Enter wrap, Escape closes', () => {
  const harness = loadClientWithEffectDriver()
  const { driver } = harness
  // 样式与组件断言必须用 harness 同一 vm 沙箱里的引用（跨沙箱对象身份不同源）。
  const S2 = harness.internals.S
  const TreeRow2 = harness.internals.TreeRow
  const props = { node: parseMarkdownToTree('- one db\n- two db\n- three\n- four db', 'doc'), theme: null, fitKey: '035a.md', reveal: null }
  const treeIds = props.node.children.map((n) => n.id)
  const dbIds = [treeIds[0], treeIds[1], treeIds[3]]
  // 派发假 Cmd+F（macOS 形态）与 Ctrl+F（Windows/Linux 形态）。
  const findEvent = (metaKey, ctrlKey, target) => {
    const ev = { key: 'f', metaKey, ctrlKey, altKey: false, defaultPrevented: false, target, preventDefault() { ev.defaultPrevented = true } }
    return ev
  }
  try {
    const mounted = renderCanvasAfterEffects(harness, props, true)
    // 挂载期 rAF（fitKey 适配）排空，防其后续在假 DOM 上跑。
    for (const fn of harness.rafQueue.splice(0)) if (fn) fn()
    // 关闭态：搜索条不渲染，🔍 按钮 aria-expanded=false。
    assert.equal(findInTree(mounted, (el) => el.props && el.props.placeholder === '搜索节点…'), null)
    assert.equal(findInTree(mounted, (el) => el.props && el.props['aria-label'] === '搜索节点').props['aria-expanded'], 'false')
    // Cmd+F：打开 + preventDefault；随后 Ctrl+F（已打开）同样无害。
    const ev = findEvent(true, false, null)
    dispatchWinKeyDown(harness, ev)
    assert.equal(ev.defaultPrevented, true, 'Cmd+F intercepted while the mindmap canvas is active')
    let rendered = renderCanvasAfterEffects(harness, props)
    const input = findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…')
    assert.ok(input, 'search input rendered after Cmd+F')
    assert.equal(findInTree(rendered, (el) => el.props && el.props['aria-label'] === '搜索节点').props['aria-expanded'], 'true')
    // 聊天输入框里的 Cmd+F 留给宿主：不拦截。
    const chatEv = findEvent(false, true, { tagName: 'TEXTAREA', isContentEditable: false })
    dispatchWinKeyDown(harness, chatEv)
    assert.equal(chatEv.defaultPrevented, false, 'Cmd/Ctrl+F inside a text entry is left to the host')
    // 输入即搜：3 个命中，计数 1 / 3，命中集穿透到 TreeRow。
    input.props.onChange({ target: { value: 'DB' } })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '1 / 3')
    const treeRow = findInTree(rendered, (el) => el.type === TreeRow2)
    assert.deepEqual([...treeRow.props.matchIds], dbIds)
    assert.equal(treeRow.props.activeMatchId, dbIds[0])
    // Enter → 2 / 3 → 3 / 3 → 环绕回 1 / 3（每轮重取 input——handler 闭包
    // 捕获当轮 searchIndex，复用旧渲染的 handler 会原地踏步）。
    for (const expected of ['2 / 3', '3 / 3', '1 / 3']) {
      findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onKeyDown({ key: 'Enter', shiftKey: false, preventDefault() {} })
      rendered = renderCanvasAfterEffects(harness, props)
      assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, expected)
    }
    // Shift+Enter 从 1 / 3 环绕回 3 / 3。
    findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onKeyDown({ key: 'Enter', shiftKey: true, preventDefault() {} })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '3 / 3')
    // ↓ / ↑ 按钮与按键同路径：↓ → 1 / 3。
    findInTree(rendered, (el) => el.props && el.props['aria-label'] === '下一个匹配').props.onClick()
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '1 / 3')
    // 无命中：计数「未找到」，↑↓ 禁用，命中集为 null。
    findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onChange({ target: { value: 'zzz' } })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '未找到')
    assert.equal(findInTree(rendered, (el) => el.props && el.props['aria-label'] === '上一个匹配').props.disabled, true)
    assert.equal(findInTree(rendered, (el) => el.type === TreeRow2).props.matchIds, null)
    // 空查询：0 / 0（而非「未找到」）。
    findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onChange({ target: { value: '' } })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '0 / 0')
    // Escape：关闭搜索（清 query），监听器成对移除（无僵尸）。
    const keydownCount = harness.winListeners.filter((l) => l.type === 'keydown').length
    dispatchWinKeyDown(harness, { key: 'Escape', defaultPrevented: false, target: null, preventDefault() {} })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…'), null)
    assert.equal(harness.winListeners.filter((l) => l.type === 'keydown').length, keydownCount - 1, 'Escape listener unregistered on close')
  } finally {
    driver.unmount()
    // 卸载（切到目录树 / BS 重载 / 关面板）：全部 keydown 监听按引用移除，
    // 不留僵尸——下一次挂载各自重新注册，不会重复绑定。
    assert.equal(harness.winListeners.filter((l) => l.type === 'keydown').length, 0, 'no zombie keydown listeners after unmount')
  }
})

test('035 canvas search: jumping expands collapsed ancestors and scrolls the match into view (zoom untouched)', () => {
  const harness = loadClientWithEffectDriver()
  const { driver } = harness
  const S2 = harness.internals.S
  const TreeRow2 = harness.internals.TreeRow
  // A（heading）→ wrapper（list，将被折叠）→ database target（藏在折叠子树里）。
  const props = { node: parseMarkdownToTree('# A\n- wrapper\n  - database target', 'doc'), theme: null, fitKey: '035b.md', reveal: null }
  const wrapper = props.node.children[0].children[0]
  const target = wrapper.children[0]
  try {
    let rendered = renderCanvasAfterEffects(harness, props, true)
    for (const fn of harness.rafQueue.splice(0)) if (fn) fn()
    // 先折叠 wrapper：模拟大脑图下的真实起点（目标不可见）。
    findInTree(rendered, (el) => el.type === TreeRow2).props.onToggleCollapse(wrapper.id)
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.type === TreeRow2).props.collapsed.has(wrapper.id), true, 'wrapper collapsed first')
    // 打开搜索并输入：目标在折叠子树里也必须真正可见。
    dispatchWinKeyDown(harness, { key: 'f', metaKey: true, ctrlKey: false, altKey: false, defaultPrevented: false, target: null, preventDefault() {} })
    rendered = renderCanvasAfterEffects(harness, props)
    // 挂假滚动区：findBoxByNodeId 命中目标盒；盒子中心 (950, 380) →
    // 聚焦锚位 (25%, 50%) of 800×600 → 期望滚动 (950−200, 380−300) = (750, 80)。
    const fake = {
      clientWidth: 800, clientHeight: 600, scrollLeft: 0, scrollTop: 0, style: {},
      setPointerCapture() {}, releasePointerCapture() {},
      querySelectorAll: () => [{ isConnected: true, getAttribute: () => target.id, getBoundingClientRect: () => ({ left: 900, top: 360, right: 1000, bottom: 400, width: 100, height: 40 }) }],
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    }
    const scrollEl = findInTree(rendered, (el) => el.props && typeof el.props.onPointerDown === 'function' && typeof el.props.onPointerMove === 'function')
    scrollEl.props.ref.current = fake
    findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onChange({ target: { value: 'database' } })
    rendered = renderCanvasAfterEffects(harness, props)
    // 祖先路径已展开（wrapper 不再折叠），目标盒滚入聚焦锚位，zoom 状态未动。
    assert.equal(findInTree(rendered, (el) => el.type === TreeRow2).props.collapsed.has(wrapper.id), false, 'collapsed ancestor auto-expanded')
    assert.equal(fake.scrollLeft, 750)
    assert.equal(fake.scrollTop, 80)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '1 / 1')
  } finally {
    driver.unmount()
  }
})

// —— i18n：zh/en 词典、回退、设置页与关键面板文案 ——

// DSH client locale 服务的行为桩：字典注册、当前语言绑定翻译、快照订阅。
function createLocaleServiceStub(initial = 'zh') {
  const dictionaries = new Map()
  const listeners = new Set()
  let active = initial
  let revision = 0
  const snapshot = () => ({
    active,
    locales: [
      { id: 'zh', label: '中文', fallback: 'en' },
      { id: 'en', label: 'English' },
    ],
    revision,
  })
  const interpolate = (template, params) => params
    ? String(template).replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
    : template
  return {
    dictionaries,
    register(ns, dicts) {
      if (dictionaries.has(ns)) throw new Error(`namespace "${ns}" already registered`)
      dictionaries.set(ns, dicts)
      revision += 1
      return () => {
        if (dictionaries.get(ns) !== dicts) return
        dictionaries.delete(ns)
        revision += 1
      }
    },
    bind(ns) {
      return (key, params) => {
        const dicts = dictionaries.get(ns)
        const dict = dicts && (dicts[active] || dicts.en)
        if (!dict || dict[key] === undefined) return key
        return interpolate(dict[key], params)
      }
    },
    getSnapshot: snapshot,
    subscribe(fn) {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
    setActive(next) {
      active = next
      revision += 1
      for (const fn of [...listeners]) fn()
    },
    listenerCount: () => listeners.size,
  }
}

function localeTestContext(locale, registered = [], options = {}) {
  const tabs = []
  const betterSidebar = options.betterSidebar === true
    ? { registerTab(descriptor) { tabs.push(descriptor); return () => {} } }
    : options.betterSidebar
  return {
    locale,
    tabs,
    get(name) {
      if (name === 'locale') return locale
      if (name === 'betterSidebar') return betterSidebar
      return undefined
    },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(deps, callback) {
      if (deps.includes('betterSidebar') && betterSidebar) {
        const ctx2 = { ...this, betterSidebar }
        const dispose = callback(ctx2)
        return typeof dispose === 'function' ? dispose : () => {}
      }
      return () => {}
    },
    slots: {
      inject(_key, factory) { factory() },
      register(options, component) {
        registered.push(options)
        return () => {}
      },
    },
  }
}

test('i18n dictionaries: zh and en have identical keys, matching placeholders, and key UI strings', () => {
  const fresh = loadBrowserModule()
  const { LOCALE_NS, LOCALE_ZH, LOCALE_EN } = fresh.runtime.internals
  assert.equal(LOCALE_NS, 'dsh-mindmap')
  const zhKeys = Object.keys(LOCALE_ZH).sort()
  const enKeys = Object.keys(LOCALE_EN).sort()
  assert.deepEqual(enKeys, zhKeys, 'en dictionary mirrors every zh key')
  assert.ok(zhKeys.length > 90, 'dictionary covers the panel chrome')
  const placeholders = (value) => [...String(value).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
  for (const key of zhKeys) {
    assert.equal(typeof LOCALE_ZH[key], 'string', `${key} zh string`)
    assert.equal(typeof LOCALE_EN[key], 'string', `${key} en string`)
    assert.ok(LOCALE_ZH[key].length > 0, `${key} zh non-empty`)
    assert.ok(LOCALE_EN[key].length > 0, `${key} en non-empty`)
    assert.deepEqual(placeholders(LOCALE_EN[key]), placeholders(LOCALE_ZH[key]), `${key} placeholders match`)
    assert.ok(!/[\u200b\ufeff]/.test(LOCALE_ZH[key] + LOCALE_EN[key]), `${key} contains no zero-width/BOM chars`)
  }
  const pairs = [
    ['app.title', '思维脑图', 'Mindmap'],
    ['app.togglePanel', '脑图面板：展开 / 收起', 'Mindmap panel: expand / collapse'],
    ['settings.group.layout', '布局', 'Layout'],
    ['settings.option.vertical', '纵向', 'Vertical'],
    ['settings.panel.aiMarker', '默认脑图命名是否添加AI工具标记', 'Add the AI tool marker to default mindmap names'],
    ['tree.inboxLabel', '脑图收件箱（.mindmaps）', 'Mindmap inbox (.mindmaps)'],
    ['tree.createInDir', '在此目录新建 Markdown 脑图', 'New Markdown mindmap in this folder'],
    ['workspace.sidebarTreeTab', '脑图列表', 'Mindmap list'],
    ['workspace.export', '导出图片', 'Export image'],
    ['canvas.fitAll', '全图', 'Whole map'],
    ['nodeMenu.chat', '围绕该节点与 AI 聊天', 'Chat with AI about this node'],
  ]
  for (const [key, zh, en] of pairs) {
    assert.equal(LOCALE_ZH[key], zh, `${key} zh`)
    assert.equal(LOCALE_EN[key], en, `${key} en`)
  }
})

test('i18n fallback: without the DSH locale service the plugin stays active with built-in Chinese', () => {
  const fresh = loadBrowserModule()
  const { translate } = fresh.runtime.internals
  assert.equal(translate('app.title'), '思维脑图')
  const registered = []
  const ctx = {
    get() { return undefined },
    effect(fn) {
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    slots: {
      inject(_key, factory) { factory() },
      register(options) { registered.push(options); return () => {} },
    },
  }
  assert.doesNotThrow(() => fresh.runtime.apply(ctx), 'missing locale must not break activation')
  assert.equal(translate('app.title'), '思维脑图')
  assert.equal(translate('tree.inboxLabel'), '脑图收件箱（.mindmaps）')
  assert.equal(translate('tree.readError', { message: 'boom' }), '读取脑图失败：boom')
  assert.equal(translate('workspace.export'), '导出图片')
  const settings = registered.find((options) => options.name === 'settings.section')
  assert.equal(settings.locale, undefined, 'no locale seat declared without a locale service')
  assert.equal(settings.label(), '思维脑图')
})

test('i18n registration: dictionaries go to DSH locale, slots declare the namespace, and switches are live', () => {
  const fresh = loadBrowserModule()
  const locale = createLocaleServiceStub('zh')
  const registered = []
  const ctx = localeTestContext(locale, registered, { betterSidebar: true })
  fresh.runtime.apply(ctx)
  const dicts = locale.dictionaries.get('dsh-mindmap')
  assert.ok(dicts, 'namespace registered')
  assert.deepEqual(Object.keys(dicts).sort(), ['en', 'zh'])
  const settings = registered.find((options) => options.name === 'settings.section')
  const header = registered.find((options) => options.name === 'conversation.session.header.actions')
  assert.equal(settings.locale, 'dsh-mindmap')
  assert.equal(header.locale, 'dsh-mindmap')
  assert.equal(typeof settings.label, 'function')
  // Better Sidebar Tab 标题是 thunk：按当前语言实时求值。
  assert.equal(ctx.tabs.length, 1)
  assert.equal(ctx.tabs[0].id, 'dsh-mindmap:mindmap')
  assert.equal(typeof ctx.tabs[0].title, 'function')
  const { translate, treeDirLabel, treeCreateLabel } = fresh.runtime.internals
  assert.equal(settings.label(), '思维脑图')
  assert.equal(ctx.tabs[0].title(), '思维脑图')
  assert.equal(translate('workspace.export'), '导出图片')
  assert.equal(treeDirLabel('.mindmaps'), '脑图收件箱（.mindmaps）')
  // 切换语言后无需重新注册：绑定翻译与 thunk label 直接跟随当前语言。
  locale.setActive('en')
  assert.equal(translate('app.title'), 'Mindmap')
  assert.equal(translate('workspace.export'), 'Export image')
  assert.equal(translate('tree.readError', { message: 'boom' }), 'Failed to read mindmap: boom')
  assert.equal(settings.label(), 'Mindmap')
  assert.equal(ctx.tabs[0].title(), 'Mindmap')
  assert.equal(treeDirLabel('.mindmaps'), 'Mindmap inbox (.mindmaps)')
  assert.equal(treeCreateLabel(''), 'New mindmap in the mindmap inbox')
})

test('i18n settings page: renders English chrome and follows a switch back to Chinese', async () => {
  const driver = createEffectDriver()
  const fresh = loadBrowserModule(undefined, driver.hooks)
  const locale = createLocaleServiceStub('en')
  fresh.runtime.apply(localeTestContext(locale))
  const { SettingsPanel } = fresh.runtime.internals
  const props = { mindmapFace: { readSettings: async () => ({ layoutDirection: 'horizontal', approvalMode: 'session' }) } }
  try {
    driver.beginRender()
    SettingsPanel(props)
    driver.flushMount()
    await new Promise((resolve) => setImmediate(resolve))
    driver.beginRender()
    let panel = SettingsPanel(props)
    driver.flushUpdate()
    let texts = collectTexts(panel)
    for (const label of [
      'Layout', 'Direction', 'Node theme', 'Write confirmation',
      'Add the AI tool marker to default mindmap names', 'Default width (%)', 'Growth animation',
    ]) {
      assert.ok(texts.includes(label), `English settings label "${label}"`)
    }
    assert.ok(texts.some((text) => typeof text === 'string' && text.startsWith('Horizontal: the root sits on the left')))
    const directionRow = findInTree(panel, (el) => el.props?.children?.[0]?.props?.children === 'Direction')
    assert.deepEqual(
      Array.from(directionRow.props.children[1].props.options, (opt) => [opt.value, opt.label]),
      [['horizontal', 'Horizontal'], ['vertical', 'Vertical']],
    )
    const approvalRow = findInTree(panel, (el) => el.props?.children?.[0]?.props?.children === 'Confirmation frequency')
    assert.deepEqual(
      Array.from(approvalRow.props.children[1].props.options, (opt) => [opt.value, opt.label]),
      [['per-operation', 'Confirm every time'], ['session', 'Once per session'], ['off', 'Turn off ordinary confirmation']],
    )
    locale.setActive('zh')
    driver.beginRender()
    panel = SettingsPanel(props)
    driver.flushUpdate()
    texts = collectTexts(panel)
    assert.ok(texts.includes('布局'))
    assert.ok(texts.includes('节点主题'))
    assert.ok(texts.includes('写入确认'))
    assert.ok(!texts.includes('Layout'), 'Chinese switch removes the English label')
  } finally {
    driver.unmount()
  }
})

test('i18n panel chrome: workspace, header button and sidebar tab use English and switch to Chinese', () => {
  const fresh = loadBrowserModule()
  const locale = createLocaleServiceStub('en')
  fresh.runtime.apply(localeTestContext(locale))
  const { MindmapWorkspace, MindmapSidebarTab, MindmapSlot } = fresh.runtime.internals
  const nodes = [toolResultNode('mindmap_open', { ok: true, op: 'open', path: '/w/test.md', content: '# A\n- x', rootTitle: 'Test map' }, { callId: 'i18n-en' })]
  const base = {
    mindmapFace: null,
    visible: true,
    sessionId: 'i18n-en',
    inputActions: null,
    nodes,
    nodesVersion: '',
    onAutoOpen: () => {},
    headerHeight: null,
  }
  const sidebarWs = MindmapWorkspace({ ...base, variant: 'sidebar' })
  const sidebarTexts = collectTexts(sidebarWs)
  for (const label of ['Mindmap list', 'Export image', 'Copy full text', 'Refresh mindmap']) {
    assert.ok(sidebarTexts.includes(label), `English toolbar label "${label}"`)
  }
  assert.ok(!sidebarTexts.includes('脑图列表'))
  const standaloneWs = MindmapWorkspace({ ...base, variant: 'standalone', onClose: () => {}, headerHeight: 76 })
  const standaloneTexts = collectTexts(standaloneWs)
  assert.ok(standaloneTexts.includes('Directory'))
  assert.ok(findInTree(standaloneWs, (el) => el.props && el.props.title === 'Collapse mindmap panel'))
  // 头部 M 按钮（slot 组件）：英文 label/title。
  const slotProps = { useSession: null, useChat: null, sessionId: 'i18n-slot', inputActions: null, mindmapFace: null }
  let slot = MindmapSlot(slotProps)
  let children = Array.isArray(slot.props.children) ? slot.props.children : [slot.props.children]
  assert.equal(children[0].props.title, 'Mindmap panel: expand / collapse')
  assert.ok(children[0].props.children.includes('Mindmap'))
  // Better Sidebar Tab 不是 slot 出口：直接渲染也要跟随当前语言并订阅 locale 快照。
  let waiting = MindmapSidebarTab({ ctx: { betterSidebar: { openTab() {} } }, scope: { sessionId: 'i18n-wait' }, visible: true })
  assert.equal(String(waiting.props.children.props.children), 'Waiting for session data…')
  assert.ok(locale.listenerCount() > 0, 'sidebar tab subscribes to the locale snapshot')
  locale.setActive('zh')
  waiting = MindmapSidebarTab({ ctx: { betterSidebar: { openTab() {} } }, scope: { sessionId: 'i18n-wait' }, visible: true })
  assert.equal(String(waiting.props.children.props.children), '等待会话数据…')
  slot = MindmapSlot(slotProps)
  children = Array.isArray(slot.props.children) ? slot.props.children : [slot.props.children]
  assert.equal(children[0].props.title, '脑图面板：展开 / 收起')
  assert.ok(children[0].props.children.includes('思维脑图'))
})

test('035 canvas search: AI update reconciles to a surviving match; document switch resets the search', () => {
  const harness = loadClientWithEffectDriver()
  const { driver } = harness
  const S2 = harness.internals.S
  const mk = (md) => parseMarkdownToTree(md, 'doc')
  let props = { node: mk('- one db\n- two db\n- three db\n- four db'), theme: null, fitKey: '035c.md', reveal: null }
  try {
    let rendered = renderCanvasAfterEffects(harness, props, true)
    for (const fn of harness.rafQueue.splice(0)) if (fn) fn()
    dispatchWinKeyDown(harness, { key: 'f', metaKey: true, ctrlKey: false, altKey: false, defaultPrevented: false, target: null, preventDefault() {} })
    rendered = renderCanvasAfterEffects(harness, props)
    findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onChange({ target: { value: 'db' } })
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '1 / 4')
    // 走到第 4 个命中（four db）。每轮重取 input 并重渲染——handler 闭包
    // 捕获当轮 searchIndex，复用旧渲染的 handler 会原地踏步。
    for (let i = 0; i < 3; i++) {
      findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…').props.onKeyDown({ key: 'Enter', shiftKey: false, preventDefault() {} })
      rendered = renderCanvasAfterEffects(harness, props)
    }
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '4 / 4')
    // AI 删掉 four db 并重渲染（同文档，结构 id 稳定）：原命中消失 → 安全回落
    // 第一个存活命中，不抛错、不清 query。
    props = { ...props, node: mk('- one db\n- two db\n- three db') }
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.style === S2.searchCount).props.children, '1 / 3', 'falls back to the first surviving match')
    // 切换文档（fitKey 变化）：搜索状态整体重置。
    props = { node: mk('# Fresh\n- clean slate'), theme: null, fitKey: 'other.md', reveal: null }
    rendered = renderCanvasAfterEffects(harness, props)
    assert.equal(findInTree(rendered, (el) => el.props && el.props.placeholder === '搜索节点…'), null, 'search reset on document switch')
  } finally {
    driver.unmount()
  }
})
