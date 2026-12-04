import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AccountInfo, AccountInput, AuthType } from '../../shared/types.ts';
import { mailApi } from '../services/api.ts';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAccountAdded: (account: AccountInfo) => void;
}

type ImapProviderOption = 'yahoo' | 'imap';

const IMAP_PROVIDER_PRESETS: Record<
  ImapProviderOption,
  {
    name: string;
    host: string;
    port: number;
    tls: boolean;
    hint: string;
  }
> = {
  yahoo: {
    name: 'Yahoo Mail',
    host: 'imap.mail.yahoo.com',
    port: 993,
    tls: true,
    hint: 'Yahoo requiere generar una contraseña específica de aplicación desde Seguridad de tu cuenta Yahoo.',
  },
  imap: {
    name: 'Otro proveedor IMAP',
    host: '',
    port: 993,
    tls: true,
    hint: 'Introduce el servidor IMAP, puerto y credenciales de tu proveedor corporativo, Zoho, IONOS, GMX u otro servicio compatible.',
  },
};

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.26 2.69 1.29 6.61l3.67 2.85C5.83 6.89 8.66 5 12 5z"
      />
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68l3.73 2.9c2.18-2.01 3.69-4.97 3.69-8.82z"
      />
      <path
        fill="#FBBC05"
        d="M4.96 14.54A7.01 7.01 0 0 1 4.59 12c0-.88.16-1.73.37-2.54L1.29 6.61A11.96 11.96 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.67-2.85z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.73-2.9c-1.08.72-2.45 1.16-4.2 1.16-3.34 0-6.17-1.89-7.04-4.81l-3.67 2.85C3.26 21.31 7.31 24 12 24z"
      />
    </svg>
  );
}

function MicrosoftLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 23 23" aria-hidden="true">
      <rect x="1" y="1" width="10" height="10" fill="#F25022" />
      <rect x="12" y="1" width="10" height="10" fill="#7FBA00" />
      <rect x="1" y="12" width="10" height="10" fill="#00A4EF" />
      <rect x="12" y="12" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

