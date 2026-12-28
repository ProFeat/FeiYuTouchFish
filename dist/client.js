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
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var inject = ["slots", "configForms"];
function apply(ctx) {
  const form = ctx.configForms.get("feiyu");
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
    const button = { padding: "7px 14px", borderRadius: 6, border: "1px solid #8886", cursor: "pointer", font: "inherit" };
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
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
    );
  }
  ctx.effect(() => ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({
    name: "plugins.bundle.config",
    key: "dsh-plugin-feiyu",
    inject: () => ({})
  }, Settings)));
}
return module.exports},meta:()=>({})});
