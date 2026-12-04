import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import type {
  AttachmentMeta,
  AttachmentTypeFilter,
  EmailAddressInfo,
  FolderCategory,
  MailFolder,
  MailMessageDetail,
  MailMessageSummary,
  MailSearchFilters,
} from '../../shared/types.ts';
import { accountStore } from '../accounts/accountStore.ts';
import { refreshGoogleToken } from '../auth/oauthManager.ts';
import { sanitizePathSegment } from '../security/crypto.ts';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function formatGmailApiError(status: number, body: Record<string, unknown>): string {
  const errObj = (body.error || {}) as {
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
  const reason = errObj.errors?.[0]?.reason || '';
  const msg = errObj.message || '';

  if (status === 401) {
    return 'Google (Gmail API): El token de acceso venció o fue revocado. Vuelve a conectar tu cuenta con Google.';
  }
  if (status === 403) {
    if (reason === 'accessNotConfigured' || msg.toLowerCase().includes('has not been used')) {
      return 'Google (Gmail API): La API de Gmail no está habilitada en el proyecto de Google Cloud.';
    }
    if (reason === 'insufficientPermissions' || msg.toLowerCase().includes('insufficient')) {
      return 'Google (Gmail API): Faltan permisos para consultar correos o descargar adjuntos.';
    }
    if (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
      return 'Google (Gmail API): Se excedió el límite temporal de solicitudes. Intenta nuevamente en unos segundos.';
    }
    return `Google (Gmail API): Acceso denegado (${msg || '403'}).`;
  }
  if (status === 404) {
    return 'Google (Gmail API): El mensaje o carpeta solicitada no existe.';
  }
  return `Google (Gmail API): ${msg || `Error HTTP ${status}`}`;
}

async function getValidGmailAccessToken(accountId: string, forceRefresh = false): Promise<string> {
  const creds = await accountStore.getAccountCredentials(accountId);
  if (!creds?.oauth) {
    throw new Error('La cuenta de Gmail requiere autenticación OAuth2.');
  }

  const needsRefresh =
    forceRefresh || Date.now() >= (creds.oauth.expiresAt || 0) - 60_000;

  if (!needsRefresh) {
    return creds.oauth.accessToken;
  }

  if (!creds.oauth.refreshToken) {
    await accountStore.updateSyncStatus(
      accountId,
      'needs_reauth',
      'El token de Gmail expiró y requiere volver a autorizar con Google.'
    );
    throw new Error(
      'Google (Gmail API): Tu sesión expiró. Vuelve a pulsar "Continuar con Google".'
    );
  }

  try {
    const refreshed = await refreshGoogleToken(creds.oauth.refreshToken);
    await accountStore.updateOAuthTokens(accountId, refreshed);
    return refreshed.accessToken;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'No se pudo renovar el token de Gmail.';
    await accountStore.updateSyncStatus(accountId, 'needs_reauth', message);
    throw new Error(message);
  }
}

async function gmailFetch<T>(
  accountId: string,
  endpointPath: string,
  init?: RequestInit
): Promise<T> {
  let token = await getValidGmailAccessToken(accountId, false);
  let res = await fetch(`${GMAIL_API_BASE}${endpointPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    token = await getValidGmailAccessToken(accountId, true);
    res = await fetch(`${GMAIL_API_BASE}${endpointPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(formatGmailApiError(res.status, data));
  }
  return data as T;
}

export async function verifyGmailToken(accessToken: string): Promise<{
  email: string;
  displayName: string;
  mailboxCount: number;
}> {
  const profileRes = await fetch(`${GMAIL_API_BASE}/profile`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const profileData = (await profileRes.json().catch(() => ({}))) as {
    emailAddress?: string;
  };
  if (!profileRes.ok || !profileData.emailAddress) {
    throw new Error(
      formatGmailApiError(profileRes.status, profileData as Record<string, unknown>)
    );
  }

  const labelsRes = await fetch(`${GMAIL_API_BASE}/labels`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const labelsData = (await labelsRes.json().catch(() => ({}))) as {
    labels?: Array<{ id: string }>;
  };
  if (!labelsRes.ok) {
    throw new Error(
      formatGmailApiError(labelsRes.status, labelsData as Record<string, unknown>)
    );
  }

  // Verify real message list & raw/attachment read permission
  const msgCheckRes = await fetch(`${GMAIL_API_BASE}/messages?maxResults=1`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const msgCheckData = (await msgCheckRes.json().catch(() => ({}))) as {
    messages?: Array<{ id: string }>;
  };
  if (!msgCheckRes.ok) {
    throw new Error(
      formatGmailApiError(msgCheckRes.status, msgCheckData as Record<string, unknown>)
    );
  }

  if (msgCheckData.messages && msgCheckData.messages.length > 0) {
    const sampleId = msgCheckData.messages[0].id;
    const rawCheckRes = await fetch(
      `${GMAIL_API_BASE}/messages/${encodeURIComponent(sampleId)}?format=minimal`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!rawCheckRes.ok) {
      const errData = (await rawCheckRes.json().catch(() => ({}))) as Record<string, unknown>;
      throw new Error(formatGmailApiError(rawCheckRes.status, errData));
    }
  }

  let displayName = profileData.emailAddress;
  try {
    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userRes.ok) {
      const userData = (await userRes.json()) as { name?: string };
      if (userData.name) displayName = userData.name;
    }
  } catch {
    // fallback to email
  }

  return {
    email: profileData.emailAddress,
    displayName,
    mailboxCount: labelsData.labels?.length || 0,
  };
}

export async function testGmailAccountConnection(accountId: string): Promise<{ mailboxCount: number }> {
  const token = await getValidGmailAccessToken(accountId, false);
  const verified = await verifyGmailToken(token);
  return { mailboxCount: verified.mailboxCount };
}

function classifyGmailLabel(id: string, name: string): {
  category: FolderCategory;
  displayName: string;
} {
  switch (id) {
    case 'INBOX':
      return { category: 'inbox', displayName: 'Bandeja de entrada' };
    case 'SENT':
      return { category: 'sent', displayName: 'Enviados' };
    case 'DRAFT':
      return { category: 'drafts', displayName: 'Borradores' };
    case 'SPAM':
      return { category: 'spam', displayName: 'Spam' };
    case 'TRASH':
      return { category: 'trash', displayName: 'Papelera' };
    case 'IMPORTANT':
      return { category: 'other', displayName: 'Importantes' };
    case 'STARRED':
      return { category: 'other', displayName: 'Destacados' };
    case 'CATEGORY_PROMOTIONS':
      return { category: 'other', displayName: 'Promociones' };
    case 'CATEGORY_SOCIAL':
      return { category: 'other', displayName: 'Social' };
    case 'CATEGORY_UPDATES':
      return { category: 'other', displayName: 'Notificaciones' };
    default:
      return { category: 'other', displayName: name || id };
  }
}

interface GmailLabelSummary {
  id: string;
  name: string;
  type?: string;
  messagesTotal?: number;
  messagesUnread?: number;
}

export async function listGmailFolders(accountId: string): Promise<MailFolder[]> {
  const res = await gmailFetch<{ labels?: GmailLabelSummary[] }>(accountId, '/labels');
  const rawLabels = (res.labels || []).filter((l) => !['UNREAD', 'CHAT'].includes(l.id));

  const importantIds = new Set(['INBOX', 'SENT', 'DRAFT', 'SPAM', 'TRASH']);
  const selectedLabels = rawLabels.filter(
    (l) => importantIds.has(l.id) || l.type === 'user' || l.id.startsWith('CATEGORY_')
  );

  const detailed: MailFolder[] = [];
  const batchSize = 10;
  for (let i = 0; i < selectedLabels.length; i += batchSize) {
    const slice = selectedLabels.slice(i, i + batchSize);
    const items = await Promise.all(
      slice.map(async (lbl) => {
        try {
          const info = await gmailFetch<GmailLabelSummary>(
            accountId,
            `/labels/${encodeURIComponent(lbl.id)}`
          );
          const { category, displayName } = classifyGmailLabel(info.id, info.name);
          return {
            path: info.id,
            name: info.name,
            displayName,
            category,
            delimiter: '/',
            totalMessages: info.messagesTotal ?? 0,
            unreadMessages: info.messagesUnread ?? 0,
          } satisfies MailFolder;
        } catch {
          const { category, displayName } = classifyGmailLabel(lbl.id, lbl.name);
          return {
            path: lbl.id,
            name: lbl.name,
            displayName,
            category,
            delimiter: '/',
            totalMessages: 0,
            unreadMessages: 0,
          } satisfies MailFolder;
        }
      })
    );
    detailed.push(...items);
  }

  detailed.push({
    path: 'ALL_MAIL',
    name: 'ALL_MAIL',
    displayName: 'Todos los mensajes',
    category: 'archive',
    delimiter: '/',
    totalMessages: 0,
    unreadMessages: 0,
  });

  const order: Record<FolderCategory, number> = {
    inbox: 0,
    sent: 1,
    drafts: 2,
    archive: 3,
    spam: 4,
    trash: 5,
    other: 6,
  };

  detailed.sort((a, b) => {
    const diff = order[a.category] - order[b.category];
    if (diff !== 0) return diff;
    return a.displayName.localeCompare(b.displayName, 'es');
  });

  return detailed;
}

function formatGmailQueryDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}/${m}/${d}`;
}

function buildGmailSearchQuery(filters?: Partial<MailSearchFilters>): string {
  if (!filters) return '';
  const parts: string[] = [];
  const q = (filters.query || '').trim();

  if (q) {
    const escaped = q.includes(' ') ? `"${q.replace(/"/g, '')}"` : q;
    switch (filters.searchField) {
      case 'from':
        parts.push(`from:${escaped}`);
        break;
      case 'to':
        parts.push(`to:${escaped}`);
        break;
      case 'subject':
        parts.push(`subject:${escaped}`);
        break;
      default:
        parts.push(escaped);
        break;
    }
  }

  const now = new Date();
  if (filters.datePreset && filters.datePreset !== 'all') {
    if (filters.datePreset === 'today') {
      parts.push(`after:${formatGmailQueryDate(now)}`);
    } else if (filters.datePreset === '7d') {
      parts.push(`after:${formatGmailQueryDate(new Date(now.getTime() - 7 * 86400_000))}`);
    } else if (filters.datePreset === '30d') {
      parts.push(`after:${formatGmailQueryDate(new Date(now.getTime() - 30 * 86400_000))}`);
    } else if (filters.datePreset === 'year') {
      parts.push(`after:${now.getFullYear()}/01/01`);
    } else if (filters.datePreset === 'custom') {
      if (filters.dateFrom) parts.push(`after:${filters.dateFrom.replace(/-/g, '/')}`);
      if (filters.dateTo) {
        const end = new Date(filters.dateTo);
        end.setDate(end.getDate() + 1);
        parts.push(`before:${formatGmailQueryDate(end)}`);
      }
    }
  }

  if (filters.onlyWithAttachments) {
    parts.push('has:attachment');
  }

  const typeFilter: AttachmentTypeFilter = filters.attachmentType || 'all';
  if (typeFilter === 'pdf') parts.push('filename:pdf');
  else if (typeFilter === 'image') parts.push('(filename:png OR filename:jpg OR filename:jpeg OR filename:gif OR filename:webp)');
  else if (typeFilter === 'document') parts.push('(filename:doc OR filename:docx OR filename:xls OR filename:xlsx OR filename:ppt OR filename:pptx OR filename:txt OR filename:csv)');
  else if (typeFilter === 'archive') parts.push('(filename:zip OR filename:rar OR filename:7z)');

  return parts.join(' ');
}

