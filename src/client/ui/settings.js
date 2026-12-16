// Generated source fragment. Edit this file, then run npm run build:client.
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
