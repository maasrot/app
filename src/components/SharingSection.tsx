import { useCallback, useEffect, useState } from 'react'
import type { ShareRow } from '../lib/types'
import { api } from '../lib/api'

/** Sharing the account with someone else: invite by email, copy the link, revoke. */

/** The link is built from the page the owner is on, so it always opens the app and not the API. */
function inviteLink(id: string): string {
  return `${window.location.origin}${window.location.pathname}#invite=${id}`
}
export default function SharingSection({ accountEmail }: { accountEmail: string }) {
  const [rows, setRows] = useState<ShareRow[] | null>(null)
  const [email, setEmail] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api.shares()
      setRows(res.owned)
    } catch {
      setRows([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const invite = async () => {
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      const res = await api.createShare(email.trim())
      setLink(inviteLink(res.id))
      setEmail('')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the invitation.')
    } finally {
      setBusy(false)
    }
  }

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setLink(value)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setLink(value)
    }
  }

  const live = (rows ?? []).filter((r) => r.status === 'pending' || r.status === 'accepted')

  return (
    <section className="section">
      <h2>Sharing</h2>
      <p className="lead">
        Someone you invite gets full access to this account: they can see and change every record, exactly as you can. You can
        withdraw it at any time.
      </p>
      <div className="card">
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="their email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            inputMode="email"
            autoCapitalize="none"
            style={{ flex: 1 }}
          />
          <button className="btn outline" style={{ flex: 'none', minWidth: 96 }} disabled={busy || !email.trim()} onClick={() => void invite()}>
            {busy ? 'Inviting…' : 'Invite'}
          </button>
        </div>
        {error ? (
          <div className="hint" style={{ color: '#b3261e' }}>
            {error}
          </div>
        ) : null}
        {link ? (
          <div className="hint" style={{ marginTop: 10, wordBreak: 'break-all' }}>
            Send this link to them: <b>{link}</b>{' '}
            <button style={{ textDecoration: 'underline' }} onClick={() => void copy(link)}>
              {copied ? 'copied' : 'copy'}
            </button>
          </div>
        ) : null}

        {live.length ? (
          <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
            {live.map((r) => (
              <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.email}</div>
                  <div className="small">
                    {r.status === 'accepted' ? 'has access' : 'invited, not accepted yet'} ·{' '}
                    <button style={{ textDecoration: 'underline' }} onClick={() => void copy(inviteLink(r.id))}>
                      copy link
                    </button>
                  </div>
                </div>
                <button
                  className="btn ghost"
                  onClick={async () => {
                    await api.revokeShare(r.id)
                    await load()
                  }}
                >
                  {r.status === 'accepted' ? 'Revoke' : 'Cancel'}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="hint" style={{ marginTop: 12 }}>
            Nobody else can see this account.
          </div>
        )}
        <div className="hint" style={{ marginTop: 12 }}>
          Signed in as {accountEmail}. Whoever you invite needs their own Google account; the invitation is tied to that email
          address.
        </div>
      </div>
    </section>
  )
}