function parseEmailHeaderList(headerVal?: string): EmailAddressInfo[] {
  if (!headerVal) return [];
  return headerVal
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const match = chunk.match(/^(?:"?([^"]*)"?\s)?<([^>]+)>$/);
      if (match) {
        return { name: (match[1] || '').trim(), address: match[2].trim() };
      }
      return { name: '', address: chunk };
    });
}

interface GmailPart {
  filename?: string;
  mimeType?: string;
  body?: { attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

function collectGmailPartAttachments(part: GmailPart | undefined, out: string[] = []): string[] {
  if (!part) return out;
  if (part.filename && part.filename.trim().length > 0 && part.body?.attachmentId) {
    out.push(part.filename.trim());
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      collectGmailPartAttachments(child, out);
    }
  }
  return out;
}

interface GmailMessageResource {
  id: string;
  labelIds?: string[];
  snippet?: string;
  sizeEstimate?: number;
  internalDate?: string;
  payload?: GmailPart & {
    headers?: Array<{ name: string; value: string }>;
  };
  raw?: string;
}

export async function fetchGmailMessages(
  accountId: string,
  accountLabel: string,
  folderPath: string,
  options: { page: number; pageSize: number; filters?: Partial<MailSearchFilters> }
): Promise<{ messages: MailMessageSummary[]; total: number; allMatchingUids: string[] }> {
  const q = buildGmailSearchQuery(options.filters);
  const params = new URLSearchParams({ maxResults: '500' });
  if (folderPath && folderPath !== 'ALL_MAIL') {
    params.set('labelIds', folderPath);
  }
  if (q) {
    params.set('q', q);
  }

  const listRes = await gmailFetch<{
    messages?: Array<{ id: string }>;
  }>(accountId, `/messages?${params.toString()}`);

  const allIds = (listRes.messages || []).map((m) => m.id);
  const total = allIds.length;
  if (total === 0) {
    return { messages: [], total: 0, allMatchingUids: [] };
  }

  const pageSize = Math.max(1, Math.min(100, options.pageSize));
  const page = Math.max(1, options.page);
  const start = (page - 1) * pageSize;
  const pageIds = allIds.slice(start, start + pageSize);

  const summaries: MailMessageSummary[] = [];
  const batchSize = 10;

  for (let i = 0; i < pageIds.length; i += batchSize) {
    const slice = pageIds.slice(i, i + batchSize);
    const items = await Promise.all(
      slice.map(async (msgId) => {
        const msg = await gmailFetch<GmailMessageResource>(
          accountId,
          `/messages/${encodeURIComponent(msgId)}?format=full`
        );
        const headers = new Map<string, string>();
        for (const h of msg.payload?.headers || []) {
          headers.set(h.name.toLowerCase(), h.value);
        }

        const attachmentNames = collectGmailPartAttachments(msg.payload);
        const dateHeader = headers.get('date');
        const isoDate = dateHeader
          ? new Date(dateHeader).toISOString()
          : msg.internalDate
          ? new Date(Number(msg.internalDate)).toISOString()
          : new Date().toISOString();

        return {
          uid: msg.id,
          accountId,
          accountLabel,
          folderPath,
          messageId: headers.get('message-id') || msg.id,
          subject: (headers.get('subject') || '').trim() || '(Sin asunto)',
          from: parseEmailHeaderList(headers.get('from')),
          to: parseEmailHeaderList(headers.get('to')),
          date: isoDate,
          preview: (msg.snippet || '').trim(),
          isRead: !(msg.labelIds || []).includes('UNREAD'),
          hasAttachments: attachmentNames.length > 0,
          attachmentCount: attachmentNames.length,
          attachmentNames,
          size: msg.sizeEstimate || 0,
        } satisfies MailMessageSummary;
      })
    );
    summaries.push(...items);
  }

  return { messages: summaries, total, allMatchingUids: allIds };
}

export async function listAllGmailMessageIds(
  accountId: string,
  folderPath: string,
  filters?: Partial<MailSearchFilters>
): Promise<string[]> {
  const q = buildGmailSearchQuery(filters);
  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({ maxResults: '500' });
    if (folderPath && folderPath !== 'ALL_MAIL') {
      params.set('labelIds', folderPath);
    }
    if (q) params.set('q', q);
    if (pageToken) params.set('pageToken', pageToken);

    const res = await gmailFetch<{
      messages?: Array<{ id: string }>;
      nextPageToken?: string;
    }>(accountId, `/messages?${params.toString()}`);

    for (const m of res.messages || []) {
      ids.push(m.id);
    }
    pageToken = res.nextPageToken;
  } while (pageToken && ids.length < 5000);

