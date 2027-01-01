import { useState } from 'react'
import Sheet from './Sheet'
import type { Invite } from '../lib/types'
import { api } from '../lib/api'

/** The confirmation someone sees when they open a sharing link. */
export default function InviteSheet({ invite, onAccepted, onClose }: { invite: Invite; onAccepted: (accountId: string) => Promise<void> | void; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const closed = invite.status === 'revoked'
  const who = invite.ownerName || invite.ownerEmail

  return (
    <Sheet title="Share this account?" onClose={onClose}>
      <p className="lead" style={{ marginTop: 0 }}>
        {closed
          ? `${who} withdrew this invitation.`
          : invite.alreadyMine
            ? `You already have access to ${who}'s account.`
            : `${who} invited you to their Maasrot account.`}
      </p>
      {!closed && !invite.alreadyMine ? (
        <div className="hint" style={{ marginBottom: 16 }}>
          {invite.forMe
            ? 'Accepting gives you full access: you can see and change every record in it, exactly as the owner can.'
            : `This invitation is for ${invite.targetEmail}. Sign in with that address to accept it.`}
        </div>
      ) : null}
      {error ? (
        <div className="hint" style={{ color: '#b3261e' }}>
          {error}
        </div>
      ) : null}
      {!closed && !invite.alreadyMine && invite.forMe ? (
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError('')
            try {
              const res = await api.acceptShare(invite.id)
              await onAccepted(res.account)
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Could not accept it.')
              setBusy(false)
            }
          }}
        >
          {busy ? 'Accepting…' : 'Accept'}
        </button>
      ) : (
        <button className="btn outline" onClick={onClose}>
          Close
        </button>
      )}
    </Sheet>
  )
}
