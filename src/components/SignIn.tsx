import { useEffect, useRef, useState } from 'react'
import { Logo } from './Icons'
import { api, devAuth, googleClientId, setToken } from '../lib/api'
import type { State } from '../lib/types'

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: Record<string, unknown>) => void
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void
        }
      }
    }
  }
}

export default function SignIn({ onSignedIn }: { onSignedIn: (state: State) => void }) {
  const buttonRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!googleClientId) return
    const existing = document.getElementById('gsi-script')
    const setup = () => {
      if (!window.google || !buttonRef.current) return
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response: { credential: string }) => {
          try {
            const res = await api.authGoogle(response.credential)
            setToken(res.token)
            onSignedIn(res.state)
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Sign-in failed.')
          }
        },
      })
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'continue_with',
        width: 280,
      })
      setReady(true)
    }
    if (existing) {
      setup()
      return
    }
    const script = document.createElement('script')
    script.id = 'gsi-script'
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.onload = setup
    script.onerror = () => setError('Could not reach Google sign-in.')
    document.head.appendChild(script)
  }, [onSignedIn])

  const devSignIn = async () => {
    try {
      const res = await api.authDev()
      setToken(res.token)
      onSignedIn(res.state)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.')
    }
  }

  return (
    <div className="signin">
      <Logo size={72} className="mark" />
      <h1>Maasrot</h1>
      <p>The maaser you owe, what you have planned, and what you have given.</p>
      <div className="gbtn-wrap" ref={buttonRef} />
      {!googleClientId ? <div className="small">Google sign-in is not configured yet.</div> : null}
      {devAuth ? (
        <button className="btn outline" onClick={() => void devSignIn()}>
          Dev sign-in
        </button>
      ) : null}
      {error ? <div className="small" style={{ color: '#b3261e' }}>{error}</div> : null}
      {!ready && googleClientId ? <div className="small">Loading Google sign-in…</div> : null}
      <a className="small signin-privacy" href="privacy.html">
        Privacy
      </a>
    </div>
  )
}