  return ids;
}

export async function fetchGmailRawEml(
  accountId: string,
  messageId: string
): Promise<{ raw: Buffer; isRead: boolean }> {
  const msg = await gmailFetch<GmailMessageResource>(
    accountId,
    `/messages/${encodeURIComponent(messageId)}?format=raw`
  );
  if (!msg.raw) {
    throw new Error('Google (Gmail API): No se pudo obtener el contenido RFC2822 del mensaje.');
  }
  return {
    raw: Buffer.from(msg.raw, 'base64url'),
    isRead: !(msg.labelIds || []).includes('UNREAD'),
  };
}

function normalizeParsedAddresses(addr?: AddressObject | AddressObject[]): EmailAddressInfo[] {
  if (!addr) return [];
  const list = Array.isArray(addr) ? addr : [addr];
  const out: EmailAddressInfo[] = [];
  for (const group of list) {
    for (const item of group.value || []) {
      out.push({
        name: (item.name || '').trim(),
        address: (item.address || '').trim(),
      });
    }
  }
  return out;
}

function resolveCidImagesAndSanitize(html: string, parsed: ParsedMail): string {
  let processed = html;
  for (const att of parsed.attachments || []) {
    if (att.contentId) {
      const cid = att.contentId.replace(/^<|>$/g, '');
      const dataUri = `data:${att.contentType};base64,${att.content.toString('base64')}`;
      processed = processed.split(`cid:${cid}`).join(dataUri);
    }
  }
  return processed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
}

