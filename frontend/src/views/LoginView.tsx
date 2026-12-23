import { useState } from "react";
import { AuthApi } from "../services/AuthApi.js";
import Logo from "../components/Logo.js";

interface Props {
  onSuccess: (username: string, nome: string, ruoli: string[], remember: boolean, token: string, createdTime?: string | null) => void;
  sessionMsg?: string | null;
}

export default function LoginView({ onSuccess, sessionMsg }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Step TOTP: attivato solo se il backend segnala requiresTotp dopo password corretta
  const [awaitingTotp, setAwaitingTotp] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  // Token "MFA in attesa" ricevuto dopo la password corretta: senza, il backend
  // non accetta il codice (il TOTP si aggiunge alla password, non la sostituisce).
  const [mfaToken, setMfaToken] = useState("");
  // Credenziali corrette ma dispositivo da approvare (o rifiutato/revocato).
  const [msgDispositivo, setMsgDispositivo] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await AuthApi.login(username, password, remember);
      setBusy(false);
      if (res.dispositivoNonAutorizzato) { mostraDispositivo(res.messaggio); return; }
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setAwaitingTotp(true);
        return;
      }
      if (res.ok && res.ruoli && res.token) {
        onSuccess(res.username || username, res.nome || username, res.ruoli, remember, res.token, res.createdTime);
      } else {
        setError(res.error || "Credenziali non valide.");
      }
    } catch (err: any) {
      setBusy(false);
      setError(err?.message || "Credenziali non valide.");
    }
  }

  async function handleTotpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await AuthApi.verifyTotp(mfaToken, totpCode, remember);
      setBusy(false);
      if (res.dispositivoNonAutorizzato) { mostraDispositivo(res.messaggio); return; }
      if (res.ok && res.ruoli && res.token) {
        onSuccess(res.username || username, res.nome || username, res.ruoli, remember, res.token, res.createdTime);
      } else {
        tornaAllaPassword(res.error || "Codice non valido.");
      }
    } catch (err: any) {
      setBusy(false);
      tornaAllaPassword(err?.message || "Codice non valido.");
    }
  }

  // Il token MFA vale un solo tentativo: dopo un errore si reinserisce la password.
  function tornaAllaPassword(msg: string) {
    setMfaToken("");
    setTotpCode("");
    setPassword("");
    setAwaitingTotp(false);
    setError(msg);
  }

  function mostraDispositivo(msg?: string) {
    setMfaToken("");
    setTotpCode("");
    setPassword("");
    setAwaitingTotp(false);
    setMsgDispositivo(msg || "Questo dispositivo non è autorizzato. Contatta un amministratore.");
  }

  if (msgDispositivo) {
    return (
      <div className="login-screen">
        <div className="login-logo-area"><div className="login-logo-wrap"><Logo size={168} /></div></div>
        <div className="login-body" role="status">
          <label className="field-label">Dispositivo non autorizzato</label>
          <div style={{ fontSize: 14, color: "var(--text-mid)", fontWeight: 600, marginBottom: "1rem", lineHeight: 1.5 }}>{msgDispositivo}</div>
          <button className="login-btn" type="button" onClick={() => setMsgDispositivo(null)}>Torna al login</button>
        </div>
      </div>
    );
  }

  if (awaitingTotp) {
    return (
      <div className="login-screen">
        <div className="login-logo-area"><div className="login-logo-wrap"><Logo size={168} /></div></div>
        <form className="login-body" onSubmit={handleTotpSubmit}>
          <label className="field-label">Codice di verifica</label>
          <div style={{ fontSize: 13, color: "var(--text-mid)", fontWeight: 600, marginBottom: "0.75rem" }}>
            Inserisci il codice a 6 cifre dalla tua app di autenticazione.
          </div>
          <input
            className="field-input"
            value={totpCode}
            onChange={e => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoFocus
            maxLength={6}
            placeholder="000000"
            style={{ letterSpacing: 4, fontSize: 20, textAlign: "center" }}
          />
          {error && <div style={{ color: "var(--coral)", fontWeight: 700, fontSize: 13, margin: "0.75rem 0" }}>{error}</div>}
          <button className="login-btn" type="submit" disabled={busy || totpCode.length !== 6}>{busy ? "Verifica..." : "Conferma"}</button>
          <button
            type="button"
            onClick={() => { setAwaitingTotp(false); setTotpCode(""); setError(null); }}
            style={{ background: "none", border: "none", color: "var(--teal)", fontWeight: 700, fontSize: 13, marginTop: "0.75rem", cursor: "pointer", fontFamily: "Satoshi,sans-serif" }}
          >
            ← Torna al login
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <div className="login-logo-area"><div className="login-logo-wrap"><Logo size={168} /></div></div>
      <form className="login-body" onSubmit={handleSubmit}>
        <label className="field-label">Username</label>
        <input className="field-input" value={username} onChange={e => setUsername(e.target.value)} autoCapitalize="none" />
        <label className="field-label">Password</label>
        <input className="field-input" type="password" value={password} onChange={e => setPassword(e.target.value)} />
        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: 13, fontWeight: 700, color: "var(--text-mid)", margin: "0.5rem 0 0.75rem", cursor: "pointer" }}>
          <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} style={{ width: 16, height: 16 }} /> Ricordami su questo dispositivo
        </label>
        {sessionMsg && <div style={{ color: "var(--text-mid)", fontWeight: 700, fontSize: 13, marginBottom: "0.75rem" }}>{sessionMsg}</div>}
        {error && <div style={{ color: "var(--coral)", fontWeight: 700, fontSize: 13, marginBottom: "0.75rem" }}>{error}</div>}
        <button className="login-btn" type="submit" disabled={busy}>{busy ? "Accesso..." : "Accedi"}</button>
      </form>
    </div>
  );
}
