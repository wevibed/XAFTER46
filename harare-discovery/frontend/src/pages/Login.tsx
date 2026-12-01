import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, clearSession, configure, savedApiBase } from '../api';
import { ErrorNotice, Field, useAction } from '../ui';

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [base, setBase] = useState(savedApiBase());
  const [key, setKey] = useState('');
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(async () => {
      configure(base.trim(), key.trim(), false);
      await api('GET', '/admin/dashboard'); // proves the address and key work
      configure(base.trim(), key.trim(), true);
      return true;
    });
    if (ok) onSignedIn();
    else clearSession();
  }

  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <h1>Harare Discovery</h1>
        <p className="muted">Operations sign-in</p>
        <Field label="API address" htmlFor="api-base" hint="Local: http://localhost:8787">
          <input id="api-base" value={base} onChange={(e) => setBase(e.target.value)} autoComplete="off" required />
        </Field>
        <Field label="Admin key" htmlFor="admin-key" hint="The ADMIN_API_KEY secret. It is forgotten when you close this tab.">
          <input
            id="admin-key"
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
            required
          />
        </Field>
        <ErrorNotice error={action.error} />
        <button className="btn btn-primary" disabled={action.busy}>
          {action.busy ? 'Checking…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