export async function fetchGmailMessageDetail(
  accountId: string,
  accountLabel: string,
  folderPath: string,
  messageId: string
): Promise<MailMessageDetail> {
  const { raw, isRead } = await fetchGmailRawEml(accountId, messageId);
  const parsed = await simpleParser(raw);

  const html =
    typeof parsed.html === 'string'
      ? resolveCidImagesAndSanitize(parsed.html, parsed)
      : null;
  const text = parsed.text || null;

  const attachments: AttachmentMeta[] = (parsed.attachments || []).map((att, index) => ({
    index,
    filename: att.filename || `adjunto_${index + 1}`,
    contentType: att.contentType || 'application/octet-stream',
    size: att.size || att.content.length,
    contentId: att.contentId,
    inline: att.contentDisposition === 'inline' || Boolean(att.related),
  }));

  const downloadable = attachments.filter((a) => !a.inline || Boolean(a.filename));

  return {
    uid: messageId,
    accountId,
    accountLabel,
    folderPath,
    messageId: parsed.messageId || messageId,
    subject: (parsed.subject || '').trim() || '(Sin asunto)',
    from: normalizeParsedAddresses(parsed.from),
    to: normalizeParsedAddresses(parsed.to),
    cc: normalizeParsedAddresses(parsed.cc),
    replyTo: normalizeParsedAddresses(parsed.replyTo),
    date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
    preview: (text || '').replace(/\s+/g, ' ').trim().slice(0, 180),
    isRead,
    hasAttachments: downloadable.length > 0,
    attachmentCount: downloadable.length,
    attachmentNames: downloadable.map((a) => a.filename),
    size: raw.length,
    html,
    text,
    attachments,
  };
}

export async function fetchGmailAttachment(
  accountId: string,
  messageId: string,
  index: number
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  const { raw } = await fetchGmailRawEml(accountId, messageId);
  const parsed = await simpleParser(raw);
  const att = parsed.attachments?.[index];
  if (!att) {
    throw new Error('El archivo adjunto solicitado no existe.');
  }
  return {
    filename: sanitizePathSegment(att.filename || `adjunto_${index + 1}`),
    contentType: att.contentType || 'application/octet-stream',
    content: att.content,
  };
}

export async function setGmailReadState(
  accountId: string,
  messageId: string,
  read: boolean
): Promise<void> {
  await gmailFetch(accountId, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(
      read ? { removeLabelIds: ['UNREAD'] } : { addLabelIds: ['UNREAD'] }
    ),
  });
}
