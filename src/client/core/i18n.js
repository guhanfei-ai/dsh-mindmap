// Generated source fragment. Edit this file, then run npm run build:client.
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