export function AccountModal({ isOpen, onClose, onAccountAdded }: AccountModalProps) {
  const [oauthLoading, setOauthLoading] = useState<'gmail' | 'outlook' | null>(null);

  const [provider, setProvider] = useState<ImapProviderOption>('yahoo');
  const [label, setLabel] = useState('');
  const [email, setEmail] = useState('');
  const [imapHost, setImapHost] = useState(IMAP_PROVIDER_PRESETS.yahoo.host);
  const [imapPort, setImapPort] = useState(IMAP_PROVIDER_PRESETS.yahoo.port);
  const [tls, setTls] = useState(true);
  const [authType, setAuthType] = useState<AuthType>('password');
  const [secret, setSecret] = useState('');

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testSuccess, setTestSuccess] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [imapError, setImapError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleOAuthMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      const isAllowedOrigin =
        origin === window.location.origin ||
        origin.endsWith('.run.app') ||
        origin.includes('localhost');
      if (!isAllowedOrigin) return;

      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'MAILDESK_OAUTH_CONNECTED' && data.account) {
        setOauthLoading(null);
        setOauthError(null);
        onAccountAdded(data.account as AccountInfo);
        onClose();
      } else if (data.type === 'MAILDESK_OAUTH_ERROR') {
        setOauthLoading(null);
        setOauthError(
          typeof data.error === 'string'
            ? data.error
            : 'No se pudo completar la autenticación.'
        );
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [isOpen, onAccountAdded, onClose]);

  if (!isOpen) return null;

  const handleStartOAuth = async (target: 'gmail' | 'outlook') => {
    setOauthError(null);
    setImapError(null);
    setTestSuccess(null);
    setOauthLoading(target);

    try {
      const authUrl = await mailApi.getOAuthUrl(target);
      const width = 560;
      const height = 680;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

      const popup = window.open(
        authUrl,
        'maildesk_oauth_popup',
        `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,status=no`
      );

      if (!popup) {
        setOauthLoading(null);
        setOauthError(
          'El navegador bloqueó la ventana de inicio de sesión. Habilita las ventanas emergentes para continuar con la autenticación oficial.'
        );
        return;
      }

      const pollTimer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(pollTimer);
          setOauthLoading((current) => (current === target ? null : current));
        }
      }, 500);
    } catch (err) {
      setOauthLoading(null);
      setOauthError(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar la autenticación oficial OAuth 2.0.'
      );
    }
  };

  const handleSelectProvider = (next: ImapProviderOption) => {
    setProvider(next);
    const preset = IMAP_PROVIDER_PRESETS[next];
    setImapHost(preset.host);
    setImapPort(preset.port);
    setTls(preset.tls);
    setTestSuccess(null);
    setImapError(null);
  };

  const buildInput = (): AccountInput => ({
    label: label.trim() || `${IMAP_PROVIDER_PRESETS[provider].name} (${email.trim()})`,
    provider,
    email: email.trim(),
    imapHost: imapHost.trim(),
    imapPort: Number(imapPort),
    tls,
    authType,
    secret,
  });

  const handleTest = async () => {
    setImapError(null);
    setTestSuccess(null);
    setTesting(true);
    try {
      const res = await mailApi.testAccount(buildInput());
      setTestSuccess(
        `Conexión verificada correctamente. Se detectaron ${res.mailboxCount} carpetas en el servidor.`
      );
    } catch (err) {
      setImapError(err instanceof Error ? err.message : 'No se pudo conectar al servidor.');
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImapError(null);
    setSaving(true);
    try {
      const account = await mailApi.addAccount(buildInput());
      setSecret('');
      onAccountAdded(account);
      onClose();
    } catch (err) {
      setImapError(err instanceof Error ? err.message : 'Error al guardar la cuenta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#20242C] border border-[#DCE1EA] dark:border-[#343A46] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E2E6EE] dark:border-[#2E3440] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-[#0067C0] dark:text-[#60B6FF]" />
            <h2
              id="account-modal-title"
              className="font-display text-[16px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]"
            >
              Agregar cuenta de correo
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F5F9] dark:hover:bg-[#2C313C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
          {/* Official OAuth 2.0 Providers (Google & Microsoft) */}
          <div className="space-y-2.5">
            <div className="text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF]">
              Inicio de sesión oficial (OAuth 2.0 con PKCE)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleStartOAuth('gmail')}
                disabled={oauthLoading !== null || saving || testing}
                className="flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] hover:bg-[#F8F9FC] dark:hover:bg-[#2D323D] hover:border-[#0067C0]/60 text-[13px] font-medium text-[#1A1D24] dark:text-[#F4F6FA] shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
              >
                {oauthLoading === 'gmail' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#4285F4]" />
                ) : (
                  <GoogleLogo />
                )}
                <span>
                  {oauthLoading === 'gmail' ? 'Conectando...' : 'Continuar con Google'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleStartOAuth('outlook')}
                disabled={oauthLoading !== null || saving || testing}
                className="flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg bg-white dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] hover:bg-[#F8F9FC] dark:hover:bg-[#2D323D] hover:border-[#0067C0]/60 text-[13px] font-medium text-[#1A1D24] dark:text-[#F4F6FA] shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
              >
                {oauthLoading === 'outlook' ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#00A4EF]" />
                ) : (
                  <MicrosoftLogo />
                )}
                <span>
                  {oauthLoading === 'outlook' ? 'Conectando...' : 'Continuar con Microsoft'}
                </span>
              </button>
            </div>

            <p className="flex items-center gap-1.5 text-[11.5px] text-[#6B7280] dark:text-[#8E96A8]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
              <span>
                Gmail, Outlook y Hotmail se autentican directamente en Google o Microsoft. MailDesk
                nunca solicita ni almacena tu contraseña.
              </span>
            </p>
          </div>

          {oauthError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#7F1D1D]/40 border border-[#FECACA] dark:border-[#991B1B] text-[12.5px] text-[#B91C1C] dark:text-[#FCA5A5]">
              {oauthError}
            </div>
          )}

          {/* Divider for IMAP accounts */}
          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-[#E2E6EE] dark:border-[#2E3440]" />
            <span className="shrink-0 mx-3 text-[11.5px] font-medium text-[#6B7280] dark:text-[#8E96A8]">
              o configura otras cuentas mediante IMAP
            </span>
            <div className="flex-grow border-t border-[#E2E6EE] dark:border-[#2E3440]" />
          </div>

          {/* IMAP Provider Selector (Yahoo & Other IMAP) */}
          <div className="grid grid-cols-2 gap-2">
            {(['yahoo', 'imap'] as ImapProviderOption[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => handleSelectProvider(p)}
                className={`px-3 py-2 rounded-lg border text-[12.5px] font-medium transition-colors cursor-pointer ${
                  provider === p
                    ? 'bg-[#EEF4FB] border-[#0067C0] text-[#0067C0] dark:bg-[#0067C0]/20 dark:border-[#4CC2FF] dark:text-[#60B6FF]'
                    : 'bg-[#F8F9FC] dark:bg-[#252932] border-[#DCE1EA] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] hover:bg-[#EEF1F6] dark:hover:bg-[#2D323D]'
                }`}
              >
                {IMAP_PROVIDER_PRESETS[p].name}
              </button>
            ))}
          </div>

          {/* Provider guidance */}
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F5F8FD] dark:bg-[#252B36] border border-[#D8E5F5] dark:border-[#323C4E] text-[12.5px] text-[#374151] dark:text-[#CBD2DF]">
            <Info className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0 mt-0.5" />
            <p className="leading-relaxed">{IMAP_PROVIDER_PRESETS[provider].hint}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1">
                Correo electrónico
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@dominio.com"
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1">
                Nombre descriptivo (opcional)
              </label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ej. Trabajo, Facturación..."
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
              />
            </div>
          </div>

          {/* Auth Type & Secret */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF]">
                Método de autenticación IMAP
              </label>
              <div className="inline-flex p-0.5 rounded-lg bg-[#F3F5F9] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[12px]">
                <button
                  type="button"
                  onClick={() => setAuthType('password')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    authType === 'password'
                      ? 'bg-white dark:bg-[#313744] text-[#1A1D24] dark:text-white shadow-2xs'
                      : 'text-[#6B7280] dark:text-[#9CA3B2]'
                  }`}
                >
                  Contraseña de aplicación
                </button>
                <button
                  type="button"
                  onClick={() => setAuthType('oauth2')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    authType === 'oauth2'
                      ? 'bg-white dark:bg-[#313744] text-[#1A1D24] dark:text-white shadow-2xs'
                      : 'text-[#6B7280] dark:text-[#9CA3B2]'
                  }`}
                >
                  Token OAuth2 (XOAUTH2)
                </button>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1">
                <KeyRound className="w-3.5 h-3.5 text-[#6B7280]" />
                <span>
                  {authType === 'oauth2'
                    ? 'Token de acceso OAuth2'
                    : 'Contraseña / Contraseña de aplicación'}
                </span>
              </label>
              <input
                type="password"
                required
                autoComplete="off"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder={
                  authType === 'oauth2'
                    ? 'Pega aquí tu access token OAuth2'
                    : '••••••••••••••••'
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] font-mono text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
              />
            </div>
          </div>

          {/* IMAP Server Config */}
          <div className="pt-2 border-t border-[#E2E6EE] dark:border-[#2E3440]">
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-2.5">
              <Server className="w-3.5 h-3.5 text-[#6B7280]" />
              <span>Configuración del servidor IMAP</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-[11.5px] text-[#6B7280] dark:text-[#9CA3B2] mb-1">
                  Servidor IMAP
                </label>
                <input
                  type="text"
                  required
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                  placeholder="imap.ejemplo.com"
                  className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] font-mono text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11.5px] text-[#6B7280] dark:text-[#9CA3B2] mb-1">
                  Puerto
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={imapPort}
                  onChange={(e) => setImapPort(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] font-mono tabular-nums text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[12.5px] text-[#374151] dark:text-[#D1D5DB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tls}
                    onChange={(e) => setTls(e.target.checked)}
                    className="rounded border-[#C5CEDB] text-[#0067C0]"
                  />
                  <Lock className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>SSL / TLS</span>
                </label>
              </div>
            </div>
          </div>

          {testSuccess && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-[#ECFDF5] dark:bg-[#064E3B]/40 border border-[#A7F3D0] dark:border-[#065F46] text-[12.5px] text-[#065F46] dark:text-[#6EE7B7]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{testSuccess}</span>
            </div>
          )}

          {imapError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#7F1D1D]/40 border border-[#FECACA] dark:border-[#991B1B] text-[12.5px] text-[#B91C1C] dark:text-[#FCA5A5]">
              {imapError}
            </div>
          )}

          {/* Footer buttons */}
          <div className="pt-3 border-t border-[#E2E6EE] dark:border-[#2E3440] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || saving || oauthLoading !== null}
              className="px-4 py-2 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] bg-white dark:bg-[#252932] hover:bg-[#F3F5F9] dark:hover:bg-[#2E333E] text-[13px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] disabled:opacity-50 cursor-pointer"
            >
              {testing ? 'Probando conexión...' : 'Probar conexión IMAP'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-[13px] font-medium text-[#525B6C] dark:text-[#9CA3B2] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || testing || oauthLoading !== null}
                className="px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] disabled:opacity-50 text-white text-[13px] font-medium transition-colors cursor-pointer"
              >
                {saving ? 'Conectando...' : 'Guardar y conectar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
