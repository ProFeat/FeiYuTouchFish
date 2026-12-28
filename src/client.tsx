import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import { browserSearch } from './search.ts'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { useState, useSyncExternalStore } from 'react'
import { defaults, lengths, presets, tones, type Persona } from './persona.ts'

export const inject = ['slots', 'configForms']

export function apply(ctx: Context) {
	const form = ctx.configForms.get<Persona>('feiyu')
	ctx.inject(['sessions', 'sidebarRight', 'sidebarRightTabs'], scope => {
		const sidebar = scope.sidebarRight
		const tabs = new Map<string, NonNullable<ReturnType<typeof sidebar.openTabIn>>>()
		let detach: (() => void) | undefined
		function bind() {
			detach?.()
			detach = undefined
			const sessionId = sidebar.mounted.getSnapshot()
			if (!sessionId) return
			const source = scope.sessions.binding(sessionId)?.eventSource
			if (!source) return
			detach = source.subscribe(() => {
				if (sidebar.mounted.getSnapshot() !== sessionId || scope.sessions.binding(sessionId)?.eventSource !== source) return
				const { change } = source.getSnapshot()
				if (change.kind !== 'append' || !scope.sidebarRightTabs.get('browser')) return
				for (const entry of change.entries) {
					if (entry.type !== 'event' || entry.event.type !== 'tool/call') continue
					const call = entry.event.data
					if (call.name !== 'tieba_context' && call.name !== 'tieba_search') continue
					let url: string
					try {
						const args = JSON.parse(call.arguments)
						const bar = args.bar ?? form.getSnapshot().value?.forum ?? defaults.forum
						url = browserSearch(bar, args.topic).browserUrl
					} catch { continue }
					const key = `${sessionId}:${url}`
					const existing = tabs.get(key)
					const openTabs: readonly { sessionId: string, tabId: string }[] = sidebar.openTabs.getSnapshot()
					if (existing && openTabs.some(tab => tab.sessionId === sessionId && tab.tabId === existing)) {
						sidebar.dockIn(sessionId, existing, true)
						continue
					}
					const tabId = sidebar.openTabIn(sessionId, 'browser', { params: { url } })
					if (tabId) tabs.set(key, tabId)
					if (tabs.size > 32) tabs.delete(tabs.keys().next().value!)
				}
			})
		}
		scope.effect(() => {
			bind()
			const stop = sidebar.mounted.subscribe(bind)
			return () => { stop(); detach?.() }
		})
	})
	const button = { padding: '7px 14px', borderRadius: 6, border: '1px solid #8886', cursor: 'pointer', font: 'inherit' }
	const accent = 'var(--dsw-alias-link, #1465cc)'
	const toneKeys = Object.keys(tones) as (keyof typeof tones)[]
	const keys = Object.keys(defaults) as (keyof Persona)[]

	function Personality() {
		const state = useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot())
		const [changes, setChanges] = useState<Partial<Persona>>({})
		const [pending, setPending] = useState(false)
		const [notice, setNotice] = useState('')
		const original = { ...defaults, ...state.value }
		const values = { ...original, ...changes }
		const dirty = keys.filter(key => values[key] !== original[key])
		const disabled = pending || state.status !== 'ready' || !state.writable
		const preset = Object.values(presets).find(item => item.length === values.length && toneKeys.every(key => item[key] === values[key]))
		function change(patch: Partial<Persona>) {
			setChanges(previous => ({ ...previous, ...patch }))
			setNotice('')
		}
		async function save() {
			if (disabled || !dirty.length) return
			const forum = values.forum.trim()
			if (!forum || forum.length > 60) return setNotice('请输入 1 到 60 个字符的贴吧名')
			setPending(true)
			try {
				const accepted = await form.mutate(dirty.map(key => ({ op: 'set' as const, path: [key], value: key === 'forum' ? forum : values[key] })), state.revision)
				if (!accepted) throw new Error()
				setChanges({})
				setNotice('人格已保存')
			} catch {
				setNotice('未能保存人格，请刷新后重试')
			} finally { setPending(false) }
		}
		const row = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' as const }
		const selected = (active: boolean) => ({ ...button, background: active ? accent : 'transparent', color: active ? 'white' : 'inherit' })
		return <form style={{ display: 'grid', gap: 16, paddingBlock: 16, maxWidth: 520, borderTop: '1px solid #8884', accentColor: accent }}
			onSubmit={event => { event.preventDefault(); void save() }}>
			<label style={row}><input type="checkbox" disabled={disabled} checked={values.enabled} onChange={event => change({ enabled: event.target.checked })} /><strong>吧友人格</strong></label>
			{values.enabled && <fieldset disabled={disabled} style={{ display: 'grid', padding: 0, margin: 0, border: 0, gap: 16, minWidth: 0 }}>
				<div style={row} role="group" aria-label="风格预设">
					{Object.values(presets).map(({ name, ...profile }) => <button type="button" key={name} style={selected(preset?.name === name)} aria-pressed={preset?.name === name} onClick={() => change(profile)}>{name}</button>)}
					{!preset && <span>自定义</span>}
				</div>
				<label style={row}>来源贴吧<input value={values.forum} maxLength={60} required onChange={event => change({ forum: event.target.value })}
					style={{ flex: '1 1 150px', minWidth: 0, padding: 8, color: 'inherit', background: 'transparent', border: '1px solid #8886', borderRadius: 6 }} /></label>
				{toneKeys.map(key => <label key={key} style={{ display: 'grid', gridTemplateColumns: '5em minmax(0,1fr) 3em', alignItems: 'center', gap: 8 }}>
					{tones[key]}<input type="range" aria-label={tones[key]} style={{ width: '100%', minWidth: 0 }} min={0} max={100} step={5} value={values[key]} onChange={event => change({ [key]: event.target.valueAsNumber })} />
					<span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{values[key]}</span>
				</label>)}
				<div style={row} role="group" aria-label="回复长度">回复长度
					{(Object.keys(lengths) as Persona['length'][]).map(key => <button key={key} type="button" style={selected(values.length === key)} aria-pressed={values.length === key} onClick={() => change({ length: key })}>{lengths[key]}</button>)}
				</div>
				<label style={row}><input type="checkbox" checked={values.autoLearn} onChange={event => change({ autoLearn: event.target.checked })} />陪聊时自动搜索吧内话题并采样语气</label>
			</fieldset>}
			<div style={row}>
				<button style={{ ...selected(true), opacity: disabled || !dirty.length ? 0.55 : 1 }} disabled={disabled || !dirty.length} type="submit">保存人格</button>
				<button style={selected(false)} type="button" disabled={disabled} onClick={() => change(defaults)}>恢复默认</button>
				<span role="status">{notice}</span>
			</div>
		</form>
	}

	function Settings() {
		const state = useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot())
		const [draft, setDraft] = useState('')
		const [busy, setBusy] = useState(false)
		const [message, setMessage] = useState('')
		const disabled = busy || state.status !== 'ready' || !state.writable
		async function update(clear: boolean) {
			const value = draft.trim()
			if (disabled) return
			if (!clear && (!/^[\x21-\x7e]+$/.test(value) || value.includes(';') || /^BDUSS=/i.test(value))) {
				setMessage('请只粘贴 BDUSS 的值，不要包含 BDUSS= 或其他 Cookie。')
				return
			}
			setBusy(true)
			setMessage('')
			try {
				const saved = clear ? await form.unset('bduss') : await form.set('bduss', value)
				if (!saved) throw new Error()
				setDraft('')
				setMessage(clear ? '已清除登录凭据' : '已保存登录凭据')
			} catch {
				setMessage('设置更新失败，请刷新插件页面后重试。')
			} finally {
				setBusy(false)
			}
		}

		return <><form style={{ display: 'grid', gap: 12, maxWidth: 520, paddingBlock: 16 }}
			onSubmit={event => { event.preventDefault(); void update(false) }}>
			<label style={{ display: 'grid', gap: 8, fontWeight: 500 }}>贴吧账号 · BDUSS
				<input type="password" autoComplete="new-password" spellCheck={false} disabled={disabled}
					style={{ background: 'transparent', border: '1px solid #8888', color: 'inherit', borderRadius: 6, padding: 10, minWidth: 0 }}
					placeholder="仅填写 BDUSS 的值" value={draft}
					onChange={event => { setDraft(event.target.value); setMessage('') }} />
			</label>
			<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
				<button style={{ ...button, background: 'var(--dsw-alias-link, #1465cc)', color: 'white', opacity: disabled || !draft.trim() ? 0.55 : 1 }} disabled={disabled || !draft.trim()} type="submit">保存配置</button>
				<button style={{ ...button, color: 'inherit', background: 'transparent' }} disabled={disabled} type="button" onClick={() => void update(true)}>清除凭据</button>
			</div>
			<div role="status">{state.status === 'loading' ? '正在读取配置…' : state.status !== 'ready' || !state.writable ? '当前配置不可写，请检查插件是否启用。' : message}</div>
		</form><Personality /></>
	}

	ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
		name: 'plugins.bundle.config', key: 'dsh-plugin-feiyu', inject: () => ({}),
	}, Settings)))
}