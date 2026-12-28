import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { useState, useSyncExternalStore } from 'react'

export const inject = ['slots', 'configForms']

export function apply(ctx: Context) {
	const form = ctx.configForms.get('feiyu')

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

		const button = { padding: '7px 14px', borderRadius: 6, border: '1px solid #8886', cursor: 'pointer', font: 'inherit' }
		return <form style={{ display: 'grid', gap: 12, maxWidth: 520, paddingBlock: 16 }}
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
		</form>
	}

	ctx.effect(() => ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
		name: 'plugins.bundle.config', key: 'dsh-plugin-feiyu', inject: () => ({}),
	}, Settings)))
}