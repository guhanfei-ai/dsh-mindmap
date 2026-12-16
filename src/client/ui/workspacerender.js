// Generated source fragment. Edit this file, then run npm run build:client.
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
