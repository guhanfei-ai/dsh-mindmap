// Generated source fragment. Edit this file, then run npm run build:client.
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
