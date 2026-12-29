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
  return topic.trim().replace(/\s+/gu, " ");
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
var lengths = { short: "\u77ED\u53E5", normal: "\u81EA\u7136", long: "\u5C55\u5F00\u804A" };
var defaults = {
  enabled: true,
  forum: "\u661F\u7A79\u94C1\u9053\u5185\u9B3C",
  autoLearn: true,
  length: "short"
};

// src/client.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var inject = ["slots", "configForms", "connection"];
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
          if (call.name !== "tieba_search") continue;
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
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, role: "group", "aria-label": "\u56DE\u590D\u957F\u5EA6", children: [
              "\u56DE\u590D\u957F\u5EA6",
              Object.keys(lengths).map((key) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: selected(values.length === key), "aria-pressed": values.length === key, onClick: () => change({ length: key }), children: lengths[key] }, key))
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: row, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "checkbox", checked: values.autoLearn, onChange: (event) => change({ autoLearn: event.target.checked }) }),
              "\u81EA\u52A8\u68C0\u7D22\u77E5\u8BC6\u5E93\uFF0C\u672A\u547D\u4E2D\u65F6\u4ECE\u6765\u6E90\u8D34\u5427\u8865\u91C7"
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
  async function manage(operation, confirmation = "") {
    const response = await ctx.connection.rpc.call("/api", "feiyuLibrary/manage", {
      args: { operation, confirmation }
    }, new AbortController().signal);
    if (!response.ok) throw new Error();
    return response.value;
  }
  function ProfilePanel({ profile }) {
    const rates = { \u542B\u95EE\u53F7: profile.questionRate, \u542B\u611F\u53F9\u53F7: profile.exclamationRate, \u542B\u8868\u60C5: profile.emojiRate };
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { style: { display: "grid", gap: 10, borderTop: "1px solid #8884", paddingTop: 16 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u5427\u53CB\u4EBA\u683C\u753B\u50CF" }),
      !profile.replies ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: "\u6682\u65E0\u6709\u6548\u56DE\u590D" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("small", { children: [
          "\u6700\u8FD1\u5165\u5E93 ",
          profile.threads,
          " \u5E16 \xB7 ",
          profile.replies,
          " \u6761\u56DE\u590D \xB7 \u5E73\u5747 ",
          profile.averageLength,
          " \u5B57"
        ] }),
        Object.entries(rates).map(([label, rate]) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "grid", gridTemplateColumns: "5em minmax(0, 1fr) 4em", alignItems: "center", gap: 8 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: label }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { "aria-hidden": "true", style: { background: "#8883", height: 6, borderRadius: 3 }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { background: accent, width: `${rate}%`, height: "100%", borderRadius: 3 } }) }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { textAlign: "right", fontVariantNumeric: "tabular-nums" }, children: [
            rate,
            "%"
          ] })
        ] }, label)),
        Object.entries({ \u8DE8\u5E16\u8868\u8FBE: profile.phrases, \u5E38\u89C1\u8868\u60C5: profile.emojis, \u8FD1\u671F\u589E\u591A: profile.rising }).map(([label, values]) => values.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "grid", gridTemplateColumns: "5em 1fr", gap: 8 }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: label }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { overflowWrap: "anywhere" }, children: values.join(" \xB7 ") })
        ] }, label))
      ] })
    ] });
  }
  function LibraryPanel() {
    const state = (0, import_react.useSyncExternalStore)((listener) => form.subscribe(listener), () => form.getSnapshot());
    const [info, setInfo] = (0, import_react.useState)();
    const [busy, setBusy] = (0, import_react.useState)(false);
    const [error, setError] = (0, import_react.useState)("");
    const [confirm, setConfirm] = (0, import_react.useState)();
    const sequence = (0, import_react.useRef)(0);
    const disabled = busy || state.status !== "ready" || !state.writable;
    const automatic = state.value?.autoUpdate ?? true;
    async function request(operation) {
      const current = ++sequence.current;
      if (operation !== "status") setBusy(true);
      try {
        const next = await manage(operation, info?.token);
        if (current !== sequence.current) return;
        setInfo(next);
        if (operation !== "status" || next.token !== info?.token) setConfirm(void 0);
        setError("");
      } catch {
        if (current === sequence.current) setError(operation === "openFolder" ? "\u65E0\u6CD5\u6253\u5F00 SQL \u6587\u4EF6\u5939\uFF0C\u8BF7\u68C0\u67E5\u76EE\u5F55\u6743\u9650\u3002" : "\u77E5\u8BC6\u5E93\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u5E76\u68C0\u67E5\u63D2\u4EF6\u72B6\u6001\u3002");
      } finally {
        if (current === sequence.current) setBusy(false);
      }
    }
    (0, import_react.useEffect)(() => {
      setConfirm(void 0);
      if (state.status === "ready") void request("status");
      return () => {
        sequence.current++;
      };
    }, [state.status, state.revision]);
    (0, import_react.useEffect)(() => {
      if (busy || !info || confirm) return;
      const timer = setInterval(() => void request("status"), info.running ? 1500 : 3e4);
      return () => clearInterval(timer);
    }, [info, busy, confirm]);
    async function toggle(value) {
      setBusy(true);
      try {
        if (!await form.set("autoUpdate", value)) throw new Error();
      } catch {
        setError("\u81EA\u52A8\u66F4\u65B0\u8BBE\u7F6E\u4FDD\u5B58\u5931\u8D25");
      } finally {
        setBusy(false);
      }
    }
    const row = { display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" };
    const plain = { ...button, background: "transparent", color: "inherit" };
    const danger = { ...plain, color: "var(--dsw-alias-error, #c33b36)" };
    const locked = disabled || !info || !!confirm;
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { style: { display: "grid", gap: 14, maxWidth: 520, paddingBlock: 16, borderTop: "1px solid #8884", accentColor: accent }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { ...row, justifyContent: "space-between" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("strong", { style: { overflowWrap: "anywhere" }, children: [
          "\u77E5\u8BC6\u5E93 \xB7 ",
          info?.bar ?? state.value?.forum ?? defaults.forum
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: locked, onClick: () => void request("openFolder"), children: "\u6253\u5F00 SQL \u6587\u4EF6\u5939" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: busy, onClick: () => void request("status"), children: "\u5237\u65B0\u7EDF\u8BA1" })
        ] })
      ] }),
      info && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dl", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(100px,1fr))", gap: 12, margin: 0 }, children: Object.entries({ "\u5E16\u5B50 / \u4E0A\u9650": `${info.threads} / ${info.capacity}`, \u697C\u5C42: info.floors, \u697C\u4E2D\u697C: info.replies, \u6574\u5E93\u5360\u7528: info.bytes < 1048576 ? `${Math.ceil(info.bytes / 1024)} KB` : `${(info.bytes / 1048576).toFixed(2)} MB` }).map(([label, value]) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dt", { style: { opacity: 0.75 }, children: label }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dd", { style: { margin: "4px 0 0", fontWeight: 600, fontVariantNumeric: "tabular-nums" }, children: value })
        ] }, label)) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("small", { children: !info.configured ? "\u672A\u914D\u7F6E BDUSS" : info.updated ? `\u6700\u8FD1\u5165\u5E93 ${new Date(info.updated).toLocaleString()}` : "\u5F53\u524D\u5427\u6682\u65E0\u6570\u636E" }),
        info.running && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("progress", { style: { width: "100%" }, max: info.total || 1, value: info.total ? info.done : void 0 }),
        info.message && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { role: "status", children: [
          info.message,
          info.total > 0 && ` \xB7 ${info.done}/${info.total} \xB7 \u5199\u5165 ${info.saved} \xB7 \u8DF3\u8FC7 ${info.failed}`
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", { style: row, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", { type: "checkbox", checked: automatic, disabled: disabled || !!confirm, onChange: (event) => void toggle(event.target.checked) }),
        "\u6BCF 30 \u5206\u949F\u81EA\u52A8\u66F4\u65B0\u6700\u65B0 30 \u5E16"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: row, children: info?.running ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: locked, onClick: () => void request("stop"), children: "\u505C\u6B62\u91C7\u96C6" }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: { ...button, background: accent, color: "white", opacity: locked || !info?.configured ? 0.5 : 1 }, disabled: locked || !info?.configured, onClick: () => void request("collect"), children: "\u91C7\u96C6 100 \u5E16" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: locked || !info?.configured, onClick: () => void request("update"), children: "\u66F4\u65B0 30 \u5E16" })
      ] }) }),
      confirm ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, role: "alert", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
          confirm === "clear" ? `\u6E05\u7A7A\u5F53\u524D\u8D26\u53F7\u300C${info?.bar}\u300D\u7684\u6240\u6709\u5E16\u5B50\uFF1F` : "\u6C38\u4E45\u5220\u9664\u6240\u6709\u8D26\u53F7\u3001\u6240\u6709\u8D34\u5427\u7684\u672C\u5730\u6570\u636E\u5E93\u6587\u4EF6\uFF1F",
          automatic && "\u81EA\u52A8\u66F4\u65B0\u4ECD\u4F1A\u518D\u6B21\u91C7\u96C6\u3002"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: busy, onClick: () => setConfirm(void 0), children: "\u53D6\u6D88" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: danger, disabled: disabled || info?.running, onClick: () => void request(confirm), children: confirm === "clear" ? "\u786E\u8BA4\u6E05\u7A7A" : "\u786E\u8BA4\u5220\u9664\u6574\u5E93" })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: row, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: plain, disabled: locked || info?.running || !info?.threads, onClick: () => setConfirm("clear"), children: "\u6E05\u7A7A\u5F53\u524D\u5427" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", style: danger, disabled: locked || info?.running || !info?.exists, onClick: () => setConfirm("remove"), children: "\u5220\u9664\u6570\u636E\u5E93" })
      ] }),
      error && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { role: "alert", children: error }),
      info?.profile && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ProfilePanel, { profile: info.profile })
    ] });
  }
  function Settings() {
    const [libraryRevision, setLibraryRevision] = (0, import_react.useState)(0);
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
        if (!clear) {
          try {
            const current = await manage("status");
            if (!current.configured) throw new Error();
            if (!current.threads && !current.running) await manage("initial", current.token);
          } catch {
            setMessage("\u51ED\u636E\u5DF2\u4FDD\u5B58\uFF0C\u672A\u80FD\u786E\u8BA4\u9996\u6B21\u91C7\u96C6\u72B6\u6001\uFF0C\u8BF7\u5237\u65B0\u77E5\u8BC6\u5E93\u7EDF\u8BA1\u3002");
          }
          setLibraryRevision((previous) => previous + 1);
        }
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
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Personality, {}),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(LibraryPanel, {}, libraryRevision)
    ] });
  }
  ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
    name: "plugins.bundle.config",
    key: "dsh-plugin-feiyu",
    inject: () => ({})
  }, Settings)));
}
return module.exports},meta:()=>({})});
