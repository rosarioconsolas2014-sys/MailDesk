import crypto from 'node:crypto';
import type { OAuthAccountTokens } from '../../shared/types.ts';

interface OAuthStateEntry {
  provider: 'gmail' | 'outlook';
  codeVerifier: string;
  createdAt: number;
}

const pendingStates = new Map<string, OAuthStateEntry>();

export function getAppBaseUrl(): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://localhost:${port}`;
}

export function getRedirectUri(provider: 'gmail' | 'outlook'): string {
  const base = getAppBaseUrl();
  return provider === 'gmail'
    ? `${base}/auth/google/callback`
    : `${base}/auth/microsoft/callback`;
}

function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function pruneOldStates(): void {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.createdAt < cutoff) {
      pendingStates.delete(key);
    }
  }
}

export function getOAuthConfigurationStatus(): {
  gmailConfigured: boolean;
  outlookConfigured: boolean;
  gmailRedirectUri: string;
  outlookRedirectUri: string;
} {
  return {
    gmailConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
    ),
    outlookConfigured: Boolean(
      process.env.MICROSOFT_CLIENT_ID?.trim() && process.env.MICROSOFT_CLIENT_SECRET?.trim()
    ),
    gmailRedirectUri: getRedirectUri('gmail'),
    outlookRedirectUri: getRedirectUri('outlook'),
  };
}

export function buildOAuthAuthorizationUrl(provider: 'gmail' | 'outlook'): string {
  pruneOldStates();
  const state = crypto.randomBytes(24).toString('base64url');
  const { verifier, challenge } = generatePkcePair();

  if (provider === 'gmail') {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      throw new Error(
        `Falta configurar las credenciales OAuth 2.0 de Google en el servidor (GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET). URI de redirección autorizada: ${getRedirectUri('gmail')}`
      );
    }

    pendingStates.set(state, { provider, codeVerifier: verifier, createdAt: Date.now() });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('gmail'),
      response_type: 'code',
      scope: [
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
      ].join(' '),
      access_type: 'offline',
      prompt: 'select_account consent',
      include_granted_scopes: 'true',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim();
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      `Falta configurar las credenciales OAuth 2.0 de Microsoft en el servidor (MICROSOFT_CLIENT_ID y MICROSOFT_CLIENT_SECRET). URI de redirección autorizada: ${getRedirectUri('outlook')}`
    );
  }

  pendingStates.set(state, { provider, codeVerifier: verifier, createdAt: Date.now() });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('outlook'),
    response_type: 'code',
    response_mode: 'query',
    scope: 'offline_access User.Read Mail.ReadWrite',
    prompt: 'select_account',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  return `https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`;
}

export function consumeOAuthState(
  state: string,
  expectedProvider: 'gmail' | 'outlook'
): OAuthStateEntry {
  pruneOldStates();
  const entry = pendingStates.get(state);
  if (!entry || entry.provider !== expectedProvider) {
    throw new Error(
      'La sesión de autorización OAuth2 expiró o no es válida. Vuelve a intentarlo.'
    );
  }
  pendingStates.delete(state);
  return entry;
}

export function formatOAuthProviderError(
  provider: 'gmail' | 'outlook',
  rawError: string,
  description?: string
): string {
  const code = rawError.toLowerCase();
  const desc = (description || '').trim();
  const providerName = provider === 'gmail' ? 'Google (Gmail)' : 'Microsoft (Outlook/Hotmail)';

  if (code === 'access_denied') {
    return `${providerName}: Cancelaste el inicio de sesión o denegaste los permisos para consultar correos.`;
  }
  if (code === 'redirect_uri_mismatch') {
    return `${providerName}: La URI de redirección (${getRedirectUri(provider)}) no coincide con la configurada en el proveedor.`;
  }
  if (code === 'invalid_client') {
    return `${providerName}: Client ID o Client Secret inválidos en la configuración del servidor.`;
  }
  if (code === 'invalid_grant') {
    return `${providerName}: La autorización o el refresh_token expiraron o fueron revocados. Inicia sesión nuevamente.`;
  }
  if (code === 'unauthorized_client') {
    return `${providerName}: Esta aplicación OAuth2 no está autorizada para el tipo de cuenta seleccionado.`;
  }
  if (desc) {
    return `${providerName}: ${desc}`;
  }
  return `${providerName}: Error en la autenticación OAuth2 (${rawError}).`;
}

export async function exchangeGoogleCode(
  code: string,
  codeVerifier: string
): Promise<OAuthAccountTokens> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: codeVerifier,
    redirect_uri: getRedirectUri('gmail'),
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      formatOAuthProviderError('gmail', data.error || `http_${res.status}`, data.error_description)
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    scope: data.scope,
  };
}

export async function refreshGoogleToken(refreshToken: string): Promise<OAuthAccountTokens> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';

  if (!clientId || !clientSecret) {
    throw new Error('Google OAuth2 no está configurado para renovar tokens.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      formatOAuthProviderError('gmail', data.error || `http_${res.status}`, data.error_description)
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    scope: data.scope,
  };
}

export async function revokeGoogleToken(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }).toString(),
    });
  } catch {
    // Best-effort remote revocation; local credentials are always wiped
  }
}

export async function exchangeMicrosoftCode(
  code: string,
  codeVerifier: string
): Promise<OAuthAccountTokens> {
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() || '';

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: codeVerifier,
    redirect_uri: getRedirectUri('outlook'),
    grant_type: 'authorization_code',
    scope: 'offline_access User.Read Mail.ReadWrite',
  });

  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      formatOAuthProviderError(
        'outlook',
        data.error || `http_${res.status}`,
        data.error_description
      )
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    scope: data.scope,
  };
}

export async function refreshMicrosoftToken(refreshToken: string): Promise<OAuthAccountTokens> {
  const clientId = process.env.MICROSOFT_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET?.trim() || '';

  if (!clientId || !clientSecret) {
    throw new Error('Microsoft OAuth2 no está configurado para renovar tokens.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
    scope: 'offline_access User.Read Mail.ReadWrite',
  });

  const res = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      formatOAuthProviderError(
        'outlook',
        data.error || `http_${res.status}`,
        data.error_description
      )
    );
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    scope: data.scope,
  };
}
