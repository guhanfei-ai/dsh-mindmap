// Generated source fragment. Edit this file, then run npm run build:client.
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
