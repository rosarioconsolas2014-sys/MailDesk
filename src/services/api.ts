import type {
  AccountInfo,
  AccountInput,
  BatchDownloadRequest,
  DownloadJobProgress,
  ExportTreeNode,
  MailFolder,
  MailMessageDetail,
  MailMessageSummary,
  MailSearchFilters,
} from '../../shared/types.ts';

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text.trim().length > 0) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      if (!res.ok) {
        throw new Error(`Error de comunicación (${res.status})`);
      }
      throw new Error('La respuesta del servidor no tiene un formato JSON válido.');
    }
  } else if (res.ok) {
    throw new Error('El servidor devolvió una respuesta vacía.');
  }

  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : '';
    throw new Error(errMsg || `Error de comunicación (${res.status})`);
  }
  return data as T;
}

export const mailApi = {
  async getOAuthStatus(): Promise<{
    gmailConfigured: boolean;
    outlookConfigured: boolean;
    gmailRedirectUri: string;
    outlookRedirectUri: string;
  }> {
    return apiRequest('/api/auth/status');
  },

  async getOAuthUrl(provider: 'gmail' | 'outlook'): Promise<string> {
    const endpoint = provider === 'gmail' ? '/api/auth/google/url' : '/api/auth/microsoft/url';
    const res = await apiRequest<{ url: string }>(endpoint);
    return res.url;
  },

  async testSavedAccount(accountId: string): Promise<{ ok: boolean; mailboxCount: number }> {
    return apiRequest(`/api/accounts/${encodeURIComponent(accountId)}/test`, {
      method: 'POST',
    });
  },

  async listAccounts(): Promise<AccountInfo[]> {
    const res = await apiRequest<{ accounts?: AccountInfo[] }>('/api/accounts');
    return Array.isArray(res.accounts) ? res.accounts : [];
  },

  async testAccount(input: AccountInput): Promise<{ ok: boolean; mailboxCount: number }> {
    return apiRequest('/api/accounts/test', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async addAccount(input: AccountInput): Promise<AccountInfo> {
    const res = await apiRequest<{ account: AccountInfo }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.account;
  },

  async removeAccount(accountId: string): Promise<void> {
    await apiRequest(`/api/accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
    });
  },

  async clearVault(): Promise<void> {
    await apiRequest('/api/accounts/clear-vault', { method: 'POST' });
  },

  async listFolders(accountId: string): Promise<MailFolder[]> {
    const res = await apiRequest<{ folders?: MailFolder[] }>(
      `/api/mail/${encodeURIComponent(accountId)}/folders`
    );
    return Array.isArray(res.folders) ? res.folders : [];
  },

  async fetchMessages(
    accountId: string,
    folderPath: string,
    page: number,
    pageSize: number,
    filters: Partial<MailSearchFilters>
  ): Promise<{ messages: MailMessageSummary[]; total: number; allMatchingUids: string[] }> {
    const res = await apiRequest<{
      messages?: MailMessageSummary[];
      total?: number;
      allMatchingUids?: string[];
    }>(`/api/mail/${encodeURIComponent(accountId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ folderPath, page, pageSize, filters }),
    });
    return {
      messages: Array.isArray(res.messages) ? res.messages : [],
      total: typeof res.total === 'number' ? res.total : 0,
      allMatchingUids: Array.isArray(res.allMatchingUids) ? res.allMatchingUids : [],
    };
  },

  async searchAllAccounts(
    folderPath: string,
    pageSize: number,
    filters: Partial<MailSearchFilters>
  ): Promise<{ messages: MailMessageSummary[]; total: number }> {
    const res = await apiRequest<{ messages?: MailMessageSummary[]; total?: number }>(
      '/api/mail/search-all',
      {
        method: 'POST',
        body: JSON.stringify({ folderPath, pageSize, filters }),
      }
    );
    return {
      messages: Array.isArray(res.messages) ? res.messages : [],
      total: typeof res.total === 'number' ? res.total : 0,
    };
  },

  async fetchMessageDetail(
    accountId: string,
    folderPath: string,
    uid: string
  ): Promise<MailMessageDetail> {
    const res = await apiRequest<{ message: MailMessageDetail }>(
      `/api/mail/${encodeURIComponent(accountId)}/message?id=${encodeURIComponent(
        uid
      )}&folder=${encodeURIComponent(folderPath)}`
    );
    return res.message;
  },

  async setReadState(
    accountId: string,
    folderPath: string,
    uid: string,
    read: boolean
  ): Promise<void> {
    await apiRequest(`/api/mail/${encodeURIComponent(accountId)}/read`, {
      method: 'POST',
      body: JSON.stringify({ id: uid, folderPath, read }),
    });
  },

  getSingleEmlUrl(accountId: string, folderPath: string, uid: string, subject: string): string {
    return `/api/mail/${encodeURIComponent(accountId)}/eml?id=${encodeURIComponent(
      uid
    )}&folder=${encodeURIComponent(folderPath)}&subject=${encodeURIComponent(subject)}`;
  },

  getAttachmentUrl(
    accountId: string,
    folderPath: string,
    uid: string,
    index: number
  ): string {
    return `/api/mail/${encodeURIComponent(accountId)}/attachment?id=${encodeURIComponent(
      uid
    )}&folder=${encodeURIComponent(folderPath)}&index=${index}`;
  },

  async startBatchDownload(request: BatchDownloadRequest): Promise<DownloadJobProgress> {
    const res = await apiRequest<{ job: DownloadJobProgress }>('/api/downloads/batch', {
      method: 'POST',
      body: JSON.stringify(request),
    });
    return res.job;
  },

  async getJobProgress(jobId: string): Promise<DownloadJobProgress> {
    const res = await apiRequest<{ job: DownloadJobProgress }>(
      `/api/downloads/jobs/${encodeURIComponent(jobId)}`
    );
    return res.job;
  },

  async cancelJob(jobId: string): Promise<void> {
    await apiRequest(`/api/downloads/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  },

  getJobZipUrl(jobId: string): string {
    return `/api/downloads/jobs/${encodeURIComponent(jobId)}/zip`;
  },

  getJobEntryUrl(jobId: string, entryPath: string): string {
    return `/api/downloads/jobs/${encodeURIComponent(jobId)}/entry?path=${encodeURIComponent(
      entryPath
    )}`;
  },

  async getExportTree(): Promise<{ baseDir: string; tree: ExportTreeNode[] }> {
    return apiRequest('/api/exports/tree');
  },

  getExportFileUrl(relPath: string): string {
    return `/api/exports/file?path=${encodeURIComponent(relPath)}`;
  },

  async clearExports(): Promise<void> {
    await apiRequest('/api/exports', { method: 'DELETE' });
  },
};
