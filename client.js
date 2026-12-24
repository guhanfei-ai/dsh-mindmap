// dsh-mindmap —— 浏览器半边（ModuleLoader 单文件模块，无外部依赖）。
//
// 职责：
// - 「思维脑图」按钮：挂 conversation.session.header.actions（list 槽，追加式），
//   点击切换右侧悬浮脑图面板的开/合；会话能力（useSession/sessionId/inputActions）
//   经 props 直给面板组件。
// - 独立脑图面板：通过 react-dom portal 挂到 document.body，避开头部祖先的
//   overflow 裁剪；右缘贴边全高悬浮、左缘拖拽调宽（280~80% 视口，
//   localStorage 持久化）。details 槽已归还官方（003 的顶替方案退役）。
// - 实时数据通路：消费会话快照里 mindmap_* 工具的 ToolResultNode，重放出各文档
//   的最新内容并渲染（002/003：无自定义事件通道，工具调用本身就是事件流）。
//   023 双代：useChat → ChatSnapshot.legacy.nodes（dsh 0.1.2-rc.1+）优先，
//   useSession → SessionSnapshot.nodes（dsh ≤0.1.1）兜底。
// - markdown→脑图树：本文件内置零依赖解析器（MarkGrove mdastConverter 的映射
//   语法移植：标题栈→树、列表→子节点、空列表项=占位节点、代码块→首行摘要叶
//   节点、段落→挂标题的正文说明、结构路径稳定 ID）。
// - PNG 导出：树 → SVG → canvas → PNG 下载。
//
// 解析器等纯函数经 exports.internals 暴露给 Node 测试（vm 加载本文件，见
// test/client.test.js）。工具结果 JSON 由 host 半边（index.js）产出。
window.__ModuleLoader__.load({
	id: "dsh-mindmap",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let react_dom = require("react-dom");

		const inject = ["slots", "locale"];

		// host 半边四个工具名（见 index.js）；面板只认这些工具的结果。
		const TOOL_NAMES = new Set(["mindmap_create", "mindmap_open", "mindmap_get", "mindmap_update"]);
		// 这些 op 的「新到达」会触发面板自动展开（001 场景 1；001 决策 5：AI 自动
		// 打开与手动开关并存）。update 不自动开面板，避免打扰正在看别的的用户。
		const OPENING_OPS = new Set(["create", "open"]);

		const EMPTY_NODES = [];

		//#region i18n：DSH client locale 词典（namespace = dsh-mindmap）
		// zh 是基线词典，en 是与之一一对应的完整英文词典。这里只收界面文案；
		// 发给模型的指令、工具描述、日志等非界面文案不进入词典。
		const LOCALE_NS = "dsh-mindmap";
		const LOCALE_ZH = Object.freeze({
			"app.title": "思维脑图",
			"app.togglePanel": "脑图面板：展开 / 收起",
			"app.tabLoading": "等待会话数据…",
			"error.apiOrigin": "脑图 API 的页面基础地址必须同源",

			"settings.loadError": "设置服务不可用：settings namespace 未注册或 connection 缺失",
			"settings.serviceUnavailable": "设置服务不可用",
			"settings.saved": "已保存",
			"settings.loading": "正在读取设置…",
			"settings.saving": "保存中…",
			"settings.group.layout": "布局",
			"settings.direction": "方向",
			"settings.option.horizontal": "横向",
			"settings.option.vertical": "纵向",
			"settings.layoutHint": "横向：根节点在左，子节点逐层向右展开（默认）。纵向：根节点在最上方，子节点逐层向下展开，即组织结构图形态。面板画布与导出图片使用同一方向。",
			"settings.group.theme": "节点主题",
			"settings.theme.line": "线",
			"settings.option.elbow": "折线",
			"settings.option.curve": "曲线",
			"settings.theme.card": "卡片",
			"settings.option.rounded": "圆角",
			"settings.option.square": "直角",
			"settings.theme.color": "颜色",
			"settings.theme.ocean": "海洋蓝",
			"settings.theme.sunset": "落日橙",
			"settings.theme.forest": "森林绿",
			"settings.themeHint": "主题改动在脑图面板下次打开时生效；背景色始终跟随全局主题。",
			"settings.group.panel": "面板",
			"settings.panel.defaultWidth": "默认宽度（%）",
			"settings.panel.widthHint": "范围 20~80。拖拽面板后的宽度会记住（localStorage）；清除本地记忆后回到这里配置的默认值。",
			"settings.panel.growthAnimation": "生长动画",
			"settings.option.on": "开",
			"settings.option.off": "关",
			"settings.panel.growthHint": "开启后，脑图每次更新的新增/变化节点会逐个渐显长出（总时长不超过 2 秒）；关闭则整棵树立刻完整显示。",
			"settings.panel.aiMarker": "默认脑图命名是否添加AI工具标记",
			"settings.panel.aiMarkerHint": "开启例：YYYYMMDD-HHmmss-DSH-项目盘点.md；关闭例：YYYYMMDD-HHmmss-项目盘点.md。AI 工具标记指宿主 DSH，不是模型；只对默认命名生效，显式 name 不变。",
			"settings.group.approval": "写入确认",
			"settings.approval.frequency": "确认频率",
			"settings.approval.perOperation": "每次确认",
			"settings.approval.session": "本会话一次",
			"settings.approval.off": "关闭普通确认",
			"settings.approval.sessionHint": "非完全权限时，本会话首次写入当前脑图后，后续普通更新无需重复确认。切换文件或会话会重新确认。",
			"settings.approval.offHint": "非完全权限时，普通更新不再弹窗；重命名、清空和大范围重写仍需确认。",
			"settings.approval.perOperationHint": "非完全权限时，每次写入都会弹窗确认。",
			"settings.approval.fullAccessHint": "DSH 明确授予完全文件权限时，新建、更新、重命名、清空和大范围重写均不额外请求插件确认；路径、重名和版本冲突检查仍保留。仅关闭审批弹窗不等于授予文件权限，也不会绕过宿主的其他审批决定。",
			"settings.approval.statusHint": "授权状态显示在当前脑图工作区；可在那里撤销当前会话的普通写入授权。",

			"tree.inboxLabel": "脑图收件箱（.mindmaps）",
			"tree.workingDir": "工作目录",
			"tree.refresh": "刷新",
			"tree.refreshing": "读取中…",
			"tree.openMindmapTitle": "打开脑图：{path}",
			"tree.createInDir": "在此目录新建 Markdown 脑图",
			"tree.createInInbox": "在脑图收件箱新建脑图",
			"tree.filledHint": "指令已填入聊天输入框",
			"tree.copiedHint": "已复制指令到剪贴板，请粘贴到聊天输入框",
			"tree.refreshedHint": "已刷新「{name}」",
			"tree.openedHint": "已直接打开「{name}」；需要 AI 编辑时可继续发送打开指令",
			"tree.draftKeptHint": "已保留聊天草稿并打开文件；打开指令已复制到剪贴板",
			"tree.manualSendHint": "文件已打开，请手动发送：{text}",
			"tree.readError": "读取脑图失败：{message}",
			"tree.readFailedHint": "直接读取失败，可重试或让 AI 打开该文件",
			"tree.readDocUnavailable": "只读文档能力不可用",
			"tree.listTreeUnavailable": "目录树能力不可用",
			"tree.treeReadError": "目录树读取失败：{message}",
			"tree.readingWorkspace": "正在读取工作目录…",
			"tree.empty": "目录树为空。右键空白处新建脑图，或直接对 AI 说「打开一个脑图」。",
			"tree.aiOpening": "AI 正在打开脑图…",
			"tree.openFailed": "AI 打开失败：{message}",
			"tree.loadFailed": "读取失败：{message}",
			"tree.openTimeout": "等待 AI 打开超时（约 30 秒无结果）",
			"tree.retryOpen": "重试打开",
			"tree.timeoutHint": "若长时间未打开，可直接在聊天里说「打开 <文件名>」",

			"workspace.focusLimitNotice": "自动焦点同步已达本会话上限，已静默停止；需要打开脑图请在聊天里直接说",
			"workspace.export": "导出图片",
			"workspace.exporting": "导出中…",
			"workspace.copyTitle": "把当前脑图的 Markdown 原文复制到剪贴板",
			"workspace.copy": "复制全文",
			"workspace.copying": "复制中…",
			"workspace.copied": "已复制 ✓",
			"workspace.refreshTitle": "从磁盘重新读取当前脑图，保留聊天草稿",
			"workspace.refreshing": "刷新中…",
			"workspace.refresh": "刷新脑图",
			"workspace.approvalTitle": "授权按当前会话与脑图文件隔离",
			"workspace.approved": "本会话已允许写入",
			"workspace.notApproved": "本会话尚未授权",
			"workspace.revoke": "撤销授权",
			"workspace.sidebarTreeTab": "脑图列表",
			"workspace.directoryTab": "目录",
			"workspace.refreshTabSidebar": "刷新脑图列表",
			"workspace.refreshTabStandalone": "刷新目录树",
			"workspace.closeMindmap": "关闭脑图",
			"workspace.closePanel": "收起脑图面板",
			"workspace.parseFailed": "脑图解析失败：{message}",
			"workspace.parseFailedHint": "原文件内容未改动；可切回目录查看，或让 AI 修正后重新打开。",

			"canvas.searchTitle": "搜索节点（⌘/Ctrl+F）",
			"canvas.searchAria": "搜索节点",
			"canvas.zoomOut": "缩小",
			"canvas.zoomIn": "放大",
			"canvas.fitTitle": "适配画布（保持可读字号 ≥12px，放不下的部分滚动浏览）",
			"canvas.fit": "适配",
			"canvas.fitAllTitle": "尽量适应全图（可低于 12px；最低 25%，极大图仍需滚动）",
			"canvas.fitAll": "全图",
			"canvas.searchPlaceholder": "搜索节点…",
			"canvas.searchInputAria": "搜索当前脑图的节点文字",
			"canvas.searchInputTitle": "搜索当前脑图的节点文字（Enter 下一个，Shift+Enter 上一个，Esc 关闭）",
			"canvas.notFound": "未找到",
			"canvas.prevMatchTitle": "上一个匹配（Shift+Enter）",
			"canvas.prevMatchAria": "上一个匹配",
			"canvas.nextMatchTitle": "下一个匹配（Enter）",
			"canvas.nextMatchAria": "下一个匹配",
			"canvas.closeSearchTitle": "关闭搜索（Esc）",
			"canvas.closeSearchAria": "关闭搜索",

			"node.placeholder": "待填写",
			"nodeMenu.chatTitle": "把当前节点的定位路径与自身内容发送到当前对话，围绕该节点继续聊天",
			"nodeMenu.chatSending": "发送中…",
			"nodeMenu.chat": "围绕该节点与 AI 聊天",
			"nodeMenu.textTitle": "把该节点及其全部子节点按层级缩进复制为文本",
			"nodeMenu.text": "复制节点及子节点为文本",
			"nodeMenu.selfTitle": "只复制当前节点自身的完整文本，不包含路径和子节点",
			"nodeMenu.self": "复制当前节点文本内容",
			"nodeMenu.pathTitle": "把根节点到当前节点的路径复制到剪贴板，节点间使用 ---> 连接",
			"nodeMenu.path": "复制节点路径",
			"nodeMenu.copyTitle": "把该节点及其全部子孙渲染为 PNG 并复制到剪贴板",
			"nodeMenu.copy": "复制为图片",
			"nodeMenu.exportTitle": "把该节点及其全部子孙渲染为 PNG 并下载为文件",
			"nodeMenu.export": "导出为图片",
			"nodeMenu.copying": "复制中…",
			"nodeMenu.exporting": "导出中…",

			"codePanel.text": "文本块",
			"codePanel.md": "Markdown 块",
			"codePanel.list": "列表块",
			"codePanel.quote": "引用块",
			"codePanel.fullText": "全文",

			"render.codeHoverHint": "（悬停看全文）",
			"render.collapseExpand": "展开子树（已隐藏 {count} 个节点）",
			"render.collapse": "折叠子树",

			"error.chatUnavailable": "当前对话不支持自动发送节点焦点消息",
			"error.draftBlocksChat": "当前聊天框有未发送内容，或暂时无法读取草稿；请保留并处理后再围绕节点聊天",

			"export.tooLarge": "脑图图片过大，请缩小导出范围后重试",
			"export.renderFailed": "脑图 SVG 渲染失败",
			"export.copyTextUnsupported": "当前环境不支持复制文本",
			"export.copyImageUnsupported": "当前环境不支持复制图片，请改用「导出为图片」",
			"export.pngFailed": "PNG 生成失败",
			"export.copyImageFailed": "复制图片失败：{message}。可改用「导出为图片」",
		});
		const LOCALE_EN = Object.freeze({
			"app.title": "Mindmap",
			"app.togglePanel": "Mindmap panel: expand / collapse",
			"app.tabLoading": "Waiting for session data…",
			"error.apiOrigin": "The mindmap API base URL must be same-origin as the page",

			"settings.loadError": "Settings service unavailable: the settings namespace is not registered or the connection is missing",
			"settings.serviceUnavailable": "Settings service unavailable",
			"settings.saved": "Saved",
			"settings.loading": "Loading settings…",
			"settings.saving": "Saving…",
			"settings.group.layout": "Layout",
			"settings.direction": "Direction",
			"settings.option.horizontal": "Horizontal",
			"settings.option.vertical": "Vertical",
			"settings.layoutHint": "Horizontal: the root sits on the left and children expand to the right level by level (default). Vertical: the root sits at the top and children expand downward, like an org chart. The panel canvas and exported image use the same direction.",
			"settings.group.theme": "Node theme",
			"settings.theme.line": "Lines",
			"settings.option.elbow": "Elbow",
			"settings.option.curve": "Curved",
			"settings.theme.card": "Cards",
			"settings.option.rounded": "Rounded",
			"settings.option.square": "Square",
			"settings.theme.color": "Color",
			"settings.theme.ocean": "Ocean blue",
			"settings.theme.sunset": "Sunset orange",
			"settings.theme.forest": "Forest green",
			"settings.themeHint": "Theme changes take effect the next time the mindmap panel opens; the background always follows the global theme.",
			"settings.group.panel": "Panel",
			"settings.panel.defaultWidth": "Default width (%)",
			"settings.panel.widthHint": "Range 20–80. The width after dragging the panel is remembered (localStorage); clear that local memory to return to the default configured here.",
			"settings.panel.growthAnimation": "Growth animation",
			"settings.option.on": "On",
			"settings.option.off": "Off",
			"settings.panel.growthHint": "When on, nodes added or changed by each update fade in one by one (at most 2 seconds in total); when off, the whole tree appears at once.",
			"settings.panel.aiMarker": "Add the AI tool marker to default mindmap names",
			"settings.panel.aiMarkerHint": "On example: YYYYMMDD-HHmmss-DSH-project-notes.md; off example: YYYYMMDD-HHmmss-project-notes.md. The AI tool marker means the DSH host, not the model; it applies to default naming only, and an explicit name stays unchanged.",
			"settings.group.approval": "Write confirmation",
			"settings.approval.frequency": "Confirmation frequency",
			"settings.approval.perOperation": "Confirm every time",
			"settings.approval.session": "Once per session",
			"settings.approval.off": "Turn off ordinary confirmation",
			"settings.approval.sessionHint": "Without full access, after the first write to the current mindmap in this session, later ordinary updates do not ask again. Switching files or sessions asks again.",
			"settings.approval.offHint": "Without full access, ordinary updates no longer prompt; renaming, clearing, and broad rewrites still ask for confirmation.",
			"settings.approval.perOperationHint": "Without full access, every write asks for confirmation.",
			"settings.approval.fullAccessHint": "When DSH explicitly grants full file access, creating, updating, renaming, clearing, and broad rewrites do not ask for extra plugin confirmation; path, name-collision, and revision conflict checks remain. Disabling approval prompts alone does not grant file access and does not bypass other host approval decisions.",
			"settings.approval.statusHint": "The authorization status is shown in the current mindmap workspace; you can revoke this session's ordinary write authorization there.",

			"tree.inboxLabel": "Mindmap inbox (.mindmaps)",
			"tree.workingDir": "Working directory",
			"tree.refresh": "Refresh",
			"tree.refreshing": "Reading…",
			"tree.openMindmapTitle": "Open mindmap: {path}",
			"tree.createInDir": "New Markdown mindmap in this folder",
			"tree.createInInbox": "New mindmap in the mindmap inbox",
			"tree.filledHint": "Command filled into the chat input",
			"tree.copiedHint": "Command copied to the clipboard; paste it into the chat input",
			"tree.refreshedHint": "Refreshed \"{name}\"",
			"tree.openedHint": "Opened \"{name}\" directly; send an open command if you want AI editing",
			"tree.draftKeptHint": "Kept your chat draft and opened the file; the open command was copied to the clipboard",
			"tree.manualSendHint": "File opened; send this manually: {text}",
			"tree.readError": "Failed to read mindmap: {message}",
			"tree.readFailedHint": "Direct read failed; retry or ask AI to open the file",
			"tree.readDocUnavailable": "Read-only document access is unavailable",
			"tree.listTreeUnavailable": "Directory tree access is unavailable",
			"tree.treeReadError": "Failed to read directory tree: {message}",
			"tree.readingWorkspace": "Reading the working directory…",
			"tree.empty": "The directory tree is empty. Right-click the blank area to create a mindmap, or tell AI \"open a mindmap\".",
			"tree.aiOpening": "AI is opening the mindmap…",
			"tree.openFailed": "AI failed to open: {message}",
			"tree.loadFailed": "Read failed: {message}",
			"tree.openTimeout": "Timed out waiting for AI to open (about 30 seconds with no result)",
			"tree.retryOpen": "Retry open",
			"tree.timeoutHint": "If it does not open, ask in chat: \"open <filename>\"",

			"workspace.focusLimitNotice": "Automatic focus sync reached this session's limit and stopped quietly; ask in chat if you need a mindmap opened",
			"workspace.export": "Export image",
			"workspace.exporting": "Exporting…",
			"workspace.copyTitle": "Copy the current mindmap's Markdown source to the clipboard",
			"workspace.copy": "Copy full text",
			"workspace.copying": "Copying…",
			"workspace.copied": "Copied ✓",
			"workspace.refreshTitle": "Reload the current mindmap from disk, keeping your chat draft",
			"workspace.refreshing": "Refreshing…",
			"workspace.refresh": "Refresh mindmap",
			"workspace.approvalTitle": "Authorization is scoped to the current session and mindmap file",
			"workspace.approved": "Writes allowed in this session",
			"workspace.notApproved": "Not authorized in this session",
			"workspace.revoke": "Revoke authorization",
			"workspace.sidebarTreeTab": "Mindmap list",
			"workspace.directoryTab": "Directory",
			"workspace.refreshTabSidebar": "Refresh mindmap list",
			"workspace.refreshTabStandalone": "Refresh directory tree",
			"workspace.closeMindmap": "Close mindmap",
			"workspace.closePanel": "Collapse mindmap panel",
			"workspace.parseFailed": "Failed to parse mindmap: {message}",
			"workspace.parseFailedHint": "The original file is unchanged; switch back to the directory or ask AI to fix it and reopen.",

			"canvas.searchTitle": "Search nodes (⌘/Ctrl+F)",
			"canvas.searchAria": "Search nodes",
			"canvas.zoomOut": "Zoom out",
			"canvas.zoomIn": "Zoom in",
			"canvas.fitTitle": "Fit canvas (keeps text readable at ≥12px; scroll for what does not fit)",
			"canvas.fit": "Fit",
			"canvas.fitAllTitle": "Fit the whole map (may go below 12px; minimum 25%, very large maps still scroll)",
			"canvas.fitAll": "Whole map",
			"canvas.searchPlaceholder": "Search nodes…",
			"canvas.searchInputAria": "Search node text in the current mindmap",
			"canvas.searchInputTitle": "Search node text in the current mindmap (Enter: next, Shift+Enter: previous, Esc: close)",
			"canvas.notFound": "No matches",
			"canvas.prevMatchTitle": "Previous match (Shift+Enter)",
			"canvas.prevMatchAria": "Previous match",
			"canvas.nextMatchTitle": "Next match (Enter)",
			"canvas.nextMatchAria": "Next match",
			"canvas.closeSearchTitle": "Close search (Esc)",
			"canvas.closeSearchAria": "Close search",

			"node.placeholder": "To be filled",
			"nodeMenu.chatTitle": "Send this node's path and content to the current conversation to keep chatting about it",
			"nodeMenu.chatSending": "Sending…",
			"nodeMenu.chat": "Chat with AI about this node",
			"nodeMenu.textTitle": "Copy this node and all of its children as indented text",
			"nodeMenu.text": "Copy node and children as text",
			"nodeMenu.selfTitle": "Copy only this node's own full text, without its path or children",
			"nodeMenu.self": "Copy this node's text",
			"nodeMenu.pathTitle": "Copy the path from the root to this node to the clipboard; nodes are joined with --->",
			"nodeMenu.path": "Copy node path",
			"nodeMenu.copyTitle": "Render this node and all of its descendants as PNG and copy to the clipboard",
			"nodeMenu.copy": "Copy as image",
			"nodeMenu.exportTitle": "Render this node and all of its descendants as PNG and download as a file",
			"nodeMenu.export": "Export as image",
			"nodeMenu.copying": "Copying…",
			"nodeMenu.exporting": "Exporting…",

			"codePanel.text": "Text block",
			"codePanel.md": "Markdown block",
			"codePanel.list": "List block",
			"codePanel.quote": "Quote block",
			"codePanel.fullText": "Full text",

			"render.codeHoverHint": "(hover to see full text)",
			"render.collapseExpand": "Expand subtree ({count} nodes hidden)",
			"render.collapse": "Collapse subtree",

			"error.chatUnavailable": "This conversation does not support sending a node focus message automatically",
			"error.draftBlocksChat": "The chat input has unsent content or its draft cannot be read; handle it before chatting about this node",

			"export.tooLarge": "The mindmap image is too large; export a smaller range and retry",
			"export.renderFailed": "Failed to render mindmap SVG",
			"export.copyTextUnsupported": "Copying text is not supported in this environment",
			"export.copyImageUnsupported": "Copying images is not supported in this environment; use \"Export as image\" instead",
			"export.pngFailed": "PNG generation failed",
			"export.copyImageFailed": "Failed to copy image: {message}. Try \"Export as image\" instead",
		});

		/** 当前宿主 locale 服务；未注入或旧宿主为 null 时回退内置中文词典。 */
		let localeService = null;
		let localeBound = null;

		function locateLocaleService(ctx) {
			try {
				const direct = ctx && ctx.locale;
				if (direct && typeof direct.register === "function") return direct;
			} catch {
				// 注入守卫可能拒绝读取：下方走 ctx.get 可选查取。
			}
			try {
				const viaGet = ctx && typeof ctx.get === "function" ? ctx.get("locale") : null;
				if (viaGet && typeof viaGet.register === "function") return viaGet;
			} catch {
				// 服务不可用：回退内置词典。
			}
			return null;
		}

		function bindLocaleService(service) {
			localeService = service || null;
			localeBound = null;
			if (!localeService || typeof localeService.bind !== "function") return;
			try {
				const bound = localeService.bind(LOCALE_NS);
				if (typeof bound === "function") localeBound = bound;
			} catch {
				// bind 失败（旧宿主形态）：t() 走内置词典回退。
			}
		}

		/** locale 快照 revision：MindmapSidebarTab（非 slot 渲染）据此实时跟随语言切换。 */
		function localeRevision() {
			try {
				if (!localeService || typeof localeService.getSnapshot !== "function") return 0;
				const snapshot = localeService.getSnapshot();
				if (!snapshot) return 0;
				if (typeof snapshot.revision === "number") return snapshot.revision;
				// 旧实现没有 revision 时退回 active：语言变化仍能触发重渲染。
				return typeof snapshot.active === "string" ? snapshot.active : 0;
			} catch {
				return 0;
			}
		}

		function subscribeLocale(listener) {
			if (!localeService || typeof localeService.subscribe !== "function") return () => {};
			try {
				const off = localeService.subscribe(listener);
				return typeof off === "function" ? off : () => {};
			} catch {
				return () => {};
			}
		}

		function activeLocaleId() {
			try {
				if (!localeService || typeof localeService.getSnapshot !== "function") return "";
				const snapshot = localeService.getSnapshot();
				return snapshot && typeof snapshot.active === "string" ? snapshot.active : "";
			} catch {
				return "";
			}
		}

		function fallbackLocaleDict() {
			// 无 locale 服务（旧宿主/测试桩）：固定回退中文基线词典。
			if (!localeService) return LOCALE_ZH;
			// 有其他语言但没有对应词典时，按 DSH 的回退链落到 en。
			return activeLocaleId().toLowerCase().startsWith("zh") ? LOCALE_ZH : LOCALE_EN;
		}

		function interpolateLocale(template, params) {
			if (!params) return template;
			return String(template).replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
		}

		/**
		 * 命名空间 dsh-mindmap 的翻译入口。优先用 DSH locale 服务的绑定翻译
		 * （读当前语言，词典由 register 注入）；服务缺失或未命中时回落内置词典。
		 */
		function t(key, params) {
			if (localeBound) {
				try {
					const value = localeBound(key, params);
					if (typeof value === "string" && value !== key) return value;
				} catch {
					// 绑定翻译异常：走内置回退。
				}
			}
			const dict = fallbackLocaleDict();
			const template = dict[key] !== undefined ? dict[key] : LOCALE_ZH[key];
			if (template === undefined) return key;
			return interpolateLocale(template, params);
		}

		/**
		 * apply 时调用：注册 zh/en 词典并绑定翻译。ctx.effect 可用时把注销
		 * 挂到插件生命周期；locale 不可用或注册异常只回退中文词典，不阻止激活。
		 */
		function registerLocaleDictionaries(ctx) {
			const service = locateLocaleService(ctx);
			bindLocaleService(service);
			if (!service) return () => {};
			const run = () => {
				let dispose = null;
				try {
					const result = service.register(LOCALE_NS, { zh: LOCALE_ZH, en: LOCALE_EN });
					if (typeof result === "function") dispose = result;
				} catch (error) {
					if (typeof console !== "undefined" && console && typeof console.warn === "function") {
						console.warn("[dsh-mindmap] locale dictionary registration failed; using built-in fallback:", error);
					}
				}
				return () => {
					if (typeof dispose === "function") {
						try { dispose(); } catch { /* 已注销 */ }
					}
					if (localeService === service) bindLocaleService(null);
				};
			};
			if (typeof ctx.effect === "function") {
				try {
					const result = ctx.effect(run, "dsh-mindmap: locale dictionaries");
					if (typeof result === "function") return result;
					return () => {};
				} catch {
					// effect 不可用：直接执行，避免 locale 注册被吞。
				}
			}
			try {
				const dispose = run();
				return typeof dispose === "function" ? dispose : () => {};
			} catch {
				return () => {};
			}
		}
		//#endregion

		//#region 皮肤层：令牌注册表 + 回退链 + 节点样式解析（002 规范 §7/§5）
		/**
		 * 令牌注册表（002 §7.2）：只登记实际被消费的令牌。
		 * default 一律给安全值（多数跟随宿主 --dsw-alias-* 变量，面板亮暗自动跟随）；
		 * fallback 为可选回退令牌名（回退链：专用 → 通用 → 默认）。
		 */
		const TOKEN_REGISTRY = {
			"color.surface.default": { default: "var(--dsw-alias-bg-layer-3)" },
			"color.surface.root": { default: "var(--dsw-alias-bg-module-platform, #eef2ff)", fallback: "color.surface.default" },
			"color.surface.code": { default: "var(--dsw-alias-fill-tsp-secondary)", fallback: "color.surface.default" },
			"color.surface.quote": { default: "var(--dsw-alias-bg-layer-3)", fallback: "color.surface.default" },
			"color.surface.table": { default: "var(--dsw-alias-bg-layer-3)", fallback: "color.surface.default" },
			"color.border.default": { default: "var(--dsw-alias-border-l2)" },
			"color.border.strong": { default: "var(--dsw-alias-border-l2-darkmode-thin, #b9c0cc)", fallback: "color.border.default" },
			"color.border.subtle": { default: "var(--dsw-alias-border-l2)", fallback: "color.border.default" },
			"color.border.root": { default: "var(--dsw-alias-border-l2-darkmode-thin, #b9c0cc)", fallback: "color.border.strong" },
			"color.text.primary": { default: "var(--dsw-alias-label-primary)" },
			"color.text.muted": { default: "var(--dsw-alias-label-tertiary)" },
			// 强调色族：默认值 = 海洋蓝（默认主题），各主题以覆写表换肤。
			"color.accent.root": { default: "#3b5bdb" },
			"color.accent.heading.strong": { default: "#3b5bdb", fallback: "color.accent.root" },
			"color.accent.heading.medium": { default: "#5c7cfa", fallback: "color.accent.heading.strong" },
			"color.accent.heading.subtle": { default: "#91a7ff", fallback: "color.accent.heading.medium" },
			"color.accent.code": { default: "#3b5bdb", fallback: "color.accent.root" },
			"color.accent.quote": { default: "#5c7cfa", fallback: "color.accent.heading.medium" },
			"color.state.selected": { default: "var(--dsw-alias-state-business-primary)" },
			// 035 搜索命中：普通命中用品牌色浅色调（tertiary）描边，活动命中共用
			// 选中环主色（primary）——同色系靠层数/宽度分强度，主题换肤自动跟随。
			"color.state.match": { default: "var(--dsw-alias-state-business-tertiary)" },
			"color.state.hovered": { default: "var(--dsw-alias-interactive-bg-hover)" },
			"connector.color": { default: "var(--dsw-alias-border-l2)", fallback: "color.border.default" },
			"connector.width": { default: 1.5 },
			"shape.radius.node": { default: 10 },
			"effect.shadow.default": { default: "0 1px 2px rgba(16,24,40,0.04)" },
			"effect.shadow.hovered": { default: "0 4px 12px rgba(16,24,40,0.10)", fallback: "effect.shadow.default" },
		};

		/**
		 * 颜色主题 = 令牌覆写表（002 §7.1）：三主题只覆写强调色族与根盒表面/描边，
		 * 其余令牌走注册表默认值。持久化格式（设置里的名字）不变。
		 */
		const COLOR_THEMES = {
			ocean: {
				"color.accent.root": "#3b5bdb",
				"color.accent.heading.strong": "#3b5bdb",
				"color.accent.heading.medium": "#5c7cfa",
				"color.accent.heading.subtle": "#91a7ff",
				"color.accent.code": "#3b5bdb",
				"color.accent.quote": "#5c7cfa",
				"color.surface.root": "rgba(59,91,219,0.10)",
				"color.border.root": "rgba(59,91,219,0.45)",
			},
			sunset: {
				"color.accent.root": "#d96b2a",
				"color.accent.heading.strong": "#d96b2a",
				"color.accent.heading.medium": "#e8834a",
				"color.accent.heading.subtle": "#f2a26d",
				"color.accent.code": "#d96b2a",
				"color.accent.quote": "#e8834a",
				"color.surface.root": "rgba(232,110,52,0.10)",
				"color.border.root": "rgba(232,110,52,0.45)",
			},
			forest: {
				"color.accent.root": "#2a9d68",
				"color.accent.heading.strong": "#2a9d68",
				"color.accent.heading.medium": "#3db57f",
				"color.accent.heading.subtle": "#6fcf9f",
				"color.accent.code": "#2a9d68",
				"color.accent.quote": "#3db57f",
				"color.surface.root": "rgba(42,157,104,0.10)",
				"color.border.root": "rgba(42,157,104,0.45)",
			},
		};

		/**
		 * 令牌解析（002 §7.4）：先沿回退链逐跳找主题覆写（全链优先），
		 * 命中即返；全链无覆写再取登记默认值（同样沿链找第一个可用默认）。
		 * 这样主题只覆写上级令牌时下级自动跟随（如只覆写 heading.strong
		 * 时 medium/subtle 也随之换色）。未登记令牌返回 null（纯函数）。
		 */
		function resolveToken(name, overrides) {
			let current = name;
			for (let hop = 0; current && hop < 8; hop++) {
				const entry = TOKEN_REGISTRY[current];
				if (!entry) break;
				if (overrides && Object.prototype.hasOwnProperty.call(overrides, current) && overrides[current] != null) {
					return overrides[current];
				}
				current = entry.fallback;
			}
			current = name;
			for (let hop = 0; current && hop < 8; hop++) {
				const entry = TOKEN_REGISTRY[current];
				if (!entry) return null;
				if (entry.default != null) return entry.default;
				current = entry.fallback;
			}
			return null;
		}

		/**
		 * 布局方向：树向哪个方向生长。horizontal = 根在左、子节点向右分层
		 *（历史行为，默认）；vertical = 根在顶、子节点向下分层（组织结构图形态）。
		 * 归一化刻意收得很紧——未知值一律回落 horizontal，旧设置读不到时行为不变。
		 */
		function normalizeLayoutDirection(value) {
			return value === "vertical" ? "vertical" : "horizontal";
		}

		/** 该主题是否纵向布局（渲染与导出共用同一判据，避免两处各写一遍）。 */
		function isVerticalLayout(theme) {
			return normalizeLayoutDirection(theme && theme.layoutDirection) === "vertical";
		}

		/**
		 * 节点样式解析（002 §5 语义配方 + §6 状态）：纯函数，同输入同输出。
		 * 输入 = 节点语义身份（kind / 标题级别）+ 交互状态 + 主题覆写表；
		 * 输出 = 可直接铺进节点盒 style 的外观属性（骨架属性不在其中）。
		 */
		function resolveNodeStyle(node, options) {
			const opts = options || {};
			const overrides = COLOR_THEMES[opts.colorTheme] || COLOR_THEMES.ocean;
			const kind = node && node.kind;
			const level = node && node.data && node.data.level;
			const states = opts.states || {};
			const radius = opts.cardStyle === "square" ? 0 : resolveToken("shape.radius.node", overrides);
			const style = {
				borderRadius: radius,
				background: resolveToken("color.surface.default", overrides),
				border: `1px solid ${resolveToken("color.border.default", overrides)}`,
				color: resolveToken("color.text.primary", overrides),
				boxShadow: resolveToken("effect.shadow.default", overrides),
			};
			if (kind === "root") {
				style.background = resolveToken("color.surface.root", overrides);
				style.border = `1px solid ${resolveToken("color.border.root", overrides)}`;
				style.color = resolveToken("color.accent.root", overrides);
				style.fontWeight = 700;
				style.fontSize = "14px";
			} else if (kind === "heading") {
				// §5.2：H1-H2 强 / H3-H4 中 / H5-H6 弱。
				const tier = level <= 2 ? "strong" : level <= 4 ? "medium" : "subtle";
				style.color = resolveToken(`color.accent.heading.${tier}`, overrides);
				style.fontWeight = 600;
			} else if (kind === "code") {
				style.background = resolveToken("color.surface.code", overrides);
				style.fontFamily = "Menlo, monospace";
				// 不再比正文小一号：整块画布共用一个 CSS zoom，任何小于基准字号的
				// 节点文字都会把「有效字号 ≥12px」的适配下限承诺打破（12px 实际落在 ~11.1px）。
			} else if (kind === "quote") {
				style.background = resolveToken("color.surface.quote", overrides);
				style.border = `1px solid ${resolveToken("color.border.subtle", overrides)}`;
				style.borderLeft = `3px solid ${resolveToken("color.accent.quote", overrides)}`;
			} else if (kind === "table") {
				style.background = resolveToken("color.surface.table", overrides);
				style.border = `1px solid ${resolveToken("color.border.subtle", overrides)}`;
			} else if (kind === "placeholder") {
				style.background = "none";
				style.border = `1px dashed ${resolveToken("color.border.default", overrides)}`;
				style.color = resolveToken("color.text.muted", overrides);
				style.boxShadow = "none";
			}
			// §6 状态叠加：hovered 抬升阴影；selected 强调环优先（两者并存时环在外）。
			if (states.hovered && kind !== "placeholder") {
				style.boxShadow = resolveToken("effect.shadow.hovered", overrides);
			}
			// 035 搜索命中态：普通命中 = 浅色调 2px 描边环；活动命中 = 主色描边 +
			// 3px 外扩阴影（双层强调）。outline 不占布局，相邻盒间隙（8px）内放得下。
			// 置于 selected 之前——选中环仍是最高优先级，两者并存时各自可见。
			if (states.matched && !states.matchActive) {
				style.outline = `2px solid ${resolveToken("color.state.match", overrides)}`;
				style.outlineOffset = 1;
			}
			if (states.matchActive) {
				const ring = resolveToken("color.state.selected", overrides);
				style.outline = `2px solid ${ring}`;
				style.outlineOffset = 2;
				style.boxShadow = `0 0 0 3px ${ring}${style.boxShadow && style.boxShadow !== "none" ? `, ${style.boxShadow}` : ""}`;
			}
			if (states.selected) {
				const ring = resolveToken("color.state.selected", overrides);
				style.boxShadow = `0 0 0 2px ${ring}${style.boxShadow && style.boxShadow !== "none" ? `, ${style.boxShadow}` : ""}`;
			}
			return style;
		}

		/**
		 * 导出静态亮色快照：导出 SVG 走 data-URL，宿主 CSS 变量在那里不可解析，
		 * 只能带静态十六进制色。按主题名取强调色族（未知名回落海洋蓝）。
		 */
		function exportPalette(name) {
			const theme = COLOR_THEMES[name] || COLOR_THEMES.ocean;
			return {
				rootBg: "#eef2ff",
				rootBorder: theme["color.accent.root"] || "#7c8cf8",
				rootText: theme["color.accent.heading.strong"] || "#2f3ab2",
				heading: theme["color.accent.heading.strong"] || "#3b5bdb",
				quote: theme["color.accent.quote"] || "#5c7cfa",
				surface: "#f6f7f9",
				surfaceCode: "#f5f2ea",
				border: "#d4d9e0",
				borderSubtle: "#e2e6eb",
				connector: "#c8cdd6",
				text: "#1f2430",
				muted: "#9aa2b1",
				canvasBg: "#ffffff",
			};
		}
		//#endregion

		// 015 设置变更总线：设置面板保存成功后 bump；脑图面板订阅 stamp 重读主题。
		// 面板组件常驻不卸载，open 不变时不会自行重读——靠总线驱动
		// （闭包实现，不依赖 this）。
		const settingsBus = (() => {
			let stamp = 0;
			const listeners = new Set();
			return {
				get: () => stamp,
				bump() {
					stamp += 1;
					for (const fn of listeners) fn(stamp);
				},
				subscribe(fn) {
					listeners.add(fn);
					return () => {
						listeners.delete(fn);
					};
				},
			};
		})();

		//#region markdown → 脑图树（零依赖手写解析）
		/** 规范化节点内容用于稳定 ID：折叠空白、截断到 60 字符（MarkGrove 同款）。 */
		function normalizeForId(text) {
			return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
		}

		/**
		 * 稳定 ID 工厂：按「父结构路径 | 类型 | 规范化内容」计同名出现序，
		 * 路径+内容哈希成紧凑 id。位置漂移（前插/后插兄弟）不改变既有 id。
		 * 每次解析新建工厂（出现序计数器按次重置）。
		 */
		function createIdFactory() {
			const counters = new Map();
			return function structuralId(kind, content, parentPath) {
				const normalized = normalizeForId(content);
				const key = `${parentPath}|${kind}|${normalized}`;
				const idx = counters.get(key) || 0;
				counters.set(key, idx + 1);
				const path = parentPath ? `${parentPath}/${kind}-${idx}` : `${kind}-${idx}`;
				let hash = 0;
				const full = `${path}:${normalized}`;
				for (let i = 0; i < full.length; i++) {
					hash = ((hash << 5) - hash + full.charCodeAt(i)) | 0;
				}
				return `s${Math.abs(hash).toString(36)}`;
			};
		}

		// 表格网格会按分隔行补齐，单独限额以防小体积输入膨胀成海量单元格。
		const MAX_TABLE_COLUMNS = 100;
		const MAX_TABLE_ROWS = 1000;
		const MAX_TABLE_CELLS = 10000;
		// 引用块递归深度上限：一行内海量 > 逐层剥前缀递归（实测 2000 层即栈溢出），
		// 超限后剩余引用标记按普通段落文本处理——病理内容不炸面板，树始终可解析。
		const MAX_QUOTE_DEPTH = 32;
		// 链接 URL 允许一层括号嵌套（维基式 (bar)）：配平的 () 属于 URL，未配平则整体不命中。
		// 四处共用（render INLINE_PATTERN / 此处 hasInlineFormat / export 剥离 / render 切片契约），
		// 任一处亲缘度被改歪，drift guard 测试即断言失败。JS 正则字面量不支持插值，
		// 故抽成字符串片段，各处用 new RegExp 拼接——source 经脚本验证与原字面量逐字符一致。
		const LINK_URL = "(?:[^()]|\\([^()]*\\))*";

		/** 缩进宽度：tab 按 4 空格折算。 */
		function indentWidth(raw) {
			let width = 0;
			for (const ch of raw) width += ch === "\t" ? 4 : 1;
			return width;
		}
		
		//#region 019 块概念（骨架/血肉/皮肤 的血肉层，规范源：MarkGrove/_arch/003）
		/**
		 * 行内格式检测（003 §3 拆分判据）：粗体/斜体/删除线/行内代码/链接/图片
		 * 都是行内格式——永不拆子节点，只影响块内渲染；含任一即判为 md 块，
		 * 否则是 text 块。
		 */
		function hasInlineFormat(text) {
			// 链接 URL 的嵌套括号亲缘度见 LINK_URL（与 render.js / export.js 四处同源）。
			return new RegExp(
				"(\\*\\*[^*]+\\*\\*)" +
				"|(\\*[^*\\s][^*]*\\*)" +
				"|(~~[^~]+~~)" +
				"|(`[^`]+`)" +
				"|(!?\\[[^\\]]*\\]\\(" + LINK_URL + "\\))"
			).test(String(text ?? ""));
		}
		
		/** 表格分隔行：由 | - : 空白组成且至少含一个 -。 */
		function isTableSeparator(line) {
			const t = String(line ?? "").trim();
			return /^[|:\s-]+$/.test(t) && t.includes("-");
		}
		
		/** 表格行 → 单元格数组（去首尾空段，保留中间空单元格）。
		 * 支持 GFM 转义：`\|` 是字面竖线（占位符避位，剥标记后还原），不切单元格；
		 * `\\|` 则是已转义的反斜杠 + 真分隔符，照常切开。 */
		function parseTableRow(line) {
			return String(line ?? "").trim()
				.replace(/^\|/, "").replace(/\|$/, "")
				.replace(/(?<!\\)((?:\\\\)*)\\\|/g, "$1\u0000")
				.split("|")
				.map((c) => c.replace(/\u0000/g, "|").trim());
		}

		/**
		 * 020 复制全文（右键菜单）：单节点自身内容的完整文本。代码块取围栏全文；
		 * 表格块按 Markdown 源码形态输出完整网格；其余块取原文（data.raw 优先，
		 * 引用块 raw = 整块引用源码；无 raw 时回退 topic）。
		 */
		function nodeFullText(node) {
			if (!node) return "";
			const data = node.data || {};
			if (node.kind === "code") return data.code || node.topic || "";
			if (node.kind === "table" && Array.isArray(data.rows) && data.rows.length > 0) {
				// data.rows 不含分隔行（解析时剔除）；复制时补回，粘回 Markdown 仍是合法表格。
				const escapeCell = (cell) => String(cell ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
				const lines = data.rows.map((row) => `| ${row.map(escapeCell).join(" | ")} |`);
				// 只要有表头就补分隔行（含表头-only 表格）——粘回 Markdown 仍是合法表格。
				if (data.rows.length >= 1) lines.splice(1, 0, `| ${data.rows[0].map(() => "---").join(" | ")} |`);
				return lines.join("\n");
			}
			return data.raw || node.topic || "";
		}

		// 037 节点焦点上下文：空节点必须保留在路径里，不能被当成缺失节点。
		const EMPTY_NODE_MARKER = "（这是一个空节点，节点客观存在，但节点容器内没有内容）";
		const PATH_SEPARATOR = " >>> ";

		/** 路径展示专用转义：不改节点原文，只避免分段包裹符破坏定位边界。 */
		function escapePathSegment(text) {
			return String(text ?? "")
				.replace(/\r?\n/g, " ")
				.replace(/【/g, "〔")
				.replace(/】/g, "〕");
		}

		/** 节点在路径中的显示段；空 topic 用明确的空节点语义占位。 */
		function nodePathLabel(node) {
			const topic = String((node && node.topic) ?? "").trim();
			return `【${escapePathSegment(topic || EMPTY_NODE_MARKER)}】`;
		}

		/** 找到根到目标节点的路径；目标不在当前树时退回目标自身，避免丢失焦点。 */
		function nodePathTo(root, target) {
			if (!target) return [];
			const targetId = target.id;
			const path = [];
			const visit = (node) => {
				if (!node) return false;
				path.push(node);
				if (node === target || (targetId != null && node.id === targetId)) return true;
				for (const child of node.children || []) {
					if (visit(child)) return true;
				}
				path.pop();
				return false;
			};
			if (visit(root)) return path;
			return [target];
		}

		/** 复制节点路径：根到当前节点的单行纯文本，不加聊天协议或展开子树。 */
		function nodePathText(root, target) {
			return nodePathTo(root, target).map((node) => {
				const label = String(node.topic ?? "").replace(/\s+/g, " ").trim();
				return label || EMPTY_NODE_MARKER;
			}).join("--->");
		}

		/**
		 * 037 复制节点及子节点为文本：每个节点一行，每层 2 个半角空格。
		 * 多行节点内容的每一行都带同一层级前缀，空节点用明确标记保留其存在性。
		 */
		function nodeTreeText(root) {
			if (!root) return "";
			const lines = [];
			const visit = (node, depth) => {
				const prefix = " ".repeat(Math.max(0, depth) * 2);
				const own = String(nodeFullText(node) || "");
				const body = own || EMPTY_NODE_MARKER;
				for (const line of body.split(/\r?\n/)) lines.push(`${prefix}${line}`);
				for (const child of node.children || []) visit(child, depth + 1);
			};
			visit(root, 0);
			return lines.join("\n");
		}

		/**
		 * 037 围绕节点聊天：只发送当前节点自身与根→当前节点路径，绝不展开子树。
		 * 末尾协议要求模型完成一次短握手后等待用户继续，不让模型先复述上下文。
		 */
		function nodeFocusPrompt(root, target) {
			if (!target) return "";
			const path = nodePathTo(root, target).map(nodePathLabel).join(PATH_SEPARATOR);
			const own = String(nodeFullText(target) || "") || EMPTY_NODE_MARKER;
			return [
				"【插件功能声明】",
				"你正在接收的是思维脑图插件发起的一次“节点焦点对齐”请求。",
				"这是插件功能的一部分，不是用户普通聊天内容。",
				"",
				"【功能意图】",
				"用户在思维脑图中选中了一个节点。插件现在要把你的注意力定位到这个节点上，后续对话将围绕这个节点继续进行。",
				"",
				"【定位路径】",
				"以下路径表示从根节点到当前选中节点的完整父子关系；每个节点用【】包裹，使用“>>>”表示向下定位：",
				path,
				"",
				"【当前选中节点内容】",
				own,
				"",
				"【范围限制】",
				"本次只提供当前选中节点及其定位路径，不展开当前节点的子节点、孙子节点或其他下级内容。",
				"",
				"【严格回复协议】",
				"如果你已经理解上述插件功能意图和定位路径，你的下一条回复必须且只能是下面这一句话：",
				"已理解和对齐您选中的节点，我们开始聊吧~",
				"不得输出任何其他字符，不得添加解释、前缀、后缀、Markdown、表情或其他句子。回复完这句话后，等待用户继续提问。",
			].join("\n");
		}
		//#endregion
		
		/**
		 * markdown → 脑图树。根节点 topic = 文档名（rootTitle，由调用方从文件路径
		 * 推导——001 决策 2：根节点标题 = markdown 文档名）。
		 * 节点 kind：root / heading / list / placeholder / code / text / md / quote / table。
		 * 019 块概念：段落升格为节点（含行内格式 → md 块，否则 text 块，原文存
		 * data.raw）；引用块聚合为 quote 节点（首段提升为自身内容，其余成子节点）；
		 * 连续 | 行解析为 table 节点（data.rows 全量保留，单元格不拆）。
		 */
		function parseMarkdownToTree(markdown, rootTitle) {
			const idOf = createIdFactory();
			const root = {
				id: "root",
				kind: "root",
				topic: String(rootTitle ?? "").trim() || "脑图",
				children: [],
				data: {},
			};
			// 根标题回声标记：记录文档常以文件名作首行 H1（如 "# 002-spike结论.md"），
			// 而根节点标题就是文件名——首个顶层 H1 与根标题一致（或仅多 .md 后缀）
			// 时并入根节点，避免标题显示两次。只有顶层 H1 参与回声：H2 等低级标题
			// 不消耗名额，引用块递归（echoRoot=false）也不触碰本标记。
			let firstTopH1Seen = false;
			const lines = String(markdown ?? "").split(/\r?\n/);
		
			let start = 0;
			// 跳过 YAML frontmatter（--- ... ---）：找不到闭合行说明不是
			// frontmatter（如以水平线开头的合法文档），回退普通解析，
			// 否则整篇会被吞成空树。
			if (lines.length > 0 && /^\s*---\s*$/.test(lines[0])) {
				for (start = 1; start < lines.length; start++) {
					if (/^\s*---\s*$/.test(lines[start])) {
						start += 1;
						break;
					}
				}
				if (start >= lines.length) start = 0;
			}
		
			/**
			 * 块级解析循环（标题/列表/代码/引用/表格/段落）。引用块内容递归走本函数，
			 * echoRoot=false 时不参与根标题回声。节点挂入 container（顶层 = root.children）。
			 */
			function parseBlockLines(container, lineList, echoRoot, depth) {
				const quoteDepth = depth || 0;
				const headingStack = [];
				let listStack = [];
				const parentRec = () => (headingStack.length ? headingStack[headingStack.length - 1] : null);
				const parentPathOf = () => {
					if (listStack.length) return listStack[listStack.length - 1].path;
					const h = parentRec();
					return h ? h.path : "";
				};
				const parentNode = () => {
					if (listStack.length) return listStack[listStack.length - 1].node;
					const h = parentRec();
					return h ? h.node : null;
				};
				const appendNode = (node) => {
					const p = parentNode();
					(p ? p.children : container).push(node);
				};
		
				let paraBuffer = [];
				// 019 段落升格：段落不再塞 description，自己成为 text/md 块节点。
				const flushParagraph = () => {
					if (paraBuffer.length === 0) return;
					const text = paraBuffer.join(" ");
					paraBuffer = [];
					const kind = hasInlineFormat(text) ? "md" : "text";
					appendNode({
						id: idOf(kind, text, parentPathOf()),
						kind,
						topic: text,
						children: [],
						data: { raw: text },
					});
				};
		
				for (let i = 0; i < lineList.length; i++) {
					const line = lineList[i];
		
					// 围栏代码块：整块成为一个叶节点，标题 = [语言] 首行摘要（盒内紧凑，
					// 悬停浮层看全文——003 §5.3；data.code 全量保存）。
					// GFM：闭合围栏须同字符且不少于开启长度——``` 块里的 ~~~、
					// ```` 块里的 ``` 都是代码内容，不是围栏。
					const fence = /^\s*(`{3,}|~{3,})/.exec(line);
					if (fence) {
						flushParagraph();
						listStack = [];
						const lang = line.trim().slice(fence[1].length).trim();
						const fenceClose = new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`);
						const buf = [];
						for (i += 1; i < lineList.length && !fenceClose.test(lineList[i]); i++) buf.push(lineList[i]);
						const code = buf.join("\n");
						const firstLine = (code.split("\n")[0] || "").trim();
						const summary = firstLine.length > 40 ? `${firstLine.slice(0, 40)}…` : firstLine;
						appendNode({
							id: idOf("code", code, parentPathOf()),
							kind: "code",
							topic: `[${lang || "code"}] ${summary}`,
							children: [],
							data: { lang, code, firstLine: firstLine || undefined },
						});
						continue;
					}
		
					// ATX 标题：按层级入栈挂树（H1 挂根、H2 挂前一个 H1……）。
					const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
					if (heading) {
						flushParagraph();
						listStack = [];
						const level = heading[1].length;
						const text = heading[2].trim() || "（无标题）";
						// 首个顶层 H1 与根标题一致（或仅多 .md 后缀）→ 并入根节点，不另建节点。
						// 名额只属于顶层 H1：低级标题先行、引用块内出现标题都不影响回声。
						if (echoRoot && level === 1) {
							if (!firstTopH1Seen && (text === root.topic || text === `${root.topic}.md`)) {
								firstTopH1Seen = true;
								continue;
							}
							firstTopH1Seen = true;
						}
						while (headingStack.length > 0 && headingStack[headingStack.length - 1].level >= level) headingStack.pop();
						const basePath = parentRec() ? parentRec().path : "";
						const node = {
							id: idOf("heading", text, basePath),
							kind: "heading",
							topic: text,
							children: [],
							data: { level },
						};
						appendNode(node);
						headingStack.push({ level, node, path: `${basePath}/h${level}-${node.id}` });
						continue;
					}
		
					// 水平分隔线：线性视觉脚手架，跳过。
					if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
						flushParagraph();
						continue;
					}
		
					// 列表项：缩进决定层级（约定每级 2 空格，tab=4）；空项=占位节点。
					const listItem = /^(\s*)([-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
					const listEmpty = /^(\s*)([-*+]|(\d+)[.)])\s*$/.exec(line);
					if (listItem || listEmpty) {
						flushParagraph();
						const m = listItem || listEmpty;
						const indent = indentWidth(m[1]);
						const text = listItem ? m[4].trim() : "";
						const ordered = m[3] !== undefined;
						while (listStack.length > 0 && listStack[listStack.length - 1].indent >= indent) listStack.pop();
						const topic = ordered && listItem ? `${m[3]}. ${text}` : text;
						const node = text === ""
							? { id: idOf("list", "", parentPathOf()), kind: "placeholder", topic: "", children: [], data: {} }
							: { id: idOf("list", topic, parentPathOf()), kind: "list", topic, children: [], data: ordered ? { ordered: true } : {} };
						appendNode(node);
						listStack.push({ indent, node, path: `${parentPathOf()}/${node.id}` });
						continue;
					}
		
					// 019 表格块：连续 | 行且第二行为分隔行 → table 节点（003 §5.5，
					// data.rows 全量保留，单元格不拆子节点）。不满足分隔行条件的 | 行
					// 按普通段落处理。
					if (/^\s*\|/.test(line) && i + 1 < lineList.length && isTableSeparator(lineList[i + 1])) {
						const rows = [];
						let truncated = false;
						let j = i;
						for (; j < lineList.length && /^\s*\|/.test(lineList[j]); j++) {
							if (rows.length < MAX_TABLE_ROWS) rows.push(lineList[j]);
							else truncated = true;
						}
						if (rows.length >= 2) {
							flushParagraph();
							listStack = [];
							i = j - 1;
							// GFM 对齐契约：列数钉死在分隔行。表头与数据行同等待遇：
							// 少列补空、多列截断——未转义竖线切碎的行顶多内容错位，网格永不参差。
							const detectedCols = parseTableRow(rows[1]).length;
							const cols = Math.min(detectedCols, MAX_TABLE_COLUMNS);
							if (detectedCols > cols) truncated = true;
							const maxRows = Math.min(rows.length, Math.max(2, Math.floor(MAX_TABLE_CELLS / cols)));
							if (rows.length > maxRows) truncated = true;
							const visibleRows = rows.slice(0, maxRows);
							const toCols = (cells) => {
								if (cells.length >= cols) return cells.slice(0, cols);
								return cells.concat(new Array(cols - cells.length).fill(""));
							};
							const header = toCols(parseTableRow(visibleRows[0]));
							const body = visibleRows.slice(2).map((row) => toCols(parseTableRow(row)));
							const tableRows = [header].concat(body);
							appendNode({
								id: idOf("table", tableRows.map((r) => r.join("\u0001")).join("\u0002"), parentPathOf()),
								kind: "table",
								topic: truncated ? `${tableRows.length}×${cols} 表格（已截断）` : `${tableRows.length}×${cols} 表格`,
								children: [],
								data: { rows: tableRows, truncated },
							});
							continue;
						}
						// 非表格：落入下方段落缓冲。
					}
		
					// 019 引用块：连续 > 行聚合为 quote 节点（003 §5.4）。去 > 前缀后
						// 递归走同一套块规则；首个 text/md 段提升为自身内容（001 §3.1），
						// 其余内容成为子节点。
					if (/^\s*>/.test(line)) {
						// 深度上限见 MAX_QUOTE_DEPTH：超限后剩余 > 前缀按字面文本处理，不再递归。
						if (quoteDepth >= MAX_QUOTE_DEPTH) {
							paraBuffer.push(line.trim());
							continue;
						}
						flushParagraph();
						listStack = [];
						const inner = [];
						let j = i;
						for (; j < lineList.length && /^\s*>/.test(lineList[j]); j++) inner.push(lineList[j].replace(/^\s*>\s?/, ""));
						i = j - 1;
						const innerNodes = [];
						parseBlockLines(innerNodes, inner, false, quoteDepth + 1);
						let topic = "";
						const promoteIdx = innerNodes.findIndex((n) => n.kind === "text" || n.kind === "md");
						if (promoteIdx >= 0) {
							topic = innerNodes[promoteIdx].topic;
							innerNodes.splice(promoteIdx, 1);
						}
						appendNode({
							id: idOf("quote", topic || inner.join("\n"), parentPathOf()),
							kind: "quote",
							topic: topic || "（引用）",
							children: innerNodes,
							data: { raw: inner.join("\n") },
						});
						continue;
					}
		
					if (!line.trim()) {
						flushParagraph();
						continue;
					}
		
					paraBuffer.push(line.trim());
				}
				flushParagraph();
			}
		
			parseBlockLines(root.children, lines.slice(start), true);
		
			// 病理内容的兕底去重（MarkGrove 同款）：重复 id 追加序号。
			const seen = new Set();
			const dedupe = (node) => {
				if (seen.has(node.id)) {
					let k = 1;
					while (seen.has(`${node.id}-${k}`)) k++;
					node.id = `${node.id}-${k}`;
				}
				seen.add(node.id);
				for (const child of node.children) dedupe(child);
			};
			dedupe(root);
			return root;
		}

		/**
		 * 038 解析兜底：把 parseMarkdownToTree 包成「永不抛」的结果对。
		 * 病理内容或畸形入参（宿主给了非字符串）都不该炸掉整个面板；
		 * 出错时留痕（console.warn，供排查）+ 回传 error 让 UI 显示显式失败态——
		 * 旧版直接返回 null，渲染层随即静默走目录分支，tab 与内容自相矛盾且无迹可查。
		 * 调用方据 `error` 判定，不做静默降级。返回 { tree, error } 结果对。
		 */
		function parseTreeResult(content, rootTitle) {
			if (content === null || content === undefined) return { tree: null, error: null };
			try {
				return { tree: parseMarkdownToTree(content, rootTitle), error: null };
			} catch (error) {
				// 沙箱/宿主环境可能没有 console，防御后再留痕。
				if (typeof console !== "undefined" && console && typeof console.warn === "function") {
					console.warn("[dsh-mindmap] markdown 解析失败：", error);
				}
				return { tree: null, error: String((error && error.message) || error) };
			}
		}
		//#endregion

		//#region 018 生长动画：树 id 收集 + 渐显计划（纯函数，经 internals 供测试）
		/** 先序收集树的全部节点 id（含根）。 */
		function collectTreeIds(tree) {
			const ids = new Set();
			const walk = (node) => {
				if (!node) return;
				ids.add(node.id);
				for (const child of node.children || []) walk(child);
			};
			walk(tree);
			return ids;
		}

		/**
		 * 生长动画计划：广度优先（根→叶）收集「不在 prevIds 中」的节点，逐个错峰渐显。
		 * prevIds = null（首屏/切文档）= 全部节点含根；无新增/变化节点返回 null。
		 * 错峰步长按节点数压缩（总时长 = 末节点延迟 + duration ≤ budget，大图不拖沓）。
		 * 返回 {nodes: Map(id→delayMs), edges: Map(父id→最早新子节点的 delay), totalMs}。
		 */
		function planGrowthReveal(tree, prevIds, options) {
			if (!tree) return null;
			const { budgetMs = 2000, stepMs = 90, durationMs = 320 } = options || {};
			const fresh = [];
			const queue = [tree];
			for (let i = 0; i < queue.length; i++) {
				const node = queue[i];
				if (!prevIds || !prevIds.has(node.id)) fresh.push(node);
				for (const child of node.children || []) queue.push(child);
			}
			if (fresh.length === 0) return null;
			const step = fresh.length > 1
				? Math.min(stepMs, Math.floor(Math.max(0, budgetMs - durationMs) / (fresh.length - 1)))
				: 0;
			const nodes = new Map();
			const edges = new Map();
			fresh.forEach((node, index) => {
				nodes.set(node.id, index * step);
			});
			for (const node of queue) {
				let earliest = null;
				for (const child of node.children || []) {
					const delay = nodes.get(child.id);
					if (delay !== undefined && (earliest === null || delay < earliest)) earliest = delay;
				}
				if (earliest !== null) edges.set(node.id, earliest);
			}
			return { nodes, edges, totalMs: (fresh.length - 1) * step + durationMs };
		}
		//#endregion

		//#region 会话快照 → 文档集
		/** 取工具结果里 text 块拼接的文本。 */
		function resultTextOfBlocks(blocks) {
			return (blocks ?? []).filter((b) => b?.type === "text").map((b) => b.text).join("\n");
		}

		/** 从路径取文档名（去 .md）——根节点标题。 */
		function stemOf(path) {
			const base = String(path ?? "").split(/[\\/]/).pop() || "mindmap";
			return base.replace(/\.md$/i, "");
		}

		// 016 起 reduceDocuments 与 nodesFingerprint 共用（从函数体提升到模块层）。
		const MAX_SUBCALL_DEPTH = 100;

		/**
		 * 会话节点的结构指纹（016 可靠性加固）：数组长度 + 逐节点结构身份
		 * （kind / callId / call.name / isError / subCalls 数，递归子树，深度
		 * 上限与 reduceDocuments 一致）。只含结构身份、不含 content 文本——
		 * 流式 token 增长不改变指纹，只有新工具结果节点出现才变。
		 * 用作 useSession 的第二 selector 返回值：字符串按值比较，天然绕过
		 * 「store 原地改数组、引用不变」的相等短路，驱动面板重算快照。
		 */
		function nodesFingerprint(nodes) {
			if (!Array.isArray(nodes)) return "[]";
			const parts = [String(nodes.length)];
			const visit = (node, depth) => {
				if (!node || typeof node !== "object") {
					parts.push("·");
					return;
				}
				parts.push(
					String(node.kind ?? ""),
					String(node.callId ?? ""),
					String(node.call?.name ?? ""),
					node.isError ? "E" : "-",
				);
				const subCalls = Array.isArray(node.subCalls) ? node.subCalls : null;
				parts.push(String(subCalls ? subCalls.length : 0));
				if (subCalls && subCalls.length > 0 && depth < MAX_SUBCALL_DEPTH) {
					for (const subCall of subCalls) visit(subCall, depth + 1);
				}
			};
			for (const node of nodes) visit(node, 0);
			return parts.join("|");
		}

		/** 工具错误消息提取（016）：JSON 信封的 error/message 字段优先，回落原始文本。 */
		function extractErrorMessage(parsed, text) {
			if (parsed && typeof parsed === "object") {
				if (typeof parsed.error?.message === "string" && parsed.error.message) return parsed.error.message;
				if (typeof parsed.error === "string" && parsed.error) return parsed.error;
				if (typeof parsed.message === "string" && parsed.message) return parsed.message;
			}
			const raw = String(text ?? "").trim();
			return raw || "mindmap tool failed";
		}

		/** 缓存已完成工具结果的 JSON；仍逐事件重放，保留改名、错误和嵌套语义。 */
		function parsedToolResult(node, cache) {
			const texts = (node.content ?? []).filter((block) => block?.type === "text").map((block) => block.text);
			const previous = cache?.get(node);
			if (previous && previous.texts.length === texts.length && texts.every((text, i) => text === previous.texts[i])) return previous;
			const text = texts.join("\n");
			let parsed = null;
			try { parsed = JSON.parse(text); } catch { /* 错误结果允许纯文本。 */ }
			const result = { texts, text, parsed };
			cache?.set(node, result);
			return result;
		}

		function createDocumentReducer() {
			const cache = new WeakMap();
			return (nodes) => reduceDocuments(nodes, cache);
		}

		/**
		 * 重放会话快照里的 mindmap_* 工具结果，得到每个脑图文档的最新状态。
		 * nodes: ConversationSnapshot.nodes（ToolResultNode 含 call.name 与渲染后的
		 * content 文本块——host 的工具结果 JSON 就写在其中）。Code 等工具的结果
		 * 还可能把真实的 mindmap ToolResultNode 放在 subCalls 中，因此这里按事件
		 * 顺序递归重放整棵调用树。
		 * 返回文档集及最近一次 create/open 意图，用于驱动面板自动切换目标；
		 * latestActivePath（issue #4）= 最后一次 create/open/update 的文档，
		 * 作焦点同步的事件驱动比较基准——order 只反映首次出现顺序，不可比。
		 */
		// issue #4 焦点同步的事件驱动基准：这些 op 的成功结果代表 AI「最后正在
		// 打开/编辑」的文档。get 是纯读（模型常仅为回答问题而读），不算焦点，
		// 否则读一下另一颗脑图就会把面板的同步基准拽走。
		const ACTIVE_OPS = new Set(["create", "open", "update"]);

		function reduceDocuments(nodes, cache) {
			const byPath = Object.create(null);
			let order = [];
			let latestOpeningPath = null;
			let latestOpeningEventKey = null;
			// 最后一次 create/open/update 成功事件的文档路径（事件驱动焦点）。
			let latestActivePath = null;
			// 016 错误捕获（S2 成因）：isError / ok!==true 的 mindmap_* 结果不进
			// 文档集（语义不变），但记录为错误信号——errorByPath（可归因路径的
			// 最近错误）+ latestError（最近一次 mindmap 错误，含无路径归因的）。
			const errorByPath = Object.create(null);
			let latestError = null;
			const visited = new WeakSet();

			function replayNode(node, eventPath, depth) {
				if (!node || typeof node !== "object" || visited.has(node)) return;
				visited.add(node);

				if (node.kind === "tool-result") {
					const name = node.call?.name;
					if (typeof name === "string" && TOOL_NAMES.has(name)) {
						const { text, parsed } = parsedToolResult(node, cache);
						// callId 是实际调用的事件身份；eventPath 是无 callId 时按会话
						// 遍历顺序生成的稳定兜底，避免重复 open 被合并成一个事件。
						const callId = node.callId != null && String(node.callId)
							? node.callId
							: node.call?.callId;
						const eventKey = callId != null && String(callId)
							? `call:${String(callId)}`
							: `node:${eventPath}`;
						if (!node.isError && parsed && parsed.ok === true && typeof parsed.path === "string" && parsed.path) {
							const op = typeof parsed.op === "string" ? parsed.op : name;
							const renamedFrom = typeof parsed.renamedFrom === "string" ? parsed.renamedFrom : null;
							const previous = byPath[parsed.path];
							const renamedDocument = renamedFrom && renamedFrom !== parsed.path
								? byPath[renamedFrom]
								: null;
							const inheritedOpeningEventKey = renamedDocument?.openingEventKey
								?? previous?.openingEventKey
								?? (renamedFrom && latestOpeningPath === renamedFrom ? latestOpeningEventKey : null);

							// 根节点改名会删除旧路径键；若旧路径正是最近一次打开意图，
							// 同时迁移路径并保留原 openingEventKey，确保自动切换仍生效。
							if (renamedFrom && renamedFrom !== parsed.path && latestOpeningPath === renamedFrom) {
								latestOpeningPath = parsed.path;
								if (latestOpeningEventKey == null) latestOpeningEventKey = inheritedOpeningEventKey;
							}

							const openingEventKey = OPENING_OPS.has(op)
								? eventKey
								: inheritedOpeningEventKey;
							if (OPENING_OPS.has(op)) {
								latestOpeningPath = parsed.path;
								latestOpeningEventKey = eventKey;
							}
							// issue #4：update（含 renameRoot 的新路径）同样移动
							// 事件焦点——AI 编辑过谁，焦点就在谁。
							if (ACTIVE_OPS.has(op)) latestActivePath = parsed.path;
							if (renamedFrom && renamedDocument && renamedFrom !== parsed.path) {
								delete byPath[renamedFrom];
								order = order.filter((p) => p !== renamedFrom);
							}
							if (!byPath[parsed.path]) order.push(parsed.path);
							byPath[parsed.path] = {
								path: parsed.path,
								rootTitle: typeof parsed.rootTitle === "string" && parsed.rootTitle ? parsed.rootTitle : stemOf(parsed.path),
								content: typeof parsed.content === "string" ? parsed.content : "",
								revision: typeof parsed.revision === "string" ? parsed.revision : null,
								op,
								callId,
								eventKey,
								openingEventKey,
								// 013：rename 迁移后保留旧路径，供本地直读 tab 清理（mergeDocuments）。
								renamedFrom,
							};
							// 016：成功结果清除同路径历史错误（含 rename 旧路径）。
							delete errorByPath[parsed.path];
							if (renamedFrom && renamedFrom !== parsed.path) delete errorByPath[renamedFrom];
						} else if (node.isError || (parsed && typeof parsed === "object" && parsed.ok !== true)) {
							// 016 错误捕获：host 工具抛错时结果通常是纯文本（无 JSON 信封），
							// 有信封但 ok!==true 的同样收集。可归因路径的进 errorByPath；
							// latestError 恒记录最近一次——无路径错误由面板用「点击时刻
							// 基线」（errorEventKeys）归因到在途的打开请求。
							const errPath = parsed && typeof parsed === "object" && typeof parsed.path === "string" && parsed.path
								? parsed.path
								: null;
							const entry = {
								op: parsed && typeof parsed.op === "string" ? parsed.op : name,
								message: extractErrorMessage(parsed, text),
								callId,
								eventKey,
							};
							if (errPath) errorByPath[errPath] = entry;
							latestError = entry;
						}
					}
				}

				// 父级非 mindmap 工具不参与文档解析，但其 subCalls 仍是会话事件，
				// 必须继续深入；深度上限与 WeakSet 一起防止异常结构卡死。
				if (depth >= MAX_SUBCALL_DEPTH || !Array.isArray(node.subCalls)) return;
				for (const [subCallIndex, subCall] of node.subCalls.entries()) {
					replayNode(subCall, `${eventPath}.${subCallIndex}`, depth + 1);
				}
			}

			for (const [nodeIndex, node] of (Array.isArray(nodes) ? nodes : []).entries()) {
				replayNode(node, String(nodeIndex), 0);
			}
			return { order, byPath, latestOpeningPath, latestOpeningEventKey, latestActivePath, errorByPath, latestError };
		}

		/**
		 * 快照文档集（AI 工具结果）与本地直读文档集（read 路由即时打开）合并：
		 * - 快照覆盖占位；直读成功后保留磁盘内容，直到读取开始后的新工具结果到达；
		 * - 本地文档追加在快照 order 之后；
		 * - 快照里有 renamedFrom 指向某本地路径时，丢弃该本地条目（文件已改名）；
		 * - 016 大小写 fallback（S5 成因）：本地占位（op:"local"）与快照文档仅
		 *   大小写不一致时（macOS 大小写不敏感 FS 上，AI 回传的规范 path 与树
		 *   点击 key 不同），丢弃占位键、保留快照规范 path——加载态随之解除，
		 *   既有 auto-open / 焦点同步机制照常接管。
		 * 错误信号（errorByPath / latestError）原样透传，容缺（旧快照无此字段）。
		 */
		function mergeDocuments(snapshot, localDocs) {
			const snapByPath = (snapshot && snapshot.byPath) || {};
			const byPath = { ...localDocs, ...snapByPath };
			for (const [path, local] of Object.entries(localDocs)) {
				if (local?.op !== "local-read") continue;
				const snapshotDoc = snapByPath[path];
				if (!snapshotDoc || snapshotDoc.eventKey === local.snapshotEventKey) byPath[path] = local;
			}
			const dropped = new Set();
			for (const doc of Object.values(snapByPath)) {
				if (typeof doc.renamedFrom === "string" && doc.renamedFrom && localDocs[doc.renamedFrom]) {
					dropped.add(doc.renamedFrom);
				}
			}
			const snapPaths = Object.keys(snapByPath);
			for (const p of Object.keys(localDocs)) {
				if (snapByPath[p] || dropped.has(p)) continue;
				if (!localDocs[p] || localDocs[p].op !== "local") continue;
				const lower = p.toLowerCase();
				if (snapPaths.some((sp) => sp.toLowerCase() === lower)) dropped.add(p);
			}
			// 只删本地条目；若该路径同时是存活快照文档
			// （改名后又重建），快照保留，面板照常打开。
			for (const p of dropped) if (!snapByPath[p]) delete byPath[p];
			const order = [...(snapshot?.order ?? [])];
			for (const p of Object.keys(localDocs)) {
				if (!snapByPath[p] && !dropped.has(p)) order.push(p);
			}
			return {
				order,
				byPath,
				latestOpeningPath: snapshot?.latestOpeningPath ?? null,
				latestOpeningEventKey: snapshot?.latestOpeningEventKey ?? null,
				latestActivePath: snapshot?.latestActivePath ?? null,
				errorByPath: snapshot?.errorByPath ?? {},
				latestError: snapshot?.latestError ?? null,
			};
		}

		/**
		 * 找到本次快照需要自动展示的脑图路径。
		 * seenKeys 为 null 表示首次挂载：恢复历史会话最近一次 create/open；
		 * 否则只响应尚未消费的打开事件。
		 */
		function autoOpenTarget(snapshot, seenKeys) {
			if (!snapshot || !snapshot.latestOpeningPath || !snapshot.byPath?.[snapshot.latestOpeningPath]) return null;
			if (seenKeys === null) return snapshot.latestOpeningPath;
			const latest = snapshot.byPath[snapshot.latestOpeningPath];
			if (latest.openingEventKey && !seenKeys.has(latest.openingEventKey)) return snapshot.latestOpeningPath;
			let target = null;
			for (const p of snapshot.order ?? []) {
				const doc = snapshot.byPath[p];
				if (doc?.openingEventKey && !seenKeys.has(doc.openingEventKey)) target = p;
			}
			return target;
		}

		function openingEventKeys(snapshot) {
			return new Set((snapshot?.order ?? [])
				.map((p) => snapshot.byPath[p]?.openingEventKey)
				.filter((key) => key != null));
		}

		/**
		 * 找到可归因到某文档路径的错误（016 加载态恢复）：优先 errorByPath
		 * 精确匹配，其次小写全路径匹配（S5 同源）；sinceKeys（openMindmap
		 * 点击时刻的错误基线，见 errorEventKeys）提供时只认其后新出现的错误，
		 * 且无新路径错误时回落 latestError（无路径归因的最近错误）。
		 */
		function matchDocError(snapshot, path, sinceKeys) {
			if (!snapshot || typeof path !== "string" || !path) return null;
			const errors = snapshot.errorByPath ?? {};
			let matched = errors[path] ?? null;
			if (!matched) {
				const lower = path.toLowerCase();
				for (const key of Object.keys(errors)) {
					if (key.toLowerCase() === lower) {
						matched = errors[key];
						break;
					}
				}
			}
			if (sinceKeys) {
				if (matched && sinceKeys.has(matched.eventKey)) matched = null;
				const latest = snapshot.latestError ?? null;
				if (!matched && latest && !sinceKeys.has(latest.eventKey)) matched = latest;
			}
			return matched;
		}

		/** 当前快照的全部错误事件键（errorByPath + latestError），作「点击时刻基线」。 */
		function errorEventKeys(snapshot) {
			const keys = new Set();
			if (!snapshot) return keys;
			for (const entry of Object.values(snapshot.errorByPath ?? {})) {
				if (entry && entry.eventKey != null) keys.add(entry.eventKey);
			}
			const latest = snapshot.latestError;
			if (latest && latest.eventKey != null) keys.add(latest.eventKey);
			return keys;
		}
		//#endregion

		//#region 目录树 tab：懒加载节点表 → 可见行（013）
		/** 条目路径 → 相对工作目录（cwd 外/异常退回条目名）。 */
		function relPathWithin(cwd, path, fallbackName) {
			const base = String(cwd ?? "").replace(/[\\/]+$/, "").replace(/\\/g, "/");
			const s = String(path ?? "").replace(/\\/g, "/");
			if (!base) return fallbackName || s;
			if (s === base) return "";
			if (s.startsWith(`${base}/`)) return s.slice(base.length + 1);
			return fallbackName || s;
		}

		/**
		 * 把懒加载节点表压成可见行列表（先序遍历）。
		 * nodes: { path → {path, name, parentPath, entries, truncated} }；
		 * expanded: { path → true }。根 = parentPath 为 null 的节点。
		 * 目录只渲染一次：已加载且展开 → 节点行（递归子条目）；否则 → entry 行。
		 * 返回 [{kind:"dir", node, depth} | {kind:"entry", entry, depth}]。
		 */
		function visibleTreeRows(nodes, expanded) {
			const rootPath = Object.keys(nodes ?? {}).find((p) => nodes[p]?.parentPath === null);
			if (!rootPath) return [];
			const rows = [];
			const walk = (path, depth) => {
				const node = nodes[path];
				if (!node) return;
				rows.push({ kind: "dir", node, depth });
				if (!expanded?.[path]) return;
				for (const entry of node.entries ?? []) {
					if (entry.isDir && nodes[entry.path] && expanded?.[entry.path]) {
						// 已加载且展开：只走节点行，避免与 entry 行重复渲染。
						walk(entry.path, depth + 1);
					} else {
						rows.push({ kind: "entry", entry, depth: depth + 1 });
					}
				}
			};
			walk(rootPath, 0);
			return rows;
		}
		//#endregion

		//#region 036 脑图收件箱：默认目录的显示文案与新建入口（纯函数）
		const DEFAULT_MINDMAP_DIR = ".mindmaps";

		/** 目录树显示名：点号目录看着像工具残留，收件箱给一句人话（真实路径仍在 title 上）。 */
		function treeDirLabel(name) {
			const raw = String(name ?? "");
			return raw === DEFAULT_MINDMAP_DIR ? t("tree.inboxLabel") : raw;
		}

		/** 脑图入口直接路由到原生工具，不让通用技能发现把请求带到其它宿主。 */
		function nativeMindmapCommand(text) {
			return `${text}。本次脑图操作只使用 mindmap_ 开头的原生工具，不查找或加载技能，不运行外部脚本。`;
		}

		/** 新建入口文案：有目录上下文就写进那个目录，没有才交给默认收件箱。 */
		function treeCreateDraft(relDirectory) {
			const dir = String(relDirectory ?? "").trim();
			const request = dir
				? `请直接用 mindmap_create 在 ${dir} 目录里创建一个 Markdown 脑图`
				: `请直接用 mindmap_create 新建一个脑图，按默认命名放进 ${DEFAULT_MINDMAP_DIR} 脑图收件箱`;
			return nativeMindmapCommand(`${request}。默认命名时只传 description，不传 name；文件名、时间戳和 AI 工具标记由宿主 DSH 按设置自动处理，不要自行拼接名字、时间戳或标记`);
		}

		function treeCreateLabel(relDirectory) {
			return String(relDirectory ?? "").trim() ? t("tree.createInDir") : t("tree.createInInbox");
		}
		//#endregion

		//#region 025 草稿保护：正式输入快照优先，旧宿主动作面兜底
		function draftStateOf(inputActions, readInputState) {
			try {
				if (typeof readInputState === "function") return readInputState() ?? null;
				if (typeof inputActions?.getState === "function") return inputActions.getState() ?? null;
			} catch { return null; }
			return null;
		}

		/**
		 * 新宿主的 useInput 提供 draft/attachmentIds；动作对象不提供读取方法。
		 * readInputState 在发送时读取最新快照，避免异步打开期间覆盖后来输入的内容。
		 */
		function readDraftText(inputActions, readInputState) {
			const state = draftStateOf(inputActions, readInputState);
			if (typeof state?.draft === "string") return state.draft;
			// 正式快照存在但不可读时，不能把旧动作对象误当作空草稿。
			if (typeof readInputState === "function") return null;
			try {
				if (typeof inputActions?.getDraft === "function") return String(inputActions.getDraft() ?? "");
				if (typeof inputActions?.draft === "string") return inputActions.draft;
			} catch {
				return null;
			}
			return null;
		}

		/**
		 * 文字、引用和附件都属于未发送内容。未知状态同样保留输入；目录直读
		 * 不依赖自动发送，旧宿主仍可打开文件，指令走剪贴板/手动发送。
		 */
		function draftBlocksAutoSend(inputActions, readInputState) {
			const state = draftStateOf(inputActions, readInputState);
			const draft = readDraftText(inputActions, readInputState);
			const attachmentsUnknown = typeof readInputState === "function" && !Array.isArray(state?.attachmentIds);
			return draft === null || attachmentsUnknown || draft.trim() !== "" || (Array.isArray(state?.attachmentIds) && state.attachmentIds.length > 0);
		}

		/** 037 节点焦点消息：保护现有草稿后，原子地写入并提交到当前 DSH 对话。 */
		function submitNodeFocusMessage(inputActions, text, readInputState) {
			if (!inputActions || typeof inputActions.setDraft !== "function" || typeof inputActions.submit !== "function") {
				throw new Error(t("error.chatUnavailable"));
			}
			if (draftBlocksAutoSend(inputActions, readInputState)) {
				throw new Error(t("error.draftBlocksChat"));
			}
			inputActions.setDraft(String(text ?? ""));
			inputActions.submit();
			return true;
		}
		//#endregion

		//#region 025 子树折叠：画布视图态纯函数（不进 markdown 资产，只影响呈现）
		/** 折叠集合切换：恒返回新集合，React 状态可直接按引用比较。 */
		function toggleCollapsed(collapsed, id) {
			const next = new Set(collapsed ?? []);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		}

		/** 子孙节点总数：折叠后用于提示「隐藏了多少节点」。 */
		function countDescendants(node) {
			let total = 0;
			const walk = (n) => {
				for (const child of n.children ?? []) {
					total += 1;
					walk(child);
				}
			};
			if (node) walk(node);
			return total;
		}

		/**
		 * 丢弃当前树里已不存在的折叠 id（AI 改写文档后旧 id 会失效）。
		 * 没有变化时原样返回入参，避免制造新引用触发多余重渲染。
		 */
		function pruneCollapsed(collapsed, tree) {
			if (!collapsed || collapsed.size === 0) return collapsed;
			const ids = collectTreeIds(tree);
			let changed = false;
			const next = new Set();
			for (const id of collapsed) {
				if (ids.has(id)) next.add(id);
				else changed = true;
			}
			return changed ? next : collapsed;
		}
		//#endregion

		//#region 035 节点搜索：命中计算 / 下标步进 / 命中保持 / 祖先展开（纯函数，经 internals 供测试）
		/**
		 * 在当前树里搜节点可见文字（topic）：大小写不敏感子串匹配，先序遍历
		 * 返回命中节点 id 列表（含根）。空/纯空白查询返回空数组。不搜整个
		 * workspace、不做正则/模糊——第一版只要简单可靠。
		 */
		function searchTreeMatches(tree, query) {
			const q = String(query ?? "").trim().toLowerCase();
			if (!q) return [];
			const out = [];
			const walk = (node) => {
				if (!node) return;
				if (String(node.topic ?? "").toLowerCase().includes(q)) out.push(node.id);
				for (const child of node.children ?? []) walk(child);
			};
			walk(tree);
			return out;
		}

		/**
		 * 下标步进（delta = +1 下一个 / −1 上一个），双向环绕（末尾→开头、
		 * 开头→末尾）。当前下标越界（AI 改写后命中列表已变）先归零再步进；
		 * 无命中返回 −1。
		 */
		function stepMatchIndex(index, count, delta) {
			if (!(count > 0)) return -1;
			const base = Number.isInteger(index) && index >= 0 && index < count ? index : 0;
			const step = delta >= 0 ? 1 : -1;
			return (base + step + count) % count;
		}

		/**
		 * 命中列表重算后的当前项保持（AI 更改 mindmap 后）：优先按稳定结构 id
		 * 找回原命中节点；找不到则钳制到最近的有效下标；再不行回落第一个。
		 * 无命中返回 −1。返回值是 matches 里的下标。
		 */
		function reconcileActiveMatch(prevId, prevIndex, matches) {
			if (!Array.isArray(matches) || matches.length === 0) return -1;
			if (prevId != null) {
				const idx = matches.indexOf(prevId);
				if (idx >= 0) return idx;
			}
			if (Number.isInteger(prevIndex) && prevIndex >= 0 && prevIndex < matches.length) return prevIndex;
			return 0;
		}

		/**
		 * 定位命中前展开其祖先路径：把「根 → 目标」链上的折叠 id 全部移出
		 *（不含目标自身——自身折叠只藏子树，盒子仍可见），无关折叠保留。
		 * 无需变化 / 目标不存在时原样返回入参集合（引用不变，React 免重渲染）。
		 */
		function expandAncestorsFor(collapsed, tree, nodeId) {
			if (!collapsed || collapsed.size === 0 || !tree || nodeId == null) return collapsed;
			const ancestors = [];
			const walk = (node, chain) => {
				if (!node) return false;
				if (node.id === nodeId) {
					for (const id of chain) ancestors.push(id);
					return true;
				}
				for (const child of node.children ?? []) {
					if (walk(child, chain.concat(node.id))) return true;
				}
				return false;
			};
			walk(tree, []);
			if (!ancestors.some((id) => collapsed.has(id))) return collapsed;
			const next = new Set(collapsed);
			for (const id of ancestors) next.delete(id);
			return next;
		}
		//#endregion

		//#region PNG 导出（SVG 序列化 → canvas → 下载 / 剪贴板）
		// 019 可变盒高布局：盒高按内容估行数（全量换行的导出形态），表格节点加宽；
		// 布局契约不变——叶子自上而下占行、父节点垂直居中于其子块。
		// 导出拥有独立的 SVG 度量：13px 正文、12px 表格、18px 行高；不随画布
		// 的 NODE_FONT_SIZE 或 CSS zoom 改动，否则预估盒高与导出绘制会失配。
		// 039 导出版式修复（断词 / 贴边 / 疏密失衡）：
		//  - 度量：改用真实字体宽度（canvas measureText，与绘制同一字体串）；
		//    无 canvas 的环境退回字符估算兜底。测量与绘制共用同一套宽度，
		//    文字不再贴边或溢出卡片。
		//  - 折行：按词优先——英文/数字词不从中间拆开；超长词（长 URL）才逐字
		//    硬断，全量文字不缩减、不截断（003 §5.5 / §7 契约不变）。
		//  - 盒宽：按内容自适应（min/max 钳制）；同层左缘对齐、按层成列——
		//    短标题不再空一大块，长正文不再被挤成多行。
		const EXPORT = {
			// 039 节点宽度按内容自适应：短标题收窄、长正文放宽。
			minNodeW: 72,
			maxNodeW: 380,
			padX: 12, padY: 8, hGap: 48, vGap: 12, pad: 20,
			fontSize: 13, lineHeight: 18,
			// 测量与绘制共用同一字体串：估宽与实际字形一致。
			fontFamily: "-apple-system, 'PingFang SC', 'Microsoft YaHei', 'Hiragino Sans GB', sans-serif",
			monoFamily: "Menlo, Consolas, 'Courier New', monospace",
			tableCellW: 110, tableCellPad: 8, tableMinW: 140, tableMaxW: 480,
			// 单元格折行宽下限 = 导出字号 12px 的全角宽：极宽表（如 60 列）
			// 列盒窄于内距时 cellInner 可能为负，钳到至少容纳一个全角字符；
			// 测量与渲染必须共用同一钳制值（022 契约）。
			tableCellMinInner: 12,
			maxCanvasDimension: 8192,
			maxCanvasPixels: 16 * 1024 * 1024,
		};

		function escapeXml(text) {
			return String(text ?? "").replace(/[&<>"']/g, (ch) => ({
				"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
			})[ch]);
		}

		function truncateForExport(text, max = 26) {
			const s = String(text ?? "");
			return [...s].length > max ? `${[...s].slice(0, max).join("")}…` : s;
		}

		/** 019 行内格式剥离：导出为纯文本（URL 原样保留——完整不缩减，003 §7）。 */
		function stripInlineForExport(text) {
			// 链接 URL 的嵌套括号亲缘度见 markdown.js 的 LINK_URL（四处同源）。
			return String(text ?? "")
				.replace(new RegExp("!\\[([^\\]]*)\\]\\((" + LINK_URL + ")\\)", "g"), "$2")
				.replace(new RegExp("\\[([^\\]]*)\\]\\((" + LINK_URL + ")\\)", "g"), (m, label, url) => (label ? `${label}(${url})` : url))
				.replace(/`([^`]+)`/g, "$1")
				.replace(/\*\*([^*]+)\*\*/g, "$1")
				.replace(/~~([^~]+)~~/g, "$1")
				.replace(/\*([^*\n]+)\*/g, "$1");
		}

		/** 导出字体串：测量（canvas）与绘制（SVG）共用，字宽与字形一致。 */
		function exportFontSpec(fontSize, weight, mono) {
			return `${weight} ${fontSize}px ${mono ? EXPORT.monoFamily : EXPORT.fontFamily}`;
		}

		let exportMeasureCtx;
		let exportMeasureReady = false;

		/** 惰性取 canvas 2d 上下文：有则用真实字形度量，没有则走字符估算兜底。 */
		function exportMeasureContext() {
			if (!exportMeasureReady) {
				exportMeasureReady = true;
				try {
					if (typeof document !== "undefined" && document && typeof document.createElement === "function") {
						const canvas = document.createElement("canvas");
						const ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
						if (ctx && typeof ctx.measureText === "function") exportMeasureCtx = ctx;
					}
				} catch (error) {
					// 度量不可用不是致命错误：退回字符估算，导出照常出图。
				}
			}
			return exportMeasureCtx;
		}

		/** 字符宽度估算（无 canvas 时的兜底）：CJK 按一个字号宽，其余按 0.55 折算。 */
		function charW(ch, fontSize) {
			return ch.charCodeAt(0) > 0x2e7f ? fontSize : fontSize * 0.55;
		}

		function estimateExportText(text, fontSize, mono) {
			const s = String(text ?? "");
			if (mono) return [...s].length * fontSize * 0.6;
			let w = 0;
			for (const ch of s) w += charW(ch, fontSize);
			return w;
		}

		/** 文字宽度：浏览器走真实字形，其余走估算兜底。 */
		function measureExportText(text, fontSize, weight = 400, mono = false) {
			const ctx = exportMeasureContext();
			if (ctx) {
				try {
					ctx.font = exportFontSpec(fontSize, weight, mono);
					return ctx.measureText(String(text ?? "")).width;
				} catch (error) {
					// 落回字符估算。
				}
			}
			return estimateExportText(text, fontSize, mono);
		}

		const EXPORT_WORD_CHAR = /[0-9A-Za-z]/;
		const EXPORT_WORD_JOIN = /[-_.+/#@&']/;

		/**
		 * 039 折行原子：CJK 逐字可断；拉丁/数字词整体不可断（不从中间拆词）；
		 * 空白单独成块（行尾空白保留在行末，渲染时被折叠、字符不丢）。
		 */
		function exportAtoms(segment) {
			const chars = [...String(segment ?? "")];
			const atoms = [];
			let i = 0;
			while (i < chars.length) {
				const ch = chars[i];
				if (ch === " " || ch === "\t") {
					atoms.push({ text: ch, space: true });
					i += 1;
					continue;
				}
				if (ch.charCodeAt(0) > 0x2e7f) {
					atoms.push({ text: ch, space: false });
					i += 1;
					continue;
				}
				if (EXPORT_WORD_CHAR.test(ch)) {
					let j = i + 1;
					while (j < chars.length) {
						const c = chars[j];
						if (EXPORT_WORD_CHAR.test(c)) { j += 1; continue; }
						// 词内连接符（- _ . / # + @ & '）跟随后面的词字符一起算一个词。
						if (EXPORT_WORD_JOIN.test(c) && j + 1 < chars.length && EXPORT_WORD_CHAR.test(chars[j + 1])) { j += 1; continue; }
						break;
					}
					atoms.push({ text: chars.slice(i, j).join(""), space: false });
					i = j;
					continue;
				}
				atoms.push({ text: ch, space: false });
				i += 1;
			}
			return atoms;
		}

		/**
		 * 按可用宽度折行（尊重显式换行；优先按词断行，英文词不从中间拆开；
		 * 超长词/长 URL 才逐字硬断——长串完整呈现不截断）。
		 *
		 * 空白契约（039 复查修正）：
		 *  - 原文顺序不变：行首空白留在行首、行尾空白留在行末，中间空白留在词间；
		 *    逐行拼回恒等于原文（字符一个不丢、不搬家）。
		 *  - 断行决策必须把「即将插入的空白」算进去：词本身放得下、连同词间空白
		 *    放不下时照样要断，否则这一行会顶破内容区、吃掉右内距。
		 *  - 宽度口径与渲染一致：行首空白渲染时被裁掉、不占宽度；词间空白在行内
		 *    可见，按实宽计入（保守，宁可早断不越界）。
		 */
		function wrapExportText(text, maxWidth, fontSize, options = {}) {
			const weight = options.weight || 400;
			const mono = options.mono === true;
			const measure = (value) => measureExportText(value, fontSize, weight, mono);
			const lines = [];
			for (const segment of String(text ?? "").split("\n")) {
				const atoms = exportAtoms(segment);
				let cur = "";       // 本行已定稿的文字（不含行首空白）
				let curW = 0;       // 本行宽度（不含行首空白）
				let lead = "";      // 行首空白：渲染时被裁掉，不占宽度
				let pending = "";   // 词间空白：尚未插入下一个词
				let pendingW = 0;
				const flush = () => {
					lines.push(lead + cur + pending);
					cur = "";
					curW = 0;
					lead = "";
					pending = "";
					pendingW = 0;
				};
				for (const atom of atoms) {
					if (atom.space) {
						if (cur) {
							pending += atom.text;
							pendingW += measure(atom.text);
						} else {
							lead += atom.text;
						}
						continue;
					}
					const aw = measure(atom.text);
					// 断行决策要算上即将插入的词间空白。
					if (cur && curW + pendingW + aw > maxWidth) flush();
					if (!cur && aw > maxWidth) {
						// 超长词（长 URL 等）：逐字硬断，字符一个不丢。
						// 先于该词的空白属于第一片（保持原文顺序）。
						const pieces = [];
						let piece = "";
						let pieceW = 0;
						for (const ch of atom.text) {
							const cw = measure(ch);
							if (pieceW > 0 && pieceW + cw > maxWidth) {
								pieces.push(piece);
								piece = "";
								pieceW = 0;
							}
							piece += ch;
							pieceW += cw;
						}
						if (piece) pieces.push(piece);
						for (let i = 0; i < pieces.length - 1; i += 1) {
							lines.push(i === 0 ? lead + pieces[0] : pieces[i]);
						}
						cur = pieces.length ? pieces[pieces.length - 1] : "";
						curW = measure(cur);
						lead = "";
						pending = "";
						pendingW = 0;
						continue;
					}
					cur += pending + atom.text;
					curW += pendingW + aw;
					pending = "";
					pendingW = 0;
				}
				lines.push(lead + cur + pending);
			}
			return lines.length > 0 ? lines : [""];
		}

		/** 019 导出块内容：按 kind 取全量呈现的文本与行数。 */
		function exportBlock(node) {
			if (node.kind === "table") {
				const rows = (node.data && node.data.rows) || [];
				const cells = rows.reduce((acc, row) => acc.concat(row), []);
				return { text: cells.map(stripInlineForExport).join("\n"), lines: Math.max(1, rows.length) };
			}
			if (node.kind === "quote") return { text: stripInlineForExport(node.topic), lines: null };
			if (node.kind === "code") return { text: node.topic, lines: 1 };
			return { text: stripInlineForExport(node.topic), lines: null };
		}

		/** 039 导出字形样式：字重/等宽与绘制一致，测量必须按同一套样式算宽度。 */
		function exportTextStyle(node, isRoot) {
			return {
				weight: isRoot ? 700 : node.kind === "heading" ? 600 : 400,
				mono: node.kind === "code",
			};
		}

		/**
		 * 019/039 盒尺寸：宽度按内容自适应（短标题收窄、长正文放宽），
		 * 文本按该宽度折行后定高。
		 * 022：测量与渲染必须共用钳制后的列宽——先算盒宽再按 w/cols 折行，
		 * 否则宽表（钳到 tableMaxW）按 110px 估行、渲染按更窄列宽折行，盒高不足。
		 */
		function exportBoxSize(node, options = {}) {
			const style = exportTextStyle(node, options.root === true);
			if (node.kind === "table") {
				const rows = (node.data && node.data.rows) || [];
				const cols = rows.reduce((mx, row) => Math.max(mx, row.length), 0) || 1;
				const w = Math.min(EXPORT.tableMaxW, Math.max(EXPORT.tableMinW, cols * EXPORT.tableCellW));
				const cellInner = Math.max(w / cols - EXPORT.tableCellPad * 2, EXPORT.tableCellMinInner);
				const cellLines = rows.map((row, ri) => row.map((cell) => wrapExportText(stripInlineForExport(cell), cellInner, EXPORT.fontSize - 1, { weight: ri === 0 ? 600 : 400 })));
				const rowH = cellLines.map((cells) => Math.max(1, ...cells.map((lines) => lines.length)) * EXPORT.lineHeight);
				const h = Math.max(EXPORT.lineHeight, rowH.reduce((a, b) => a + b, 0));
				return { w, h, style, table: { rows, cols, cellInner, cellLines, rowH } };
			}
			const label = node.kind === "placeholder" ? t("node.placeholder") : exportBlock(node).text;
			const widest = Math.max(0, ...String(label).split("\n").map((line) => measureExportText(line, EXPORT.fontSize, style.weight, style.mono)));
			// 左右内距 + 引用块的竖条；+2 是测量与光栅化的安全余量。
			const chrome = EXPORT.padX * 2 + (node.kind === "quote" ? 3 : 0);
			const w = Math.min(EXPORT.maxNodeW, Math.max(EXPORT.minNodeW, Math.ceil(widest) + chrome + 2));
			const inner = w - chrome;
			const lines = wrapExportText(label, inner, EXPORT.fontSize, { weight: style.weight, mono: style.mono });
			return { w, h: EXPORT.padY * 2 + lines.length * EXPORT.lineHeight, style, lines };
		}

		/** 019 盒尺寸估算（对外只暴露尺寸，测量与渲染同源）。 */
		function measureExportBox(node, options = {}) {
			const size = exportBoxSize(node, options);
			return { w: size.w, h: size.h };
		}

		/** 导出节点条目：一次算好样式、盒尺寸与子树，后续布局/绘制共用。 */
		function exportEntryOf(node, depth, parent) {
			const size = exportBoxSize(node, { root: depth === 0 });
			const entry = {
				node,
				depth,
				parent,
				style: size.style,
				table: size.table,
				lines: size.lines,
				text: node.kind === "placeholder" ? t("node.placeholder") : exportBlock(node).text,
				w: size.w,
				h: size.h,
				children: [],
			};
			entry.children = (node.children || []).map((child) => exportEntryOf(child, depth + 1, entry));
			return entry;
		}

		/**
		 * 布局 + 生成导出用 SVG 字符串。两种生长方向共用同一套坐标契约
		 *（entry.x 恒为左缘、entry.y 恒为竖直中心），绘制段无需感知方向：
		 * - horizontal（默认）：左→右分层，同层节点左缘对齐成列（列位由层号决定，
		 *   盒宽仍按内容自适应），叶子自上而下占行，父节点垂直居中于其子块；
		 *   连线为水平贝塞尔（父盒右缘 → 子盒左缘）。
		 * - vertical：上→下分层，同层节点上缘对齐成行（行位由层号决定，
		 *   盒高仍按内容自适应），叶子自左而右占列，父节点水平居中于其子块；
		 *   连线为竖直贝塞尔（父盒下缘中点 → 子盒上缘中点）。
		 * 019：盒高随内容生长（表格/引用画专属形态）；色值取主题静态亮色快照
		 *（导出 SVG 走 data-URL，宿主 CSS 变量不可用）。
		 */
		function buildExportSvg(tree, themeName, layoutDirection) {
			const palette = exportPalette(themeName);
			const vertical = normalizeLayoutDirection(layoutDirection) === "vertical";
			const entries = [];
			const root = exportEntryOf(tree, 0, null);
			const collect = (entry) => {
				entries.push(entry);
				for (const child of entry.children) collect(child);
			};
			collect(root);
			let width;
			let height;
			if (vertical) {
				// 行高：同层取最高者；行位由层号决定——各层上缘对齐，盒高可各不相同。
				const rowH = [];
				for (const entry of entries) rowH[entry.depth] = Math.max(rowH[entry.depth] || 0, entry.h);
				const rowY = [];
				let cursorY = EXPORT.pad;
				for (let depth = 0; depth < rowH.length; depth += 1) {
					rowY[depth] = cursorY;
					cursorY += rowH[depth] + EXPORT.vGap;
				}
				// 宽度：自底向上算块宽（子块横排 + 间距）；父盒比子块宽时以父盒为准。
				const computeBlock = (entry) => {
					let stack = 0;
					for (const child of entry.children) stack += computeBlock(child);
					if (entry.children.length) stack += EXPORT.hGap * (entry.children.length - 1);
					entry.stackW = stack;
					entry.blockW = Math.max(stack, entry.w);
					return entry.blockW;
				};
				computeBlock(root);
				// 放置：自左向右分块左缘，节点水平居中于自己的块；同层上缘对齐。
				const place = (entry, blockLeft) => {
					entry.x = blockLeft + (entry.blockW - entry.w) / 2;
					entry.y = rowY[entry.depth] + entry.h / 2;
					if (!entry.children.length) return;
					const offset = (entry.blockW - entry.stackW) / 2;
					let left = blockLeft + offset;
					for (const child of entry.children) {
						place(child, left);
						left += child.blockW + EXPORT.hGap;
					}
				};
				place(root, EXPORT.pad);
				width = root.blockW + EXPORT.pad * 2;
				height = entries.reduce((mx, entry) => Math.max(mx, entry.y + entry.h / 2), 0) + EXPORT.pad;
			} else {
				// 列宽：同层取最宽者；列位由层号决定——各层左缘对齐，盒宽可各不相同。
				const colW = [];
				for (const entry of entries) colW[entry.depth] = Math.max(colW[entry.depth] || 0, entry.w);
				const colX = [];
				let cursorX = EXPORT.pad;
				for (let depth = 0; depth < colW.length; depth += 1) {
					colX[depth] = cursorX;
					cursorX += colW[depth] + EXPORT.hGap;
				}
				// 高度：自底向上算块高（子块叠放 + 间距）；父盒比子块高时以父盒为准。
				const computeBlock = (entry) => {
					let stack = 0;
					for (const child of entry.children) stack += computeBlock(child);
					if (entry.children.length) stack += EXPORT.vGap * (entry.children.length - 1);
					entry.stackH = stack;
					entry.blockH = Math.max(stack, entry.h);
					return entry.blockH;
				};
				computeBlock(root);
				// 放置：自顶向下分块顶，节点竖直居中于自己的块。
				const place = (entry, blockTop) => {
					entry.x = colX[entry.depth];
					entry.y = blockTop + entry.blockH / 2;
					if (!entry.children.length) return;
					const offset = (entry.blockH - entry.stackH) / 2;
					let top = blockTop + offset;
					for (const child of entry.children) {
						place(child, top);
						top += child.blockH + EXPORT.vGap;
					}
				};
				place(root, EXPORT.pad);
				width = colX[colX.length - 1] + colW[colW.length - 1] + EXPORT.pad;
				height = root.blockH + EXPORT.pad * 2;
			}
			const parts = [];
			parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="${EXPORT.fontFamily}">`);
			parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${palette.canvasBg}"/>`);
			for (const entry of entries) {
				if (!entry.parent) continue;
				let d;
				if (vertical) {
					// 纵向：父盒下缘中点 → 子盒上缘中点，控制点取 y 中点。
					const x1 = entry.parent.x + entry.parent.w / 2;
					const y1 = entry.parent.y + entry.parent.h / 2;
					const x2 = entry.x + entry.w / 2;
					const y2 = entry.y - entry.h / 2;
					const mid = (y1 + y2) / 2;
					d = `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
				} else {
					const x1 = entry.parent.x + entry.parent.w;
					const y1 = entry.parent.y;
					const x2 = entry.x;
					const y2 = entry.y;
					const mid = (x1 + x2) / 2;
					d = `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
				}
				parts.push(`<path d="${d}" fill="none" stroke="${palette.connector}" stroke-width="1.5"/>`);
			}
			for (const entry of entries) {
				const node = entry.node;
				const kind = node.kind;
				const isRoot = entry.depth === 0;
				const isPlaceholder = kind === "placeholder";
				const isCode = kind === "code";
				const isQuote = kind === "quote";
				const isTable = kind === "table";
				const boxY = entry.y - entry.h / 2;
				const fill = isRoot ? palette.rootBg : isCode ? palette.surfaceCode : palette.surface;
				parts.push(`<rect x="${entry.x}" y="${boxY}" width="${entry.w}" height="${entry.h}" rx="7" fill="${isPlaceholder ? "none" : fill}" stroke="${isRoot ? palette.rootBorder : palette.border}" stroke-width="${isRoot ? 1.6 : 1}"${isPlaceholder ? ' stroke-dasharray="5,4"' : ""}/>`);
				if (isQuote) {
					parts.push(`<rect x="${entry.x}" y="${boxY}" width="3" height="${entry.h}" fill="${palette.quote}"/>`);
				}
				if (isTable) {
					// 表格块：完整网格（全量行列、单元格换行、不缩减，003 §5.5）。
					const table = entry.table;
					const cellBoxW = entry.w / table.cols;
					let ry = boxY;
					table.rows.forEach((row, ri) => {
						row.forEach((cell, ci) => {
							const cx = entry.x + ci * cellBoxW;
							parts.push(`<rect x="${cx}" y="${ry}" width="${cellBoxW}" height="${table.rowH[ri]}" fill="${ri === 0 ? palette.surfaceCode : "none"}" stroke="${palette.borderSubtle}" stroke-width="1"/>`);
							table.cellLines[ri][ci].forEach((ln, li) => {
								const ty = ry + (li + 0.5) * EXPORT.lineHeight + (EXPORT.fontSize - 1) * 0.35;
								parts.push(`<text x="${cx + EXPORT.tableCellPad}" y="${ty.toFixed(1)}" font-size="${EXPORT.fontSize - 1}" font-weight="${ri === 0 ? 600 : 400}" fill="${palette.text}">${escapeXml(ln)}</text>`);
							});
						});
						ry += table.rowH[ri];
					});
					continue;
				}
				const color = isPlaceholder ? palette.muted : isRoot ? palette.rootText : kind === "heading" ? palette.heading : palette.text;
				const lines = entry.lines;
				const textX = entry.x + EXPORT.padX + (isQuote ? 3 : 0);
				const startY = entry.y - (lines.length - 1) * EXPORT.lineHeight / 2 + EXPORT.fontSize * 0.35;
				lines.forEach((ln, li) => {
					parts.push(`<text x="${textX}" y="${(startY + li * EXPORT.lineHeight).toFixed(1)}" font-size="${EXPORT.fontSize}" font-weight="${entry.style.weight}" font-family="${isCode ? EXPORT.monoFamily : EXPORT.fontFamily}" fill="${color}">${escapeXml(ln)}</text>`);
				});
			}
			parts.push("</svg>");
			return { svg: parts.join(""), width, height };
		}

		/** Canvas 分配前的硬上限，避免合法但超长的脑图耗尽浏览器内存。 */
		function exportCanvasSize(width, height) {
			const w = Math.max(1, Math.ceil(width));
			const h = Math.max(1, Math.ceil(height));
			if (!Number.isFinite(w) || !Number.isFinite(h) || w > EXPORT.maxCanvasDimension || h > EXPORT.maxCanvasDimension || w * h > EXPORT.maxCanvasPixels) {
				throw new Error(t("export.tooLarge"));
			}
			return { width: w, height: h };
		}

		/** SVG → Image → 白底 canvas（下载 / 剪贴板共用，017 抽出）。 */
		async function renderSvgToCanvas(svg, width, height) {
			const size = exportCanvasSize(width, height);
			const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
			const img = new Image();
			await new Promise((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = () => reject(new Error(t("export.renderFailed")));
				img.src = url;
			});
			const canvas = document.createElement("canvas");
			canvas.width = size.width;
			canvas.height = size.height;
			const ctx2d = canvas.getContext("2d");
			ctx2d.fillStyle = "#ffffff";
			ctx2d.fillRect(0, 0, canvas.width, canvas.height);
			ctx2d.drawImage(img, 0, 0);
			return canvas;
		}

		/** 浏览器侧导出：SVG → canvas → PNG 下载。tree 可为整树或任意子树（017）。 */
		async function exportPng(tree, rootTitle, themeName, layoutDirection) {
			const { svg, width, height } = buildExportSvg(tree, themeName, layoutDirection);
			const canvas = await renderSvgToCanvas(svg, width, height);
			const dataUrl = canvas.toDataURL("image/png");
			const a = document.createElement("a");
			a.href = dataUrl;
			a.download = `${(rootTitle || "mindmap").replace(/[\\/:*?"<>|]/g, "_")}.png`;
			document.body.appendChild(a);
			a.click();
			a.remove();
		}

		/**
		 * 020 复制全文：纯文本写系统剪贴板。优先 Clipboard API；老环境回退
		 * 临时 textarea + execCommand（宿主 webview 权限不齐时的保底）。
		 */
		async function copyPlainText(text) {
			if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
				await navigator.clipboard.writeText(String(text ?? ""));
				return;
			}
			const ta = document.createElement("textarea");
			ta.value = String(text ?? "");
			ta.style.position = "fixed";
			ta.style.opacity = "0";
			document.body.appendChild(ta);
			ta.select();
			const ok = document.execCommand && document.execCommand("copy");
			ta.remove();
			if (!ok) throw new Error(t("export.copyTextUnsupported"));
		}

		/**
		 * 浏览器侧复制（017 节点右键菜单）：tree 渲染成 PNG 写入系统剪贴板，
		 * 可直接粘贴到聊天 / 文档 / 微信等。ClipboardItem 携带 Blob Promise——
		 * 异步渲染期间保持用户激活态（Chrome 契约）；环境不支持（非安全
		 * 上下文等）或写入被拒时抛错，由菜单提示改用「导出为图片」。
		 */
		async function copyPng(tree, themeName, layoutDirection) {
			if (typeof ClipboardItem === "undefined" || !navigator.clipboard || typeof navigator.clipboard.write !== "function") {
				throw new Error(t("export.copyImageUnsupported"));
			}
			const { svg, width, height } = buildExportSvg(tree, themeName, layoutDirection);
			const blobPromise = renderSvgToCanvas(svg, width, height).then((canvas) => new Promise((resolve, reject) => {
				canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t("export.pngFailed")))), "image/png");
			}));
			try {
				await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
			} catch (error) {
				throw new Error(t("export.copyImageFailed", { message: error?.message ?? error }));
			}
		}
		//#endregion

		//#region React 组件
		const NODE_FONT_SIZE = 13;
		const S = {
			mButton: { display: "inline-flex", alignItems: "center", gap: "4px", padding: "0 8px", height: "22px", background: "var(--dsw-alias-fill-tsp-secondary)", color: "var(--dsw-alias-label-secondary)", border: "none", borderRadius: "6px", cursor: "pointer", font: "inherit", fontSize: "12px", whiteSpace: "nowrap" },
			// 014 overlay 外壳：右缘贴边全高悬浮面板，点击穿透层里自 opt-in pointer-events。
			// 顶边让出宿主发布的安全内边距：Windows 桌面版为标题栏高度，全屏、macOS 与浏览器为 0（#8）。
			panelHost: { position: "fixed", top: "var(--dsh-frame-chrome-top, 0px)", right: 0, bottom: 0, left: 0, pointerEvents: "none", zIndex: 40 },
			overlayRoot: { position: "absolute", top: 0, right: 0, bottom: 0, display: "flex", flexDirection: "column", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", fontSize: "13px", minWidth: 0, borderLeft: "1px solid var(--dsw-alias-border-l2)", boxShadow: "-8px 0 24px rgba(16,24,40,0.10)", pointerEvents: "auto" },
			overlayHandle: { position: "absolute", left: -4, top: 0, bottom: 0, width: 8, cursor: "col-resize", zIndex: 1 },
			header: { display: "flex", flexDirection: "column", flex: "none", minWidth: 0, gap: "6px", padding: "10px 0 0", boxSizing: "border-box", borderBottom: "0.5px solid var(--dsw-alias-border-l3)" },
			headerTop: { display: "flex", alignItems: "center", gap: "10px", flex: "none", minWidth: 0, padding: "0 7px", overflowX: "auto" },
			tabRow: { display: "flex", alignItems: "stretch", gap: "2px", height: "38px", paddingTop: "3px", boxSizing: "border-box", marginTop: "auto", overflowX: "auto", overflowY: "hidden", minWidth: 0, flex: "none" },
			tab: { display: "inline-flex", alignItems: "center", flex: "none", boxSizing: "border-box", border: "none", borderTop: "2px solid transparent", borderRight: "1px solid var(--dsw-alias-border-l2)", background: "none", cursor: "pointer", padding: "0 12px", lineHeight: "18px", borderRadius: 0, font: "inherit", color: "var(--dsw-alias-label-secondary)", whiteSpace: "nowrap", maxWidth: "160px", overflow: "hidden", textOverflow: "ellipsis", transition: "background 0.08s ease, color 0.08s ease" },
			tabHover: { background: "var(--dsw-alias-interactive-bg-hover)" },
			// 与终端标签一致：顶部蓝线、直角页签，上方留缝，底部分隔线独立。
			tabActive: { background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", borderTopColor: "var(--dsw-alias-state-business-primary)" },
			// 文档 tab = 包裹（承载视觉）+ 标题按钮 + 关闭 ✕（013：可关闭标签页）。
			tabWrap: { display: "inline-flex", alignItems: "center", flex: "none", boxSizing: "border-box", borderTop: "2px solid transparent", borderRight: "1px solid var(--dsw-alias-border-l2)", borderRadius: 0, overflow: "hidden", maxWidth: "210px", transition: "background 0.08s ease" },
			tabTitle: { background: "none", border: "none", cursor: "pointer", font: "inherit", color: "inherit", padding: "0 4px 0 10px", height: "100%", lineHeight: "18px", whiteSpace: "nowrap", minWidth: 0, maxWidth: "170px", overflow: "hidden", textOverflow: "ellipsis" },
			tabClose: { background: "none", border: "none", cursor: "pointer", padding: "0 6px", height: "100%", lineHeight: "18px", color: "var(--dsw-alias-label-tertiary)", fontSize: "11px", flex: "none" },
			spacer: { flex: "1 1 auto" },
			action: { border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", borderRadius: "8px", height: "20px", padding: "0 12px", cursor: "pointer", font: "inherit", fontSize: "12px", whiteSpace: "nowrap" },
			body: { flex: "1 1 auto", minHeight: 0, overflow: "auto", padding: "16px" },
			empty: { color: "var(--dsw-alias-label-tertiary)", lineHeight: 1.7 },
			emptyHint: { color: "var(--dsw-alias-label-tertiary)", fontSize: "12px", lineHeight: 1.6, margin: "0" },
			// 013：tab 秒建后的加载态（内容要等 AI 工具结果才渲染）。
			loadingWrap: { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "12px", height: "100%", minHeight: 0 },
			loadingText: { color: "var(--dsw-alias-label-secondary)", fontSize: "13px", margin: "0" },
			// 016 加载态三态：错误/超时标记与文案、重试按钮（沿用面板语义色变量）。
			loadingErrorText: { color: "var(--dsw-alias-label-error)", fontSize: "13px", lineHeight: 1.6, margin: "0", textAlign: "center", wordBreak: "break-word", maxWidth: "90%" },
			loadingFailMark: { flex: "none", fontSize: "22px", lineHeight: 1, color: "var(--dsw-alias-label-error)" },
			retryBtn: { flex: "none", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", cursor: "pointer", font: "inherit", fontSize: "13px", padding: "6px 18px", borderRadius: "8px", lineHeight: "20px" },
			// 013 独立目录树：emoji 图标 + M 徽标；内嵌模式在下方单独覆盖。
			// 树容器 -2px 负边距抵消 body 16px 内距：树左缘 = 头部「目录」tab 左缘（14px）。
			treeWrap: { display: "flex", flexDirection: "column", gap: "12px", height: "100%", minHeight: 0, marginLeft: "-2px", marginRight: "-2px" },
			treeList: { flex: "1 1 auto", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px", minHeight: 0 },
			treeRow: { display: "flex", alignItems: "center", gap: "8px", width: "100%", boxSizing: "border-box", fontSize: "13px", lineHeight: "22px", borderRadius: "8px", padding: "2px 10px", cursor: "default", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, background: "none", border: "none", font: "inherit", color: "var(--dsw-alias-label-secondary)", textAlign: "left", transition: "background 0.08s ease" },
			treeRowHover: { background: "var(--dsw-alias-interactive-bg-hover)" },
			treeRowClickable: { cursor: "pointer" },
			treeRowMd: { color: "var(--dsw-alias-label-primary)", fontWeight: 500 },
			treeRowOther: { color: "var(--dsw-alias-label-tertiary)" },
			treeRootRow: { fontWeight: 700, color: "var(--dsw-alias-label-primary)" },
			treeCaret: { flex: "none", width: "16px", fontSize: "11px", color: "var(--dsw-alias-label-caption)", textAlign: "center" },
			// .md 专属徽标：脑图品牌的识别点（与 VSCode 文件图标区分开）。
			mdBadge: { flex: "none", width: "18px", height: "18px", borderRadius: "5px", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "11px", fontWeight: 700, lineHeight: 1, background: "var(--dsw-alias-state-business-tertiary)", color: "var(--dsw-alias-state-business-primary)" },
			fileDot: { flex: "none", width: "18px", height: "18px", display: "inline-flex", alignItems: "center", justifyContent: "center" },
			fileDotCore: { width: "4px", height: "4px", borderRadius: "50%", background: "var(--dsw-alias-label-caption)" },
			treeRefresh: { flex: "none", border: "none", background: "none", cursor: "pointer", font: "inherit", fontSize: "12px", color: "var(--dsw-alias-label-tertiary)", padding: "0 8px", borderRadius: "6px", lineHeight: "20px" },
			treeRefreshHover: { background: "var(--dsw-alias-interactive-bg-hover)", color: "var(--dsw-alias-label-primary)" },
			treeError: { color: "var(--dsw-alias-label-error)", fontSize: "12px", lineHeight: 1.6, margin: "0" },
			treeMenu: { position: "fixed", zIndex: 60, minWidth: "210px", background: "var(--dsw-alias-bg-layer-3)", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: "10px", padding: "6px", boxShadow: "var(--dsw-shadow-lv2)" },
			treeMenuItem: { display: "block", width: "100%", boxSizing: "border-box", textAlign: "left", border: "none", background: "none", cursor: "pointer", padding: "7px 12px", borderRadius: "8px", font: "inherit", fontSize: "13px", color: "var(--dsw-alias-label-primary)", transition: "background 0.08s ease, color 0.08s ease" },
			treeMenuItemHover: { background: "var(--dsw-alias-interactive-bg-hover)", color: "var(--dsw-alias-label-primary)" },
			// 017 画布节点右键菜单：标题行（节点主题）+ 错误行 + 菜单项禁用态。
			nodeMenuHeader: { padding: "4px 12px 6px", fontSize: "12px", color: "var(--dsw-alias-label-tertiary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "220px", boxSizing: "border-box" },
			// 020：标题（节点主题）与动作项之间的分隔线，拉开层次。
			nodeMenuDivider: { height: "1px", background: "var(--dsw-alias-border-l2)", margin: "4px 6px" },
			nodeMenuError: { color: "var(--dsw-alias-label-error)", fontSize: "12px", lineHeight: 1.5, margin: "0", padding: "2px 12px 4px", wordBreak: "break-word" },
			treeMenuItemDisabled: { opacity: 0.5, cursor: "default" },
			// 015 设置面板（settings.section 页面内容）。
			settingsWrap: { display: "flex", flexDirection: "column", gap: "12px", padding: "16px", maxWidth: "480px" },
			settingsGroup: { display: "flex", flexDirection: "column", gap: "14px", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: "12px", padding: "14px", background: "var(--dsw-alias-bg-layer-3)" },
			settingsGroupTitle: { fontSize: "13px", fontWeight: 600, color: "var(--dsw-alias-label-primary)", margin: "4px 0 0" },
			settingsRow: { display: "flex", alignItems: "center", gap: "12px", fontSize: "13px", color: "var(--dsw-alias-label-primary)" },
			settingsLabel: { flex: "1 1 auto", minWidth: 0, color: "var(--dsw-alias-label-secondary)" },
			settingsInput: { width: "72px", padding: "4px 8px", borderRadius: "6px", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", font: "inherit", fontSize: "13px" },
			settingsHint: { color: "var(--dsw-alias-label-tertiary)", fontSize: "12px", lineHeight: 1.6, margin: "0" },
			settingsNotice: { color: "var(--dsw-alias-state-success-primary, #1a7f37)", fontSize: "12px", margin: "0" },
			settingsError: { color: "var(--dsw-alias-label-error)", fontSize: "12px", lineHeight: 1.6, margin: "0" },
			// 分段选择控件（线型/卡片风格）
			segmentRow: { display: "inline-flex", gap: "4px", padding: "3px", borderRadius: "8px", background: "var(--dsw-alias-bg-base)", border: "1px solid var(--dsw-alias-border-l2)" },
			segmentBtn: { border: "none", background: "none", cursor: "pointer", font: "inherit", fontSize: "12px", padding: "3px 12px", borderRadius: "6px", color: "var(--dsw-alias-label-secondary)", lineHeight: "18px" },
			segmentBtnActive: { background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", boxShadow: "0 1px 2px rgba(16,24,40,0.08)" },
			// 颜色主题色板
			swatchRow: { display: "flex", gap: "6px", flex: "1 1 auto", justifyContent: "flex-end" },
			swatchBtn: { display: "inline-flex", alignItems: "center", gap: "6px", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-base)", cursor: "pointer", font: "inherit", fontSize: "12px", padding: "3px 10px", borderRadius: "8px", color: "var(--dsw-alias-label-secondary)", lineHeight: "18px" },
			swatchActive: { borderColor: "var(--dsw-alias-state-business-primary)", color: "var(--dsw-alias-label-primary)", boxShadow: "inset 0 0 0 1px var(--dsw-alias-state-business-primary)" },
			swatchDot: { width: "10px", height: "10px", borderRadius: "50%", flex: "none" },
			row: { display: "flex", alignItems: "center", minWidth: 0 },
			// 025：子列左距 16 + 折叠开关（16 宽 + 左右各 4 外距）= 折叠前的 40，
			// 连线长度与既有版式保持一致。
			childrenColumn: { display: "flex", flexDirection: "column", gap: "8px", marginLeft: "16px", minWidth: 0 },
			// 纵向布局的镜像版式：节点盒与子行的主轴换成竖轴，子节点改为
			// 横向平铺，间距 16 从 marginLeft 改挂 marginTop——两处数值刻意保持
			// 与横向一致，切换方向时连线长度不变。
			rowVertical: { display: "flex", flexDirection: "column", alignItems: "center", minWidth: 0 },
			childrenRowVertical: { display: "flex", flexDirection: "row", gap: "8px", marginTop: "16px", alignItems: "flex-start", minWidth: 0 },
			// 025 折叠开关：压在连线起点上的小圆钮，叶子节点不渲染。
			collapseToggle: { flex: "none", width: "16px", height: "16px", margin: "0 4px", padding: 0, borderRadius: "50%", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-secondary)", font: "inherit", fontSize: "11px", lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 1 },
			// 面板树连线层：正交折线（MarkGrove 的 orthogonalPath 风格），
			// 覆盖整行、点击穿透、置于节点盒之下。
			// 016：去掉 CSS width/height 百分比——在 auto-height 的 flex 行内，
			// 百分比高度解析为 auto 会让 SVG 坐标系塌缩，连线与节点像素错位。
			// 改为由 TreeRow 在 measure 里同步记下实际像素，作 SVG 属性直传。
			edgeLayer: { position: "absolute", top: 0, left: 0, display: "block", pointerEvents: "none", overflow: "visible" },
			// 019 节点盒骨架（002 三层模型：骨架/血肉/皮肤）：只留内距与换行契约，
			// 颜色/圆角/阴影由 resolveNodeStyle 生成。020 长度治理：320px 宽上限
			// 强制盒内折行（废除横条）；长 URL 用 overflowWrap:anywhere 保证可折行不截断。
			box: { padding: "6px 12px", flex: "0 0 auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: "20px", fontSize: `${NODE_FONT_SIZE}px`, boxSizing: "border-box", maxWidth: 320 },
			// 020 长度治理：散文类块（text/md/list/quote）折行后仍超 6 行即截断+
			// 省略号，全文走悬停浮层（复用代码浮层通道，缩减≠阉割）。仅散文类套用。
			// 行高必须整数像素（20px）：小数行高会让 line-clamp 裁切边界与行盒
			// 错位，露出下一行半截字；maxHeight = 6×20 + 上下内距 12 作硬上限双保险。
			boxClamp: { display: "-webkit-box", WebkitLineClamp: 6, WebkitBoxOrient: "vertical", overflow: "hidden", maxHeight: 132 },
			// 019 代码块悬停浮层：看全文的浮起面板（position:fixed 不进测量链，
			// 不影响行测量；等宽全文、可滚动、移开即收）。
			codePanel: { position: "fixed", zIndex: 70, maxWidth: "440px", maxHeight: "340px", overflow: "auto", padding: "10px 12px", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: "10px", boxShadow: "var(--dsw-shadow-lv2)", fontFamily: "Menlo, monospace", fontSize: "12px", lineHeight: 1.6, whiteSpace: "pre", boxSizing: "border-box" },
			codePanelLang: { margin: "0 0 6px", fontSize: "11px", color: "var(--dsw-alias-label-tertiary)", fontFamily: "inherit" },
			codePanelCode: { margin: "0", fontFamily: "inherit", fontSize: "inherit", whiteSpace: "pre" },
			// 020 散文类全文浮层：与代码浮层共用定位/翻转/宽限逻辑，换等宽为等线、
			// pre 为 pre-wrap（正文不是代码）。
			textPanel: { position: "fixed", zIndex: 70, maxWidth: "440px", maxHeight: "340px", overflow: "auto", padding: "10px 12px", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", border: "1px solid var(--dsw-alias-border-l2)", borderRadius: "10px", boxShadow: "var(--dsw-shadow-lv2)", fontSize: "12px", lineHeight: 1.6, boxSizing: "border-box" },
			textPanelBody: { margin: "0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
			// 019 表格块：完整网格（全量行列、单元格内换行、弱边框）。020：表格不
			// 参与截断，超宽时盒内横向滚动，网格与单元格完整保留。
			tableWrap: { fontSize: `${NODE_FONT_SIZE}px`, lineHeight: 1.5, overflowX: "auto", maxWidth: "100%" },
			tableGrid: { borderCollapse: "collapse" },
			tableCell: { border: "1px solid var(--dsw-alias-border-l2)", padding: "3px 8px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", verticalAlign: "top", textAlign: "left", minWidth: "64px", maxWidth: "240px" },
			tableHeaderCell: { fontWeight: 600, background: "var(--dsw-alias-fill-tsp-secondary)" },
			// 019 大一统可点击链接：任何块里的任何 URL 完整呈现、永不缩减。
			inlineLink: { color: "var(--dsw-alias-state-business-primary)", textDecoration: "underline", textUnderlineOffset: "2px", overflowWrap: "anywhere", cursor: "pointer" },
			inlineCode: { fontFamily: "Menlo, monospace", fontSize: `${NODE_FONT_SIZE}px`, background: "var(--dsw-alias-fill-tsp-secondary)", borderRadius: "4px", padding: "0 3px" },
			// 016 脑图画布：滚动区 + 居中层 + 右上角浮动缩放控制条。
			canvasWrap: { flex: "1 1 auto", minHeight: 0, minWidth: 0, position: "relative", display: "flex", flexDirection: "column" },
			// 021 平移：空白处抓手光标（节点盒自带 pointer 覆盖）；overscroll
			// contain 让画布滚到边时不把滚动链传给宿主页面（聊天区不跟着动）。
			// 033 scrollbar-gutter 常驻滚动条槽位：滚动条出现/消失不再改变
			// clientWidth——从源头掐掉「适配→滚动条出现→视口变窄→再适配」的
			// 抖动循环（老保险丝降级为兜底；不支持该属性的宿主优雅退化）。
			canvasScroll: { flex: "1 1 auto", minHeight: 0, minWidth: 0, overflow: "auto", cursor: "grab", overscrollBehavior: "contain", scrollbarGutter: "stable" },
			// 居中层：内容小则铺满视口（100%），大则撑到内容尺寸（max-content）；
			// 子项用 margin:auto——空间充足双向居中，溢出时 margin 归零、从滚动
			// 原点排布（flexbox 溢出居中裁剪的标准解法，无左/上侧裁剪）。
			canvasCenter: { display: "flex", width: "100%", height: "100%", minWidth: "max-content", minHeight: "max-content", boxSizing: "border-box", padding: "16px" },
			// 缩放控制条：绝对定位于 canvasWrap（滚动区外，不随内容滚动）。
			zoomBar: { position: "absolute", top: "10px", right: "12px", zIndex: 5, display: "inline-flex", alignItems: "center", gap: "2px", padding: "3px", borderRadius: "8px", background: "var(--dsw-alias-bg-layer-3)", border: "1px solid var(--dsw-alias-border-l2)", boxShadow: "var(--dsw-shadow-lv2)" },
			zoomBtn: { border: "none", background: "none", cursor: "pointer", font: "inherit", fontSize: "13px", lineHeight: "20px", height: "22px", minWidth: "22px", padding: "0 4px", borderRadius: "6px", color: "var(--dsw-alias-label-secondary)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" },
			zoomBtnHover: { background: "var(--dsw-alias-interactive-bg-hover)", color: "var(--dsw-alias-label-primary)" },
			zoomBtnDisabled: { opacity: 0.4, cursor: "default" },
			// 百分比标签：tabular-nums 防数字抖动。
			zoomLabel: { flex: "none", minWidth: "38px", textAlign: "center", fontSize: "11px", lineHeight: "20px", color: "var(--dsw-alias-label-secondary)", fontVariantNumeric: "tabular-nums", userSelect: "none" },
			zoomFitBtn: { border: "none", background: "none", cursor: "pointer", font: "inherit", fontSize: "12px", lineHeight: "20px", height: "22px", padding: "0 8px", borderRadius: "6px", color: "var(--dsw-alias-label-secondary)", flex: "none" },
			// 035 节点搜索：缩放条同款浮层容器，挂在缩放条正下方（顶 44px），
			// 全部复用宿主主题变量，亮暗/换肤自动跟随。
			searchBar: { position: "absolute", top: "44px", right: "12px", zIndex: 5, display: "inline-flex", alignItems: "center", gap: "2px", padding: "3px", borderRadius: "8px", background: "var(--dsw-alias-bg-layer-3)", border: "1px solid var(--dsw-alias-border-l2)", boxShadow: "var(--dsw-shadow-l2)" },
			searchInput: { flex: "none", width: "108px", height: "22px", boxSizing: "border-box", padding: "0 8px", borderRadius: "6px", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", font: "inherit", fontSize: "12px", outline: "none" },
			searchCount: { flex: "none", minWidth: "38px", textAlign: "center", fontSize: "11px", lineHeight: "20px", color: "var(--dsw-alias-label-secondary)", fontVariantNumeric: "tabular-nums", userSelect: "none", whiteSpace: "nowrap" },
			// 027 内嵌头部（sidebar 模式）：BS 外层已有 Tab 头部，内嵌只保留一行
			// 紧凑工具栏——脑图列表标签 + 当前脑图标签 + 导出按钮（行尾）。
			// 原生侧栏标签条 38px + 此工具栏 38px = 官方会话头部最低 76px。
			// 固定 border-box 高度；操作区独立横滚，避免窄栏/授权文案撑高分隔线。
			sbToolbar: { display: "flex", alignItems: "stretch", gap: 0, height: "38px", padding: 0, boxSizing: "border-box", background: "color-mix(in srgb,var(--dsw-alias-bg-base) 88%,var(--dsw-alias-bg-layer-2))", borderBottom: "0.5px solid var(--dsw-alias-border-l3)", flex: "none", minWidth: 0 },
			sbTabs: { display: "flex", alignItems: "stretch", flex: "1 1 auto", minWidth: 0, gap: "2px", paddingTop: "3px", boxSizing: "border-box", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none" },
			sbActions: { display: "flex", alignItems: "center", flex: "0 1 auto", minWidth: 0, maxWidth: "65%", gap: "6px", padding: "3px 7px", boxSizing: "border-box", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none", whiteSpace: "nowrap" },
		};

		// 内嵌界面与 Better Sidebar 共用宿主字体角色；变量缺失时仍有完整回退。
		// 清除字号/行高等长属性，避免覆盖 font 简写中的主题值。
		const SIDEBAR_BODY_FONT = "var(--dsw-font-s-14, 400 14px/22px sans-serif)";
		const SIDEBAR_UI_FONT = "var(--dsw-font-xxs-12, 400 12px/18px sans-serif)";
		function sidebarFontStyle(style, font = SIDEBAR_UI_FONT) {
			const { fontSize, lineHeight, fontWeight, fontFamily, ...rest } = style;
			return { ...rest, font };
		}
		const SIDEBAR_STYLES = {
			...S,
			sbRoot: { display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0, minWidth: 0, font: SIDEBAR_BODY_FONT },
			sbToolbar: sidebarFontStyle(S.sbToolbar),
			sbTab: sidebarFontStyle(S.tab),
			sbTabActive: S.tabActive,
			sbTabWrap: S.tabWrap,
			sbTabTitle: sidebarFontStyle(S.tabTitle),
			sbTabClose: sidebarFontStyle(S.tabClose),
			action: sidebarFontStyle(S.action),
			emptyHint: sidebarFontStyle(S.emptyHint),
			treeRefresh: sidebarFontStyle(S.treeRefresh),
			treeError: sidebarFontStyle(S.treeError),
			treeMenuItem: sidebarFontStyle(S.treeMenuItem),
			loadingText: sidebarFontStyle(S.loadingText, SIDEBAR_BODY_FONT),
			loadingErrorText: sidebarFontStyle(S.loadingErrorText, SIDEBAR_BODY_FONT),
			retryBtn: sidebarFontStyle(S.retryBtn),
			treeList: { ...S.treeList, gap: 0 },
			treeRow: { ...sidebarFontStyle(S.treeRow, SIDEBAR_BODY_FONT), minHeight: "34px", flexShrink: 0, gap: "6px", color: "var(--dsw-alias-label-primary)" },
			treeRootRow: { color: "var(--dsw-alias-label-primary)" },
			treeRowMd: { color: "var(--dsw-alias-label-primary)" },
			// M 与文件名共用主题前景色；透明底避免主题品牌色与浅底碰撞。
			// 独立声明字号/字重，不受宿主字体简写与字体切换影响。
			mdBadge: { ...S.mdBadge, width: "16px", height: "16px", boxSizing: "border-box", border: "1px solid currentColor", borderRadius: "3px", fontFamily: "system-ui, sans-serif", fontSize: "12px", fontWeight: 800, lineHeight: 1, background: "transparent", color: "inherit" },
		};
		function workspaceStyles(variant) {
			return variant === "sidebar" ? SIDEBAR_STYLES : S;
		}

		/** 015 分段选择控件（线型/卡片风格）。 */
		function Segmented(props) {
			const { options, value, onChange, disabled } = props;
			return (0, react_jsx_runtime.jsx)("div", { style: S.segmentRow, children: options.map((opt) => (0, react_jsx_runtime.jsx)("button", {
				key: opt.value,
				type: "button",
				style: value === opt.value ? { ...S.segmentBtn, ...S.segmentBtnActive } : S.segmentBtn,
				disabled,
				onClick: () => onChange(opt.value),
				children: opt.label,
			}, opt.value)) });
		}

		/**
		 * 015 设置面板（settings.section 页面，root scope）：读写 host 的
		 * settings namespace "mindmap"。节点主题三件套（线/卡片/颜色）+ 面板宽度；
		 * 写入确认策略在这里可见；当前会话的授权状态由脑图工作区显示。
		 */
		function SettingsPanel(props) {
			const { mindmapFace } = props;
			const [value, setValue] = react.useState(null);
			const [saving, setSaving] = react.useState(false);
			const [notice, setNotice] = react.useState("");
			const [error, setError] = react.useState("");

			react.useEffect(() => {
				let alive = true;
				(async () => {
					try {
						const v = mindmapFace && typeof mindmapFace.readSettings === "function" ? await mindmapFace.readSettings() : null;
						if (!alive) return;
						if (v === null) setError(t("settings.loadError"));
						setValue({
							approvalMode: v && v.requireApproval === false ? "off" : v && ["per-operation", "session", "off"].includes(v.approvalMode) ? v.approvalMode : "session",
							// 布局方向：未知值/旧设置读不到都回落横向。
							layoutDirection: normalizeLayoutDirection(v && v.layoutDirection),
							lineStyle: v && v.lineStyle === "curve" ? "curve" : "elbow",
							cardStyle: v && v.cardStyle === "square" ? "square" : "rounded",
							colorTheme: v && COLOR_THEMES[v.colorTheme] ? v.colorTheme : "ocean",
							defaultPanelWidth: v && typeof v.defaultPanelWidth === "number" ? v.defaultPanelWidth : 42,
							// 018：旧设置/读不到都默认开（!== false 语义）。
							growthAnimation: !(v && v.growthAnimation === false),
							includeAIToolMarker: !(v && v.includeAIToolMarker === false),
						});
					} catch (err) {
						if (alive) setError(String(err?.message ?? err));
					}
				})();
				return () => {
					alive = false;
				};
			}, [mindmapFace]);

			async function save(patch) {
				setSaving(true);
				setError("");
				setNotice("");
				try {
					if (!mindmapFace || typeof mindmapFace.updateSettings !== "function") throw new Error(t("settings.serviceUnavailable"));
					await mindmapFace.updateSettings(patch);
					settingsBus.bump(); // 通知脑图面板重读主题（面板常驻，open 不变）
					setNotice(t("settings.saved"));
					return true;
				} catch (err) {
					setError(String(err?.message ?? err));
					return false;
				} finally {
					setSaving(false);
				}
			}

			if (value === null) {
				return (0, react_jsx_runtime.jsx)("div", { style: S.settingsWrap, children: error
					? (0, react_jsx_runtime.jsx)("p", { style: S.settingsError, children: error })
					: (0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.loading") }) });
			}

			const setField = (patch) => {
				setValue({ ...value, ...patch });
				save(patch);
			};
			const changeWidth = (e) => {
				const raw = Number(e.target.value);
				const next = Number.isFinite(raw) ? Math.min(80, Math.max(20, Math.round(raw))) : value.defaultPanelWidth;
				setValue({ ...value, defaultPanelWidth: next });
			};
			const commitWidth = () => {
				save({ defaultPanelWidth: value.defaultPanelWidth });
			};
			return (0, react_jsx_runtime.jsxs)("div", { style: S.settingsWrap, children: [
				(0, react_jsx_runtime.jsx)("p", { style: S.settingsGroupTitle, children: t("settings.group.layout") }),
				(0, react_jsx_runtime.jsxs)("div", { style: S.settingsGroup, children: [
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.direction") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [{ value: "horizontal", label: t("settings.option.horizontal") }, { value: "vertical", label: t("settings.option.vertical") }],
							value: value.layoutDirection,
							disabled: saving,
							onChange: (v) => setField({ layoutDirection: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.layoutHint") }),
				] }),
				(0, react_jsx_runtime.jsx)("p", { style: S.settingsGroupTitle, children: t("settings.group.theme") }),
				(0, react_jsx_runtime.jsxs)("div", { style: S.settingsGroup, children: [
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.theme.line") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [{ value: "elbow", label: t("settings.option.elbow") }, { value: "curve", label: t("settings.option.curve") }],
							value: value.lineStyle,
							disabled: saving,
							onChange: (v) => setField({ lineStyle: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.theme.card") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [{ value: "rounded", label: t("settings.option.rounded") }, { value: "square", label: t("settings.option.square") }],
							value: value.cardStyle,
							disabled: saving,
							onChange: (v) => setField({ cardStyle: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.theme.color") }),
						(0, react_jsx_runtime.jsx)("div", { style: S.swatchRow, children: [
							{ value: "ocean", label: t("settings.theme.ocean") },
							{ value: "sunset", label: t("settings.theme.sunset") },
							{ value: "forest", label: t("settings.theme.forest") },
						].map((theme) => {
							// 019：色点读令牌表（该主题的强标题强调色）。
							const dot = resolveToken("color.accent.heading.strong", COLOR_THEMES[theme.value]);
							return (0, react_jsx_runtime.jsxs)("button", {
								key: theme.value,
								type: "button",
								style: value.colorTheme === theme.value ? { ...S.swatchBtn, ...S.swatchActive } : S.swatchBtn,
								disabled: saving,
								onClick: () => setField({ colorTheme: theme.value }),
								children: [
									(0, react_jsx_runtime.jsx)("span", { style: { ...S.swatchDot, background: dot } }),
									theme.label,
								],
							}, theme.value);
						}) }),
					] }),
				] }),
				(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.themeHint") }),
				(0, react_jsx_runtime.jsx)("p", { style: S.settingsGroupTitle, children: t("settings.group.panel") }),
				(0, react_jsx_runtime.jsxs)("div", { style: S.settingsGroup, children: [
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.panel.defaultWidth") }),
						(0, react_jsx_runtime.jsx)("input", {
							type: "number",
							min: 20,
							max: 80,
							value: value.defaultPanelWidth,
							disabled: saving,
							onChange: changeWidth,
							onBlur: commitWidth,
							style: S.settingsInput,
						}),
					] }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.panel.widthHint") }),
					// 018 生长动画开关：每次更新后新增/变化节点逐个渐显；关掉即整棵直出。
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.panel.growthAnimation") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [{ value: true, label: t("settings.option.on") }, { value: false, label: t("settings.option.off") }],
							value: value.growthAnimation,
							disabled: saving,
							onChange: (v) => setField({ growthAnimation: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.panel.growthHint") }),
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.panel.aiMarker") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [{ value: true, label: t("settings.option.on") }, { value: false, label: t("settings.option.off") }],
							value: value.includeAIToolMarker,
							disabled: saving,
							onChange: (v) => setField({ includeAIToolMarker: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.panel.aiMarkerHint") }),
				] }),
				(0, react_jsx_runtime.jsx)("p", { style: S.settingsGroupTitle, children: t("settings.group.approval") }),
				(0, react_jsx_runtime.jsxs)("div", { style: S.settingsGroup, children: [
					(0, react_jsx_runtime.jsxs)("div", { style: S.settingsRow, children: [
						(0, react_jsx_runtime.jsx)("span", { style: S.settingsLabel, children: t("settings.approval.frequency") }),
						(0, react_jsx_runtime.jsx)(Segmented, {
							options: [
								{ value: "per-operation", label: t("settings.approval.perOperation") },
								{ value: "session", label: t("settings.approval.session") },
								{ value: "off", label: t("settings.approval.off") },
							],
							value: value.approvalMode,
							disabled: saving,
							onChange: (v) => setField({ approvalMode: v }),
						}),
					] }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: value.approvalMode === "session" ? t("settings.approval.sessionHint") : value.approvalMode === "off" ? t("settings.approval.offHint") : t("settings.approval.perOperationHint") }),
					(0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.approval.fullAccessHint") }),
					value.approvalMode === "session" ? (0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.approval.statusHint") }) : null,
				] }),
				saving ? (0, react_jsx_runtime.jsx)("p", { style: S.settingsHint, children: t("settings.saving") }) : null,
				notice ? (0, react_jsx_runtime.jsx)("p", { style: S.settingsNotice, children: notice }) : null,
				error ? (0, react_jsx_runtime.jsx)("p", { style: S.settingsError, children: error }) : null,
			] });
		}

		//#region 019 血肉渲染：行内格式 + 大一统链接 + 表格块（规范源：003）
		// 行内格式统一扫描序：图片/链接 → 行内代码 → 粗体 → 删除线 → 斜体 → 裸链接。
		// 先命中先生效，裸链接放最后，避免吞掉已被 [文字](url) 消费的 URL。
		// 裸链接字符类排除 CJK 标点与全角符号（，。、；（）……），
		// 否则中文句读被吞进 URL；ASCII 括号放行，由配平裁剪兜底。
		// 链接 URL 的嵌套括号亲缘度见 markdown.js 的 LINK_URL（四处同源）。
		const INLINE_PATTERN = new RegExp(
			"(!?\\[[^\\]]*\\]\\(" + LINK_URL + "\\))" +
			"|(`[^`]+`)" +
			"|(\\*\\*[^*]+\\*\\*)" +
			"|(~~[^~]+~~)" +
			"|(\\*[^*\\s][^*]*\\*)" +
			"|(https?:\\/\\/[^\\s\\u3000-\\u303f\\uff00-\\uffef]+)",
			"g"
		);

		/** 大一统链接点击：在机器浏览器打开（新标签页），不触发画布聚焦缩放。 */
		function openLink(event, url) {
			event.stopPropagation();
			// 只在 window.open 成功后 preventDefault：宿主拦截（返回 null 或
			// 抛错）时不拦，锚点自带的 target=_blank 原生导航接管——链接永远可达。
			// （旧版 catch 里给只读属性 defaultPrevented 赋值是死代码，拦了默认
			// 行为又开不了窗，链接彻底点不开。）
			let opened = null;
			try {
				opened = window.open(url, "_blank", "noopener");
			} catch {
				opened = null;
			}
			if (!opened) return;
			event.preventDefault();
		}

		/**
		 * 038 行内链接 token 拆解：`[文字](url)` / `![alt](url)` → { bang, label, url }。
		 * token 形态由 INLINE_PATTERN 第 1 组保证（label 不含 `]`、以 `)` 收尾），这里做
		 * 纯切片而不重复解析：旧版用**第二个正则**重解析 token，两处正则一旦不同步
		 * （实测：只改一处）parsed 为 null，`parsed[3]` 直接 TypeError 炸整个渲染。
		 * 契约失配时返回 null，调用方原样退化为纯文本——不抛异常、不丢字符。
		 */
		function parseInlineLinkToken(token) {
			if (typeof token !== "string" || token.length < 4) return null;
			const bang = token[0] === "!";
			const open = token.indexOf("](");
			// open 必须正好是标签的收尾方括号：更早/未命中说明 label 里混了 `]`，
			// 形态与 INLINE_PATTERN 的 `[^\]]*` 契约不符。
			if (open < 0 || open !== token.indexOf("]") || !token.endsWith(")")) return null;
			return { bang, label: token.slice(bang ? 2 : 1, open), url: token.slice(open + 2, -1) };
		}

		/**
		 * 零依赖行内渲染器：任何块（文本/Markdown/列表/表格单元格）的内容都走这里。
		 * 链接完整呈现、永不缩减（缩减=阉割信息，003 §7）；无预览、无加载态。
		 * 返回 React 子节点数组（无格式时原样返回字符串）。
		 */
		function renderInline(text, keyPrefix) {
			const source = String(text ?? "");
			INLINE_PATTERN.lastIndex = 0;
			const out = [];
			let last = 0;
			let k = 0;
			let m;
			while ((m = INLINE_PATTERN.exec(source)) !== null) {
				if (m.index > last) out.push(source.slice(last, m.index));
				const token = m[0];
				const key = `${keyPrefix || "i"}-${k++}`;
				if (m[1]) {
					// [文字](url) 或 ![alt](url)。图片块暂缓（003 §9）：图语法退化为
					// 指向原图的链接，同时把 alt 与原图地址都完整呈现（不缩减）。
					// URL 的括号嵌套由 INLINE_PATTERN 负责识别，这里只做切片（契约见
					// parseInlineLinkToken）。
					const parsed = parseInlineLinkToken(token);
					// scheme 白名单：只放行 http/https/mailto。javascript:/data:
					// 等不进 href，整串原样退化为纯文本（不缩减，也不可执行）。
					// parsed 为 null（token 形态意外）同样退化为纯文本，不炸渲染。
					if (!parsed || !/^\s*(https?:|mailto:)/i.test(parsed.url)) {
						out.push(token);
					} else {
						// 普通链接标签取文字（无文字显地址）；图语法带 alt 时两者都完整呈现。
						const label = parsed.bang
							? (parsed.label ? `${parsed.label} (${parsed.url})` : parsed.url)
							: (parsed.label || parsed.url);
						out.push((0, react_jsx_runtime.jsx)("a", {
							key,
							href: parsed.url,
							target: "_blank",
							rel: "noopener noreferrer",
							style: S.inlineLink,
							title: parsed.url,
							onClick: (e) => openLink(e, parsed.url),
							children: label,
						}, key));
					}
				} else if (m[2]) {
					out.push((0, react_jsx_runtime.jsx)("code", { key, style: S.inlineCode, children: token.slice(1, -1) }, key));
				} else if (m[3]) {
					out.push((0, react_jsx_runtime.jsx)("strong", { key, children: token.slice(2, -2) }, key));
				} else if (m[4]) {
					out.push((0, react_jsx_runtime.jsx)("s", { key, children: token.slice(2, -2) }, key));
				} else if (m[5]) {
					out.push((0, react_jsx_runtime.jsx)("em", { key, children: token.slice(1, -1) }, key));
				} else {
					// 裸链接：完整显示、可点击。维基式配平括号属于 URL；未配平的
					// 尾 ) 退回正文当纯文本——href 干净，可见文本不丢字符。
					let url = token;
					let opens = 0;
					let closes = 0;
					for (const ch of url) {
						if (ch === "(") opens += 1;
						else if (ch === ")") closes += 1;
					}
					while (closes > opens && url.endsWith(")")) {
						url = url.slice(0, -1);
						closes -= 1;
					}
					out.push((0, react_jsx_runtime.jsx)("a", {
						key,
						href: url,
						target: "_blank",
						rel: "noopener noreferrer",
						style: S.inlineLink,
						title: url,
						onClick: (e) => openLink(e, url),
						children: url,
					}, key));
					if (url.length < token.length) out.push(token.slice(url.length));
				}
				last = m.index + token.length;
			}
			if (last < source.length) out.push(source.slice(last));
			return out.length > 1 || (out.length === 1 && typeof out[0] !== "string") ? out : source;
		}

		/** 表格块渲染：完整网格（全量行列、单元格内换行、表头加重），单元格不拆。 */
		function renderTableBlock(node) {
			const rows = (node.data && node.data.rows) || [];
			if (rows.length === 0) return renderInline(node.topic, node.id);
			return (0, react_jsx_runtime.jsx)("div", { style: S.tableWrap, children: (0, react_jsx_runtime.jsx)("table", { style: S.tableGrid, children: (0, react_jsx_runtime.jsx)("tbody", { children: rows.map((row, ri) => (0, react_jsx_runtime.jsx)("tr", { children: row.map((cell, ci) => (0, react_jsx_runtime.jsx)(ri === 0 ? "th" : "td", {
				style: ri === 0 ? { ...S.tableCell, ...S.tableHeaderCell } : S.tableCell,
				children: renderInline(cell, `${node.id}-${ri}-${ci}`),
			}, ci)) }, ri)) }) }) });
		}
		//#endregion

		function NodeBox(props) {
			const { node, theme, revealDelay, selectedId, onCodePanel, matchIds, activeMatchId } = props;
				const [hovered, setHovered] = react.useState(false);
			const boxRef = react.useRef(null);
			// 020 长度治理：散文类块（text/md/list/quote）套 6 行截断；clamped = 实测
			// 真的溢出了（scrollHeight>clientHeight），悬停浮层看全文（复用代码浮层）。
			const isProse = node.kind === "text" || node.kind === "md" || node.kind === "list" || node.kind === "quote";
			const [clamped, setClamped] = react.useState(false);
			react.useLayoutEffect(() => {
				const el = boxRef.current;
				if (!el || !isProse) {
					if (clamped) setClamped(false);
					return;
				}
				const overflow = el.scrollHeight > el.clientHeight + 1;
				if (overflow !== clamped) setClamped(overflow);
			}, [node.topic, node.kind]);
			// 019 皮肤层：颜色/圆角/阴影/状态全部由 resolveNodeStyle 纯函数生成。
			const style = {
				...S.box,
				...(isProse ? S.boxClamp : null),
				...resolveNodeStyle(node, {
					colorTheme: theme && theme.colorTheme,
					cardStyle: theme && theme.cardStyle,
					states: {
						hovered,
						selected: selectedId === node.id,
						// 035 搜索命中：普通命中轻描边，活动命中的命中节点双层强调环。
						matched: Boolean(matchIds && matchIds.has(node.id)),
						matchActive: activeMatchId === node.id,
					},
				}),
			};
			// 020 表格块不参与散文 320px 宽上限：完整网格需要更宽书写面，
			// 单独放到 680；超出部分盒内横滚（003 §8 结构类保留形态）。
			if (node.kind === "table") style.maxWidth = 680;
			// 018 生长动画：动画挂在内层节点盒（外层被连线测量，不能带 transform）。
			if (revealDelay !== undefined) style.animationDelay = `${revealDelay}ms`;

			function handleEnter() {
				setHovered(true);
				// 019 代码块 / 020 截断散文块：盒内紧凑，悬停浮起面板看全文（003 §5.3）。
				if ((node.kind === "code" || clamped) && onCodePanel && boxRef.current) {
					onCodePanel({ node, anchor: boxRef.current.getBoundingClientRect() });
				}
			}
			function handleLeave() {
				setHovered(false);
				if ((node.kind === "code" || clamped) && onCodePanel) onCodePanel(null);
			}

			const children = node.kind === "placeholder"
				? t("node.placeholder")
				: node.kind === "table"
					? renderTableBlock(node)
					: renderInline(node.topic, node.id);
			// 截断块的全文走浮层，原生 title 气泡会与之重复，故截断时不挂 title。
			const title = node.kind === "code" ? `${node.topic}\n\n${t("render.codeHoverHint")}` : clamped ? undefined : node.topic;
			return (0, react_jsx_runtime.jsx)("div", {
				ref: boxRef,
				style,
				title,
				className: revealDelay !== undefined ? "dsh-mm-reveal" : undefined,
				onMouseEnter: handleEnter,
				onMouseLeave: handleLeave,
				children,
			});
		}

		/** 递归树：节点盒 + 子节点列/行 + 连线层（015 支持折线/曲线两种线型；
		 * 支持横向左→右与纵向上→下两种生长方向）。 */
		function TreeRow(props) {
			const { node, theme, onNodeContextMenu, reveal, selectedId, onCodePanel, collapsed, onToggleCollapse, matchIds, activeMatchId } = props;
			// 025 折叠：纯视图态——markdown 资产不变，导出仍取完整子树。
			const hasChildren = Boolean(node.children && node.children.length > 0);
			const isCollapsed = hasChildren && Boolean(collapsed && collapsed.has(node.id));
			// 018 生长动画：本节点渐显延迟（新节点盒）与本行连线渐显延迟（有新子节点）。
			const revealDelay = reveal && reveal.nodes ? reveal.nodes.get(node.id) : undefined;
			const edgeRevealDelay = reveal && reveal.edges ? reveal.edges.get(node.id) : undefined;
			// 019 连线外观走令牌（皮肤层），不再硬编码。
			const overrides = COLOR_THEMES[theme && theme.colorTheme] || COLOR_THEMES.ocean;
			const connectorColor = resolveToken("connector.color", overrides);
			const connectorWidth = resolveToken("connector.width", overrides);
			// 布局方向：测量回调与 JSX（主轴、子列/子行）都要用，故提在组件体上。
			const vertical = isVerticalLayout(theme);
			const rowRef = react.useRef(null);
			const boxWrapRef = react.useRef(null);
			const childRefs = react.useRef([]);
			// 016：一次测量 = 连线 + 行本地尺寸，单键防抖。坐标全部换算到行
			// 「本地空间」（视觉像素 ÷ 缩放因子，由隐形探针实测），SVG 用
			// viewBox 把用户空间钉在本地空间——CSS zoom 新旧实现都精确对齐，
			// 且 SVG 盒子恒等于行的视觉尺寸（绝不撑出滚动区）。
			const [layout, setLayout] = react.useState({ edges: [], w: 0, h: 0 });
			const prevKeyRef = react.useRef("");
			// 缩放探针：本地 10×10（小于最小节点盒，永不溢出行），visibility
			// 隐藏。getBoundingClientRect 返回 10×zoom → 实测缩放因子。
			const probeRef = react.useRef(null);

			// 测量父盒与各子节点的几何位置，画连线。
			// 横向：父盒右缘 → 子盒左缘（折线 = M x1 y1 H midX V y2 H x2；曲线 = 水平切出贝塞尔）；
			// 纵向：父盒下缘中点 → 子盒上缘中点（折线 = M x1 y1 V midY H x2 V y2；
			// 曲线 = 垂直切出贝塞尔）。序列化比对防 setState 循环。
			react.useLayoutEffect(() => {
				const rowEl = rowRef.current;
				const boxEl = boxWrapRef.current;
				const probeEl = probeRef.current;
				if (!rowEl || !boxEl || !probeEl) return;
				const curve = theme && theme.lineStyle === "curve";
				const measure = () => {
					// 探针实测缩放因子（视觉/本地）——与 DOM 当前状态同步，
					// 对 CSS zoom 的新旧实现（渲染期缩放 / used 值缩放）都成立。
					const scale = probeEl.getBoundingClientRect().width / 10 || 1;
					const rowRect = rowEl.getBoundingClientRect();
					const boxRect = boxEl.getBoundingClientRect();
					const next = [];
					// 折叠时子列未挂载：不量、不画线（ref 回调已置空，这里再兜一层）。
					for (const ref of isCollapsed ? [] : childRefs.current) {
						if (!ref) continue;
						const c = ref.getBoundingClientRect();
						// 视觉像素 → 行本地坐标（SVG 用户空间 = 本地空间）。
						if (vertical) {
							const x1 = (boxRect.left - rowRect.left + boxRect.width / 2) / scale;
							const y1 = (boxRect.bottom - rowRect.top) / scale;
							const x2 = (c.left - rowRect.left + c.width / 2) / scale;
							const y2 = (c.top - rowRect.top) / scale;
							const midY = (y1 + y2) / 2;
							next.push(curve
								? `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`
								: `M ${x1} ${y1} V ${midY} H ${x2} V ${y2}`);
							continue;
						}
						const x1 = (boxRect.right - rowRect.left) / scale;
						const y1 = (boxRect.top - rowRect.top + boxRect.height / 2) / scale;
						const x2 = (c.left - rowRect.left) / scale;
						const y2 = (c.top - rowRect.top + c.height / 2) / scale;
						const midX = (x1 + x2) / 2;
						next.push(curve
							? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
							: `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`);
					}
					const w = rowRect.width / scale;
					const h = rowRect.height / scale;
					const key = `${w.toFixed(2)}x${h.toFixed(2)}|${next.join("|")}`;
					if (prevKeyRef.current === key) return;
					prevKeyRef.current = key;
					setLayout({ edges: next, w, h });
				};
				measure();
				let observer = null;
				if (typeof ResizeObserver !== "undefined") {
					observer = new ResizeObserver(measure);
					observer.observe(rowEl);
					observer.observe(boxEl);
				}
				window.addEventListener("resize", measure);
				return () => {
					if (observer) observer.disconnect();
					window.removeEventListener("resize", measure);
				};
			});

			// 016 点击聚焦标记：row = 该节点的整棵子树边界（盒+子列），node = 节点盒本身；
				// 画布层用事件委托 closest 定位（递归树不逐层传回调）。
				return (0, react_jsx_runtime.jsxs)("div", { ref: rowRef, "data-mindmap-row": "", style: { ...(vertical ? S.rowVertical : S.row), position: "relative" }, children: [
				// 缩放探针（本地 10×10，隐形，点击穿透）。
				(0, react_jsx_runtime.jsx)("div", { ref: probeRef, style: { position: "absolute", top: 0, left: 0, width: 10, height: 10, visibility: "hidden", pointerEvents: "none" } }),
				layout.edges.length > 0 && layout.w > 0 && layout.h > 0
					? (0, react_jsx_runtime.jsx)("svg", {
						// width/height = 本地尺寸 → 视觉 = 本地×zoom，恒等于行尺寸；
						// viewBox 把用户空间钉在本地空间，路径坐标（本地）精确落位。
						width: layout.w,
						height: layout.h,
						viewBox: `0 0 ${layout.w} ${layout.h}`,
						preserveAspectRatio: "none",
						style: edgeRevealDelay !== undefined ? { ...S.edgeLayer, animationDelay: `${edgeRevealDelay}ms` } : S.edgeLayer,
						// 018：新子节点出现时连线同步浮现（延迟 = 最早新子节点的错峰）。
						className: edgeRevealDelay !== undefined ? "dsh-mm-edge-reveal" : undefined,
						children: layout.edges.map((d, i) => (0, react_jsx_runtime.jsx)("path", {
							key: i,
							d,
							stroke: connectorColor,
							strokeWidth: connectorWidth,
							fill: "none",
							// 016：CSS zoom 缩放下 strokeWidth 会被一并缩放，缩小后线变
							// 亚像素、模糊看不清；vectorEffect=non-scaling-stroke 让线宽
							// 保持不变（任何缩放下都是 1.5px 视觉宽度）。
							vectorEffect: "non-scaling-stroke",
						}, i)),
					})
					: null,
				(0, react_jsx_runtime.jsx)("div", {
					ref: boxWrapRef,
					"data-mindmap-node": "",
					// 019：节点 id 挂在盒包裹上，画布点击聚焦时据此记选中态。
					"data-mindmap-node-id": node.id,
					style: { flex: "0 0 auto", cursor: "pointer" },
					// 017 节点右键：弹「复制/导出为图片」菜单；stopPropagation 免触
					// 画布空白拦截（空白处只拦默认菜单、不弹自己的）。
					onContextMenu: onNodeContextMenu ? (e) => {
						e.preventDefault();
						e.stopPropagation();
						onNodeContextMenu(e, node);
					} : undefined,
					children: (0, react_jsx_runtime.jsx)(NodeBox, { node, theme, revealDelay, selectedId, onCodePanel, matchIds, activeMatchId }),
				}),
				// 025 折叠开关：坐在盒与子列之间的连线起点上（有子节点才出现）。
				// stopPropagation 保证点它不触发画布的「点节点聚焦 / 点空白取消选中」。
				hasChildren
					? (0, react_jsx_runtime.jsx)("button", {
						type: "button",
						"data-mindmap-collapse": "",
						style: S.collapseToggle,
						title: isCollapsed ? t("render.collapseExpand", { count: countDescendants(node) }) : t("render.collapse"),
						"aria-expanded": isCollapsed ? "false" : "true",
						onClick: (e) => {
							e.preventDefault();
							e.stopPropagation();
							if (onToggleCollapse) onToggleCollapse(node.id);
						},
						children: isCollapsed ? "+" : "−",
					})
					: null,
				hasChildren && !isCollapsed
					? (0, react_jsx_runtime.jsx)("div", { style: vertical ? S.childrenRowVertical : S.childrenColumn, "data-mindmap-children": "", children: node.children.map((child, idx) => (0, react_jsx_runtime.jsx)("div", {
						key: child.id,
						ref: (el) => {
							childRefs.current[idx] = el;
						},
						children: (0, react_jsx_runtime.jsx)(TreeRow, { node: child, theme, onNodeContextMenu, reveal, selectedId, onCodePanel, collapsed, onToggleCollapse, matchIds, activeMatchId }),
					}, child.id)) })
					: null,
				] });
				}

		//#region 038 脑图区主体模式：目录 / 加载中 / 解析失败 / 画布（纯函数，经 internals 供测试）
		/**
		 * 解析失败必须显式成态：旧版把解析异常吞成 null，渲染层随即走目录分支——
		 * tab 停在脑图上、内容区却是目录列表，用户看不到任何提示（038 评审发现）。
		 * 抽成纯函数让四个分支都能单测，组件只按返回值分派。
		 */
		// 四态枚举：workspacerender.js 的分派与测试断言都引用这份常量，
		// 避免裸串散落、拼写失配静默走错分支。
		const BODY_MODE = Object.freeze({ tree: "tree", loading: "loading", error: "error", canvas: "canvas" });
		function mindmapBodyMode(active, treeTab, doc, tree, parseError) {
			if (active === treeTab) return BODY_MODE.tree;
			if (doc && doc.op === "local") return BODY_MODE.loading;
			if (parseError) return BODY_MODE.error;
			if (!tree) return BODY_MODE.tree;
			return BODY_MODE.canvas;
		}
		//#endregion

				//#region 016 脑图画布：居中呈现 + 缩放控制（右上角）
				// 缩放契约：手动范围 [0.25, 3]，每级 ×1.2；自动适配/聚焦时
				// 节点正文的有效字号至少 12px（「全图」是显式例外：用户可主动要求一屏看全）。
				// 适配计算四周留 48px 余量
				//（16px 视觉内距 + 经典滚动条占位，避免「适配→滚动条出现→视口变
				// 窄→再适配」的抖动循环）。
				// 033 focusJump：点击聚焦通常最多 ×2 / ÷2；手动缩至不可读后
				// 点击聚焦会直接回到可读范围。
				// 巨图点叶子不再一步怼到 100%，连点渐进 drill。narrowView：视口宽
				// 低于该值（sidebar 最窄 280px）时改按高度适配——横向适配在窄面板
				// 永远占主导会把子树压得过小，宽度溢出交给平移（横向本就一等公民）。
				// animMs：033 平滑过渡时长上限（限长、可中断、熔断后退化瞬时）。
				const MIN_READABLE_FONT_SIZE = 12;
				const ZOOM = { min: 0.25, max: 3, step: 1.2, padding: 48, focusMax: 1, focusJump: 2, narrowView: 400, animMs: 250, readableFloor: MIN_READABLE_FONT_SIZE / NODE_FONT_SIZE };
				// 034 聚焦锚位（视口比例）：树向右生长，节点压在左侧 1/4 处、
				// 垂直居中，右侧 3/4 视野铺开子级。动画从点击位置插值到此锚位。
				const FOCUS_ANCHOR = { x: 0.25, y: 0.5 };

				/** 缩放夹取：非有限值/≤0 回退 1，否则夹到 [min, max]。 */
				function clampZoom(value) {
				if (!Number.isFinite(value) || value <= 0) return 1;
				return Math.min(ZOOM.max, Math.max(ZOOM.min, value));
				}

				/** 步进缩放：direction>0 放大（×step），否则缩小（÷step），结果夹取。 */
				function stepZoom(value, direction) {
				const base = clampZoom(value);
				return clampZoom(direction > 0 ? base * ZOOM.step : base / ZOOM.step);
				}

				/** 自动适配不会把 13px 节点文字缩到 12px 以下；手动缩放仍可低于此值。 */
				function readableZoom(value) {
					return Math.max(ZOOM.readableFloor, clampZoom(value));
				}

				/** 适配比例：小图不放大；大图不低于可读下限，溢出部分交给滚动/平移。 */
				function fitZoom(treeW, treeH, viewW, viewH) {
					if (!(treeW > 0) || !(treeH > 0) || !(viewW > 0) || !(viewH > 0)) return 1;
					// 033 窄视口（sidebar）：按高度适配，宽度溢出靠平移。
					if (viewW < ZOOM.narrowView) return readableZoom(Math.min((viewH - ZOOM.padding) / treeH, 1));
					return readableZoom(Math.min((viewW - ZOOM.padding) / treeW, (viewH - ZOOM.padding) / treeH, 1));
				}

				/**
				 * 全图比例：与 fitZoom 同一公式，但不受可读下限约束；窄视口也按
				 * 宽高同时计算。仍夹在 [min, max]，极大图触到 25% 后可能继续溢出。
				 */
				function fitAllZoom(treeW, treeH, viewW, viewH) {
					if (!(treeW > 0) || !(treeH > 0) || !(viewW > 0) || !(viewH > 0)) return 1;
					return clampZoom(Math.min((viewW - ZOOM.padding) / treeW, (viewH - ZOOM.padding) / treeH, 1));
				}

				/**
				 * 子树聚焦比例：适配整棵子树（区别于全局适配，允许放大到 focusMax），
				 * 叶子/小子树不会怼脸、巨子树夹可读下限；零/非法尺寸返回 1。
				 * 033 窄视口同 fitZoom：按高度适配（子树行通常宽而扁，窄面板里
				 * 横向适配会把整行压到不可读）。
				 */
				function focusZoom(treeW, treeH, viewW, viewH) {
					if (!(treeW > 0) || !(treeH > 0) || !(viewW > 0) || !(viewH > 0)) return 1;
					if (viewW < ZOOM.narrowView) return readableZoom(Math.min((viewH - ZOOM.padding) / treeH, ZOOM.focusMax));
					return readableZoom(Math.min((viewW - ZOOM.padding) / treeW, (viewH - ZOOM.padding) / treeH, ZOOM.focusMax));
				}

				/**
				 * 033 点击聚焦跳变钳制：目标比例相对当前值单次最多变化 focusJump 倍
				 *（放大 ×2 / 缩小 ÷2），超出则截到边界。放置在调用点而非 focusZoom
				 * 内——focusZoom 保持「无状态适配计算」语义（测试直测），跳变限制
				 * 需要知道当前值，属交互层策略。连续点击逐步逼近，方向不变。
				 */
				function clampFocusJump(target, current) {
					const value = clampZoom(target);
					const base = clampZoom(current);
					return Math.min(base * ZOOM.focusJump, Math.max(base / ZOOM.focusJump, value));
				}

				/** 033 项3：按结构 id 找当前树里的节点盒（遍历比对属性值，不做选择器
				 *  拼接——结构 id 虽是数字路径，这里不依赖该假设）。找不到返回 null。 */
				function findBoxByNodeId(scroller, id) {
					if (!scroller || typeof scroller.querySelectorAll !== "function") return null;
					const boxes = scroller.querySelectorAll("[data-mindmap-node-id]");
					for (const el of boxes) {
						if (el.getAttribute("data-mindmap-node-id") === id) return el;
					}
					return null;
				}

				/** 033 项3：把完全离开视口的盒子拉回最近边的最小滚动位移（视口坐标
				 *  系，正 = 向右/下滚）。部分可见或在内返回 0——不打扰用户视角。
				 *  margin = 拉回后与视口边保留的呼吸余量。 */
				function edgePullOffsets(box, view, margin) {
					let dx = 0;
					let dy = 0;
					if (box.right < view.left) dx = box.left - (view.left + margin);
					else if (box.left > view.right) dx = box.right - (view.right - margin);
					if (box.bottom < view.top) dy = box.top - (view.top + margin);
					else if (box.top > view.bottom) dy = box.bottom - (view.bottom - margin);
					return { x: dx, y: dy };
				}

				//#region 021 画布平移：拖拽手势（中键 / 空白处左键 / 空格+左键）
				// 平移契约（三条手指路径，覆盖鼠标与 Mac 触摸板）：
				//   中键拖动        —— 画布惯例，任何位置都拖（压节点上也拖）
				//   左键空白处拖动  —— Mac 触摸板「按住拖」= 左键拖拽，走这条
				//   空格 + 左键拖动 —— 压在节点上也能拖（节点上留文字选区给左键）
				// 方向：内容跟手（按下点始终贴着指针），故 scroll = 按下时 scroll − 位移。
				// 阈值 4px 以内算「点击」：不写 scroll（手抖不挪画布）、不上抓手光标、
				// 不吞随后的 click——保留点空白取消选中 / 点节点聚焦的既有行为。
				// 触摸（触屏）不劫持——交给原生滚动，保住惯性。
				const PAN = { threshold: 4, freeRange: 0.5 };

				/** 是否在该指针按下上启动平移。button: 0 左 / 1 中 / 2 右。 */
				function shouldStartPan(button, options) {
					const { onNode = false, spaceHeld = false, touch = false } = options || {};
					if (touch) return false;
					if (button === 1) return true;
					if (button !== 0) return false;
					if (spaceHeld) return true;
					return !onNode;
				}

				/** 平移一步：目标 scroll = 按下时 scroll − 位移；moved 表示已越过点击阈值。 */
				function panScroll(start, dx, dy, threshold) {
					const limit = Number.isFinite(threshold) ? threshold : PAN.threshold;
					return {
						scrollLeft: start.scrollLeft - dx,
						scrollTop: start.scrollTop - dy,
						moved: Math.abs(dx) >= limit || Math.abs(dy) >= limit,
					};
				}

				/** 原生滚动到边缘后，用视口半宽/高的有界位移继续保持内容跟手。 */
				function freePanOffset(start, dx, dy, scrollLeft, scrollTop, viewWidth, viewHeight) {
					const limitX = Number.isFinite(viewWidth) && viewWidth > 0 ? viewWidth * PAN.freeRange : 0;
					const limitY = Number.isFinite(viewHeight) && viewHeight > 0 ? viewHeight * PAN.freeRange : 0;
					const actualLeft = Number.isFinite(scrollLeft) ? scrollLeft : start.scrollLeft;
					const actualTop = Number.isFinite(scrollTop) ? scrollTop : start.scrollTop;
					return {
						x: Math.min(limitX, Math.max(-limitX, start.offsetX + dx + actualLeft - start.scrollLeft)),
						y: Math.min(limitY, Math.max(-limitY, start.offsetY + dy + actualTop - start.scrollTop)),
					};
				}

				/** 按下点是否落在画布内的交互控件上（这类按下不启动平移，留给控件自己）。 */
				function isCanvasControl(el) {
					if (!el || typeof el.closest !== "function") return false;
					return Boolean(el.closest("button, a[href], input, textarea, select, [role='button']"));
				}

				/** 空格键是否落在可输入元素里（聊天框/输入框与面板同 document，不能抢空格）。 */
				function isTextEntry(el) {
					if (!el || typeof el.tagName !== "string") return false;
					const tag = el.tagName.toLowerCase();
					return tag === "input" || tag === "textarea" || el.isContentEditable === true;
				}

				/** 空格键是否落在「空格即激活」的控件上（按钮/链接/自定义控件）。
				 *  这类元素上不能 preventDefault，否则挡掉空格激活。 */
				function isActivatable(el) {
					if (!el || typeof el.closest !== "function") return false;
					return Boolean(el.closest("button, a[href], [role='button'], input, textarea, select, [contenteditable='true']"));
				}
				//#endregion

			/**
			* 脑图画布：滚动区（canvasScroll）+ 居中层（canvasCenter，100%/max-content
				* 双下限）+ 缩放内容（margin:auto + CSS zoom）。zoom 用 CSS zoom 而非
				* transform:scale——它影响布局，滚动范围随缩放自动正确；TreeRow 连线是
				* getBoundingClientRect 相对测量，父子同因子缩放，几何保持一致。
				* 打开（fitKey=文档路径）时自动测量并应用适配比例；用户未手动缩放前
				* ResizeObserver 持续再适配（AI 编辑改树尺寸、面板拖宽）；手动缩放后以
				* 用户为准，点「适配」或切换文档恢复自动。缩放时记录视口中心并按比例
				* 修正 scroll，视图不跳变（内容回到视口内时浏览器会自动钳制回 0）。
				*/
				function MindmapCanvas(props) {
							const { node, theme, fitKey, reveal, inputActions, readInputState } = props;
							const scrollRef = react.useRef(null);
							const contentRef = react.useRef(null);
							const zoomRef = react.useRef(1);
							const userZoomedRef = react.useRef(false);
							const anchorRef = react.useRef(null);
							// 016：上次适配时的脑图自然尺寸（getBoundingClientRect / 当前 zoom）。
							// ResizeObserver 回调里对比当前自然尺寸，差异 ≤ 2px 视为「滚动条抖动」
							// 引发的同树再测，跳过避免「适配→横向滚动条出现→视口变窄→再适配」
							// 的 33%/34%/30% 不停跳变。
							const lastNaturalRef = react.useRef(null);
						// 016 点击聚焦：记录待定位的节点盒元素。zoom 生效后的 [zoom]
						// layout effect 里量新布局，把节点滚到「水平 25% / 垂直居中」。
						const focusRef = react.useRef(null);
						// 016 已提交 zoom：DOM 真正渲染到的缩放值（[zoom] layout effect
						// 里同步）。zoomRef 可能领先于渲染提交（setState 异步），测量
						// 一律除以 committed——否则「新 zoom ÷ 旧尺寸」得到错误自然
						// 尺寸，适配值来回跳、停不下来（跳闪根源）。
						const committedZoomRef = react.useRef(1);
						// 016 熔断器：观察器触发的适配时间戳。1.5s 内第 5 次 → 判定
						// 反馈循环，自动停手（保险丝，任何未知循环都最多闪几下）。
						const fitStampRef = react.useRef([]);
						const [zoom, setZoomState] = react.useState(1);
							const [hover, setHover] = react.useState(null);
							// 037 节点右键菜单：{x, y, node}；null = 关闭。busy 标记 chat/self/path/text/
							// copy/export 中的当前动作；任一动作在途时整张菜单禁用。
							const [nodeMenu, setNodeMenu] = react.useState(null);
							const [nodeMenuBusy, setNodeMenuBusy] = react.useState(null);
							const [nodeMenuError, setNodeMenuError] = react.useState("");
							const [nodeMenuHover, setNodeMenuHover] = react.useState(null);
							const nodeMenuRef = react.useRef(null);
							// 019 选中态：点击聚焦的节点下选选中环（002 §6 状态体系）。
							const [selectedId, setSelectedId] = react.useState(null);
							// 025 折叠子树：纯视图态（不写回 markdown，导出仍取完整子树）。
							// 切换文档时全部展开；AI 改写后清掉已消失节点的折叠标记。
							const [collapsed, setCollapsed] = react.useState(() => new Set());
							// 035 节点搜索：开箱态 / 查询词 / 当前命中下标 / 待定位 id。
							// 命中列表由 useMemo 按 [node, searchQuery] 现算——O(n) 子串
							// 匹配（上千节点也是微秒级），不重 parse、不重建 DOM。
							const [searchOpen, setSearchOpen] = react.useState(false);
							const [searchQuery, setSearchQuery] = react.useState("");
							const [searchIndex, setSearchIndex] = react.useState(-1);
							const [searchReveal, setSearchReveal] = react.useState(null);
							const searchInputRef = react.useRef(null);
							// 当前命中的稳定结构 id：AI 改写树后按它找回原命中节点。
							const searchActiveIdRef = react.useRef(null);
							const searchMatches = react.useMemo(() => searchTreeMatches(node, searchQuery), [node, searchQuery]);
							const searchMatchIds = searchMatches.length > 0 ? new Set(searchMatches) : null;
							// 渲染期先钳一次：AI 改写后命中列表变短，[node] 协调 effect
							// 生效前的那一帧若沿用旧下标会显示「4 / 3」这类越界计数。
							const searchIndexSafe = searchMatches.length > 0
								? (searchIndex >= 0 && searchIndex < searchMatches.length ? searchIndex : 0)
								: -1;
							const searchActiveId = searchIndexSafe >= 0 ? searchMatches[searchIndexSafe] : null;
							// 019 代码块悬停浮层：{node, anchor}；null = 关闭。延迟关闭（150ms
							// 宽限）让鼠标能从节点盒移到面板上滚动全文，不闪灭。
							const [codePanel, setCodePanel] = react.useState(null);
							const codePanelTimerRef = react.useRef(null);
							function handleCodePanel(panel) {
								if (codePanelTimerRef.current) {
									clearTimeout(codePanelTimerRef.current);
									codePanelTimerRef.current = null;
								}
								if (panel) {
									setCodePanel(panel);
									return;
								}
								codePanelTimerRef.current = setTimeout(() => setCodePanel(null), 150);
							}

							// 021 画布平移锚点：本次拖拽按下时的指针与 scroll。刻意不用
							// state——平移起止若触发重渲染，每个 TreeRow 的 useLayoutEffect
							// 都要重测一遍（O(n) 强制重排），大树上拖一下会明显顿一下。
							// 光标与「禁用选中」直接改 DOM style，全程零重渲染。
							const panRef = react.useRef(null);
							// 原生滚动没有余量或已到边缘时的有界补偿位移。同样只写 DOM，
							// 避免平移触发整棵树重渲染。
							const panOffsetRef = react.useRef({ x: 0, y: 0 });
							// 021 空格键：按下时左键在节点上也能拖。同样用 ref（按空格不该重渲染）。
							const spaceRef = react.useRef(false);
						// 021 拖过就吞掉随后那次 click（保留单击空白取消选中 / 点节点聚焦）。
						const suppressClickRef = react.useRef(false);
						// 021 指针是否悬在画布上（空格键要不要拦默认行为的门控；纯
						// 读取，不参与渲染）。
						const hoverRef = react.useRef(false);
						// 033 平滑过渡：在飞的 zoom 动画句柄 { id, from, to, start }；
						// animDisabled = 熔断器触发过（本轮 fitKey 内动画退化为瞬时，
						// 切文档/点适配时复位）。
						// 034 动画期间绕过 React（根因二：每帧 setZoomState 整树重渲染，
						// 大图掉帧）：每帧直写内容层 style.zoom + 滚动校正，不进 state；
						// 结束帧一次性 setZoomState(target) 同步 UI（百分比/边界按钮/
						// committedZoomRef）。测量基准不受影响——动画只在点击后飞，
						// 此时 userZoomedRef 已置位，ResizeObserver 不会再调 applyFit。
						const zoomAnimRef = react.useRef(null);
						const animDisabledRef = react.useRef(false);

						// 034 仅停帧：取消 rAF + 同步 committed/state，保留 focusRef
						//（animateZoomTo 替换旧动画时用——调用方随后会覆盖 focusRef，
						// 不能让它把新聚焦也清掉）。中断时 DOM 已被直写到中间值——
						// 立即把 committedZoomRef 对齐该值（applyFit 的自然尺寸测量基准
						// 必须等于 DOM 实际 zoom），并用 setZoomState 把 React state
						// 兜底同步（防后续 re-render 把 style.zoom 打回动画前的旧值）。
						function stopZoomAnimFrames() {
							const anim = zoomAnimRef.current;
							if (!anim) return;
							zoomAnimRef.current = null;
							if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(anim.id);
							committedZoomRef.current = zoomRef.current;
							setZoomState(zoomRef.current);
						}

						// 033 截停在飞动画（任何新交互都先调）：停帧 + 顺手清掉
						// focusRef（否则下一次 zoom 提交会被过期聚焦劫持定位）。
						function cancelZoomAnim() {
							if (!zoomAnimRef.current) return;
							stopZoomAnimFrames();
							focusRef.current = null;
						}

						// 034 期望锚位插值：点击位置 → FOCUS_ANCHOR，与 zoom 同一
						// eased 进度——第一帧期望位置 = 点击时位置（零瞬移，根因一），
						// 节点被「牵着」滑向锚位。
						function lerpFocusAnchor(start, k) {
							return {
								x: start.x + (FOCUS_ANCHOR.x - start.x) * k,
								y: start.y + (FOCUS_ANCHOR.y - start.y) * k,
							};
						}

						// 033/034 平滑 zoom：from → to，限长 animMs、easeOutQuad，并行
						// 上限 1（新动画先截停旧动画）。每帧：直写 style.zoom、同步
						// zoomRef、按插值锚位滚动校正（applyFocusAnchor）；结束帧精确落
						// 在 to 并 setZoomState 触发最后一次 [zoom] effect（positionFocus
						// 消费 focusRef、全量锚位终校——此刻 ≈ no-op）。禁用/无 rAF 环
						// 境瞬时应用，行为与 033 之前完全一致。
						function animateZoomTo(to) {
							stopZoomAnimFrames();
							const target = clampZoom(to);
							const from = zoomRef.current;
							if (from === target) return;
							const scroller = scrollRef.current;
							const content = contentRef.current;
							const canAnimate = animDisabledRef.current !== true
								&& scroller
								&& content
								&& typeof requestAnimationFrame === "function";
							if (!canAnimate) {
								zoomRef.current = target;
								setZoomState(target);
								return;
							}
							const anim = { id: 0, from, to: target, start: Date.now() };
							zoomAnimRef.current = anim;
							const frame = () => {
								if (zoomAnimRef.current !== anim) return; // 已被截停/替换
								const t = Math.min(1, (Date.now() - anim.start) / ZOOM.animMs);
								const eased = 1 - (1 - t) * (1 - t);
								const value = t >= 1 ? target : from + (target - from) * eased;
								zoomRef.current = value;
								content.style.zoom = value; // 034：直写 DOM，绕过 React
								const focus = focusRef.current;
								if (focus && focus.boxEl && focus.boxEl.isConnected) {
									applyFocusAnchor(focus.boxEl, lerpFocusAnchor(focus.startAnchor, eased));
								}
								if (t >= 1) {
									zoomAnimRef.current = null;
									setZoomState(target);
									return;
								}
								anim.id = requestAnimationFrame(frame);
							};
							anim.id = requestAnimationFrame(frame);
						}

							// 测量并适配：自然尺寸 = getBoundingClientRect ÷ 已提交 zoom（与
							// DOM 实际状态严格同步，无竞态）。值不变不动 state（bail-out），
							// 值变化才重置滚动到原点让树回到居中；同步记录自然尺寸供防抖。
							// wholeMap=true：「全图」——不受可读下限约束（见 fitAllZoom）。
							function applyFit(wholeMap) {
								const scroller = scrollRef.current;
								const content = contentRef.current;
								if (!scroller || !content) return;
								// 033：适配前截停在飞动画（观察器/适配按钮不能被旧动画
								// 的后续帧反向覆盖）。
								cancelZoomAnim();
								resetPanOffset();
								const rect = content.getBoundingClientRect();
								if (!(rect.width > 0) || !(rect.height > 0)) return;
								const committed = committedZoomRef.current;
								const naturalW = rect.width / committed;
								const naturalH = rect.height / committed;
								lastNaturalRef.current = { w: naturalW, h: naturalH };
								const fit = wholeMap === true
									? fitAllZoom(naturalW, naturalH, scroller.clientWidth, scroller.clientHeight)
									: fitZoom(naturalW, naturalH, scroller.clientWidth, scroller.clientHeight);
								zoomRef.current = fit;
								if (fit !== committed) {
									scroller.scrollLeft = 0;
									scroller.scrollTop = 0;
									setZoomState(fit);
									return true;
								}
								return false;
							}

							// 挂载 / 文档切换：清除「用户已手动缩放」标记与熔断计数，
							// 布局稳定后（rAF）适配一次。033：同时复位动画禁用位与
							// 选中态（新文档不该继承旧文档的选中环——结构 id 跨文档
							// 可能撞名，会让保视野逻辑锚错节点）；清理时截停在飞动画。
							react.useLayoutEffect(() => {
								userZoomedRef.current = false;
								lastNaturalRef.current = null;
								fitStampRef.current = [];
								animDisabledRef.current = false;
								setSelectedId(null);
								setCollapsed((prev) => (prev.size > 0 ? new Set() : prev));
								// 035：切文档重置搜索——上一张图的 query/命中不污染新图。
								setSearchOpen(false);
								setSearchQuery("");
								setSearchIndex(-1);
								setSearchReveal(null);
								searchActiveIdRef.current = null;
								// rAF 会传时间戳，不能直接传 applyFit；若首帧前用户已经选择
								// 「全图」或手动缩放，也不能再用默认可读适配覆盖其选择。
								const id = requestAnimationFrame(() => {
									if (!userZoomedRef.current) applyFit();
								});
								return () => {
									cancelAnimationFrame(id);
									cancelZoomAnim();
								};
							}, [fitKey]);

							// 内容 / 画布尺寸变化（AI 编辑、面板拖宽）→ 未手动缩放则再适配。
							// 区分触发源：仅内容变化（多为 zoom 引发的重排）时对比自然尺寸
							// （÷ 已提交 zoom），差异 ≤ 2px 视为「滚动条抖动/亚像素重测」跳过；
							// 画布变化（拖宽、滚动条出现）正常再适配。熔断器兜底：1.5s 内
							// 第 5 次观察器适配 → 判定循环，自动停手（点适配/切文档可恢复）。
							react.useEffect(() => {
								const scroller = scrollRef.current;
								const content = contentRef.current;
								if (!scroller || !content || typeof ResizeObserver === "undefined") return;
								const observer = new ResizeObserver((entries) => {
									if (userZoomedRef.current) return;
									const scrollerChanged = entries.some((e) => e.target === scroller);
									if (!scrollerChanged) {
										const last = lastNaturalRef.current;
										if (last) {
											const rect = content.getBoundingClientRect();
											const w = rect.width / committedZoomRef.current;
											const h = rect.height / committedZoomRef.current;
											if (Math.abs(w - last.w) <= 2 && Math.abs(h - last.h) <= 2) return;
										}
									}
									if (!applyFit()) return;
									const now = Date.now();
									const stamps = fitStampRef.current = fitStampRef.current.filter((t) => now - t < 1500);
									if (stamps.length >= 5) {
										userZoomedRef.current = true;
										// 033：熔断判定成立 → 本轮 fitKey 内动画也停用（反馈
										// 循环环境里再引入中间态提交只会火上浇油）。
										animDisabledRef.current = true;
										return;
									}
									stamps.push(now);
								});
								observer.observe(content);
								observer.observe(scroller);
								return () => observer.disconnect();
							}, []);

				// 021 空格键跟踪：指针悬在画布上时按住空格 → 左键可拖画布（画布惯例）。
				// 输入框/聊天框里按空格不抢；窗口失焦即松开，防「卡在按住态」。
				// 悬停门控（hoverRef）用于决定要不要拦空格的默认行为——全局拦会把
				// 聊天区的「空格翻页」一起干掉，只拦「指针在画布上」这一刻才安全。
				react.useEffect(() => {
					const isSpace = (e) => e.code === "Space" || e.key === " ";
					const onKeyDown = (e) => {
						if (!isSpace(e) || isTextEntry(e.target)) return;
						spaceRef.current = true;
						// 悬在画布上、且不在按钮/链接上：掐掉空格滚动宿主页面。
						if (hoverRef.current && !isActivatable(e.target)) e.preventDefault();
					};
					const onKeyUp = (e) => {
						if (!isSpace(e)) return;
						spaceRef.current = false;
					};
					const onBlur = () => {
						spaceRef.current = false;
					};
					window.addEventListener("keydown", onKeyDown);
					window.addEventListener("keyup", onKeyUp);
					window.addEventListener("blur", onBlur);
					return () => {
						window.removeEventListener("keydown", onKeyDown);
						window.removeEventListener("keyup", onKeyUp);
						window.removeEventListener("blur", onBlur);
					};
				}, []);

				// 021 平移三件套：按下记锚点 → 移动按差值写 scroll → 松手收尾。
				// 用 pointer 事件 + setPointerCapture：指针滑出画布（甚至滑出面板）
				// 仍跟手，不必在 window 上挂监听。
				function applyPanCursor(scroller, active) {
					scroller.style.cursor = active ? "grabbing" : "grab";
					scroller.style.userSelect = active ? "none" : "";
				}

				function resetPanOffset() {
					panOffsetRef.current = { x: 0, y: 0 };
					const content = contentRef.current;
					if (content) content.style.transform = "";
				}

				function applyPanOffset(offset) {
					const content = contentRef.current;
					if (!content) return;
					content.style.transform = offset.x || offset.y ? `translate(${offset.x}px, ${offset.y}px)` : "";
				}

				function beginPan(e) {
					// 吞 click 的标记一律在本轮手势的最开头清零，放在所有早退之前：
					// 否则上轮手势留下的 true 会粘到下一次点击上——例：拖完画布后再
					// 触摸点按（touch 路径不启动平移就早退了），那次点击会被白吞一次。
					suppressClickRef.current = false;
					// 033：平移起手即截停缩放动画——聚焦动画每帧把节点钉回锚位，
					// 会和用户拖拽的方向对着干。
					cancelZoomAnim();
					const scroller = scrollRef.current;
					if (!scroller || panRef.current) return;
					const target = e.target;
					// 025：画布内的控件（折叠开关等）必须先于平移拿到这次按下。
					// 否则 setPointerCapture 会把随后的 click 改派到滚动区，按钮
					// 永远收不到点击——「折叠按钮点了没反应」的根因。
					if (isCanvasControl(target)) return;
					const onNode = Boolean(target && typeof target.closest === "function" && target.closest("[data-mindmap-node]"));
					if (!shouldStartPan(e.button, { onNode, spaceHeld: spaceRef.current, touch: e.pointerType === "touch" })) return;
					// 中键：掐掉浏览器自动滚动；左键：掐掉拖选文本。
					e.preventDefault();
					panRef.current = {
						pointerId: e.pointerId,
						x: e.clientX,
						y: e.clientY,
						scrollLeft: scroller.scrollLeft,
						scrollTop: scroller.scrollTop,
						offsetX: panOffsetRef.current.x,
						offsetY: panOffsetRef.current.y,
						moved: false,
					};
					// 不在按下就上抓手光标：普通点击（位移 < 阈值）不该闪一下
					// grabbing、也不该提前锁掉文本选择——等真正越过阈值再上。
					if (e.pointerId != null && typeof scroller.setPointerCapture === "function") {
						try { scroller.setPointerCapture(e.pointerId); } catch { /* 捕获失败：退化为元素内拖拽，movePan 有兜底 */ }
					}
				}

				function movePan(e) {
					const pan = panRef.current;
					const scroller = scrollRef.current;
					if (!pan || !scroller) return;
					// 多指针（触屏/笔）下第二根指头的移动不该驱动第一根指头的锚点。
					if (e.pointerId != null && pan.pointerId != null && e.pointerId !== pan.pointerId) return;
					// 兜底：捕获失败退化为元素内拖拽时，指针在滚动区外松手就收不到
					// pointerup，panRef 会悬挂 → 之后不按键移动也会拖画布。无按键
					// 还在动说明早已松手，直接收尾（触摸进不了平移，不会误伤）。
					if (e.buttons === 0) {
						endPan();
						return;
					}
					const step = panScroll(pan, e.clientX - pan.x, e.clientY - pan.y, PAN.threshold);
					// 阈值内不写 scroll：点击手抖 1~3px 不该把画布挪走。公式是从按下
					// 锚点算的绝对值（非增量），跳过早期写入仍保持 1:1 跟手。
					if (!pan.moved && !step.moved) return;
					// 首次越过阈值：这才算拖拽——上抓手光标 + 锁文本选择。
					if (!pan.moved) applyPanCursor(scroller, true);
					if (step.moved) pan.moved = true;
					// 先交给浏览器钳制；到边缘后把未被 scroll 消耗的位移补到内容
					// transform，上下左右始终可拖，且不读 scrollWidth 造成强制重排。
					scroller.scrollLeft = step.scrollLeft;
					scroller.scrollTop = step.scrollTop;
					const offset = freePanOffset(pan, e.clientX - pan.x, e.clientY - pan.y, scroller.scrollLeft, scroller.scrollTop, scroller.clientWidth, scroller.clientHeight);
					panOffsetRef.current = offset;
					applyPanOffset(offset);
				}

				function endPan() {
					const pan = panRef.current;
					// 已收尾（pointerup 后浏览器会补发 lostpointercapture）→ 不再动手，
					// 否则会把 suppressClickRef 清掉、平移后误触发 click。
					if (!pan) return;
					panRef.current = null;
					const scroller = scrollRef.current;
					if (scroller) {
						applyPanCursor(scroller, false);
						if (pan.pointerId != null && typeof scroller.releasePointerCapture === "function") {
							try { scroller.releasePointerCapture(pan.pointerId); } catch { /* 已释放 */ }
						}
					}
					suppressClickRef.current = pan.moved;
				}

				function setZoom(next, anchorViewport) {
					const value = clampZoom(next);
					anchorRef.current = anchorViewport && scrollRef.current
						? { prevZoom: zoomRef.current, scrollLeft: scrollRef.current.scrollLeft, scrollTop: scrollRef.current.scrollTop, offsetX: panOffsetRef.current.x, offsetY: panOffsetRef.current.y }
						: null;
					zoomRef.current = value;
					setZoomState(value);
				}

				// 用户缩放后保持视口中心稳定：内容坐标按 new/old 比例缩放，scroll 同步修正。
				// fit 路径 anchorRef 为 null，不锚定。
				react.useLayoutEffect(() => {
					// DOM 已提交到该 zoom，测量换算基准同步（applyFit 依赖）。
					committedZoomRef.current = zoom;
					if (focusRef.current) {
						// 034：动画在飞时既不定位也不消费——帧回调自己管锚位插值；
						// 动画中再点击时，cancel 的 setZoomState 也会路过这里，
						// 提前消费/全量锚位都会造成闪跳。瞬时聚焦与动画结束帧
						//（anim 先清再 setState）才做全量终校（结束时 ≈ no-op）。
						if (!zoomAnimRef.current) positionFocus();
						return;
					}
					const scroller = scrollRef.current;
					const anchor = anchorRef.current;
					if (!scroller || !anchor) return;
					anchorRef.current = null;
					const ratio = anchor.prevZoom > 0 ? zoom / anchor.prevZoom : 1;
					if (!(ratio > 0) || ratio === 1) return;
					scroller.scrollLeft = (anchor.scrollLeft + scroller.clientWidth / 2 - anchor.offsetX) * ratio + anchor.offsetX - scroller.clientWidth / 2;
					scroller.scrollTop = (anchor.scrollTop + scroller.clientHeight / 2 - anchor.offsetY) * ratio + anchor.offsetY - scroller.clientHeight / 2;
				}, [zoom]);

				function zoomIn() {
					userZoomedRef.current = true;
					cancelZoomAnim();
					setZoom(stepZoom(zoomRef.current, 1), true);
				}

				function zoomOut() {
					userZoomedRef.current = true;
					cancelZoomAnim();
					setZoom(stepZoom(zoomRef.current, -1), true);
				}

				function refit() {
					userZoomedRef.current = false;
					fitStampRef.current = [];
					applyFit();
				}

				// 「全图」：尽量把整棵树放入视口，允许低于可读下限；最低仍是 25%。
				// 视为手动缩放（停自动再适配），否则观察器会把视图拉回可读下限。
				function fitWholeMap() {
					userZoomedRef.current = true;
					fitStampRef.current = [];
					applyFit(true);
				}

				// 016 点击节点聚焦：节点滚到「垂直居中、水平约 25%」（树向右生长，
				// 左侧锚点让子级铺满右侧视野），缩放比例取 focusZoom（整棵子树适配、
				// 上限 focusMax）。事件委托：closest 找节点盒与所在子树 row，无需给
				// 递归 TreeRow 传回调。聚焦视为用户手动缩放（停自动再适配）。
				// 033：目标比例经 clampFocusJump 单次最多 ×2/÷2（巨图点叶子不再一步
				// 怼到 100%，连点渐进 drill）；zoom 变化经 animateZoomTo 平滑过渡。
				function focusNodeBox(boxEl) {
					if (!boxEl || !boxEl.isConnected) return false;
					setSelectedId(boxEl.getAttribute("data-mindmap-node-id"));
					const rowEl = boxEl.closest("[data-mindmap-row]");
					if (!rowEl) return false;
					const scroller = scrollRef.current;
					if (!scroller) return false;
					const current = zoomRef.current;
					const rowRect = rowEl.getBoundingClientRect();
					// 用户若先手动缩到可读下限以下，点击节点时一次回到可读范围；
					// 仅这种情况会突破通常的 ×2 聚焦跳变上限。
					const focus = readableZoom(clampFocusJump(
						focusZoom(rowRect.width / current, rowRect.height / current, scroller.clientWidth, scroller.clientHeight),
						current,
					));
					const boxRect = boxEl.getBoundingClientRect();
					const scrollerRect = scroller.getBoundingClientRect();
					const startAnchor = {
						x: (boxRect.left + boxRect.width / 2 - scrollerRect.left) / scroller.clientWidth,
						y: (boxRect.top + boxRect.height / 2 - scrollerRect.top) / scroller.clientHeight,
					};
					userZoomedRef.current = true;
					if (focus !== current) {
						anchorRef.current = null;
						cancelZoomAnim();
						focusRef.current = { boxEl, startAnchor };
						animateZoomTo(focus);
					} else {
						cancelZoomAnim();
						focusRef.current = { boxEl, startAnchor };
						positionFocus();
					}
					return true;
				}

				function onCanvasClick(e) {
					// 021：刚拖过画布（平移）的这次 click 不是点击，直接吞掉——
					// 否则每次平移松手都会顺手把选中环清掉。
					if (suppressClickRef.current) {
						suppressClickRef.current = false;
						return;
					}
					const target = e.target;
					if (!target || typeof target.closest !== "function") return;
					const boxEl = target.closest("[data-mindmap-node]");
					if (!boxEl || !boxEl.isConnected) {
						// 019 空白处点击：取消选中环（链接点击已 stopPropagation，不走这里）。
						setSelectedId(null);
						return;
					}
					// 019：聚焦同时记选中态（盒包裹上挂了 data-mindmap-node-id）。
					focusNodeBox(boxEl);
				}

				// 034 锚位应用：把节点盒中心滚到指定视口比例锚位（滚动增量与视口
				// 位移 1:1，浏览器自动钳制滚动范围）。positionFocus（固定锚位）与
				// 聚焦动画帧（插值锚位）共用。
				function applyFocusAnchor(boxEl, anchor) {
					const scroller = scrollRef.current;
					if (!scroller || !boxEl || !boxEl.isConnected) return;
					resetPanOffset();
					const boxRect = boxEl.getBoundingClientRect();
					const scrollerRect = scroller.getBoundingClientRect();
					const curX = boxRect.left + boxRect.width / 2 - scrollerRect.left;
					const curY = boxRect.top + boxRect.height / 2 - scrollerRect.top;
					scroller.scrollLeft += curX - scroller.clientWidth * anchor.x;
					scroller.scrollTop += curY - scroller.clientHeight * anchor.y;
				}

				// 聚焦定位：DOM 更新后把节点盒滚到 FOCUS_ANCHOR（全量校正）。
				// 034：consume = false 时保留 focusRef——瞬时聚焦路径不再逐帧，仅
				// 动画结束帧（zoomAnimRef 已清空）与同步调用消费。
				function positionFocus(consume = true) {
					const focus = focusRef.current;
					if (!focus || !focus.boxEl || !focus.boxEl.isConnected) {
						focusRef.current = null;
						return;
					}
					if (consume) focusRef.current = null;
					applyFocusAnchor(focus.boxEl, FOCUS_ANCHOR);
				}

				//#region 035 节点搜索：输入即搜 + 匹配间跳转 + 自动展开祖先 + 滚动定位
				// 打开搜索（Cmd/Ctrl+F 或缩放条 🔍）。关闭 = 清 query/命中/高亮；
				// 为定位展开的祖先保持展开——用户下一步多半还要看上下文。
				function openSearch() {
					setSearchOpen(true);
				}
				function closeSearch() {
					setSearchOpen(false);
					setSearchQuery("");
					setSearchIndex(-1);
					searchActiveIdRef.current = null;
				}

				// 输入即搜：每次按键 O(n) 现算命中并跳到第一个（VS Code find 同款手感）。
				// 直接调纯函数拿新查询的结果（本渲染的 memo 还是旧 query 的）。
				function onQueryChange(e) {
					const query = e && e.target ? e.target.value : "";
					const matches = searchTreeMatches(node, query);
					setSearchQuery(query);
					if (matches.length > 0) {
						setSearchIndex(0);
						searchActiveIdRef.current = matches[0];
						revealSearchMatch(matches[0]);
					} else {
						setSearchIndex(-1);
						searchActiveIdRef.current = null;
					}
				}

				// 上一个/下一个：双向环绕（末尾→开头、开头→末尾）。
				function stepSearch(delta) {
					if (searchMatches.length === 0) return;
					const next = stepMatchIndex(searchIndex, searchMatches.length, delta);
					setSearchIndex(next);
					searchActiveIdRef.current = searchMatches[next];
					revealSearchMatch(searchMatches[next]);
				}

				// 定位一个命中：先展开它的祖先路径（折叠分支里的结果也真正可见），
				// 再登记待定位 id——[searchReveal] layout effect 在 DOM 提交后按结构
				// id 找盒、滚到聚焦锚位。不动 zoom（保留用户当前缩放，只改必要滚动）。
				function revealSearchMatch(id) {
					setCollapsed((prev) => expandAncestorsFor(prev, node, id));
					setSearchReveal(id);
				}

				// 搜索定位提交后的滚动：与展开祖先同批 setState，此 effect 运行时
				// 展开的子树已挂载。搜索定位 = 显式视角意图：与点击聚焦一样停自动
				// 再适配，并截停在飞聚焦动画（其帧回调会把节点钉回旧锚位对着干）。
				react.useLayoutEffect(() => {
					if (!searchReveal) return;
					const scroller = scrollRef.current;
					const boxEl = scroller ? findBoxByNodeId(scroller, searchReveal) : null;
					if (boxEl) {
						userZoomedRef.current = true;
						cancelZoomAnim();
						applyFocusAnchor(boxEl, FOCUS_ANCHOR);
					}
					setSearchReveal(null);
				}, [searchReveal]);

				// 开箱聚焦输入框（全选既有词——当前实现关闭即清空，习惯上仍全选）。
				react.useLayoutEffect(() => {
					if (!searchOpen) return;
					const input = searchInputRef.current;
					if (!input || typeof input.focus !== "function") return;
					input.focus();
					if (typeof input.select === "function") input.select();
				}, [searchOpen]);

				// AI 更新后重算命中：保留 query；优先按稳定 id 找回原命中节点，
				// 找不到回落最近有效下标/第一个；无命中显示 0。只调下标不滚动——
				// AI 每次编辑都拽走视口会与「视角归用户」冲突，滚动只由导航触发。
				react.useEffect(() => {
					if (searchQuery === "") return;
					const next = reconcileActiveMatch(searchActiveIdRef.current, searchIndex, searchMatches);
					if (next !== searchIndex) setSearchIndex(next);
					if (next >= 0) searchActiveIdRef.current = searchMatches[next];
				}, [node]);

				// Cmd/Ctrl+F 打开搜索。拦截范围 = 画布挂载（脑图 tab 可见且激活；
				// 面板收起/切目录树即卸载，无僵尸监听）且目标不是别人的文本输入
				//（聊天框里的 Cmd+F 留给宿主）；已有人处理过（defaultPrevented）不抢。
				react.useEffect(() => {
					const onKeyDown = (e) => {
						if (e.defaultPrevented || e.altKey) return;
						if (!(e.metaKey || e.ctrlKey)) return;
						if (!e.key || e.key.toLowerCase() !== "f") return;
						if (isTextEntry(e.target) && e.target !== searchInputRef.current) return;
						e.preventDefault();
						setSearchOpen(true);
					};
					window.addEventListener("keydown", onKeyDown);
					return () => window.removeEventListener("keydown", onKeyDown);
				}, []);

				// Escape 关闭搜索：仅搜索打开期间注册（closeSearch 只调常参 setter，
				// 闭包过期无害）；目标在他人输入框时不抢 Escape。
				react.useEffect(() => {
					if (!searchOpen) return;
					const onKeyDown = (e) => {
						if (e.key !== "Escape" || e.defaultPrevented) return;
						if (isTextEntry(e.target) && e.target !== searchInputRef.current) return;
						e.preventDefault();
						closeSearch();
					};
					window.addEventListener("keydown", onKeyDown);
					return () => window.removeEventListener("keydown", onKeyDown);
				}, [searchOpen]);
				//#endregion

				// 017 右键菜单开合：点其它地方/失焦/改窗口即关闭（目录树菜单同款）；
				// 点菜单内部（复制/导出按钮）不关——菜单里要展示「复制中…」与失败
				// 原因。节点右键经 stopPropagation 不会触发这里的 contextmenu 关闭，
				// 空白处右键则顺带收掉旧菜单。文档内容变化（树重解析、节点对象
				// 失效）也关闭，防导出过期子树。
				react.useEffect(() => {
					if (!nodeMenu) return;
					const close = (e) => {
						if (e && e.type === "click" && nodeMenuRef.current && e.target && nodeMenuRef.current.contains(e.target)) return;
						setNodeMenu(null);
					};
					window.addEventListener("click", close);
					window.addEventListener("blur", close);
					window.addEventListener("resize", close);
					window.addEventListener("contextmenu", close);
					return () => {
						window.removeEventListener("click", close);
						window.removeEventListener("blur", close);
						window.removeEventListener("resize", close);
						window.removeEventListener("contextmenu", close);
					};
				}, [nodeMenu]);
				react.useEffect(() => {
					setNodeMenu(null);
					// 019：文档内容变化时同步收掉代码浮层（节点对象已失效）。
					setCodePanel(null);
					// 025：树重解析后丢弃已消失节点的折叠标记（无变化时保持原引用）。
					setCollapsed((prev) => pruneCollapsed(prev, node));
					// 033 项3：AI 编辑后保住选中节点在视野内。仅在用户已定视角
					//（userZoomedRef，自动再适配已停）且选中节点**完全**离开视口时，
					// 以最小滚动量把它带回最近的边（部分可见不打扰）。只动 scroll：
					// 不改缩放、不碰 userZoomedRef/熔断器（滚动不触发 ResizeObserver
					// 的内容尺寸变化），「面板跟随 AI 实时变化」与「视角归用户」两个
					// 承诺同时成立。id 失效（节点被删/重写）→ 查不到盒，自然跳过。
					if (userZoomedRef.current && selectedId) {
						const scroller = scrollRef.current;
						const boxEl = scroller && typeof scroller.querySelectorAll === "function"
							? findBoxByNodeId(scroller, selectedId)
							: null;
						if (boxEl && typeof boxEl.getBoundingClientRect === "function") {
							const box = boxEl.getBoundingClientRect();
							const view = scroller.getBoundingClientRect();
							const MARGIN = 24;
							const pull = edgePullOffsets(box, view, MARGIN);
							if (pull.x !== 0 || pull.y !== 0) {
								resetPanOffset();
								scroller.scrollLeft += pull.x;
								scroller.scrollTop += pull.y;
							}
						}
					}
				}, [node]);

				function toggleCollapse(id) {
					setCollapsed((prev) => toggleCollapsed(prev, id));
				}

				// 037 节点焦点聊天：沿用目录树的自动发送能力，但不覆盖用户已有草稿。
				function submitNodeChat(text) {
					return submitNodeFocusMessage(inputActions, text, readInputState);
				}

				// 037 右键节点：先完成与左键相同的注意力聚焦，再记录菜单锚点。
				function onNodeContextMenu(e, target) {
					const boxEl = e && e.currentTarget && typeof e.currentTarget.closest === "function"
						? e.currentTarget
						: (e && e.target && typeof e.target.closest === "function" ? e.target.closest("[data-mindmap-node]") : null);
					focusNodeBox(boxEl);
					setNodeMenuBusy(null);
					setNodeMenuError("");
					setNodeMenuHover(null);
					setNodeMenu({ x: e.clientX, y: e.clientY, node: target });
				}

				// 037 菜单动作：chat = 节点焦点上下文自动发送；self = 当前节点全文；path = 根到当前节点路径；text = 子树文本；copy = PNG 写系统剪贴板
				// （可粘贴到聊天/文档）；export = PNG 下载为文件。图片范围 = 该节点
				// 及其全部子孙（buildExportSvg 以任意节点为根重排布局，根样式随深度判定）。
				async function onNodeMenuAction(mode) {
					const target = nodeMenu && nodeMenu.node;
					if (!target || nodeMenuBusy) return;
					setNodeMenuBusy(mode);
					setNodeMenuError("");
					try {
						if (mode === "chat") submitNodeChat(nodeFocusPrompt(node, target));
						else if (mode === "text") await copyPlainText(nodeTreeText(target));
						else if (mode === "self") await copyPlainText(nodeFullText(target));
						else if (mode === "path") await copyPlainText(nodePathText(node, target));
						else if (mode === "copy") await copyPng(target, theme && theme.colorTheme, theme && theme.layoutDirection);
						else await exportPng(target, target.topic, theme && theme.colorTheme, theme && theme.layoutDirection);
						setNodeMenu(null);
					} catch (error) {
						setNodeMenuError(String(error?.message ?? error));
					} finally {
						setNodeMenuBusy(null);
					}
				}

				// 边界反馈：到达上下限时对应按钮置灰（fit 值与边界精确相等时也命中）。
				const atMin = zoom <= ZOOM.min;
				const atMax = zoom >= ZOOM.max;
				const zoomBtnStyle = (key, disabled) => (disabled
					? { ...S.zoomBtn, ...S.zoomBtnDisabled }
					: (hover === key ? { ...S.zoomBtn, ...S.zoomBtnHover } : S.zoomBtn));
				const nodeMenuItemStyle = (key) => (nodeMenuBusy
					? { ...S.treeMenuItem, ...S.treeMenuItemDisabled }
					: (nodeMenuHover === key ? { ...S.treeMenuItem, ...S.treeMenuItemHover } : S.treeMenuItem));
				const nodeMenuHoverProps = (key) => ({
					onMouseEnter: () => setNodeMenuHover(key),
					onMouseLeave: () => setNodeMenuHover((current) => (current === key ? null : current)),
				});

				return (0, react_jsx_runtime.jsxs)("div", {
					style: S.canvasWrap,
					// 017 空白处/缩放条右键只拦浏览器默认菜单（节点右键已 stopPropagation）。
					onContextMenu: (e) => e.preventDefault(),
					children: [
					(0, react_jsx_runtime.jsx)("div", {
						ref: scrollRef,
						style: S.canvasScroll,
						onClick: onCanvasClick,
						// 021 画布平移：pointer 三件套 + 捕获，指针滑出画布仍跟手。
						onPointerDown: beginPan,
						onPointerMove: movePan,
						onPointerUp: endPan,
						// 系统手势打断（如三指滑动）与捕获丢失都走同一收尾。
						onPointerCancel: endPan,
						onLostPointerCapture: endPan,
						// 中键松开的 auxclick：掐掉自动滚动 / 剪贴板粘贴等默认行为。
						onAuxClick: (e) => {
							if (e.button === 1) e.preventDefault();
						},
						// 021 悬停门控：空格键只在指针悬在画布上时才拦默认行为。
						onPointerEnter: () => { hoverRef.current = true; },
						onPointerLeave: () => { hoverRef.current = false; },
						// 平移中掐掉原生 HTML5 拖拽（拖文字/图片会抢走手势）。
						onDragStart: (e) => {
							if (panRef.current) e.preventDefault();
						},
						children: 
						(0, react_jsx_runtime.jsx)("div", { style: S.canvasCenter, children: 
							// 034：动画期间 zoom 走 DOM 直写（style.zoom），React state
							// 停在动画前的旧值——动画中任何 re-render（AI 改树、hover）
							// 若按 state 渲染会把 DOM 打回旧值造成跳变。渲染值在动画
							// 在飞时改读 zoomRef（恒等于 DOM 当前值），style diff 后
							// 不覆盖；动画结束 state 已同步，两种取值一致。
							(0, react_jsx_runtime.jsx)("div", { ref: contentRef, style: { margin: "auto", zoom: zoomAnimRef.current ? zoomRef.current : zoom }, children:
								(0, react_jsx_runtime.jsx)(TreeRow, { node, theme, onNodeContextMenu, reveal, selectedId, onCodePanel: handleCodePanel, collapsed, onToggleCollapse: toggleCollapse, matchIds: searchMatchIds, activeMatchId: searchActiveId })
							})
						})
					}),
					(0, react_jsx_runtime.jsxs)("div", { style: S.zoomBar, children: [
						// 035 搜索入口：缩放条内一个轻量 🔍（线框图标与 M 按钮同风格），
						// 两模式（BS Tab / 独立面板）共用画布，一处实现双模式生效。
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.searchTitle"),
							"aria-label": t("canvas.searchAria"),
							"aria-expanded": searchOpen ? "true" : "false",
							style: zoomBtnStyle("search", false),
							onClick: () => (searchOpen ? closeSearch() : openSearch()),
							onMouseEnter: () => setHover("search"),
							onMouseLeave: () => setHover((h) => (h === "search" ? null : h)),
							children: (0, react_jsx_runtime.jsx)("svg", {
								width: 13,
								height: 13,
								viewBox: "0 0 14 14",
								fill: "none",
								stroke: "currentColor",
								strokeWidth: 1.4,
								strokeLinecap: "round",
								"aria-hidden": "true",
								style: { display: "block" },
								children: [
									(0, react_jsx_runtime.jsx)("circle", { cx: 6, cy: 6, r: 4 }),
									(0, react_jsx_runtime.jsx)("path", { d: "M9.2 9.2 L12.5 12.5" }),
								],
							}),
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.zoomOut"),
							style: zoomBtnStyle("out", atMin),
							disabled: atMin,
							onClick: zoomOut,
							onMouseEnter: () => setHover("out"),
							onMouseLeave: () => setHover((h) => (h === "out" ? null : h)),
							children: "−",
						}),
						(0, react_jsx_runtime.jsx)("span", { style: S.zoomLabel, children: `${Math.round(zoom * 100)}%` }),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.zoomIn"),
							style: zoomBtnStyle("in", atMax),
							disabled: atMax,
							onClick: zoomIn,
							onMouseEnter: () => setHover("in"),
							onMouseLeave: () => setHover((h) => (h === "in" ? null : h)),
							children: "+",
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.fitTitle"),
							style: hover === "fit" ? { ...S.zoomFitBtn, ...S.zoomBtnHover } : S.zoomFitBtn,
							onClick: refit,
							onMouseEnter: () => setHover("fit"),
							onMouseLeave: () => setHover((h) => (h === "fit" ? null : h)),
							children: t("canvas.fit"),
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.fitAllTitle"),
							style: hover === "fitAll" ? { ...S.zoomFitBtn, ...S.zoomBtnHover } : S.zoomFitBtn,
							onClick: fitWholeMap,
							onMouseEnter: () => setHover("fitAll"),
							onMouseLeave: () => setHover((h) => (h === "fitAll" ? null : h)),
							children: t("canvas.fitAll"),
						}),
					] }),
					// 035 节点搜索条：缩放条正下方的紧凑浮层（同款容器/主题变量）。
					// 输入即搜；Enter/↓ 下一个、Shift+Enter/↑ 上一个（双向环绕）；
					// 无命中显示「未找到」。纯视图态——不碰 markdown/revision。
					searchOpen ? (0, react_jsx_runtime.jsxs)("div", { style: S.searchBar, children: [
						(0, react_jsx_runtime.jsx)("input", {
							ref: searchInputRef,
							type: "text",
							value: searchQuery,
							placeholder: t("canvas.searchPlaceholder"),
							"aria-label": t("canvas.searchInputAria"),
							title: t("canvas.searchInputTitle"),
							style: S.searchInput,
							onChange: onQueryChange,
							onKeyDown: (e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									stepSearch(e.shiftKey ? -1 : 1);
								} else if (e.key === "ArrowDown") {
									e.preventDefault();
									stepSearch(1);
								} else if (e.key === "ArrowUp") {
									e.preventDefault();
									stepSearch(-1);
								}
							},
						}),
						(0, react_jsx_runtime.jsx)("span", { style: S.searchCount, "aria-live": "polite", children: searchMatches.length === 0
							? (searchQuery.trim() ? t("canvas.notFound") : "0 / 0")
								: `${searchIndexSafe >= 0 ? searchIndexSafe + 1 : 0} / ${searchMatches.length}` }),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.prevMatchTitle"),
							"aria-label": t("canvas.prevMatchAria"),
							style: zoomBtnStyle("sprev", searchMatches.length === 0),
							disabled: searchMatches.length === 0,
							onClick: () => stepSearch(-1),
							onMouseEnter: () => setHover("sprev"),
							onMouseLeave: () => setHover((h) => (h === "sprev" ? null : h)),
							children: "↑",
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.nextMatchTitle"),
							"aria-label": t("canvas.nextMatchAria"),
							style: zoomBtnStyle("snext", searchMatches.length === 0),
							disabled: searchMatches.length === 0,
							onClick: () => stepSearch(1),
							onMouseEnter: () => setHover("snext"),
							onMouseLeave: () => setHover((h) => (h === "snext" ? null : h)),
							children: "↓",
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							title: t("canvas.closeSearchTitle"),
							"aria-label": t("canvas.closeSearchAria"),
							style: zoomBtnStyle("sclose", false),
							onClick: closeSearch,
							onMouseEnter: () => setHover("sclose"),
							onMouseLeave: () => setHover((h) => (h === "sclose" ? null : h)),
							children: "✕",
						}),
					] }) : null,
					// 037 节点右键菜单：标题 + 核心聊天入口 + 分隔线 + 文本/图片动作。
					nodeMenu ? (0, react_jsx_runtime.jsxs)("div", {
						ref: nodeMenuRef,
						style: { ...S.treeMenu, left: nodeMenu.x, top: nodeMenu.y },
						onContextMenu: (e) => e.preventDefault(),
						children: [
							(0, react_jsx_runtime.jsx)("div", {
								style: S.nodeMenuHeader,
								title: nodeMenu.node.topic || t("node.placeholder"),
								children: truncateForExport(nodeMenu.node.topic, 18) || t("node.placeholder"),
							}),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("chat"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("chat"),
								title: t("nodeMenu.chatTitle"),
								onClick: () => onNodeMenuAction("chat"),
								children: nodeMenuBusy === "chat" ? t("nodeMenu.chatSending") : t("nodeMenu.chat"),
							}),
							// 020：标题与动作项之间拉一根分隔线。
							(0, react_jsx_runtime.jsx)("div", { style: S.nodeMenuDivider }),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("text"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("text"),
								title: t("nodeMenu.textTitle"),
								onClick: () => onNodeMenuAction("text"),
								children: nodeMenuBusy === "text" ? t("nodeMenu.copying") : t("nodeMenu.text"),
							}),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("self"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("self"),
								title: t("nodeMenu.selfTitle"),
								onClick: () => onNodeMenuAction("self"),
								children: nodeMenuBusy === "self" ? t("nodeMenu.copying") : t("nodeMenu.self"),
							}),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("path"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("path"),
								title: t("nodeMenu.pathTitle"),
								onClick: () => onNodeMenuAction("path"),
								children: nodeMenuBusy === "path" ? t("nodeMenu.copying") : t("nodeMenu.path"),
							}),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("copy"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("copy"),
								title: t("nodeMenu.copyTitle"),
								onClick: () => onNodeMenuAction("copy"),
								children: nodeMenuBusy === "copy" ? t("nodeMenu.copying") : t("nodeMenu.copy"),
							}),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: nodeMenuItemStyle("export"),
								disabled: Boolean(nodeMenuBusy),
								...nodeMenuHoverProps("export"),
								title: t("nodeMenu.exportTitle"),
								onClick: () => onNodeMenuAction("export"),
								children: nodeMenuBusy === "export" ? t("nodeMenu.exporting") : t("nodeMenu.export"),
							}),
							nodeMenuError ? (0, react_jsx_runtime.jsx)("p", { style: S.nodeMenuError, children: nodeMenuError }) : null,
						],
					}) : null,
					// 019 代码块 / 020 截断散文块 悬停浮层：position:fixed 挂在画布外层
					// （不进 zoom 内容，不影响行测量）。恒贴节点盒右侧——溢出视口右缘
					// 也不翻左（翻左会盖住左侧内容、位置跳）：用户点节点自动聚焦，
					// 节点进视口后再悬停即看全（020 作者拍板）。可滚动全文；代码走等宽
					// pre，散文走等线 pre-wrap 且行内链接可点。
					codePanel ? (() => {
						const panelH = 340;
						const anchor = codePanel.anchor || { left: 0, right: 0, top: 0 };
						const left = anchor.right + 8;
						const top = Math.min(anchor.top, Math.max(8, window.innerHeight - panelH - 8));
						const pnode = codePanel.node;
						const isCode = pnode.kind === "code";
						const label = isCode
							? ((pnode.data && pnode.data.lang) || "code")
							: `${({ text: t("codePanel.text"), md: t("codePanel.md"), list: t("codePanel.list"), quote: t("codePanel.quote") })[pnode.kind] || pnode.kind} · ${t("codePanel.fullText")}`;
						return (0, react_jsx_runtime.jsxs)("div", {
							style: { ...(isCode ? S.codePanel : S.textPanel), left, top },
							onMouseLeave: () => handleCodePanel(null),
							children: [
								(0, react_jsx_runtime.jsx)("p", { style: S.codePanelLang, children: label }),
								isCode
									? (0, react_jsx_runtime.jsx)("pre", { style: S.codePanelCode, children: (pnode.data && pnode.data.code) || "" })
									: (0, react_jsx_runtime.jsx)("div", { style: S.textPanelBody, children: renderInline(pnode.topic, `panel-${pnode.id}`) }),
							],
						});
					})() : null,
				] });
				}
				//#endregion

		/**
		 * 壳无关的脑图工作区（026 拆分）：从 MindmapDetailsPanel 提取的全部
		 * 共享状态与逻辑——文档合并、目录树、视图切换、导出、自动展开、焦点
		 * 同步、生长动画、加载态。不含任何壳特有几何（fixed 定位、宽度拖拽、
		 * layout-push CSS、头部高度对齐），这些由外层壳（独立 fixed 壳 /
		 * Better Sidebar Tab 壳）提供。
		 *
		 * visible：内容是否对用户可见（独立壳 = open；BS Tab = visible）。
		 * 不可见时仍挂载——hooks 照常跑，auto-open 能在面板/Tab 收起时触发
		 * onAutoOpen 把它拉起。onAutoOpen 在独立壳里 = setOpen(true)，在
		 * BS Tab 里 = openTab(...)。onClose 仅独立壳提供（BS Tab 自带关闭）。
		 * headerHeight：独立壳传入的对齐高度（null = BS Tab 模式，头部自适应）。
		 */
		function MindmapWorkspace(props) {
			const { mindmapFace, visible, sessionId, inputActions, readInputState, nodes, nodesVersion, documents, onAutoOpen, onClose, headerHeight, variant } = props;
			// 只调整工作区界面；脑图节点与导出继续使用自己的字体层级。
			const S = workspaceStyles(variant);
			// 016：nodesVersion（结构指纹）作副依赖——nodes 引用不变但内容已变
			// （新工具结果原地落地）时强制重算；docs 新引用带动 merged →
			// auto-open effect 重跑（对已消费事件幂等 no-op），面板必达展开。
			const documentReducer = react.useMemo(() => createDocumentReducer(), [sessionId]);
			const docs = react.useMemo(() => documents ?? documentReducer(nodes), [documents, nodes, nodesVersion, documentReducer]);
			// 013：本地加载占位文档（左键点 .md 秒建 tab、内容为空），与快照文档
			// 合并显示；直读保留到新的工具结果到达，不让历史快照盖回磁盘内容。
			const [localDocs, setLocalDocs] = react.useState({});
			const documentReadRef = react.useRef(0);
			const documentSessionRef = react.useRef(sessionId);
			documentSessionRef.current = sessionId;
			const [readingPath, setReadingPath] = react.useState(null);
			const merged = react.useMemo(() => mergeDocuments(docs, localDocs), [docs, localDocs]);
			// 016 加载态恢复（S2/S3 成因）：openMindmap 点击时刻记录错误事件键
			// 基线——只有其后新出现的错误才归因到该次打开（matchDocError 的
			// sinceKeys）；重试时基线随新占位重建（当前错误已含其中，不重复弹）。
			const localErrorBaseRef = react.useRef(null);
			// 016 看门狗：本地占位约 30s 无结果 → 超时态（提示 + 重试）。
			// AI 没调工具（S3）或任何未知成因卡住时的兜底恢复路径。
			const OPEN_TIMEOUT_MS = 30000;
			const [openTimedOut, setOpenTimedOut] = react.useState(false);

			// 015 节点主题：面板每次可见、或设置总线 bump（设置页保存）时重读
			// settings——面板常驻不卸载，光靠 visible 变化会漏掉「开着面板改设置」。
			const settingsStamp = react.useSyncExternalStore(settingsBus.subscribe, settingsBus.get);
			const [theme, setTheme] = react.useState({ layoutDirection: "horizontal", lineStyle: "elbow", cardStyle: "rounded", colorTheme: "ocean", growthAnimation: true });
			const [approvalState, setApprovalState] = react.useState(null);
			react.useEffect(() => {
				if (!visible) return;
				if (!mindmapFace || typeof mindmapFace.readSettings !== "function") return;
				mindmapFace.readSettings().then((v) => {
					if (!v) return;
					setTheme({
						// 布局方向：旧设置/未知值一律回落横向（历史行为）。
						layoutDirection: normalizeLayoutDirection(v.layoutDirection),
						lineStyle: v.lineStyle === "curve" ? "curve" : "elbow",
						cardStyle: v.cardStyle === "square" ? "square" : "rounded",
						colorTheme: COLOR_THEMES[v.colorTheme] ? v.colorTheme : "ocean",
						// 018 生长动画开关：旧设置/读不到都默认开（!== false 语义）。
						growthAnimation: v.growthAnimation !== false,
					});
				}).catch(() => {
					// 读设置失败：保持当前主题
				});
			}, [visible, settingsStamp, mindmapFace]);
			react.useEffect(() => {
				let alive = true;
				setApprovalState(null);
				if (!visible || !sessionId || !mindmapFace || typeof mindmapFace.readApprovalStatus !== "function") return () => { alive = false; };
				mindmapFace.readApprovalStatus(sessionId).then((value) => {
					if (alive) setApprovalState(value);
				}).catch(() => {
					if (alive) setApprovalState(null);
				});
				return () => { alive = false; };
			}, [visible, sessionId, mindmapFace, settingsStamp, nodesVersion]);
			async function revokeApproval() {
				if (!sessionId || !mindmapFace || typeof mindmapFace.revokeApproval !== "function") return;
				try {
					const value = await mindmapFace.revokeApproval(sessionId);
					setApprovalState(value);
				} catch {
					// 撤销失败不改变当前状态，避免给出虚假的成功提示。
				}
			}

			// 013 目录树 tab：常驻第一个 tab（TREE_TAB 哨兵，永不与绝对路径撞名）。
			const TREE_TAB = "__tree__";
			// 013 作者拍板「单脑图模式」：面板只有「目录」与「脑图」两个 tab，
			// 打开新脑图替换掉旧的（覆盖 001 决策 3 的多标签形态，记录见 013）。
			const [view, setView] = react.useState("tree");
			const [currentPath, setCurrentPath] = react.useState(null);
			const [hiddenPath, setHiddenPath] = react.useState(null);
			const [exporting, setExporting] = react.useState(false);
			const [exportError, setExportError] = react.useState("");
			const [filledHint, setFilledHint] = react.useState("");
			// issue #4：焦点同步超上限静默的一次性提示。独立于 filledHint——后者
			// 只渲染在目录视图，而触发上限时用户正盯着脑图，永远看不见。
			const [focusNotice, setFocusNotice] = react.useState("");
			// 032 复制全文：copying = 写剪贴板进行中；copiedOk = 成功短反馈
			//（按钮文案短暂变「已复制 ✓」约 2s；失败复用 exportError 展示位）。
			const [copying, setCopying] = react.useState(false);
			const [copiedOk, setCopiedOk] = react.useState(false);
			// fsTree：nodes = {path → 节点}, expanded = {path → true}, loading = {path → true}。
			const [fsTree, setFsTree] = react.useState({ nodes: {}, expanded: {}, loading: {}, cwd: null, error: null });
			// issue #4：cwd 只影响消息文本（相对/绝对路径），不改变「要不要发」。
			// 用 ref 在发送时刻读最新值，避免 cwd 到达（重挂载后目录树异步加载完）
			// 本身成为焦点同步 effect 的触发源。
			const fsTreeRef = react.useRef(fsTree);
			fsTreeRef.current = fsTree;
			// 会话切换时递增，使旧请求的异步回包不能写入新会话的目录树。
			const treeGenerationRef = react.useRef(0);
			// 013 右键菜单：{x, y, kind: "root"|"dir", rel}；null = 关闭。
			const [treeMenu, setTreeMenu] = react.useState(null);
			// tab 右键菜单：{x, y, path}（path === TREE_TAB 时是「刷新目录树」）。
			const [tabMenu, setTabMenu] = react.useState(null);
			// 悬停高亮键：树行用 entry.path / node.path，tab 用 TREE_TAB / 文档路径。
			const [hoverKey, setHoverKey] = react.useState(null);

			// 单脑图模式：可见脑图 = 用户当前点选（且未被关闭）的快照/本地文档，
			// 否则跟随最新工具结果；隐藏过的路径不自动回弹（重新点树里文件才恢复）。
			const lastPath = merged.order.length > 0 ? merged.order[merged.order.length - 1] : null;
			const shown = currentPath && currentPath !== hiddenPath && merged.byPath[currentPath]
				? currentPath
				: (lastPath && lastPath !== hiddenPath ? lastPath : null);
			const active = view === "mindmap" && shown ? shown : TREE_TAB;
			const doc = active !== TREE_TAB && merged.byPath[active] ? merged.byPath[active] : null;
			const parsed = react.useMemo(
				() => parseTreeResult(doc && doc.content, doc && doc.rootTitle),
				[doc && doc.content, doc && doc.rootTitle],
			);
			const tree = parsed.tree;
			// 038 解析失败不再静默：error 非空时脑图区显示显式失败态（见 mindmapBodyMode），
			// 而不是渲染层悄悄退回目录、tab 与内容自相矛盾（旧版吞异常返 null）。
			const parseError = parsed.error;

			// 018 生长动画调度：新树与上一版（同 path）的稳定 id 集做 diff，只对新增/
			// 变化节点出渐显计划（planGrowthReveal 广度优先错峰、总时长 ≤ 2s）；播完定时清空，
			// 节点转静态渲染——之后切 tab/重挂载不重播；连续更新时 cleanup 清旧定时器、
			// 新计划直接替换，不堆积。跨文档/首屏（prev path 不同或无旧集）= 全量生长。
			const prevIdsRef = react.useRef({ path: null, ids: null });
			const [reveal, setReveal] = react.useState(null);
			react.useEffect(() => {
				const path = doc ? doc.path : null;
				const prev = prevIdsRef.current;
				const prevIds = prev.path === path ? prev.ids : null;
				prevIdsRef.current = { path, ids: tree ? collectTreeIds(tree) : null };
				if (!tree || !theme.growthAnimation) {
					setReveal(null);
					return;
				}
				const plan = planGrowthReveal(tree, prevIds);
				setReveal(plan);
				if (!plan) return;
				const timer = setTimeout(() => setReveal(null), plan.totalMs + 50);
				return () => clearTimeout(timer);
			}, [tree, doc && doc.path, theme.growthAnimation]);

			// 016 看门狗：当前显示本地占位（等待 AI 打开结果）时计时；doc 被快照
			// 结果覆盖 / 切走 / 重开（openMindmap 重建占位 → 新 doc 引用）时自动
			// 重置。超时转超时态，渲染重试入口。
			react.useEffect(() => {
				if (!doc || doc.op !== "local") {
					setOpenTimedOut(false);
					return;
				}
				setOpenTimedOut(false);
				const id = setTimeout(() => setOpenTimedOut(true), OPEN_TIMEOUT_MS);
				return () => clearTimeout(id);
			}, [doc]);

			// 016：当前加载占位的归因错误（精确/小写路径匹配优先，点击时刻基线
			// 之后新出现的 latestError 兜底——host 抛错结果常无路径可归因）。
			const docError = doc && doc.op === "local" && localErrorBaseRef.current
				? matchDocError(merged, doc.path, localErrorBaseRef.current)
				: null;

			// 013「所见即所编」焦点同步：AI 焦点 = 最后一次 create/open/update 成功
			// 事件的文档（事件驱动）。issue #4：order 只反映文档首次出现（创建）的
			// 顺序，第二份脑图出现后 order 末位永远钉在较新文件上，显示旧文档时
			// 比较永不相等——自发消息循环的根因；改成事件驱动后，模型打开/编辑了
			// 用户正在看的文档，比较即可达「相等」从而收敛。
			// 脑图视图激活且其文档 ≠ 焦点时，仅在草稿为空时自动发送，让 AI
			// 跟上用户眼睛看的那颗脑图，又不覆盖用户正在编辑的消息。
			const focusPath = docs.latestActivePath
				?? (docs.order.length > 0 ? docs.order[docs.order.length - 1] : null);
			const focusSentRef = react.useRef(null);
			// issue #4 回路断点：auto-open 在挂载时确立的初始「显示 vs AI 焦点」
			// 组合（focusMountSkipRef）是存量状态，不是新变化——重挂载（BS 卸载
			// 不可见 Tab、二开窗口、页面重载）不得为它自发消息。真实变化（人类
			// 切换显示 / AI 工具事件改焦点）产生的是别的组合，照常触发。
			const focusMountSkipRef = react.useRef(null);
			// 所有这些状态都属于会话，不得让 A 会话的在途打开/目录结果遗留到 B。
			// 这个 effect 必须先于自动打开 effect 声明：React 会按声明顺序运行同一轮
			// effect，否则清理会把刚自动选中的脑图又切回「目录」。
			const seen = react.useRef(null);
			react.useEffect(() => {
				documentReadRef.current += 1;
				setReadingPath(null);
				setLocalDocs({});
				setCurrentPath(null);
				setHiddenPath(null);
				setView("tree");
				setOpenTimedOut(false);
				setTreeMenu(null);
				setTabMenu(null);
				setFilledHint("");
				setFocusNotice("");
				localErrorBaseRef.current = null;
				focusSentRef.current = null;
				focusMountSkipRef.current = null;
				seen.current = null;
				prevIdsRef.current = { path: null, ids: null };
				return () => { documentReadRef.current += 1; };
			}, [sessionId]);

			// AI 自动打开：create/open 代表用户明确的「创建 / 打开 / 查看」意图。
			// 无论面板/Tab 当前是否可见，都拉起并切到这次意图对应的文档；首次挂载的
			// 历史快照也照常显示最近一次打开的脑图，避免出现「AI 说已打开但面板没了」。
			react.useEffect(() => {
				const firstSight = seen.current === null; // 挂载/会话切换的恢复轮
				const targetPath = autoOpenTarget(merged, seen.current);
				seen.current = openingEventKeys(merged);
				if (targetPath) {
					if (readingPath && readingPath !== targetPath) {
						documentReadRef.current += 1;
						setReadingPath(null);
					}
					onAutoOpen();
					setHiddenPath(null);
					setCurrentPath(targetPath);
					setView("mindmap");
					// issue #4：只在恢复轮记下初始「显示 vs AI 焦点」组合，供焦点
					// 同步豁免——重挂载/切会话恢复的存量失配不是新变化；之后的
					// auto-open 都是真实新事件，不再刷新豁免（那会误吞真实失配）。
					if (firstSight) {
						focusMountSkipRef.current = { active: targetPath, focus: docs.latestActivePath ?? null };
					}
				}
			}, [merged, sessionId]);

			// issue #4 防振荡：effect 只由真实变化触发（显示文档 active / AI 焦点
			// focusPath / 可见性 / 会话），依赖全部是值——不再挂 docs 对象身份
			// （每个工具事件都换引用，等于任何事件都重跑）与 fsTree.cwd（重挂载
			// 后目录树异步到达）。防重三层：① 每次挂载对同一文档至多 1 条
			// （focusSentRef）；② 同一「显示文档 vs AI 焦点」组合跨重挂载不重发
			// （focusGuard 模块级记忆，BS 卸载不可见 Tab / 双窗口都清不掉它）；
			// ③ 每会话自动发送总量硬上限，超限静默停止并一次性提示。
			react.useEffect(() => {
				if (!visible) return; // 面板/Tab 不可见时不自动发消息
				if (!sessionId) return;
				if (!active || active === TREE_TAB) return;
				if (!docs.byPath[active]) return; // 本地占位：它的 open 请求已在途
				if (focusPath === active) return;
				// 挂载恢复的存量失配（显示与焦点都等于 auto-open 记下的初始组合）
				// 不是新变化：重挂载/页面重载不得为它自发消息。
				if (focusMountSkipRef.current
					&& focusMountSkipRef.current.active === active
					&& focusMountSkipRef.current.focus === focusPath) return;
				if (focusSentRef.current === active) return; // 本次挂载已发过，等 AI 结果追平
				if (!focusGuard.maySend(sessionId, active, focusPath)) {
					// 组合已发过或已超会话上限：静默停止；超限只提示一次
					//（notified 标记在模块级 store 里，跨重挂载不重复提示）。
					if (focusGuard.shouldNotify(sessionId)) {
						focusGuard.markNotified(sessionId);
						setFocusNotice(t("workspace.focusLimitNotice"));
					}
					return;
				}
				const rel = fsTreeRef.current.cwd ? relPathWithin(fsTreeRef.current.cwd, active, stemOf(active)) : active;
				if (submitChatCommand(`用 mindmap_open 打开 ${rel}`)) {
					focusSentRef.current = active;
					focusGuard.record(sessionId, active, focusPath);
				}
			}, [sessionId, visible, active, focusPath]);

			async function onExport() {
				if (!tree || !doc || exporting) return;
				setExporting(true);
				setExportError("");
				try {
					await exportPng(tree, doc.rootTitle, theme && theme.colorTheme, theme && theme.layoutDirection);
				} catch (error) {
					setExportError(String(error?.message ?? error));
				} finally {
					setExporting(false);
				}
			}

			// 032 复制全文：当前脑图的 Markdown 原文写入系统剪贴板。内容直接取
			// doc.content（tree 即由它解析而来），不从树结构反向序列化——零信息
			// 损失（标题/列表/表格/原文空白原样保留），与参考实现实测路径一致。
			async function onCopyText() {
				if (!doc || doc.op === "local" || copying) return;
				setCopying(true);
				setExportError("");
				try {
					await copyPlainText(doc.content);
					setCopiedOk(true);
					setTimeout(() => setCopiedOk(false), 2000);
				} catch (error) {
					setExportError(String(error?.message ?? error));
				} finally {
					setCopying(false);
				}
			}
			//#region 013 目录树 tab：懒加载树 + 把指令填进聊天输入框
			// 草稿状态未知时也保留输入；目录直读照常，编辑指令交给手动发送。
			function draftBlocked() {
				return draftBlocksAutoSend(inputActions, readInputState);
			}

			function submitChatCommand(text) {
				if (draftBlocked()) return false;
				if (!inputActions || typeof inputActions.setDraft !== "function" || typeof inputActions.submit !== "function") return false;
				try {
					inputActions.setDraft(nativeMindmapCommand(text));
					inputActions.submit();
					return true;
				} catch {
					return false;
				}
			}

			// 手动新建指令同样不覆盖已有草稿；否则填入输入框。
			function fillDraft(text) {
				try {
					if (!draftBlocked() && inputActions && typeof inputActions.setDraft === "function") {
						inputActions.setDraft(text);
						setFilledHint(t("tree.filledHint"));
						return;
					}
				} catch {
					// 落剪贴板降级
				}
				if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
					navigator.clipboard.writeText(text).catch(() => {});
					setFilledHint(t("tree.copiedHint"));
					return;
				}
				setFilledHint(text);
			}

			/** 关闭脑图视图：✕ 后回到只有「目录」的状态；快照结果不自动弹回。 */
			function closeMindmap(path) {
				documentReadRef.current += 1;
				setReadingPath(null);
				setHiddenPath(path);
				setCurrentPath(null);
				setView("tree");
				setLocalDocs((prev) => {
					const next = { ...prev };
					delete next[path];
					return next;
				});
			}

			// 左键点 .md：先通过只读 document 路由显示文件，再在草稿为空时提交
			// mindmap_open 让 AI 接管编辑；已有草稿永不被覆盖。
			async function openMindmap(entry, { submit = true, refresh = false } = {}) {
				const request = ++documentReadRef.current;
				const isCurrent = () => request === documentReadRef.current && documentSessionRef.current === sessionId;
				const snapshotEventKey = docs.byPath[entry.path]?.eventKey;
				setReadingPath(entry.path);
				setExportError("");
				if (!submit) focusSentRef.current = entry.path;
				const text = `用 mindmap_open 打开 ${relPathWithin(fsTree.cwd, entry.path, entry.name)}`;
				// 016：记录点击时刻的错误基线（errorByPath 与 latestError 的全部
				// 事件键）——只有其后新出现的错误才归因本次打开，旧错误不打扰。
				localErrorBaseRef.current = errorEventKeys(merged);
				// ① 本地占位：脑图 tab 立即切过去，随后由只读路由填充内容；
				// 新打开的脑图替换旧的那颗（单脑图模式）。
				setHiddenPath(null);
				setCurrentPath(entry.path);
				setView("mindmap");
				if (!refresh) setLocalDocs((prev) => ({
					...prev,
					[entry.path]: {
						path: entry.path,
						rootTitle: stemOf(entry.name),
						content: "",
						op: "local",
						callId: null,
						renamedFrom: null,
					},
				}));
				try {
					if (!mindmapFace || typeof mindmapFace.readDocument !== "function") throw new Error(t("tree.readDocUnavailable"));
					const loaded = await mindmapFace.readDocument(sessionId, relPathWithin(fsTree.cwd, entry.path, entry.name));
					if (!isCurrent()) return;
					setLocalDocs((prev) => {
						const current = prev[entry.path] ?? merged.byPath[entry.path];
						if (!current) return prev;
						return { ...prev, [entry.path]: { ...current, op: "local-read", error: null, content: String(loaded.content ?? ""), revision: loaded.revision ?? null, snapshotEventKey } };
					});
					setFilledHint(refresh ? t("tree.refreshedHint", { name: entry.name }) : t("tree.openedHint", { name: entry.name }));
				} catch (error) {
					if (!isCurrent()) return;
					setLocalDocs((prev) => {
						const current = prev[entry.path];
						if (!current || current.op !== "local") return prev;
						return { ...prev, [entry.path]: { ...current, error: String(error?.message ?? error) } };
					});
					setExportError(t("tree.readError", { message: String(error?.message ?? error) }));
					setFilledHint(t("tree.readFailedHint"));
				} finally {
					if (isCurrent()) setReadingPath(null);
				}
				if (!isCurrent() || !submit) return;
				// ② 草稿为空时再让 AI 接管焦点；已有草稿绝不覆盖。
				if (!draftBlocked() && submitChatCommand(text)) {
					focusSentRef.current = entry.path;
					return;
				}
				if (draftBlocked()) {
					if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
						navigator.clipboard.writeText(text).catch(() => {});
						setFilledHint(t("tree.draftKeptHint"));
					} else setFilledHint(t("tree.manualSendHint", { text }));
				}
			}

			function refreshDocument() {
				if (!doc) return;
				return openMindmap({ path: doc.path, name: `${stemOf(doc.path)}.md` }, { submit: false, refresh: true });
			}

			/** 016 加载态恢复：错误/超时后重试——重发打开指令并重启看门狗。 */
			function retryOpen() {
				if (!doc || doc.op !== "local") return;
				// openMindmap 无条件重发指令、重建本地占位（新 doc 引用 → 看门狗
				// 重启），并重建错误基线（当前错误已含其中，不会重复弹出）。
				openMindmap({ path: doc.path, name: `${stemOf(doc.path)}.md` });
			}

			// 拉取一层目录（path 缺省 = 会话 cwd 根）。host 路由 /mindmap/api/tree
			// 只读；返回 {path, cwd, entries:[{name,path,isDir,hidden}], truncated}。
			// 返回 true/false 供调用方决定是否标记展开（失败时不要把目录标成已展开）。
			async function loadTree(path) {
				const generation = treeGenerationRef.current;
				const key = path === undefined || path === null ? "" : path;
				setFsTree((prev) => ({ ...prev, loading: { ...prev.loading, [key]: true }, error: null }));
				try {
					if (!mindmapFace || typeof mindmapFace.listTree !== "function") throw new Error(t("tree.listTreeUnavailable"));
					const listing = await mindmapFace.listTree(sessionId, typeof path === "string" && path ? path : undefined);
					if (generation !== treeGenerationRef.current) return false;
					setFsTree((prev) => {
						const nodes = { ...prev.nodes };
						nodes[listing.path] = {
							path: listing.path,
							name: String(listing.path).split(/[\\/]/).pop() || listing.path,
							parentPath: path === undefined || path === null ? null : path,
							entries: listing.entries ?? [],
							truncated: listing.truncated === true,
						};
						return {
							...prev,
							nodes,
							cwd: typeof listing.cwd === "string" && listing.cwd ? listing.cwd : (prev.cwd ?? listing.path),
							// 根默认自动展开（一打开就看到第一层）；刷新不会收掉已展开的子目录。
							expanded: path === undefined || path === null
								? { ...prev.expanded, [listing.path]: true }
								: prev.expanded,
							loading: { ...prev.loading, [key]: false },
						};
					});
					return true;
				} catch (error) {
					if (generation !== treeGenerationRef.current) return false;
					setFsTree((prev) => ({ ...prev, loading: { ...prev.loading, [key]: false }, error: String(error?.message ?? error) }));
					return false;
				}
			}

			async function toggleDir(entry) {
				if (fsTree.expanded[entry.path]) {
					setFsTree((prev) => {
						const expanded = { ...prev.expanded };
						delete expanded[entry.path];
						return { ...prev, expanded };
					});
					return;
				}
				// 加载失败不标记展开：箭头/子项状态与真实数据保持一致。
				if (!fsTree.nodes[entry.path]) {
					const ok = await loadTree(entry.path);
					if (!ok) return;
				}
				setFsTree((prev) => ({ ...prev, expanded: { ...prev.expanded, [entry.path]: true } }));
			}

			/** 目录节点（含根）展开/折叠；根总在本地节点表里。 */
			function togglePath(path) {
				if (fsTree.expanded[path]) {
					setFsTree((prev) => {
						const expanded = { ...prev.expanded };
						delete expanded[path];
						return { ...prev, expanded };
					});
					return;
				}
				setFsTree((prev) => ({ ...prev, expanded: { ...prev.expanded, [path]: true } }));
			}

			// 首次挂载：拉根目录（会话 cwd）。
			react.useEffect(() => {
				treeGenerationRef.current += 1;
				if (!sessionId) return;
				setFsTree({ nodes: {}, expanded: {}, loading: {}, cwd: null, error: null });
				loadTree(undefined);
			}, [sessionId]);

			const treeRows = react.useMemo(
				() => visibleTreeRows(fsTree.nodes, fsTree.expanded),
				[fsTree.nodes, fsTree.expanded],
			);

			// 内嵌文件夹使用 14px 线框图标，Markdown 使用 M 徽标。
			// 独立目录继续使用原有 emoji / M 徽标。
			function sidebarTreeIcon(folder, expanded = false) {
				const outline = folder
					? (expanded ? "M2 6V3h4l2 2h4v2M2 6h11l-2 6H1z" : "M1.5 3h4l2 2h5v7h-11z")
					: "M3 1.5h5l3 3V12.5H3z M8 1.5v3h3";
				return (0, react_jsx_runtime.jsx)("svg", {
					width: 14, height: 14, viewBox: "0 0 14 14", fill: "none",
					stroke: "currentColor", strokeWidth: 1, strokeLinejoin: "round", strokeLinecap: "round",
					style: { flex: "none" }, "aria-hidden": true, focusable: "false",
					children: (0, react_jsx_runtime.jsx)("path", { d: outline }),
				});
			}
			function directoryLabel(name, expanded) {
				const label = treeDirLabel(name);
				return (0, react_jsx_runtime.jsx)("span", {
					style: { flex: "0 1 auto", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 },
					children: variant === "sidebar" ? label : `${expanded ? "📂" : "📁"} ${label}`,
				});
			}
			function blockFileInteraction(event) {
				event.preventDefault();
				event.stopPropagation();
			}

			function renderTreeRow(row) {
				if (row.kind === "dir") {
					const node = row.node;
					const isRoot = node.parentPath === null;
					const expandedNow = Boolean(fsTree.expanded[node.path]);
					const hovered = hoverKey === node.path;
					// 缩进从根行 0 起，每层 +16；树容器已左移到 tab 左缘。
					const depthPad = row.depth * 16;
					return (0, react_jsx_runtime.jsxs)("div", {
						key: node.path,
						style: { ...S.treeRow, ...S.treeRowClickable, paddingLeft: depthPad, ...(isRoot ? S.treeRootRow : {}), ...(hovered ? S.treeRowHover : {}) },
						title: node.path,
						onClick: () => togglePath(node.path),
						onMouseEnter: () => setHoverKey(node.path),
						onMouseLeave: () => setHoverKey((k) => (k === node.path ? null : k)),
						onContextMenu: (e) => {
							e.preventDefault();
							e.stopPropagation();
							setTreeMenu({
								x: e.clientX,
								y: e.clientY,
								kind: isRoot ? "root" : "dir",
								rel: isRoot ? "" : relPathWithin(fsTree.cwd, node.path, node.name),
							});
						},
						children: [
							(0, react_jsx_runtime.jsx)("span", { style: S.treeCaret, children: expandedNow ? "▾" : "▸" }),
							variant === "sidebar" ? sidebarTreeIcon(true, expandedNow) : null,
							directoryLabel(node.name, expandedNow),
							node.truncated ? (0, react_jsx_runtime.jsx)("span", { style: S.treeCaret, children: "…" }) : null,
							// 根行行内右侧的「刷新」（013：不占独立一行）。
							isRoot ? (0, react_jsx_runtime.jsx)("span", { style: S.spacer }) : null,
							isRoot ? (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: hoverKey === `refresh:${node.path}` ? { ...S.treeRefresh, ...S.treeRefreshHover } : S.treeRefresh,
								disabled: Boolean(fsTree.loading[""]),
								onClick: (e) => {
									// 阻断冒泡，避免触发根行的折叠 toggle。
									e.stopPropagation();
									loadTree(undefined);
								},
								onMouseEnter: () => setHoverKey(`refresh:${node.path}`),
								onMouseLeave: () => setHoverKey((k) => (k === `refresh:${node.path}` ? null : k)),
								children: Boolean(fsTree.loading[""]) ? t("tree.refreshing") : t("tree.refresh"),
							}) : null,
						],
					});
				}
				const entry = row.entry;
				const depthPad = row.depth * 16;
				const isMd = /\.md$/i.test(entry.name);
				const inactiveFile = variant === "sidebar" && !entry.isDir && !isMd;
				const expandedNow = entry.isDir && Boolean(fsTree.expanded[entry.path]);
				const hovered = !inactiveFile && hoverKey === entry.path;
				const style = {
					...S.treeRow,
					paddingLeft: depthPad,
					...(entry.isDir || isMd ? S.treeRowClickable : {}),
					...(isMd ? S.treeRowMd : entry.isDir ? {} : S.treeRowOther),
					...(entry.hidden ? { opacity: 0.6 } : {}),
					...(hovered ? S.treeRowHover : {}),
					...(inactiveFile ? { userSelect: "none" } : {}),
				};
				if (entry.isDir) {
					return (0, react_jsx_runtime.jsxs)("div", {
						key: entry.path,
						style,
						title: entry.path,
						onClick: () => toggleDir(entry),
						onMouseEnter: () => setHoverKey(entry.path),
						onMouseLeave: () => setHoverKey((k) => (k === entry.path ? null : k)),
						onContextMenu: (e) => {
							e.preventDefault();
							e.stopPropagation();
							setTreeMenu({
								x: e.clientX,
								y: e.clientY,
								kind: "dir",
								rel: relPathWithin(fsTree.cwd, entry.path, entry.name),
							});
						},
						children: [
							(0, react_jsx_runtime.jsx)("span", { style: S.treeCaret, children: expandedNow ? "▾" : "▸" }),
							variant === "sidebar" ? sidebarTreeIcon(true, expandedNow) : null,
							directoryLabel(entry.name, expandedNow),
						],
					});
				}
				return (0, react_jsx_runtime.jsxs)("div", {
					key: entry.path,
					style,
					title: inactiveFile ? undefined : isMd ? t("tree.openMindmapTitle", { path: entry.path }) : entry.path,
					"aria-disabled": inactiveFile ? true : undefined,
					draggable: inactiveFile ? false : undefined,
					// 纯展示文件仍接住事件，避免穿透到宿主或空白处的新建菜单。
					onClick: inactiveFile ? blockFileInteraction : isMd ? () => openMindmap(entry) : undefined,
					onDoubleClick: inactiveFile ? blockFileInteraction : undefined,
					onMouseDown: inactiveFile ? blockFileInteraction : undefined,
					onDragStart: inactiveFile ? blockFileInteraction : undefined,
					onMouseEnter: inactiveFile ? undefined : () => setHoverKey(entry.path),
					onMouseLeave: inactiveFile ? undefined : () => setHoverKey((k) => (k === entry.path ? null : k)),
					// 右键：.md 不弹菜单（左键即打开）；非 .md 只拦掉默认菜单。
					onContextMenu: (e) => {
						e.preventDefault();
						e.stopPropagation();
					},
					children: [
						variant === "sidebar" ? (0, react_jsx_runtime.jsx)("span", { style: S.treeCaret, "aria-hidden": true }) : null,
						isMd
							? (0, react_jsx_runtime.jsx)("span", { style: S.mdBadge, "aria-hidden": true, children: "M" })
							: variant === "sidebar" ? sidebarTreeIcon(false)
							: (0, react_jsx_runtime.jsx)("span", { style: S.fileDot, children: (0, react_jsx_runtime.jsx)("span", { style: S.fileDotCore }) }),
						(0, react_jsx_runtime.jsx)("span", { style: { overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }, children: entry.name }),
					],
				});
			}

			// 右键菜单（树/tab）：点其它地方/失焦/改窗口即关闭。
			react.useEffect(() => {
				if (!treeMenu && !tabMenu) return;
				const close = () => {
					setTreeMenu(null);
					setTabMenu(null);
				};
				window.addEventListener("click", close);
				window.addEventListener("blur", close);
				window.addEventListener("resize", close);
				return () => {
					window.removeEventListener("click", close);
					window.removeEventListener("blur", close);
					window.removeEventListener("resize", close);
				};
			}, [treeMenu, tabMenu]);

			function renderLoading() {
				// 016 三态流转：加载中 →（错误 | 超时）——错误优先于超时；失败态
				// 提供「重试」一键重发打开指令（openMindmap 同款通路 + 降级链）。
				const localReadError = doc && doc.op === "local" && doc.error ? doc.error : null;
				const failed = Boolean(docError || localReadError) || openTimedOut;
				const message = docError
					? t("tree.openFailed", { message: docError.message })
					: localReadError
						? t("tree.loadFailed", { message: localReadError })
					: openTimedOut
						? t("tree.openTimeout")
						: t("tree.aiOpening");
				return (0, react_jsx_runtime.jsxs)("div", { style: S.loadingWrap, children: [
					failed
						? (0, react_jsx_runtime.jsx)("span", { style: S.loadingFailMark, children: "⚠" })
						: (0, react_jsx_runtime.jsxs)("svg", { width: 22, height: 22, viewBox: "0 0 22 22", children: [
							(0, react_jsx_runtime.jsx)("circle", { cx: 11, cy: 11, r: 8, fill: "none", stroke: "var(--dsw-alias-border-l2)", strokeWidth: 2 }),
							(0, react_jsx_runtime.jsx)("circle", {
								cx: 11,
								cy: 11,
								r: 8,
								fill: "none",
								stroke: "var(--dsw-alias-state-business-primary)",
								strokeWidth: 2,
								strokeLinecap: "round",
								strokeDasharray: "12 38",
								children: (0, react_jsx_runtime.jsx)("animateTransform", {
									attributeName: "transform",
									type: "rotate",
									from: "0 11 11",
									to: "360 11 11",
									dur: "0.9s",
									repeatCount: "indefinite",
								}),
							}),
						] }),
					(0, react_jsx_runtime.jsx)("p", { style: failed ? S.loadingErrorText : S.loadingText, children: message }),
					failed
						? (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: S.retryBtn,
							onClick: retryOpen,
							children: t("tree.retryOpen"),
						})
						: null,
					(0, react_jsx_runtime.jsx)("p", { style: S.emptyHint, children: t("tree.timeoutHint") }),
				] });
			}

			function renderTree() {
				const rootLoading = Boolean(fsTree.loading[""]);
				return (0, react_jsx_runtime.jsxs)("div", {
					style: S.treeWrap,
					// 空白处右键 = 在根目录新建（人类操作习惯，013）。
					onContextMenu: (e) => {
						e.preventDefault();
						setTreeMenu({ x: e.clientX, y: e.clientY, kind: "root", rel: "" });
					},
					children: [
						filledHint ? (0, react_jsx_runtime.jsx)("p", { style: S.emptyHint, children: filledHint }) : null,
						fsTree.error ? (0, react_jsx_runtime.jsxs)("p", { style: S.treeError, children: [
							`${t("tree.treeReadError", { message: fsTree.error })} `,
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								style: S.treeRefresh,
								onClick: () => loadTree(undefined),
								children: t("tree.refresh"),
							}),
						] }) : null,
						treeRows.length === 0
							? (0, react_jsx_runtime.jsxs)("p", { style: S.empty, children: [
								rootLoading ? t("tree.readingWorkspace") : t("tree.empty"),
								!rootLoading ? (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: S.treeRefresh,
									onClick: () => loadTree(undefined),
									children: t("tree.refresh"),
								}) : null,
							] })
							: (0, react_jsx_runtime.jsx)("div", { style: S.treeList, children: treeRows.map((row) => renderTreeRow(row)) }),
						treeMenu ? (0, react_jsx_runtime.jsxs)("div", {
							style: { ...S.treeMenu, left: treeMenu.x, top: treeMenu.y },
							onContextMenu: (e) => e.preventDefault(),
							children: [
								(0, react_jsx_runtime.jsx)("button", {
									type: "button",
									style: S.treeMenuItem,
									onClick: () => {
										setTreeMenu(null);
										fillDraft(treeCreateDraft(treeMenu.rel));
									},
									children: treeCreateLabel(treeMenu.rel),
								}),
							],
						}) : null,
					] });
			}
			//#endregion
	//#region 026 工作区渲染：壳无关的内容（头部 tab 行 + 导出 + 画布/树/加载态）
	// 027 内嵌头部视觉对齐：variant="sidebar" 时 Better Sidebar 外层已有 Tab 头部，
	// 内嵌只保留一行紧凑工具栏——「脑图列表」标签 + 当前脑图标签 + 导出图片按钮
	//（导出在行尾，不再独占一行）。variant="standalone" 时保持原双层头部（headerTop
	// spacer + 导出 + 关闭 → tabRow）不变。
	// 不可见时仍挂载（hooks 已在上文跑完），只跳过 JSX——auto-open effect
	// 在 visible=false 时仍能调 onAutoOpen 把壳拉起。
	if (!visible) return null;
	// headerHeight 由独立 fixed 壳传入（对齐聊天头部底部分隔线）；
	// BS Tab 模式使用自己的 38px 标签栏；独立壳传入的高度已包含底边框。
	const wsHeaderStyle = headerHeight != null ? { ...S.header, height: `${headerHeight}px` } : S.header;

	// 027 导出按钮（两种模式共用）：disabled 语义 = 无树 / 导出中 / 本地占位。
	const exportBtn = (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		style: S.action,
		disabled: !tree || exporting || (doc && doc.op === "local"),
		onClick: onExport,
		children: exporting ? t("workspace.exporting") : t("workspace.export"),
	});
	// 032 复制全文按钮（两种模式共用）：整篇 Markdown 原文写系统剪贴板，插在
	// 导出按钮左侧；disabled 语义与导出一致（无树/复制中/本地占位不可复制）。
	const copyBtn = (0, react_jsx_runtime.jsx)("button", {
		type: "button",
		style: S.action,
		disabled: !tree || copying || (doc && doc.op === "local"),
		onClick: onCopyText,
		title: t("workspace.copyTitle"),
		children: copying ? t("workspace.copying") : copiedOk ? t("workspace.copied") : t("workspace.copy"),
	});
	const exportErrorSpan = exportError
		? (0, react_jsx_runtime.jsx)("span", { style: { color: "var(--dsw-alias-label-error)", fontSize: "12px" }, children: exportError })
		: null;
	const refreshBtn = (0, react_jsx_runtime.jsx)("button", {
		type: "button", style: S.action,
		disabled: !doc || readingPath !== null,
		onClick: refreshDocument,
		title: t("workspace.refreshTitle"),
		children: readingPath === doc?.path ? t("workspace.refreshing") : t("workspace.refresh"),
	});
	const approvalControls = approvalState && approvalState.mode === "session"
		? (0, react_jsx_runtime.jsxs)("span", { style: { display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--dsw-alias-label-tertiary)", fontSize: "12px" }, children: [
			(0, react_jsx_runtime.jsx)("span", { title: t("workspace.approvalTitle"), children: approvalState.grantedDocuments > 0 ? t("workspace.approved") : t("workspace.notApproved") }),
			(0, react_jsx_runtime.jsx)("button", { type: "button", style: S.action, disabled: approvalState.grantedDocuments === 0, onClick: revokeApproval, children: t("workspace.revoke") }),
		] })
		: null;

	// 027 目录/列表标签文案：sidebar 模式叫「脑图列表」，standalone 模式叫「目录」。
	const treeTabLabel = variant === "sidebar" ? t("workspace.sidebarTreeTab") : t("workspace.directoryTab");
	// 038 脑图区主体模式（目录 / 加载中 / 解析失败 / 画布）：判定抽成纯函数，两个 variant
	// 共用同一份分派，不再各写一遍三元链；解析失败有独立分支，不再静默走目录。
	// 四态常量见 render.js 的 BODY_MODE（mindmapBodyMode 返回值与其同源）。
		const bodyMode = mindmapBodyMode(active, TREE_TAB, doc, tree, parseError);
		// issue #4：焦点同步超上限的一次性提示，两种视图、目录/脑图都可见。
		const focusNoticeView = focusNotice
			? (0, react_jsx_runtime.jsx)("p", { style: S.emptyHint, children: focusNotice })
			: null;
	const parseErrorView = bodyMode === BODY_MODE.error
		? (0, react_jsx_runtime.jsxs)("div", { style: S.loadingWrap, children: [
			(0, react_jsx_runtime.jsx)("span", { style: S.loadingFailMark, children: "⚠" }),
			(0, react_jsx_runtime.jsx)("p", { style: S.loadingErrorText, children: t("workspace.parseFailed", { message: parseError }) }),
			(0, react_jsx_runtime.jsx)("p", { style: S.loadingText, children: t("workspace.parseFailedHint") }),
		] })
		: null;

	if (variant === "sidebar") {
		// 027 sidebar 模式：单行紧凑工具栏。BS 外层已有 Tab 头部与关闭按钮，
		// 内嵌不再加重复外壳标题或关闭按钮。
		return (0, react_jsx_runtime.jsxs)("div", { style: S.sbRoot, children: [
			(0, react_jsx_runtime.jsxs)("div", { style: S.sbToolbar, "data-mindmap-toolbar": "", children: [
				(0, react_jsx_runtime.jsxs)("div", { style: S.sbTabs, "data-mindmap-tabs": "", children: [
				(0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: active === TREE_TAB ? { ...S.sbTab, ...S.sbTabActive } : (hoverKey === TREE_TAB ? { ...S.sbTab, ...S.tabHover } : S.sbTab),
					title: fsTree.cwd ?? t("tree.workingDir"),
					onClick: () => setView("tree"),
					onMouseEnter: () => setHoverKey(TREE_TAB),
					onMouseLeave: () => setHoverKey((k) => (k === TREE_TAB ? null : k)),
					onContextMenu: (e) => {
						e.preventDefault();
						e.stopPropagation();
						setTabMenu({ x: e.clientX, y: e.clientY, path: TREE_TAB });
					},
					children: treeTabLabel,
				}, TREE_TAB),
				shown ? (0, react_jsx_runtime.jsxs)("span", {
					key: shown,
					style: { ...S.sbTabWrap, ...(active !== TREE_TAB ? S.sbTabActive : {}), ...(active === TREE_TAB && hoverKey === shown ? S.tabHover : {}) },
					onMouseEnter: () => setHoverKey(shown),
					onMouseLeave: () => setHoverKey((k) => (k === shown ? null : k)),
					onContextMenu: (e) => {
						e.preventDefault();
						e.stopPropagation();
						setTabMenu({ x: e.clientX, y: e.clientY, path: shown });
					},
					children: [
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: S.sbTabTitle,
							title: shown,
							onClick: () => setView("mindmap"),
							children: merged.byPath[shown].rootTitle,
						}),
						(0, react_jsx_runtime.jsx)("button", {
							type: "button",
							style: S.sbTabClose,
							title: t("workspace.closeMindmap"),
							onClick: () => closeMindmap(shown),
							children: "✕",
						}),
					],
				}, shown) : null,
				] }),
				// 操作与页签各自横滚；保留所有功能，不让内容撑高工具栏。
				(0, react_jsx_runtime.jsxs)("div", { style: S.sbActions, "data-mindmap-actions": "", children: [
					approvalControls,
					exportErrorSpan,
					refreshBtn,
					copyBtn,
					exportBtn,
				] }),
			] }),
			// 016：脑图视图走 MindmapCanvas（自带滚动 + 居中 + 右上角缩放控制条），
			// 不再套 S.body（避免嵌套滚动容器与双重 padding）；目录/加载/空态保持原样。
			focusNoticeView,
			bodyMode === BODY_MODE.canvas
				? (0, react_jsx_runtime.jsx)(MindmapCanvas, { node: tree, theme, fitKey: doc && doc.path, reveal, inputActions, readInputState })
				: (0, react_jsx_runtime.jsx)("div", { style: S.body, children: bodyMode === BODY_MODE.tree
					? renderTree()
					: bodyMode === BODY_MODE.loading
						? renderLoading()
						: parseErrorView }),
			tabMenu ? (0, react_jsx_runtime.jsxs)("div", {
				style: { ...S.treeMenu, left: tabMenu.x, top: tabMenu.y },
				onContextMenu: (e) => e.preventDefault(),
				children: [
					(0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: S.treeMenuItem,
						onClick: () => {
							setTabMenu(null);
							if (tabMenu.path === TREE_TAB) loadTree(undefined);
							else closeMindmap(tabMenu.path);
						},
						children: tabMenu.path === TREE_TAB ? t("workspace.refreshTabSidebar") : t("workspace.closeMindmap"),
					}),
				],
			}) : null,
		] });
	}

	// 027 standalone 模式：原双层头部（headerTop spacer + 导出 + 关闭 → tabRow）不变。
	const wsHeaderChildren = [
		(0, react_jsx_runtime.jsxs)("div", { style: S.headerTop, children: [
			(0, react_jsx_runtime.jsx)("span", { style: S.spacer }),
			approvalControls,
			refreshBtn,
			copyBtn,
			exportBtn,
			exportErrorSpan,
			// 关闭按钮：仅独立 fixed 壳提供 onClose（BS Tab 自带关闭）。
			onClose ? (0, react_jsx_runtime.jsx)("button", {
				type: "button",
				style: S.action,
				title: t("workspace.closePanel"),
				onClick: () => onClose(),
				children: "✕",
			}) : null,
		] }),
		(0, react_jsx_runtime.jsxs)("div", { style: S.tabRow, children: [
			(0, react_jsx_runtime.jsx)("button", {
				type: "button",
				style: active === TREE_TAB ? { ...S.tab, ...S.tabActive } : (hoverKey === TREE_TAB ? { ...S.tab, ...S.tabHover } : S.tab),
				title: fsTree.cwd ?? t("tree.workingDir"),
				onClick: () => setView("tree"),
				onMouseEnter: () => setHoverKey(TREE_TAB),
				onMouseLeave: () => setHoverKey((k) => (k === TREE_TAB ? null : k)),
				onContextMenu: (e) => {
					e.preventDefault();
					e.stopPropagation();
					setTabMenu({ x: e.clientX, y: e.clientY, path: TREE_TAB });
				},
				children: treeTabLabel,
			}, TREE_TAB),
			shown ? (0, react_jsx_runtime.jsxs)("span", {
				key: shown,
				style: { ...S.tabWrap, ...(active !== TREE_TAB ? S.tabActive : {}), ...(active === TREE_TAB && hoverKey === shown ? S.tabHover : {}) },
				onMouseEnter: () => setHoverKey(shown),
				onMouseLeave: () => setHoverKey((k) => (k === shown ? null : k)),
				onContextMenu: (e) => {
					e.preventDefault();
					e.stopPropagation();
					setTabMenu({ x: e.clientX, y: e.clientY, path: shown });
				},
				children: [
					(0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: S.tabTitle,
						title: shown,
						onClick: () => setView("mindmap"),
						children: merged.byPath[shown].rootTitle,
					}),
					(0, react_jsx_runtime.jsx)("button", {
						type: "button",
						style: S.tabClose,
						title: t("workspace.closeMindmap"),
						onClick: () => closeMindmap(shown),
						children: "✕",
					}),
				],
			}, shown) : null,
		] }),
	];
		return (0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", flex: "1 1 auto", minHeight: 0 }, children: [
			(0, react_jsx_runtime.jsx)("div", { style: wsHeaderStyle, children: wsHeaderChildren }),
			// 016：脑图视图走 MindmapCanvas（自带滚动 + 居中 + 右上角缩放控制条），
			// 不再套 S.body（避免嵌套滚动容器与双重 padding）；目录/加载/空态保持原样。
			focusNoticeView,
			active === TREE_TAB || (doc && doc.op === "local") || !tree
			? (0, react_jsx_runtime.jsx)("div", { style: S.body, children: active === TREE_TAB
				? renderTree()
				: (doc && doc.op === "local")
					? renderLoading()
					: renderTree() })
			: (0, react_jsx_runtime.jsx)(MindmapCanvas, { node: tree, theme, fitKey: doc && doc.path, reveal, inputActions, readInputState }),
		tabMenu ? (0, react_jsx_runtime.jsxs)("div", {
			style: { ...S.treeMenu, left: tabMenu.x, top: tabMenu.y },
			onContextMenu: (e) => e.preventDefault(),
			children: [
				(0, react_jsx_runtime.jsx)("button", {
					type: "button",
					style: S.treeMenuItem,
					onClick: () => {
						setTabMenu(null);
						if (tabMenu.path === TREE_TAB) loadTree(undefined);
						else closeMindmap(tabMenu.path);
					},
					children: tabMenu.path === TREE_TAB ? t("workspace.refreshTabStandalone") : t("workspace.closeMindmap"),
				}),
			],
		}) : null,
	] });
	}
	//#endregion

		/**
		 * 独立 fixed 壳（026 拆分）：仅 Better Sidebar 未安装或服务不可用时使用。
		 * 通过 portal 挂到 document.body，避免被头部槽位祖先的 overflow 裁剪。
		 * 管理壳特有几何——右缘贴边悬浮、左缘拖拽调宽（localStorage 持久化）、
		 * 头部高度对齐聊天区、layout-push CSS 变量（--dsh-mindmap-width）。
		 * 壳内始终挂载 MindmapWorkspace（visible=open）：收起时 display:none 隐藏，
		 * 但 hooks 照常跑——auto-open effect 能在面板关着时调 onAutoOpen 把它拉起。
		 */
		function MindmapDetailsPanel(props) {
			const { mindmapFace, open, sessionId, inputActions, readInputState, nodes, nodesVersion, documents, onOpen, onClose } = props;
			// 014 overlay 宽度：localStorage 持久化，拖拽钳制 [280, 视口 80%]。
			// 窗口尺寸变化时持续钳制——只在挂载时压一次的话，窗口先放大→拖宽
			// 面板→再缩小会让面板保持旧像素宽，聊天区被挤没。
			const WIDTH_KEY = "dsh-mindmap.overlay-width";
			const [panelWidth, setPanelWidth] = react.useState(() => {
				try {
					const saved = Number(localStorage.getItem(WIDTH_KEY));
					const max = Math.round(window.innerWidth * 0.8);
					const min = Math.min(280, max);
					if (Number.isFinite(saved)) return Math.min(max, Math.max(min, saved));
				} catch {
					// localStorage 不可用：走默认
				}
				const max = Math.round(window.innerWidth * 0.8);
				return Math.min(max, Math.max(Math.min(280, max), Math.round(window.innerWidth * 0.42)));
			});
			react.useEffect(() => {
				const clamp = () => {
					setPanelWidth((prev) => {
						const max = Math.round(window.innerWidth * 0.8);
						const min = Math.min(280, max);
						return Math.min(max, Math.max(min, prev));
					});
				};
				clamp();
				window.addEventListener("resize", clamp);
				return () => window.removeEventListener("resize", clamp);
			}, []);
			// 015 设置面板：没有本地拖拽记忆时，用 settings 里的默认宽度。
			react.useEffect(() => {
				let hasLocal = false;
				try {
					hasLocal = localStorage.getItem(WIDTH_KEY) !== null;
				} catch {
					// 忽略
				}
				if (hasLocal) return;
				if (!mindmapFace || typeof mindmapFace.readSettings !== "function") return;
				mindmapFace.readSettings().then((v) => {
					const pct = v && typeof v.defaultPanelWidth === "number" ? Math.min(80, Math.max(20, v.defaultPanelWidth)) : 42;
					const max = Math.round(window.innerWidth * 0.8);
					const min = Math.min(280, max);
					const px = Math.min(max, Math.max(min, Math.round(window.innerWidth * pct / 100)));
					setPanelWidth((prev) => (Math.abs(prev - px) < 2 ? prev : px));
				}).catch(() => {
					// 读设置失败：保持 42% 默认
				});
			}, [mindmapFace]);

			const dragStateRef = react.useRef(null);
			function startResize(e) {
				e.preventDefault();
				dragStateRef.current = { startX: e.clientX, startWidth: panelWidth, latestWidth: panelWidth };
				const onMove = (ev) => {
					if (!dragStateRef.current) return;
					const max = Math.round(window.innerWidth * 0.8);
					const min = Math.min(280, max);
					const next = Math.min(max, Math.max(min, dragStateRef.current.startWidth + (dragStateRef.current.startX - ev.clientX)));
					dragStateRef.current.latestWidth = next;
					setPanelWidth(next);
				};
				const onUp = () => {
					try {
						localStorage.setItem(WIDTH_KEY, String(dragStateRef.current ? dragStateRef.current.latestWidth : panelWidth));
					} catch {
						// localStorage 不可用：忽略
					}
					dragStateRef.current = null;
					window.removeEventListener("mousemove", onMove);
					window.removeEventListener("mouseup", onUp);
				};
				window.addEventListener("mousemove", onMove);
				window.addEventListener("mouseup", onUp);
			}

			// 独立壳按实际底边对齐：border-box 高度 = 官方头部 bottom - 面板 top。
			// 不再额外减边框；优先使用稳定的页签标记，旧宿主选择器作回退。
			const panelRootRef = react.useRef(null);
			const FALLBACK_HEADER_HEIGHT = 76;
			const [headerHeight, setHeaderHeight] = react.useState(FALLBACK_HEADER_HEIGHT);
			react.useLayoutEffect(() => {
				const HEADER_MIN = 40;
				const HEADER_MAX = 200;
				const tryPaths = [
					() => document.querySelector('[data-conversation-tabs]')?.closest('header'),
					() => document.querySelector('[class*="wSkVaW_header"]'),
					() => {
						const frame = document.querySelector("[data-dsh-frame]");
						if (!frame) return null;
						const center = frame.querySelector('[data-pane="conversation"]');
						return center ? center.firstElementChild : null;
					},
				];
				const measure = () => {
					for (const path of tryPaths) {
						const el = path();
						if (!el) continue;
						const rect = el.getBoundingClientRect();
						const panelTop = panelRootRef.current
							? panelRootRef.current.getBoundingClientRect().top
							: rect.top;
						const h = rect.bottom - panelTop;
						if (h >= HEADER_MIN && h <= HEADER_MAX) {
							setHeaderHeight(Math.round(h * 10) / 10);
							return;
						}
					}
					setHeaderHeight(FALLBACK_HEADER_HEIGHT);
				};
				measure();
				const target = tryPaths.map((path) => path()).find(Boolean);
				let observer = null;
				if (target && typeof ResizeObserver !== "undefined") {
					observer = new ResizeObserver(measure);
					observer.observe(target);
				}
				window.addEventListener("resize", measure);
				return () => {
					if (observer) observer.disconnect();
					window.removeEventListener("resize", measure);
				};
			}, [open]);

			// 014 布局让位：面板打开/拖宽时把宽度写进 CSS 变量，挤窄 #root 推走
			// 聊天区（better-sidebar 同款）；关闭/卸载时移除变量恢复全宽。
			// 仅独立壳模式启用——BS Tab 模式不渲染本组件，不写此变量。
			// issue #6（共享契约 L2/L3）：写入/移除之后派发 dsh:panel-layout；只有 open
			// 切换才挂动画临时类——拖宽是逐帧跟随，动画会拖尾。
			// 上一次布局状态的初值取「关闭」：挂载前 #root 既无宽度变量也无动画类，所以
			// 首次挂载即打开也按一次开切换处理，播放一次开合动画（挂载即关不播放）。
			const layoutOpenRef = react.useRef(false);
			react.useLayoutEffect(() => {
				if (typeof document === "undefined") return;
				const toggled = layoutOpenRef.current !== open;
				layoutOpenRef.current = open;
				if (open) {
					document.documentElement.style.setProperty("--dsh-mindmap-width", `${panelWidth}px`);
				} else {
					document.documentElement.style.removeProperty("--dsh-mindmap-width");
				}
				if (toggled) pulseLayoutAnimating();
				dispatchPanelLayout(open ? panelWidth : 0);
				return () => {
					document.documentElement.style.removeProperty("--dsh-mindmap-width");
				};
			}, [open, panelWidth]);
			// issue #6 L5：卸载时清掉自己的动画类与计时器，并派发宽度 0（面板已不占位）。
			react.useLayoutEffect(() => () => {
				clearLayoutAnimating();
				dispatchPanelLayout(0);
			}, []);

			// 始终挂载 MindmapWorkspace：收起时用 display:none 隐藏外壳，
			// 但组件实例保留——hooks（auto-open / 焦点同步 / 目录树）照常跑。
			// 切换 open 时 MindmapWorkspace 在 children 数组里的位置不变（index 1），
			// React 保持实例不卸载，state 不丢失。
			const workspace = (0, react_jsx_runtime.jsx)(MindmapWorkspace, {
				sessionId,
				nodes,
				nodesVersion,
				documents,
				inputActions,
				readInputState,
				mindmapFace,
				visible: open,
				onAutoOpen: onOpen,
				onClose,
				headerHeight,
				variant: "standalone",
			});
			const host = (0, react_jsx_runtime.jsx)("div", { style: open ? S.panelHost : { display: "none" }, children: (0, react_jsx_runtime.jsxs)("div", { ref: panelRootRef, style: open ? { ...S.overlayRoot, width: panelWidth } : { display: "none" }, children: [
				open ? (0, react_jsx_runtime.jsx)("div", { style: S.overlayHandle, onMouseDown: startResize }) : null,
				workspace,
			] }) });
			return react_dom.createPortal(host, document.body);
		}

		/**
		 * Better Sidebar Tab 壳（026）：Better Sidebar 服务可用时，apply() 注册
		 * 此组件为单实例 Tab（id = dsh-mindmap:mindmap）。它从 sessionStore 读取
		 * 头部槽位（MindmapSlot）捕获的 nodes/nodesVersion/inputActions/mindmapFace，
		 * 传给壳无关的 MindmapWorkspace 渲染。
		 *
		 * TabComponentProps（由 Better Sidebar 传入）：{ ctx, scope, tab, visible, ... }
		 * visible = false 时组件仍挂载（BS 性能门控），MindmapWorkspace 的 hooks
		 * 照常跑——auto-open 能在 Tab 不可见时调 onAutoOpen → openTab 把它拉起。
		 *
		 * 如果 BS 卸载了不可见的 Tab 组件，MindmapSlot 的 sidebar 模式 auto-open
		 * 兜底调 openTab；Tab 重新挂载后 MindmapWorkspace 的 seen=null 首挂载语义
		 * 恢复最近一次打开的脑图。
		 */
		function MindmapSidebarTab(props) {
			const { ctx, scope, visible } = props;
			const sessionId = scope && scope.sessionId;
			// 本组件由 Better Sidebar 直接渲染（不是 slot 出口），语言切换不经过
			// slot 的 locale revision 订阅；自己订阅 locale 快照以实时更新文案。
			react.useSyncExternalStore(subscribeLocale, localeRevision);

			// 从 sessionStore 读头部槽位写入的会话数据（按 sessionId 隔离）。
			// useCallback 保证 subscribe/getSnapshot 仅在 sessionId 变化时重建，
			// 避免每帧重订阅。
			const subscribe = react.useCallback(
				(fn) => sessionStore.subscribe(sessionId, fn),
				[sessionId],
			);
			const getSnapshot = react.useCallback(
				() => sessionStore.get(sessionId),
				[sessionId],
			);
			const data = react.useSyncExternalStore(subscribe, getSnapshot);

		// auto-open 回调：新的 mindmap_create/open 到达时聚焦本 Tab。
		// 031：经 openMindmapTab helper 附惰性 url，让 BS 自动展开右栏面板。
		const onAutoOpen = react.useCallback(() => {
			openMindmapTab(ctx && ctx.betterSidebar, scope);
		}, [ctx, scope]);

			if (!data) {
				// MindmapSlot 尚未写入数据（Tab 先于会话激活打开）。
				return (0, react_jsx_runtime.jsx)("div", { style: S.loadingWrap, children:
					(0, react_jsx_runtime.jsx)("p", { style: SIDEBAR_STYLES.loadingText, children: t("app.tabLoading") })
				});
			}

			return (0, react_jsx_runtime.jsx)(MindmapWorkspace, {
				sessionId,
				nodes: data.nodes,
				nodesVersion: data.nodesVersion,
				documents: data.documents,
				inputActions: data.inputActions,
				readInputState: data.readInputState,
				mindmapFace: data.mindmapFace,
				visible,
				onAutoOpen,
				onClose: undefined,
				headerHeight: null,
				variant: "sidebar",
			});
		}

		/**
		 * 031 嵌入模式自动展开：BS 的 openTab 只有「内容型 open」（seed 带 path/url）
		 * 才自动展开右栏面板（service.ts 只看 seed 字段不看 type）；纯 type-only
		 * open 永不展开。seed 附惰性 url 即可与 standalone 模式一样「点击即见」。
		 * url 对已存在的 tab 不生效（focus 不覆盖）；旧版 BS 无此逻辑时退化为
		 * 现状（仅激活 tab），无回归。
		 */
		function openMindmapTab(svc, scope) {
			if (!svc || typeof svc.openTab !== "function") return;
			try {
				svc.openTab({ type: "dsh-mindmap:mindmap", url: "dsh-mindmap://mindmap" }, scope);
			} catch { /* BS 已卸载或方法缺失 */ }
		}

		/**
		 * 会话内容节点的双代快照选择（023）：dsh ≤0.1.1 的 useSession 快照带
		 * 平铺 nodes；0.1.2-rc.1 起 SessionSnapshot 拆成纯控制状态，会话内容
		 * 迁入 useChat 的 ChatSnapshot.legacy.nodes（官方兼容面，ToolResultNode
		 * 字段同名）。legacy 优先、旧 nodes 兜底，两代通吃。
		 */
		function conversationNodesOf(s) {
			if (!s) return EMPTY_NODES;
			const legacy = s.legacy;
			if (legacy && Array.isArray(legacy.nodes)) return legacy.nodes;
			return Array.isArray(s.nodes) ? s.nodes : EMPTY_NODES;
		}

		/**
		 * 「思维脑图」槽位组件（014 + 026 双模式）：同一槽位渲染 M 按钮。
		 * 026 起，betterSidebar 服务可用时（sidebarBus 检测）走原生 Tab 模式——
		 * M 按钮调 openTab 聚焦 Tab，不渲染独立 fixed 面板；会话数据写入
		 * sessionStore 供 MindmapSidebarTab 读取。服务不可用时维持头部按钮 +
		 * 独立悬浮面板（MindmapDetailsPanel）。
		 * session scope 的 useSession/sessionId/inputActions 直给，经 props 传给
		 * MindmapDetailsPanel（无桥、无 useSyncExternalStore——shell.overlay 跨槽
		 * 方案实测未渲染，弃用后顺手把桥也删了）。023：内容钩子改为
		 * useChat（0.1.2-rc.1+）优先、useSession（≤0.1.1）兜底。
		 */
		function MindmapSlot(props) {
			const { useSession, useChat, useInput, sessionId, inputActions, mindmapFace } = props;
			const inputState = useInput ? useInput((state) => state) : null;
			const inputRef = react.useRef({ sessionId, state: inputState });
			inputRef.current = { sessionId, state: inputState };
			const readInputState = react.useCallback(() => inputRef.current.sessionId === sessionId ? inputRef.current.state : null, [sessionId]);
			// 旧宿主没有 useInput 时仍探测原动作面；新宿主只读正式快照。
			const readDraftState = useInput ? readInputState : undefined;
			const nodesHook = useChat ?? useSession;
			const nodes = nodesHook ? nodesHook(conversationNodesOf) : EMPTY_NODES;
			// 016 可靠性加固：结构指纹作第二 selector。store 原地改数组（引用
			// 不变）时，nodes prop 不换、memo 命中缓存、auto-open effect 永不
			// 重跑——「AI 打开了脑图但面板不展开」的根因。指纹是原始值字符串，
			// 值比较天然绕过引用相等短路；内容钩子不可用时回退空串。
			const nodesVersion = nodesHook ? nodesHook((s) => nodesFingerprint(conversationNodesOf(s))) : "";
			const documentReducer = react.useMemo(() => createDocumentReducer(), [sessionId]);
			const documents = react.useMemo(() => documentReducer(nodes), [nodes, nodesVersion, documentReducer]);

			// 026 sidebar 模式检测：betterSidebar 服务可用时走原生 Tab，否则走独立面板。
			const sidebar = react.useSyncExternalStore(sidebarBus.subscribe, sidebarBus.get);
			const sidebarMode = sidebar !== null;

		// 026 会话数据桥：sidebar 模式下把头部槽位捕获的数据写入 sessionStore，
		// 供 MindmapSidebarTab 组件读取（Tab 组件不接收 header 槽位 props）。
		// standalone 模式不写——数据直接经 props 传给 MindmapDetailsPanel。
		// 028 生命周期清理：会话切换时删旧 sessionId 的快照，组件卸载时删
		// 当前 sessionId 的快照——模块级 Map 不残留旧会话的 nodes/inputActions。
		react.useEffect(() => {
			if (!sidebarMode || !sessionId) return;
			sessionStore.set(sessionId, { nodes, nodesVersion, documents, inputActions, readInputState: readDraftState, mindmapFace });
		}, [sidebarMode, sessionId, nodes, nodesVersion, documents, inputActions, readDraftState, mindmapFace]);
		// 028 会话切换 / 退出 sidebar 模式时清理旧快照。
		const lastSessionRef = react.useRef(null);
		react.useEffect(() => {
			if (!sidebarMode) {
				// 退出 sidebar 模式：清理上次的快照。
				if (lastSessionRef.current) {
					sessionStore.delete(lastSessionRef.current);
					lastSessionRef.current = null;
				}
				return;
			}
			// 会话切换：清理旧 sessionId 的快照。
			if (lastSessionRef.current && lastSessionRef.current !== sessionId) {
				sessionStore.delete(lastSessionRef.current);
			}
			lastSessionRef.current = sessionId;
		}, [sidebarMode, sessionId]);
		// 028 组件卸载时清理当前 sessionId 的快照。
		react.useEffect(() => {
			return () => {
				if (lastSessionRef.current) {
					sessionStore.delete(lastSessionRef.current);
					lastSessionRef.current = null;
				}
			};
		}, []);

			// 026 sidebar auto-open 兜底：BS 可能卸载不可见的 Tab 组件，此时
			// MindmapWorkspace 的 auto-open effect 不跑。MindmapSlot 始终在头部
			// 挂载，在这里检测新的 create/open 结果并调 openTab 把 Tab 拉起。
			// 首次进入 sidebar 模式时只记基线（不弹历史文档），之后只响应新事件。
			const sidebarDocs = documents;
			const sidebarSeen = react.useRef(null);
			const sidebarInitedRef = react.useRef(false);
			react.useEffect(() => {
				if (!sidebarMode || !sessionId) {
					sidebarInitedRef.current = false;
					return;
				}
				if (!sidebarInitedRef.current) {
					sidebarInitedRef.current = true;
					sidebarSeen.current = openingEventKeys(sidebarDocs);
					return;
				}
				const target = autoOpenTarget(sidebarDocs, sidebarSeen.current);
				sidebarSeen.current = openingEventKeys(sidebarDocs);
				if (target) {
					openMindmapTab(sidebar, { sessionId });
				}
			}, [sidebarDocs, sidebarMode, sessionId, sidebar]);

			const [open, setOpen] = react.useState(false);

			// M 按钮的 SVG 图标（两种模式共用）。
			const mButtonIcon = (0, react_jsx_runtime.jsx)("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 14 14",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.4,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": "true",
				style: { opacity: 0.7, flex: "none" },
				children: [
					(0, react_jsx_runtime.jsx)("circle", { cx: 2.5, cy: 7, r: 1.7 }),
					(0, react_jsx_runtime.jsx)("circle", { cx: 11.5, cy: 3.5, r: 1.7 }),
					(0, react_jsx_runtime.jsx)("circle", { cx: 11.5, cy: 10.5, r: 1.7 }),
					(0, react_jsx_runtime.jsx)("path", { d: "M4.1 6.2 L9.9 4.2" }),
					(0, react_jsx_runtime.jsx)("path", { d: "M4.1 7.8 L9.9 9.8" }),
				],
			});

			if (sidebarMode) {
				// sidebar 模式：M 按钮调 openTab 聚焦 Better Sidebar Tab，不渲染独立面板。
				return (0, react_jsx_runtime.jsx)(react.Fragment, { children: (0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					title: t("app.togglePanel"),
					style: S.mButton,
					onClick: () => {
						openMindmapTab(sidebar, { sessionId });
					},
					children: [mButtonIcon, t("app.title")],
				}) });
			}

			// standalone 模式：M 按钮 + 独立 fixed 面板。
			return (0, react_jsx_runtime.jsxs)(react.Fragment, { children: [
				(0, react_jsx_runtime.jsxs)("button", {
					type: "button",
					title: t("app.togglePanel"),
					style: S.mButton,
					onClick: () => setOpen((v) => !v),
					children: [mButtonIcon, t("app.title")],
				}),
				(0, react_jsx_runtime.jsx)(MindmapDetailsPanel, {
					open,
					sessionId,
					inputActions,
					readInputState: readDraftState,
					nodes,
					nodesVersion,
					documents,
					mindmapFace,
					onOpen: () => setOpen(true),
					onClose: () => setOpen(false),
				}),
			] });
		}

		//#region better-sidebar 共存：服务总线 + 会话数据桥
		// sidebarBus：betterSidebar 服务引用的可观察容器。apply() 检测到服务时
		// set(svc)，MindmapSlot 用 useSyncExternalStore 订阅，决定渲染独立面板
		// 还是只渲染 M 按钮（面板交给 Better Sidebar Tab）。服务不可用时 get()
		// 返回 null——独立面板照常工作，无需安装额外依赖。
		const sidebarBus = (() => {
			let service = null;
			const listeners = new Set();
			return {
				get: () => service,
				set(svc) {
					service = svc || null;
					for (const fn of listeners) fn();
				},
				subscribe(fn) {
					listeners.add(fn);
					return () => { listeners.delete(fn); };
				},
			};
		})();

		// sessionStore：按 sessionId 隔离的数据桥。MindmapSlot 始终在头部槽位里
		// 调用 useChat/useSession/useInput 获取文档和最新输入快照读取器，写入
		// 对应 sessionId 的快照；MindmapSidebarTab 组件用 useSyncExternalStore
		// 订阅自己 sessionId 的快照，拿到数据后渲染 MindmapWorkspace。
		// 028 生命周期清理：MindmapSlot 在会话切换（sessionId 变化）和组件卸载
		// 时删除对应 sessionId 的快照——模块级 Map 不残留旧会话的
		// nodes/inputActions/文档缓存。退出 sidebar 模式（Better Sidebar 卸载）时也清理。
		const sessionStore = (() => {
			const sessions = new Map();
			const listeners = new Map();
			function notify(sessionId) {
				const set = listeners.get(sessionId);
				if (set) for (const fn of set) fn();
			}
			return {
				get(sessionId) {
					return sessions.get(sessionId) || null;
				},
				set(sessionId, data) {
					sessions.set(sessionId, data);
					notify(sessionId);
				},
				delete(sessionId) {
					sessions.delete(sessionId);
					notify(sessionId);
				},
				subscribe(sessionId, fn) {
					let set = listeners.get(sessionId);
					if (!set) { set = new Set(); listeners.set(sessionId, set); }
					set.add(fn);
					return () => {
						set.delete(fn);
						if (set.size === 0) listeners.delete(sessionId);
					};
				},
			};
		})();
		//#endregion

	//#region issue #4 焦点同步防振荡记忆
	// 焦点同步的防重与硬上限必须活过组件重挂载：BS 会卸载不可见的 Tab、
	// 同会话可能开两个窗口，每个面板实例各持一份组件 state（focusSentRef）
	// 会互相纠正，产生「打开 A→打开 B→打开 A」的自发消息振荡（issue #4）。
	// 因此防重记忆放模块级、按 sessionId 隔离：
	// - pairs：已自动发送过的「显示文档 \0 AI 焦点」组合——同一组合不重发
	//   （防重按事件组合，不按单一 path；焦点真变了才算新事件）；
	// - total：本会话自动发送总量，达到 FOCUS_SYNC_SESSION_CAP 后静默停止，
	//   由面板一次性提示（notified 标记，跨挂载不重复提示）。
	// 会话数超限时淘汰最旧条目，防长驻页面无限增长；clear() 供测试隔离。
	const FOCUS_SYNC_SESSION_CAP = 5;
	const FOCUS_SYNC_MAX_SESSIONS = 16;
	const focusGuard = (() => {
		const sessions = new Map();
		const pairKey = (activePath, focusPath) => `${activePath}\u0000${focusPath}`;
		function stateOf(sessionId) {
			let state = sessions.get(sessionId);
			if (!state) {
				state = { pairs: new Set(), total: 0, notified: false };
				sessions.set(sessionId, state);
				if (sessions.size > FOCUS_SYNC_MAX_SESSIONS) {
					sessions.delete(sessions.keys().next().value);
				}
			}
			return state;
		}
		return {
			// 该「显示文档 vs AI 焦点」组合是否还允许自动发送。
			maySend(sessionId, activePath, focusPath) {
				const state = sessions.get(sessionId);
				if (!state) return true;
				if (state.total >= FOCUS_SYNC_SESSION_CAP) return false;
				return !state.pairs.has(pairKey(activePath, focusPath));
			},
			// 记一次已发送（成对记忆 + 总量计数）。
			record(sessionId, activePath, focusPath) {
				const state = stateOf(sessionId);
				state.pairs.add(pairKey(activePath, focusPath));
				state.total += 1;
			},
			// 是否需要向用户提示一次「已超上限静默停止」。
			shouldNotify(sessionId) {
				const state = sessions.get(sessionId);
				return Boolean(state && state.total >= FOCUS_SYNC_SESSION_CAP && !state.notified);
			},
			markNotified(sessionId) {
				const state = sessions.get(sessionId);
				if (state) state.notified = true;
			},
			clear() {
				sessions.clear();
			},
		};
	})();
	//#endregion

		/**
		 * settings describe 应答的双代信封解析（023）：dsh ≤0.1.1 的远端把
		 * 描述符聚合在 result.value.namespaces[]；0.1.2-rc.1 起直接返回描述符
		 * 数组（每项 {ns, schema, value, …}，字段两代同名）。数组优先、
		 * namespaces 兜底，两代通吃。
		 */
		function settingsNamespacesOf(res) {
			// connection 旧代理包一层 result.value；新版远端直接返回描述符数组。
			const value = res?.ok === true
				? res.value
				: Array.isArray(res) || Array.isArray(res?.value)
				? (Array.isArray(res) ? res : res.value)
				: res?.result?.value;
			if (Array.isArray(value)) return value;
			const list = value?.namespaces;
			return Array.isArray(list) ? list : [];
		}

		/** 页面基础地址保留反向代理前缀；API 请求始终留在当前页面的源。 */
		function mindmapApiUrl(method) {
			const location = window.location?.href;
			const base = (typeof document !== "undefined" && document.baseURI) || location;
			if (!base) return `/mindmap/api/${method}`;
			const url = new URL(`mindmap/api/${method}`, base);
			if (location && url.origin !== new URL(location).origin) throw new Error(t("error.apiOrigin"));
			return url.href;
		}

		/**
		 * layout-push 规则（issue #6，共享契约 L1）：与 zterm 逐字相同。两个插件都按
		 * 视口 − 脑图 − zterm − sidebar 计算 #root，公式一致，插入顺序不再决定谁的预留
		 * 宽度生效。基础块不得声明 transition；动画只属于「自己改宽度」的一方，由下方
		 * html.dsh-layout-animating 临时类开启（L2）。
		 */
		const LAYOUT_PUSH_CSS = [
			"#root{",
			"  margin-right:calc(var(--dsh-mindmap-width,0px) + var(--dsh-zterm-width,0px) + var(--dsh-sidebar-width,0px))!important;",
			"  width:calc(100% - var(--dsh-mindmap-width,0px) - var(--dsh-zterm-width,0px) - var(--dsh-sidebar-width,0px))!important;",
			"}",
			"html.dsh-layout-animating #root{transition:margin-right .3s ease-in-out,width .3s ease-in-out}",
		].join("\n");

		/**
		 * 布局动画临时类（issue #6，L2）：仅面板一键开/关时挂到 <html>，约 320ms 后
		 * 移除，重复触发重置计时。拖宽与窗口 resize 不挂（逐帧跟随时动画会拖尾）。
		 */
		const LAYOUT_ANIMATING_CLASS = "dsh-layout-animating";
		const LAYOUT_ANIMATING_MS = 320;
		let layoutAnimatingTimer = null;
		function pulseLayoutAnimating() {
			if (typeof document === "undefined") return;
			const root = document.documentElement;
			root.classList.add(LAYOUT_ANIMATING_CLASS);
			if (layoutAnimatingTimer !== null) clearTimeout(layoutAnimatingTimer);
			layoutAnimatingTimer = setTimeout(() => {
				layoutAnimatingTimer = null;
				root.classList.remove(LAYOUT_ANIMATING_CLASS);
			}, LAYOUT_ANIMATING_MS);
		}
		function clearLayoutAnimating() {
			if (layoutAnimatingTimer !== null) {
				clearTimeout(layoutAnimatingTimer);
				layoutAnimatingTimer = null;
			}
			if (typeof document !== "undefined") document.documentElement.classList.remove(LAYOUT_ANIMATING_CLASS);
		}

		/**
		 * 布局变更事件（issue #6，L3）：面板 open/close/resize 后派发到 window，
		 * detail = { id: "dsh-mindmap", width }，width 为像素数，关闭为 0。zterm 据此
		 * 收起自己的独立面板，替代其 MutationObserver 轮询。
		 */
		function dispatchPanelLayout(width) {
			if (typeof window === "undefined") return;
			window.dispatchEvent(new CustomEvent("dsh:panel-layout", { detail: { id: "dsh-mindmap", width } }));
		}

		function apply(ctx) {
			const face = {};
			// 界面文案走 DSH client locale 服务（namespace dsh-mindmap）；服务缺失/旧宿主
			// 或注册异常时 t() 自动回退内置中文词典，不抛错、不阻止插件激活。
			registerLocaleDictionaries(ctx);
			const localeSeat = locateLocaleService(ctx) ? { locale: LOCALE_NS } : {};

			// 026 生长动画 CSS：无论 standalone 还是 sidebar 模式都需要（节点渐显
			// 与布局无关）。纳入 ctx.effect 清理——HMR / 插件禁用后 <head> 不残留。
			if (typeof ctx.effect === "function") {
				ctx.effect(() => {
					if (typeof document === "undefined") return;
					const animStyle = document.createElement("style");
					animStyle.setAttribute("data-dsh-mindmap", "growth-anim");
					animStyle.textContent = [
						"@keyframes dsh-mm-node-in{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:none}}",
						".dsh-mm-reveal{opacity:0;animation:dsh-mm-node-in 320ms ease-out both}",
						"@keyframes dsh-mm-fade-in{from{opacity:0}to{opacity:1}}",
						".dsh-mm-edge-reveal{opacity:0;animation:dsh-mm-fade-in 320ms ease-out both}",
						"@media (prefers-reduced-motion: reduce){.dsh-mm-reveal,.dsh-mm-edge-reveal{animation:none;opacity:1}}",
					].join("");
					document.head.appendChild(animStyle);
					return () => { animStyle.remove(); };
				});
			} else if (typeof document !== "undefined") {
				// ctx.effect 不可用（旧运行时 / 测试桩）：直接注入，无清理。
				const animStyle = document.createElement("style");
				animStyle.setAttribute("data-dsh-mindmap", "growth-anim");
				animStyle.textContent = [
					"@keyframes dsh-mm-node-in{from{opacity:0;transform:translateX(-10px)}to{opacity:1;transform:none}}",
					".dsh-mm-reveal{opacity:0;animation:dsh-mm-node-in 320ms ease-out both}",
					"@keyframes dsh-mm-fade-in{from{opacity:0}to{opacity:1}}",
					".dsh-mm-edge-reveal{opacity:0;animation:dsh-mm-fade-in 320ms ease-out both}",
					"@media (prefers-reduced-motion: reduce){.dsh-mm-reveal,.dsh-mm-edge-reveal{animation:none;opacity:1}}",
				].join("");
				document.head.appendChild(animStyle);
			}

		// 026+028+029 betterSidebar 生命周期统一收口：三种状态（启动时已存在、
		// 运行中后到达、不存在/已卸载）都走同一条 ctx.inject 路径。ctx.inject 的
		// 语义：服务已存在时回调立即执行；后到达时等到达后执行；服务消失时
		// inject 返回的 disposer 自动执行。把 registerTab + sidebarBus.set 放在
		// inject 回调里，disposer 绑定到 Better Sidebar 依赖 fiber——只卸载
		// Better Sidebar、不卸载 dsh-mindmap 时，disposer 照常执行，sidebarBus
		// 归零，layout-push effect 自动恢复 standalone 布局。
		if (typeof ctx.inject === "function") {
			try {
				ctx.inject(["betterSidebar"], (ctx2) => {
					const svc = ctx2 && ctx2.betterSidebar;
					if (!svc || typeof svc.registerTab !== "function") return;
					// 029 注册 Tab 并设 sidebarBus。disposer 清 bus + 注销 Tab——
					// 不用 ctx.effect 包裹，disposer 直接由 ctx.inject 的依赖
					// 生命周期管理（Better Sidebar fiber 卸载时触发）。
					const dispose = svc.registerTab({
						id: "dsh-mindmap:mindmap",
						title: () => t("app.title"),
						icon: (size) => (0, react_jsx_runtime.jsx)("svg", {
							width: size, height: size, viewBox: "0 0 14 14",
							fill: "none", stroke: "currentColor", strokeWidth: 1.4,
							strokeLinecap: "round", strokeLinejoin: "round",
							children: [
								(0, react_jsx_runtime.jsx)("circle", { cx: 2.5, cy: 7, r: 1.7 }),
								(0, react_jsx_runtime.jsx)("circle", { cx: 11.5, cy: 3.5, r: 1.7 }),
								(0, react_jsx_runtime.jsx)("circle", { cx: 11.5, cy: 10.5, r: 1.7 }),
								(0, react_jsx_runtime.jsx)("path", { d: "M4.1 6.2 L9.9 4.2" }),
								(0, react_jsx_runtime.jsx)("path", { d: "M4.1 7.8 L9.9 9.8" }),
							],
						}),
						order: 100,
						single: true,
						component: MindmapSidebarTab,
					});
					sidebarBus.set(svc);
					// 返回 disposer：Better Sidebar 依赖消失时执行。
					return () => {
						sidebarBus.set(null);
						dispose();
					};
				});
			} catch {
				// ctx.inject 不支持或服务名未注册：standalone 模式。
			}
		}

		// 026+028 layout-push CSS 可逆 effect：持续监听 sidebarBus——standalone
		// 模式（bus===null）时注入 #root 推挤规则，sidebar 模式（bus!==null）
		// 时移除。模式切换时自动翻转，不需要一次性删除。纳入 ctx.effect 清理。
		if (typeof ctx.effect === "function") {
			ctx.effect(() => {
				if (typeof document === "undefined") return;
				let layoutStyle = null;
				function ensureLayoutPush() {
					if (typeof document === "undefined") return;
					if (sidebarBus.get()) {
						// sidebar 模式：不推 #root（Better Sidebar 管自己的布局）。
						if (layoutStyle) { layoutStyle.remove(); layoutStyle = null; }
					} else {
						// standalone 模式：注入推挤规则（仅一份）。
						if (!layoutStyle) {
							layoutStyle = document.createElement("style");
							layoutStyle.setAttribute("data-dsh-mindmap", "layout-push");
							layoutStyle.textContent = LAYOUT_PUSH_CSS;
							document.head.appendChild(layoutStyle);
						}
					}
				}
				ensureLayoutPush();
				const unsub = sidebarBus.subscribe(ensureLayoutPush);
				return () => {
					unsub();
					if (layoutStyle) { layoutStyle.remove(); layoutStyle = null; }
				};
			});
		} else if (typeof document !== "undefined" && !sidebarBus.get()) {
			// ctx.effect 不可用：直接注入（015 原始行为），standalone 模式。
			const style = document.createElement("style");
			style.setAttribute("data-dsh-mindmap", "layout-push");
			style.textContent = LAYOUT_PUSH_CSS;
			document.head.appendChild(style);
		}

			// 013 目录树 tab：host 自建只读路由 /mindmap/api/tree（dsh-better-sidebar
			// 同款机制——官方 host.listDirectory 在 native picker 环境必挂，见 013）。
			// 客户端只读目录，仍无任何写文件通道。
			face.listTree = async (sessionId, path) => {
				const response = await fetch(mindmapApiUrl("tree"), {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(typeof path === "string" && path ? { sessionId, path } : { sessionId }),
				});
				const parsed = await response.json().catch(() => null);
				if (!response.ok || parsed === null || parsed.ok !== true || !parsed.value) {
					throw new Error(parsed?.error?.message ?? `HTTP ${response.status}`);
				}
				return parsed.value;
			};
			// Read-only fast path for directory clicks. Rendering a document must not
			// wait for a model turn just to fetch bytes; the empty-draft path may still
			// ask the AI to take over editing after the document is visible.
			face.readDocument = async (sessionId, path) => {
				const response = await fetch(mindmapApiUrl("document"), {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ sessionId, path }),
				});
				const parsed = await response.json().catch(() => null);
				if (!response.ok || parsed === null || parsed.ok !== true || !parsed.value) {
					throw new Error(parsed?.error?.message ?? `HTTP ${response.status}`);
				}
				return parsed.value;
			};
			face.readApprovalStatus = async (sessionId) => {
				const response = await fetch(mindmapApiUrl("approval"), {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ sessionId, action: "status" }),
				});
				const parsed = await response.json().catch(() => null);
				if (!response.ok || parsed === null || parsed.ok !== true || !parsed.value) {
					throw new Error(parsed?.error?.message ?? `HTTP ${response.status}`);
				}
				return parsed.value;
			};
			face.revokeApproval = async (sessionId) => {
				const response = await fetch(mindmapApiUrl("approval"), {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ sessionId, action: "revoke" }),
				});
				const parsed = await response.json().catch(() => null);
				if (!response.ok || parsed === null || parsed.ok !== true || !parsed.value) {
					throw new Error(parsed?.error?.message ?? `HTTP ${response.status}`);
				}
				return parsed.value;
			};

			// 015 设置面板：connection/remote 在客户端插件启动后才可能就绪，不能在
			// apply 时捕获一次 undefined；每次读写前重新查取，服务晚到也能恢复。
			// 未声明 inject 的服务只能整名走 ctx.get 可选查取。带点号的服务
			// （remote.settings）同样是独立服务名：先取 remote 再读 .settings 会
			// 被守卫拒绝（cannot get property "remote.settings" without inject），
			// 故一律传全名，并对任何守卫异常降级为「服务不可用」。
			function serviceOf(name) {
				if (typeof ctx.get !== "function") return null;
				try {
					return ctx.get(name) ?? null;
				} catch {
					return null;
				}
			}
			function isSettingsApi(value) {
				try {
					return Boolean(value) && typeof value.describe === "function" && typeof value.update === "function";
				} catch {
					return false;
				}
			}
			function settingsApiOf() {
				const remote = serviceOf("remote.settings");
				if (isSettingsApi(remote)) return { kind: "remote", settings: remote };
				try {
					const settings = serviceOf("connection")?.api?.settings;
					if (isSettingsApi(settings)) return { kind: "connection", settings };
				} catch {
					// 守卫拒绝或连接形态异常：与服务缺失同样降级处理。
				}
				return null;
			}
			face.readSettings = async () => {
				const api = settingsApiOf();
				if (!api) return null;
				const res = api.kind === "remote" ? await api.settings.describe() : await api.settings.describe({});
				const namespaces = settingsNamespacesOf(res);
				const ns = namespaces.find((n) => n?.ns === "mindmap");
				return ns?.value ?? null;
			};
			face.updateSettings = async (patch) => {
				const api = settingsApiOf();
				if (!api) {
					throw new Error(t("settings.serviceUnavailable"));
				}
				// 引擎侧 legacy 开关 requireApproval:false 等价于「关闭普通确认」，优先级
				// 高于 approvalMode。面板显式选择「每次确认」或「本会话一次」时同时解除
				// 它，否则该选择会被 host config 里的开关静默覆盖（保存后弹回 off）。
				const payload = patch && typeof patch === "object" && patch.approvalMode && patch.approvalMode !== "off"
					? { ...patch, requireApproval: true }
					: patch;
				if (api.kind === "remote" || api.settings.update.length !== 1) {
					await api.settings.update("mindmap", payload, undefined);
				} else {
					await api.settings.update({ ns: "mindmap", patch: payload });
				}
			};

			// 015 设置面板：settings.section（list 槽、root scope）——设置页左栏
			// 新增「思维脑图」导航项（better-sidebar 同款入口；dsh-grafana 的
			// settings.plugin.item 卡片是另一条路，未采用）。
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-mindmap",
				order: 100,
				label: () => t("app.title"),
				...localeSeat,
				inject: () => ({ mindmapFace: face }),
			}, SettingsPanel));

			// 014 overlay 形态（作者拍板，见 docs/014）：面板宿主层（position:fixed）
			// 与 M 按钮一起渲染在 conversation.session.header.actions 槽位里——
			// better-sidebar 同款「fixed 宿主层自举」思路（它的宿主层挂在
			// conversation.chat.turnTail）；session scope 全套 props 直给，无需跨槽。
			// details 槽已归还官方（原生「工具详情」栏恢复）；shell.overlay 方案
			// 实测未渲染，已弃用（见 docs/014 排障）。026：MindmapSlot 内部按
			// sidebarBus 自动切换 sidebar Tab 模式 / standalone 面板模式。
			ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
				name: "conversation.session.header.actions",
				id: "dsh-mindmap",
				order: 100,
				...localeSeat,
				inject: () => ({ mindmapFace: face }),
			}, MindmapSlot));
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.internals = Object.freeze({
			parseMarkdownToTree,
			// 038 解析兜底：永不抛的结果对 { tree, error }（供测试验证失败态分支）。
			parseTreeResult,
			reduceDocuments,
			createDocumentReducer,
			mergeDocuments,
			autoOpenTarget,
			openingEventKeys,
			nodesFingerprint,
			matchDocError,
			errorEventKeys,
			resultTextOfBlocks,
			stemOf,
			// 布局方向：归一化与判据纯函数（供测试与导出契约验证）。
			normalizeLayoutDirection,
			isVerticalLayout,
			buildExportSvg,
			measureExportBox,
			exportCanvasSize,
			createIdFactory,
			collectTreeIds,
			planGrowthReveal,
			relPathWithin,
			visibleTreeRows,
			// 036 脑图收件箱：默认目录的显示文案与新建入口（供测试）。
			DEFAULT_MINDMAP_DIR,
			treeDirLabel,
			treeCreateDraft,
			treeCreateLabel,
			// 025 草稿保护：宿主草稿读取面的能力探测（供测试）。
			readDraftText,
			draftBlocksAutoSend,
			submitNodeFocusMessage,
			// 025 子树折叠：视图态纯函数 + 节点行组件（供测试）。
			toggleCollapsed,
			countDescendants,
			pruneCollapsed,
			TreeRow,
			// 035 节点搜索：命中计算 / 下标步进（环绕）/ 命中保持 / 祖先展开（供测试）。
			searchTreeMatches,
			stepMatchIndex,
			reconcileActiveMatch,
			expandAncestorsFor,
			// 019 皮肤层与血肉层纯函数（供测试）。
			resolveToken,
			resolveNodeStyle,
			exportPalette,
			hasInlineFormat,
			isTableSeparator,
			parseTableRow,
			nodeFullText,
			nodeTreeText,
			nodeFocusPrompt,
			EMPTY_NODE_MARKER,
			PATH_SEPARATOR,
			escapePathSegment,
			nodePathTo,
			nodePathLabel,
			nodePathText,
			renderInline,
			// 038 行内链接 token 拆解 + 脑图区主体模式判定（纯函数，供测试）。
			parseInlineLinkToken,
			mindmapBodyMode,
			// 链接点击：供测试验证开窗成功才拦默认行为（宿主拦截时退回原生导航）。
			openLink,
			stripInlineForExport,
			wrapExportText,
			COLOR_THEMES,
			TOKEN_REGISTRY,
			clampZoom,
			stepZoom,
			fitZoom,
			focusZoom,
			// 033 点击聚焦跳变钳制 + 保视野拉回位移（供测试）。
			clampFocusJump,
			fitAllZoom,
			edgePullOffsets,
			// 021 画布平移手势判定（供测试）。
			PAN,
			shouldStartPan,
			panScroll,
			isTextEntry,
			isActivatable,
			TOOL_NAMES,
			OPENING_OPS,
			// 023 双代兼容纯函数（供测试）：会话内容节点 / settings 信封。
			conversationNodesOf,
			settingsNamespacesOf,
			mindmapApiUrl,
			// 021 画布组件：仅供测试驱动平移手势（不参与运行时契约）。
			MindmapCanvas,
			// 026 better-sidebar 共存：服务总线 + 会话数据桥 + Tab 壳（供测试）。
			sidebarBus,
			sessionStore,
			// issue #4 焦点同步防振荡：跨重挂载的成对防重 + 会话总量硬上限（供测试）。
			focusGuard,
			FOCUS_SYNC_SESSION_CAP,
			MindmapSidebarTab,
			// 027 内嵌头部视觉对齐：壳无关工作区组件 + 样式表（供测试验证 variant 分支）。
			MindmapWorkspace,
			MindmapDetailsPanel,
			S,
			// 029 会话清理组件测试：MindmapSlot 直接调用（供测试验证 store 清理）。
			MindmapSlot,
			// i18n：命名空间、zh/en 词典与翻译入口（供测试验证语言切换与回退）。
			LOCALE_NS,
			LOCALE_ZH,
			LOCALE_EN,
			translate: t,
			// 015 设置面板：供测试渲染中英文界面文案。
			SettingsPanel,
		});
		return module.exports;
	}
});
