window.__ModuleLoader__.load({id:"dsh-plugin-feiyu",factory:require=>{const module={exports:{}};
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client.tsx
var client_exports = {};
__export(client_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(client_exports);

// src/search.ts
function keywords(topic) {
  const text = topic.trim().replace(/^(?:如何评价|怎么看待|怎么看|聊聊|搜一下|查一下)\s*/u, "").replace(/[？?！!。]+$/u, "");
  return text.replace(/鸣朝/gu, "\u9E23\u6F6E").replace(/^(?:评价一下|评价|点评)\s+|\s+(?:评价|点评|怎么看|怎么样|如何评价)$/gu, "").replace(/(流水榜|流水|畅销榜|榜单|强度|卡池|配队|剧情)\s*(?:下滑|下降|上涨|暴跌|掉了?|如何|怎么样)?$/u, " $1").trim().replace(/\s+/gu, " ") || topic.trim();
}
var origin = "https://tieba.baidu.com";
function searchUrl(bar, query) {
  const url = new URL("/f/search/res", origin);
  url.search = new URLSearchParams({ ie: "utf-8", isnew: "1", kw: bar.trim(), qw: query.trim() }).toString();
  return url.href;
}
function browserSearch(forum, topic) {
  const bar = forum.trim();
  const query = keywords(topic);
  if (!bar || bar.length > 60 || !query || query.length > 80) throw new Error("Invalid forum or topic");
  return { status: "sidebar_requested", bar, query, browserUrl: searchUrl(bar, query) };
}

// src/client.tsx
var import_react = require("react");

// src/persona.ts
var tones = { absurdity: "\u62BD\u8C61\u7A0B\u5EA6", memes: "\u73A9\u6897\u9891\u7387", roast: "\u5410\u69FD\u529B\u5EA6", serious: "\u6B63\u7ECF\u7A0B\u5EA6" };
var lengths = { short: "\u77ED\u53E5", normal: "\u81EA\u7136", long: "\u5C55\u5F00\u804A" };
var presets = {
  fun: { name: "\u4E50\u5B50\u4EBA", absurdity: 80, memes: 70, roast: 60, serious: 10, length: "short" },
  critic: { name: "\u5410\u69FD\u5F79", absurdity: 40, memes: 50, roast: 90, serious: 30, length: "normal" },
  concise: { name: "\u8BFE\u4EE3\u8868", absurdity: 0, memes: 0, roast: 0, serious: 95, length: "short" }
};
var defaults = {
  enabled: true,
  forum: "\u661F\u7A79\u94C1\u9053\u5185\u9B3C",
  autoLearn: true,
  absurdity: 80,
  memes: 70,
  roast: 60,
  serious: 10,
  length: "short"
};

// src/client.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var inject = ["slots", "configForms"];
function apply(ctx) {
  const form = ctx.configForms.get("feiyu");
  ctx.inject(["sessions", "sidebarRight", "sidebarRightTabs"], (scope) => {
    const sidebar = scope.sidebarRight;
    const tabs = /* @__PURE__ */ new Map();
    let detach;
    function bind() {
      detach?.();
      detach = void 0;
      const sessionId = sidebar.mounted.getSnapshot();
      if (!sessionId) return;
      const source = scope.sessions.binding(sessionId)?.eventSource;
      if (!source) return;
      detach = source.subscribe(() => {
        if (sidebar.mounted.getSnapshot() !== sessionId || scope.sessions.binding(sessionId)?.eventSource !== source) return;
        const { change } = source.getSnapshot();
        if (change.kind !== "append" || !scope.sidebarRightTabs.get("browser")) return;
        for (const entry of change.entries) {
          if (entry.type !== "event" || entry.event.type !== "tool/call") continue;
          const call = entry.event.data;
          if (call.name !== "tieba_context" && call.name !== "tieba_search") continue;
          let url;
          try {
            const args = JSON.parse(call.arguments);
            const bar = args.bar ?? form.getSnapshot().value?.forum ?? defaults.forum;
            url = browserSearch(bar, args.topic).browserUrl;
          } catch {
            continue;
          }
          const key = `${sessionId}:${url}`;
          const existing = tabs.get(key);
          const openTabs = sidebar.openTabs.getSnapshot();
          if (existing && openTabs.some((tab) => tab.sessionId === sessionId && tab.tabId === existing)) {
            sidebar.dockIn(sessionId, existing, true);
            continue;
          }
          const tabId = sidebar.openTabIn(sessionId, "browser", { params: { url } });
          if (tabId) tabs.set(key, tabId);
          if (tabs.size > 32) tabs.delete(tabs.keys().next().value);
        }
      });
    }
    scope.effect(() => {
      bind();
      const stop = sidebar.mounted.subscribe(bind);
      return () => {
        stop();
        detach?.();
      };
    });
  });
  const button = { padding: "7px 14px", borderRadius: 6, border: "1px solid #8886", cursor: "pointer", font: "inherit" };
  const accent = "var(--dsw-alias-link, #1465cc)";
  const toneKeys = Object.keys(tones);
  const keys = Object.keys(defaults);
  function Personality() {
    const state = (0, import_react.useSyncExternalStore)((listener) => form.subscribe(listener), () => form.getSnapshot());
    const [changes, setChanges] = (0, import_react.useState)({});
    const [pending, setPending] = (0, import_react.useState)(false);
    const [notice, setNotice] = (0, import_react.useState)("");
    const original = { ...defaults, ...state.value };
    const values = { ...original, ...changes };
    const dirty = keys.filter((key) => values[key] !== original[key]);
    const disabled = pending || state.status !== "ready" || !state.writable;
    const preset = Object.values(presets).find((item) => item.length === values.length && toneKeys.every((key) => item[key] === values[key]));
    function change(patch) {
      setChanges((previous) => ({ ...previous, ...patch }));
      setNotice("");
    }
    async function save() {
      if (disabled || !dirty.length) return;
      const forum = values.forum.trim();
      if (!forum || forum.length > 60) return setNotice("\u8BF7\u8F93\u5165 1 \u5230 60 \u4E2A\u5B57\u7B26\u7684\u8D34\u5427\u540D");
      setPending(true);
      try {
        const accepted = await form.mutate(dirty.map((key) => ({ op: "set", path: [key], value: key === "forum" ? forum : values[key] })), state.revision);
        if (!accepted) throw new Error();
        setChanges({});
        setNotice("\u4EBA\u683C\u5DF2\u4FDD\u5B58");
      } catch {
        setNotice("\u672A\u80FD\u4FDD\u5B58\u4EBA\u683C\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5");
      } finally {
        setPending(false);
      }
    }
    const row = { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" };
    const selected = (active) => ({ ...button, background: active ? accent : "transparent", color: active ? "white" : "inherit" });
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
      "form",
      {
        style: { display: "grid", gap: 16, paddingBlock: 16, maxWidth: 520, borderTop: "1px solid #8884", accentColor: accent },
        onSubmit: (event) => {
          event.preventDefault();
          void save();
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: row, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "checkbox", disabled, checked: values.enabled, onChange: (event) => change({ enabled: event.target.checked }) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u5427\u53CB\u4EBA\u683C" })
          ] }),
          values.enabled && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("fieldset", { disabled, style: { display: "grid", padding: 0, margin: 0, border: 0, gap: 16, minWidth: 0 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, role: "group", "aria-label": "\u98CE\u683C\u9884\u8BBE", children: [
              Object.values(presets).map(({ name, ...profile }) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: selected(preset?.name === name), "aria-pressed": preset?.name === name, onClick: () => change(profile), children: name }, name)),
              !preset && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: "\u81EA\u5B9A\u4E49" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: row, children: [
              "\u6765\u6E90\u8D34\u5427",
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "input",
                {
                  value: values.forum,
                  maxLength: 60,
                  required: true,
                  onChange: (event) => change({ forum: event.target.value }),
                  style: { flex: "1 1 150px", minWidth: 0, padding: 8, color: "inherit", background: "transparent", border: "1px solid #8886", borderRadius: 6 }
                }
              )
            ] }),
            toneKeys.map((key) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: { display: "grid", gridTemplateColumns: "5em minmax(0,1fr) 3em", alignItems: "center", gap: 8 }, children: [
              tones[key],
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "range", "aria-label": tones[key], style: { width: "100%", minWidth: 0 }, min: 0, max: 100, step: 5, value: values[key], onChange: (event) => change({ [key]: event.target.valueAsNumber }) }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { textAlign: "right", fontVariantNumeric: "tabular-nums" }, children: values[key] })
            ] }, key)),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, role: "group", "aria-label": "\u56DE\u590D\u957F\u5EA6", children: [
              "\u56DE\u590D\u957F\u5EA6",
              Object.keys(lengths).map((key) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: selected(values.length === key), "aria-pressed": values.length === key, onClick: () => change({ length: key }), children: lengths[key] }, key))
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: row, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "checkbox", checked: values.autoLearn, onChange: (event) => change({ autoLearn: event.target.checked }) }),
              "\u966A\u804A\u65F6\u81EA\u52A8\u641C\u7D22\u5427\u5185\u8BDD\u9898\u5E76\u91C7\u6837\u8BED\u6C14"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { style: { ...selected(true), opacity: disabled || !dirty.length ? 0.55 : 1 }, disabled: disabled || !dirty.length, type: "submit", children: "\u4FDD\u5B58\u4EBA\u683C" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { style: selected(false), type: "button", disabled, onClick: () => change(defaults), children: "\u6062\u590D\u9ED8\u8BA4" }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { role: "status", children: notice })
          ] })
        ]
      }
    );
  }
  function Settings() {
    const state = (0, import_react.useSyncExternalStore)((listener) => form.subscribe(listener), () => form.getSnapshot());
    const [draft, setDraft] = (0, import_react.useState)("");
    const [busy, setBusy] = (0, import_react.useState)(false);
    const [message, setMessage] = (0, import_react.useState)("");
    const disabled = busy || state.status !== "ready" || !state.writable;
    async function update(clear) {
      const value = draft.trim();
      if (disabled) return;
      if (!clear && (!/^[\x21-\x7e]+$/.test(value) || value.includes(";") || /^BDUSS=/i.test(value))) {
        setMessage("\u8BF7\u53EA\u7C98\u8D34 BDUSS \u7684\u503C\uFF0C\u4E0D\u8981\u5305\u542B BDUSS= \u6216\u5176\u4ED6 Cookie\u3002");
        return;
      }
      setBusy(true);
      setMessage("");
      try {
        const saved = clear ? await form.unset("bduss") : await form.set("bduss", value);
        if (!saved) throw new Error();
        setDraft("");
        setMessage(clear ? "\u5DF2\u6E05\u9664\u767B\u5F55\u51ED\u636E" : "\u5DF2\u4FDD\u5B58\u767B\u5F55\u51ED\u636E");
      } catch {
        setMessage("\u8BBE\u7F6E\u66F4\u65B0\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u63D2\u4EF6\u9875\u9762\u540E\u91CD\u8BD5\u3002");
      } finally {
        setBusy(false);
      }
    }
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
        "form",
        {
          style: { display: "grid", gap: 12, maxWidth: 520, paddingBlock: 16 },
          onSubmit: (event) => {
            event.preventDefault();
            void update(false);
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: { display: "grid", gap: 8, fontWeight: 500 }, children: [
              "\u8D34\u5427\u8D26\u53F7 \xB7 BDUSS",
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "input",
                {
                  type: "password",
                  autoComplete: "new-password",
                  spellCheck: false,
                  disabled,
                  style: { background: "transparent", border: "1px solid #8888", color: "inherit", borderRadius: 6, padding: 10, minWidth: 0 },
                  placeholder: "\u4EC5\u586B\u5199 BDUSS \u7684\u503C",
                  value: draft,
                  onChange: (event) => {
                    setDraft(event.target.value);
                    setMessage("");
                  }
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" }, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { style: { ...button, background: "var(--dsw-alias-link, #1465cc)", color: "white", opacity: disabled || !draft.trim() ? 0.55 : 1 }, disabled: disabled || !draft.trim(), type: "submit", children: "\u4FDD\u5B58\u914D\u7F6E" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { style: { ...button, color: "inherit", background: "transparent" }, disabled, type: "button", onClick: () => void update(true), children: "\u6E05\u9664\u51ED\u636E" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { role: "status", children: state.status === "loading" ? "\u6B63\u5728\u8BFB\u53D6\u914D\u7F6E\u2026" : state.status !== "ready" || !state.writable ? "\u5F53\u524D\u914D\u7F6E\u4E0D\u53EF\u5199\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u662F\u5426\u542F\u7528\u3002" : message })
          ]
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Personality, {})
    ] });
  }
  ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
    name: "plugins.bundle.config",
    key: "dsh-plugin-feiyu",
    inject: () => ({})
  }, Settings)));
}
return module.exports},meta:()=>({})});
