import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AccountInfo,
  AccountInput,
  OAuthAccountTokens,
} from '../../shared/types.ts';
import {
  decryptSecret,
  encryptSecret,
  type EncryptedPayload,
} from '../security/crypto.ts';

interface StoredSecretBundle {
  secret?: string;
  oauth?: OAuthAccountTokens;
}

interface StoredAccount {
  info: AccountInfo;
  encryptedBundle: EncryptedPayload;
}

const DATA_DIR = path.resolve(process.cwd(), '.maildesk_data');
const VAULT_FILE = path.join(DATA_DIR, 'accounts.enc.json');

class AccountStore {
  private accounts = new Map<string, StoredAccount>();
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!process.env.MAILDESK_ENCRYPTION_KEY) {
      return;
    }

    try {
      const raw = await fs.readFile(VAULT_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredAccount[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item?.info?.id && item.encryptedBundle) {
            try {
              decryptSecret(item.encryptedBundle);
              this.accounts.set(item.info.id, item);
            } catch {
              this.accounts.set(item.info.id, {
                ...item,
                info: {
                  ...item.info,
                  status: 'needs_reauth',
                  lastError: 'La sesión cifrada expiró; vuelve a autenticar la cuenta.',
                },
              });
            }
          }
        }
      }
    } catch {
      // No existing vault yet
    }
  }

  private async persist(): Promise<void> {
    if (!process.env.MAILDESK_ENCRYPTION_KEY) {
      return;
    }
    await fs.mkdir(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(Array.from(this.accounts.values()), null, 2);
    await fs.writeFile(VAULT_FILE, serialized, { encoding: 'utf8', mode: 0o600 });
  }

  async listAccounts(): Promise<AccountInfo[]> {
    await this.init();
    return Array.from(this.accounts.values()).map((entry) => ({ ...entry.info }));
  }

  async getAccountCredentials(
    id: string
  ): Promise<{ info: AccountInfo; secret?: string; oauth?: OAuthAccountTokens } | null> {
    await this.init();
    const record = this.accounts.get(id);
    if (!record) return null;
    try {
      const json = decryptSecret(record.encryptedBundle);
      const bundle = JSON.parse(json) as StoredSecretBundle;
      return {
        info: { ...record.info },
        secret: bundle.secret,
        oauth: bundle.oauth,
      };
    } catch {
      record.info.status = 'needs_reauth';
      record.info.lastError = 'No se pudo descifrar la credencial; reconecta la cuenta.';
      return null;
    }
  }

  async addOrUpdateImapAccount(input: AccountInput): Promise<AccountInfo> {
    await this.init();
    const normalizedEmail = input.email.trim().toLowerCase();

    let targetId: string | undefined;
    for (const [id, entry] of this.accounts.entries()) {
      if (
        entry.info.email.toLowerCase() === normalizedEmail &&
        entry.info.provider === input.provider &&
        entry.info.imapHost.toLowerCase() === input.imapHost.trim().toLowerCase()
      ) {
        targetId = id;
        break;
      }
    }

    const id = targetId || crypto.randomUUID();
    const info: AccountInfo = {
      id,
      label: input.label.trim() || normalizedEmail,
      provider: input.provider,
      email: normalizedEmail,
      imapHost: input.imapHost.trim().toLowerCase(),
      imapPort: Number(input.imapPort),
      tls: Boolean(input.tls),
      authType: input.authType,
      createdAt: this.accounts.get(id)?.info.createdAt || new Date().toISOString(),
      lastSyncedAt: new Date().toISOString(),
      status: 'connected',
      lastError: null,
      hasRefreshToken: false,
      tokenExpiresAt: null,
    };

    const bundle: StoredSecretBundle = { secret: input.secret };
    const encryptedBundle = encryptSecret(JSON.stringify(bundle));
    this.accounts.set(id, { info, encryptedBundle });
    await this.persist();
    return { ...info };
  }

  async addOrUpdateOAuthAccount(params: {
    provider: 'gmail' | 'outlook';
    email: string;
    label: string;
    tokens: OAuthAccountTokens;
  }): Promise<AccountInfo> {
    await this.init();
    const normalizedEmail = params.email.trim().toLowerCase();

    let targetId: string | undefined;
    for (const [id, entry] of this.accounts.entries()) {
      if (
        entry.info.email.toLowerCase() === normalizedEmail &&
        entry.info.provider === params.provider
      ) {
        targetId = id;
        break;
      }
    }

    let mergedTokens = { ...params.tokens };
    if (targetId && !mergedTokens.refreshToken) {
      const existing = await this.getAccountCredentials(targetId);
      if (existing?.oauth?.refreshToken) {
        mergedTokens = {
          ...mergedTokens,
          refreshToken: existing.oauth.refreshToken,
        };
      }
    }

    const id = targetId || crypto.randomUUID();
    const info: AccountInfo = {
      id,
      label: params.label.trim() || normalizedEmail,
      provider: params.provider,
      email: normalizedEmail,
      imapHost: params.provider === 'gmail' ? 'gmail.googleapis.com' : 'graph.microsoft.com',
      imapPort: 443,
      tls: true,
      authType: 'oauth2',
      createdAt: this.accounts.get(id)?.info.createdAt || new Date().toISOString(),
      lastSyncedAt: new Date().toISOString(),
      status: 'connected',
      lastError: null,
      hasRefreshToken: Boolean(mergedTokens.refreshToken),
      tokenExpiresAt: mergedTokens.expiresAt,
    };

    const bundle: StoredSecretBundle = { oauth: mergedTokens };
    const encryptedBundle = encryptSecret(JSON.stringify(bundle));
    this.accounts.set(id, { info, encryptedBundle });
    await this.persist();
    return { ...info };
  }

  async updateOAuthTokens(accountId: string, tokens: OAuthAccountTokens): Promise<void> {
    await this.init();
    const record = this.accounts.get(accountId);
    if (!record) return;

    const existing = await this.getAccountCredentials(accountId);
    const merged: OAuthAccountTokens = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || existing?.oauth?.refreshToken || null,
      expiresAt: tokens.expiresAt,
      scope: tokens.scope || existing?.oauth?.scope,
    };

    record.info.hasRefreshToken = Boolean(merged.refreshToken);
    record.info.tokenExpiresAt = merged.expiresAt;
    record.info.status = 'connected';
    record.info.lastError = null;
    record.encryptedBundle = encryptSecret(JSON.stringify({ oauth: merged }));
    await this.persist();
  }

  async updateSyncStatus(
    id: string,
    status: 'connected' | 'error' | 'needs_reauth',
    lastError?: string | null
  ): Promise<void> {
    await this.init();
    const record = this.accounts.get(id);
    if (!record) return;
    record.info.status = status;
    record.info.lastError = lastError ?? null;
    if (status === 'connected') {
      record.info.lastSyncedAt = new Date().toISOString();
    }
    await this.persist();
  }

  async removeAccount(id: string): Promise<boolean> {
    await this.init();
    const existed = this.accounts.delete(id);
    if (existed) {
      await this.persist();
    }
    return existed;
  }

  async clearAll(): Promise<void> {
    await this.init();
    this.accounts.clear();
    try {
      await fs.unlink(VAULT_FILE);
    } catch {
      // ignore
    }
  }
}

export const accountStore = new AccountStore();
