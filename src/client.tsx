import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import { browserSearch } from './search.ts'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { defaults, lengths, type Persona } from './persona.ts'
import type { VoiceProfile } from './profile.ts'

export const inject = ['slots', 'configForms', 'connection']

type LibraryState = {
	profile: VoiceProfile,
	bar: string, token: string, message: string, updated: string,
	threads: number, capacity: number, floors: number, replies: number, bytes: number,
	done: number, total: number, saved: number, failed: number,
	running: boolean, configured: boolean, exists: boolean,
}
type Operation = 'status' | 'initial' | 'collect' | 'update' | 'stop' | 'clear' | 'remove' | 'openFolder'

export function apply(ctx: Context) {
	const form = ctx.configForms.get<Persona & { autoUpdate?: boolean }>('feiyu')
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
					if (call.name !== 'tieba_search') continue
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
				<label style={row}>来源贴吧<input value={values.forum} maxLength={60} required onChange={event => change({ forum: event.target.value })}
					style={{ flex: '1 1 150px', minWidth: 0, padding: 8, color: 'inherit', background: 'transparent', border: '1px solid #8886', borderRadius: 6 }} /></label>
				<div style={row} role="group" aria-label="回复长度">回复长度
					{(Object.keys(lengths) as Persona['length'][]).map(key => <button key={key} type="button" style={selected(values.length === key)} aria-pressed={values.length === key} onClick={() => change({ length: key })}>{lengths[key]}</button>)}
				</div>
				<label style={row}><input type="checkbox" checked={values.autoLearn} onChange={event => change({ autoLearn: event.target.checked })} />自动检索知识库，未命中时从来源贴吧补采</label>
			</fieldset>}
			<div style={row}>
				<button style={{ ...selected(true), opacity: disabled || !dirty.length ? 0.55 : 1 }} disabled={disabled || !dirty.length} type="submit">保存人格</button>
				<button style={selected(false)} type="button" disabled={disabled} onClick={() => change(defaults)}>恢复默认</button>
				<span role="status">{notice}</span>
			</div>
		</form>
	}

	async function manage(operation: Operation, confirmation = '') {
		const response = await ctx.connection.rpc.call('/api', 'feiyuLibrary/manage', {
			args: { operation, confirmation },
		}, new AbortController().signal)
		if (!response.ok) throw new Error()
		return response.value as LibraryState
	}

	function ProfilePanel({ profile }: { profile: VoiceProfile }) {
		const rates = { 含问号: profile.questionRate, 含感叹号: profile.exclamationRate, 含表情: profile.emojiRate }
		return <section style={{ display: 'grid', gap: 10, borderTop: '1px solid #8884', paddingTop: 16 }}>
			<strong>吧友人格画像</strong>
			{!profile.replies ? <small>暂无有效回复</small> : <>
				<small>最近入库 {profile.threads} 帖 · {profile.replies} 条回复 · 平均 {profile.averageLength} 字</small>
				{Object.entries(rates).map(([label, rate]) => <div key={label} style={{ display: 'grid', gridTemplateColumns: '5em minmax(0, 1fr) 4em', alignItems: 'center', gap: 8 }}>
					<span>{label}</span>
					<div aria-hidden="true" style={{ background: '#8883', height: 6, borderRadius: 3 }}>
						<div style={{ background: accent, width: `${rate}%`, height: '100%', borderRadius: 3 }} />
					</div>
					<span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{rate}%</span>
				</div>)}
				{Object.entries({ 跨帖表达: profile.phrases, 常见表情: profile.emojis, 近期增多: profile.rising }).map(([label, values]) =>
					values.length > 0 && <div key={label} style={{ display: 'grid', gridTemplateColumns: '5em 1fr', gap: 8 }}>
						<span>{label}</span><span style={{ overflowWrap: 'anywhere' }}>{values.join(' · ')}</span>
					</div>)}
			</>}
		</section>
	}

	function LibraryPanel() {
		const state = useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot())
		const [info, setInfo] = useState<LibraryState>()
		const [busy, setBusy] = useState(false)
		const [error, setError] = useState('')
		const [confirm, setConfirm] = useState<'clear' | 'remove'>()
		const sequence = useRef(0)
		const disabled = busy || state.status !== 'ready' || !state.writable
		const automatic = state.value?.autoUpdate ?? true
		async function request(operation: Operation) {
			const current = ++sequence.current
			if (operation !== 'status') setBusy(true)
			try {
				const next = await manage(operation, info?.token)
				if (current !== sequence.current) return
				setInfo(next)
				if (operation !== 'status' || next.token !== info?.token) setConfirm(undefined)
				setError('')
			} catch {
				if (current === sequence.current) setError(operation === 'openFolder' ? '无法打开 SQL 文件夹，请检查目录权限。' : '知识库操作失败，请刷新并检查插件状态。')
			} finally {
				if (current === sequence.current) setBusy(false)
			}
		}
		useEffect(() => {
			setConfirm(undefined)
			if (state.status === 'ready') void request('status')
			return () => { sequence.current++ }
		}, [state.status, state.revision])
		useEffect(() => {
			if (busy || !info || confirm) return
			const timer = setInterval(() => void request('status'), info.running ? 1500 : 30000)
			return () => clearInterval(timer)
		}, [info, busy, confirm])
		async function toggle(value: boolean) {
			setBusy(true)
			try {
				if (!await form.set('autoUpdate', value)) throw new Error()
			} catch { setError('自动更新设置保存失败') } finally { setBusy(false) }
		}
		const row = { display: 'flex', gap: 10, flexWrap: 'wrap' as const, alignItems: 'center' }
		const plain = { ...button, background: 'transparent', color: 'inherit' }
		const danger = { ...plain, color: 'var(--dsw-alias-error, #c33b36)' }
		const locked = disabled || !info || !!confirm
		return <section style={{ display: 'grid', gap: 14, maxWidth: 520, paddingBlock: 16, borderTop: '1px solid #8884', accentColor: accent }}>
			<div style={{ ...row, justifyContent: 'space-between' }}>
				<strong style={{ overflowWrap: 'anywhere' }}>知识库 · {info?.bar ?? state.value?.forum ?? defaults.forum}</strong>
				<div style={row}>
					<button type="button" style={plain} disabled={locked} onClick={() => void request('openFolder')}>打开 SQL 文件夹</button>
					<button type="button" style={plain} disabled={busy} onClick={() => void request('status')}>刷新统计</button>
				</div>
			</div>
			{info && <>
				<dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(100px,1fr))', gap: 12, margin: 0 }}>
					{Object.entries({ '帖子 / 上限': `${info.threads} / ${info.capacity}`, 楼层: info.floors, 楼中楼: info.replies, 整库占用: info.bytes < 1048576 ? `${Math.ceil(info.bytes / 1024)} KB` : `${(info.bytes / 1048576).toFixed(2)} MB` }).map(([label, value]) =>
						<div key={label}><dt style={{ opacity: 0.75 }}>{label}</dt><dd style={{ margin: '4px 0 0', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</dd></div>)}
				</dl>
				<small>{!info.configured ? '未配置 BDUSS' : info.updated ? `最近入库 ${new Date(info.updated).toLocaleString()}` : '当前吧暂无数据'}</small>
				{info.running && <progress style={{ width: '100%' }} max={info.total || 1} value={info.total ? info.done : undefined} />}
				{info.message && <div role="status">{info.message}{info.total > 0 && ` · ${info.done}/${info.total} · 写入 ${info.saved} · 跳过 ${info.failed}`}</div>}
			</>}
			<label style={row}><input type="checkbox" checked={automatic} disabled={disabled || !!confirm} onChange={event => void toggle(event.target.checked)} />每 30 分钟自动更新最新 30 帖</label>
			<div style={row}>
				{info?.running ? <button type="button" style={plain} disabled={locked} onClick={() => void request('stop')}>停止采集</button> : <>
					<button type="button" style={{ ...button, background: accent, color: 'white', opacity: locked || !info?.configured ? 0.5 : 1 }} disabled={locked || !info?.configured} onClick={() => void request('collect')}>采集 100 帖</button>
					<button type="button" style={plain} disabled={locked || !info?.configured} onClick={() => void request('update')}>更新 30 帖</button>
				</>}
			</div>
			{confirm ? <div style={row} role="alert">
				<span>{confirm === 'clear' ? `清空当前账号「${info?.bar}」的所有帖子？` : '永久删除所有账号、所有贴吧的本地数据库文件？'}{automatic && '自动更新仍会再次采集。'}</span>
				<button type="button" style={plain} disabled={busy} onClick={() => setConfirm(undefined)}>取消</button>
				<button type="button" style={danger} disabled={disabled || info?.running} onClick={() => void request(confirm)}>{confirm === 'clear' ? '确认清空' : '确认删除整库'}</button>
			</div> : <div style={row}>
				<button type="button" style={plain} disabled={locked || info?.running || !info?.threads} onClick={() => setConfirm('clear')}>清空当前吧</button>
				<button type="button" style={danger} disabled={locked || info?.running || !info?.exists} onClick={() => setConfirm('remove')}>删除数据库</button>
			</div>}
			{error && <div role="alert">{error}</div>}
			{info?.profile && <ProfilePanel profile={info.profile} />}
		</section>
	}

	function Settings() {
		const [libraryRevision, setLibraryRevision] = useState(0)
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
				if (!clear) {
					try {
						const current = await manage('status')
						if (!current.configured) throw new Error()
						if (!current.threads && !current.running) await manage('initial', current.token)
					} catch {
						setMessage('凭据已保存，未能确认首次采集状态，请刷新知识库统计。')
					}
					setLibraryRevision(previous => previous + 1)
				}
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
		</form><Personality /><LibraryPanel key={libraryRevision} /></>
	}

	ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
		name: 'plugins.bundle.config', key: 'dsh-plugin-feiyu', inject: () => ({}),
	}, Settings)))
}