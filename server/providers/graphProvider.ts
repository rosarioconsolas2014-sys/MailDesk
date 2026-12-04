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
import { refreshMicrosoftToken } from '../auth/oauthManager.ts';
import { sanitizePathSegment } from '../security/crypto.ts';

const GRAPH_API_BASE = 'https://graph.microsoft.com/v1.0';

function formatGraphApiError(status: number, body: Record<string, unknown>): string {
  const errObj = (body.error || {}) as { code?: string; message?: string };
  const code = (errObj.code || '').toLowerCase();
  const msg = errObj.message || '';

  if (status === 401 || code === 'invalidauthenticationtoken') {
    return 'Microsoft (Graph API): El token de acceso venció o es inválido. Vuelve a conectar con Microsoft.';
  }
  if (status === 403 || code === 'erroraccessdenied') {
    return 'Microsoft (Graph API): Permisos insuficientes para consultar correos o adjuntos.';
  }
  if (code === 'mailboxnotenabledforrestapi' || code === 'mailboxnotinactivedb') {
    return 'Microsoft (Graph API): Este buzón no tiene habilitado el acceso por Microsoft Graph REST API.';
  }
  if (status === 429 || code === 'activitylimitreached') {
    return 'Microsoft (Graph API): Límite temporal de solicitudes alcanzado. Intenta nuevamente en unos segundos.';
  }
  if (status === 404) {
    return 'Microsoft (Graph API): El mensaje o carpeta solicitada no existe.';
  }
  return `Microsoft (Graph API): ${msg || `Error HTTP ${status}`}`;
}

async function getValidMicrosoftAccessToken(
  accountId: string,
  forceRefresh = false
): Promise<string> {
  const creds = await accountStore.getAccountCredentials(accountId);
  if (!creds?.oauth) {
    throw new Error('La cuenta de Outlook / Hotmail requiere autenticación OAuth2.');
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
      'El token de Microsoft expiró y requiere volver a autorizar con Microsoft.'
    );
    throw new Error(
      'Microsoft (Graph API): Tu sesión expiró. Vuelve a pulsar "Continuar con Microsoft".'
    );
  }

  try {
    const refreshed = await refreshMicrosoftToken(creds.oauth.refreshToken);
    await accountStore.updateOAuthTokens(accountId, refreshed);
    return refreshed.accessToken;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'No se pudo renovar el token de Microsoft.';
    await accountStore.updateSyncStatus(accountId, 'needs_reauth', message);
    throw new Error(message);
  }
}

async function graphFetch<T>(
  accountId: string,
  endpointPath: string,
  init?: RequestInit
): Promise<T> {
  let token = await getValidMicrosoftAccessToken(accountId, false);
  let res = await fetch(`${GRAPH_API_BASE}${endpointPath}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    token = await getValidMicrosoftAccessToken(accountId, true);
    res = await fetch(`${GRAPH_API_BASE}${endpointPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
  }

  if (res.status === 204) {
    return {} as T;
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(formatGraphApiError(res.status, data));
  }
  return data as T;
}

async function graphFetchRawBuffer(accountId: string, endpointPath: string): Promise<Buffer> {
  let token = await getValidMicrosoftAccessToken(accountId, false);
  let res = await fetch(`${GRAPH_API_BASE}${endpointPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) {
    token = await getValidMicrosoftAccessToken(accountId, true);
    res = await fetch(`${GRAPH_API_BASE}${endpointPath}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(formatGraphApiError(res.status, errBody));
  }

  const arrBuf = await res.arrayBuffer();
  return Buffer.from(arrBuf);
}

export async function verifyMicrosoftToken(accessToken: string): Promise<{
  email: string;
  displayName: string;
  mailboxCount: number;
}> {
  const meRes = await fetch(`${GRAPH_API_BASE}/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const meData = (await meRes.json().catch(() => ({}))) as {
    mail?: string;
    userPrincipalName?: string;
    displayName?: string;
  };
  if (!meRes.ok) {
    throw new Error(
      formatGraphApiError(meRes.status, meData as Record<string, unknown>)
    );
  }

  const foldersRes = await fetch(`${GRAPH_API_BASE}/me/mailFolders?$top=50`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const foldersData = (await foldersRes.json().catch(() => ({}))) as {
    value?: Array<{ id: string }>;
  };
  if (!foldersRes.ok) {
    throw new Error(
      formatGraphApiError(foldersRes.status, foldersData as Record<string, unknown>)
    );
  }

  // Verify real message list read permission
  const msgCheckRes = await fetch(
    `${GRAPH_API_BASE}/me/messages?$top=1&$select=id,subject,hasAttachments`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!msgCheckRes.ok) {
    const errData = (await msgCheckRes.json().catch(() => ({}))) as Record<string, unknown>;
    throw new Error(formatGraphApiError(msgCheckRes.status, errData));
  }

  const email = (meData.mail || meData.userPrincipalName || '').trim();
  if (!email) {
    throw new Error('Microsoft (Graph API): No se pudo obtener el correo de la cuenta.');
  }

  return {
    email,
    displayName: (meData.displayName || email).trim(),
    mailboxCount: foldersData.value?.length || 0,
  };
}

export async function testMicrosoftAccountConnection(
  accountId: string
): Promise<{ mailboxCount: number }> {
  const token = await getValidMicrosoftAccessToken(accountId, false);
  const verified = await verifyMicrosoftToken(token);
  return { mailboxCount: verified.mailboxCount };
}

function classifyGraphFolder(displayName: string): {
  category: FolderCategory;
  displayName: string;
} {
  const lower = displayName.trim().toLowerCase();
  if (lower === 'inbox' || lower === 'bandeja de entrada') {
    return { category: 'inbox', displayName: 'Bandeja de entrada' };
  }
  if (lower === 'sent items' || lower === 'elementos enviados' || lower === 'enviados') {
    return { category: 'sent', displayName: 'Enviados' };
  }
  if (lower === 'drafts' || lower === 'borradores') {
    return { category: 'drafts', displayName: 'Borradores' };
  }
  if (lower === 'archive' || lower === 'archivo' || lower === 'archivados') {
    return { category: 'archive', displayName: 'Archivados' };
  }
  if (lower === 'junk email' || lower === 'correo no deseado' || lower === 'spam') {
    return { category: 'spam', displayName: 'Spam' };
  }
  if (lower === 'deleted items' || lower === 'elementos eliminados' || lower === 'papelera') {
    return { category: 'trash', displayName: 'Papelera' };
  }
  return { category: 'other', displayName };
}

interface GraphMailFolder {
  id: string;
  displayName: string;
  totalItemCount?: number;
  unreadItemCount?: number;
}

export async function listGraphFolders(accountId: string): Promise<MailFolder[]> {
  const res = await graphFetch<{ value?: GraphMailFolder[] }>(
    accountId,
    '/me/mailFolders?$top=100'
  );

  const folders: MailFolder[] = (res.value || [])
    .filter(
      (f) => !['conversation history', 'outbox', 'sync issues'].includes(f.displayName.toLowerCase())
    )
    .map((f) => {
      const classified = classifyGraphFolder(f.displayName);
      return {
        path: f.id,
        name: f.displayName,
        displayName: classified.displayName,
        category: classified.category,
        delimiter: '/',
        totalMessages: f.totalItemCount ?? 0,
        unreadMessages: f.unreadItemCount ?? 0,
      };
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

  folders.sort((a, b) => {
    const diff = order[a.category] - order[b.category];
    if (diff !== 0) return diff;
    return a.displayName.localeCompare(b.displayName, 'es');
  });

  return folders;
}

interface GraphRecipient {
  emailAddress?: { name?: string; address?: string };
}

interface GraphAttachmentItem {
  id: string;
  name?: string;
  contentType?: string;
  size?: number;
  isInline?: boolean;
}

interface GraphMessageItem {
  id: string;
  subject?: string;
  bodyPreview?: string;
  receivedDateTime?: string;
  isRead?: boolean;
  hasAttachments?: boolean;
  internetMessageId?: string;
  from?: GraphRecipient;
  toRecipients?: GraphRecipient[];
  attachments?: GraphAttachmentItem[];
}

function mapGraphRecipients(list?: GraphRecipient[]): EmailAddressInfo[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => r.emailAddress?.address || r.emailAddress?.name)
    .map((r) => ({
      name: (r.emailAddress?.name || '').trim(),
      address: (r.emailAddress?.address || '').trim(),
    }));
}

function matchesGraphAttachmentType(
  attachments: GraphAttachmentItem[],
  filter: AttachmentTypeFilter
): boolean {
  if (filter === 'all') return true;
  return attachments.some((att) => {
    const name = (att.name || '').toLowerCase();
    const mime = (att.contentType || '').toLowerCase();
    if (filter === 'pdf') return mime === 'application/pdf' || name.endsWith('.pdf');
    if (filter === 'image') {
      return mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|heic)$/i.test(name);
    }
    if (filter === 'document') {
      return (
        /\.(docx?|xlsx?|pptx?|odt|ods|odp|txt|csv|rtf)$/i.test(name) ||
        mime.includes('word') ||
        mime.includes('excel') ||
        mime.includes('spreadsheet') ||
        mime.includes('presentation') ||
        mime.includes('officedocument')
      );
    }
    if (filter === 'archive') {
      return /\.(zip|rar|7z|tar|gz)$/i.test(name) || mime.includes('zip') || mime.includes('compressed');
    }
    return true;
  });
}

function getDateWindow(filters?: Partial<MailSearchFilters>): { start?: Date; end?: Date } {
  if (!filters?.datePreset || filters.datePreset === 'all') return {};
  const now = new Date();
  if (filters.datePreset === 'today') {
    return { start: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
  }
  if (filters.datePreset === '7d') {
    return { start: new Date(now.getTime() - 7 * 86400_000) };
  }
  if (filters.datePreset === '30d') {
    return { start: new Date(now.getTime() - 30 * 86400_000) };
  }
  if (filters.datePreset === 'year') {
    return { start: new Date(now.getFullYear(), 0, 1) };
  }
  if (filters.datePreset === 'custom') {
    const out: { start?: Date; end?: Date } = {};
    if (filters.dateFrom) out.start = new Date(filters.dateFrom);
    if (filters.dateTo) {
      const end = new Date(filters.dateTo);
      end.setDate(end.getDate() + 1);
      out.end = end;
    }
    return out;
  }
  return {};
}

export async function fetchGraphMessages(
  accountId: string,
  accountLabel: string,
  folderPath: string,
  options: { page: number; pageSize: number; filters?: Partial<MailSearchFilters> }
): Promise<{ messages: MailMessageSummary[]; total: number; allMatchingUids: string[] }> {
  const folderId = folderPath && folderPath !== 'INBOX' ? folderPath : 'inbox';
  const filters = options.filters;
  const q = (filters?.query || '').trim();
  const pageSize = Math.max(1, Math.min(100, options.pageSize));
  const page = Math.max(1, options.page);
  const { start, end } = getDateWindow(filters);

  const selectFields =
    'id,subject,bodyPreview,receivedDateTime,isRead,hasAttachments,internetMessageId,from,toRecipients';

  if (q) {
    let searchTerm = q.replace(/"/g, '');
    if (filters?.searchField === 'from') searchTerm = `from:${searchTerm}`;
    else if (filters?.searchField === 'to') searchTerm = `to:${searchTerm}`;
    else if (filters?.searchField === 'subject') searchTerm = `subject:${searchTerm}`;
    else if (filters?.searchField === 'body') searchTerm = `body:${searchTerm}`;

    const params = new URLSearchParams({
      $search: `"${searchTerm}"`,
      $top: '150',
      $select: selectFields,
      $expand: 'attachments($select=id,name,contentType,size,isInline)',
    });

    const res = await graphFetch<{ value?: GraphMessageItem[] }>(
      accountId,
      `/me/mailFolders/${encodeURIComponent(folderId)}/messages?${params.toString()}`,
      { headers: { ConsistencyLevel: 'eventual' } }
    );

    const filtered = (res.value || []).filter((item) => {
      const dt = item.receivedDateTime ? new Date(item.receivedDateTime) : null;
      if (start && dt && dt < start) return false;
      if (end && dt && dt >= end) return false;
      if (filters?.onlyWithAttachments && !item.hasAttachments) return false;
      if (
        filters?.attachmentType &&
        filters.attachmentType !== 'all' &&
        !matchesGraphAttachmentType(item.attachments || [], filters.attachmentType)
      ) {
        return false;
      }
      return true;
    });

    filtered.sort(
      (a, b) =>
        new Date(b.receivedDateTime || 0).getTime() -
        new Date(a.receivedDateTime || 0).getTime()
    );

    const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
    return {
      messages: slice.map((item) => mapGraphSummary(item, accountId, accountLabel, folderPath)),
      total: filtered.length,
      allMatchingUids: filtered.map((m) => m.id),
    };
  }

  const filterClauses: string[] = [];
  if (start) filterClauses.push(`receivedDateTime ge ${start.toISOString()}`);
  if (end) filterClauses.push(`receivedDateTime lt ${end.toISOString()}`);
  if (filters?.onlyWithAttachments || (filters?.attachmentType && filters.attachmentType !== 'all')) {
    filterClauses.push('hasAttachments eq true');
  }

  const needsTypeClientFilter =
    Boolean(filters?.attachmentType && filters.attachmentType !== 'all');

  const params = new URLSearchParams({
    $orderby: 'receivedDateTime desc',
    $top: needsTypeClientFilter ? '150' : String(pageSize),
    $skip: needsTypeClientFilter ? '0' : String((page - 1) * pageSize),
    $count: 'true',
    $select: selectFields,
    $expand: 'attachments($select=id,name,contentType,size,isInline)',
  });

  if (filterClauses.length > 0) {
    params.set('$filter', filterClauses.join(' and '));
  }

  const res = await graphFetch<{
    value?: GraphMessageItem[];
    '@odata.count'?: number;
  }>(
    accountId,
    `/me/mailFolders/${encodeURIComponent(folderId)}/messages?${params.toString()}`
  );

  let items = res.value || [];
  let total = res['@odata.count'] ?? items.length;

  if (needsTypeClientFilter) {
    items = items.filter((item) =>
      matchesGraphAttachmentType(item.attachments || [], filters!.attachmentType!)
    );
    total = items.length;
    items = items.slice((page - 1) * pageSize, page * pageSize);
  }

  return {
    messages: items.map((item) => mapGraphSummary(item, accountId, accountLabel, folderPath)),
    total,
    allMatchingUids: items.map((m) => m.id),
  };
}

function mapGraphSummary(
  item: GraphMessageItem,
  accountId: string,
  accountLabel: string,
  folderPath: string
): MailMessageSummary {
  const downloadableAtts = (item.attachments || []).filter((a) => !a.isInline || Boolean(a.name));
  const totalAttSize = (item.attachments || []).reduce((acc, a) => acc + (a.size || 0), 0);

  return {
    uid: item.id,
    accountId,
    accountLabel,
    folderPath,
    messageId: item.internetMessageId || item.id,
    subject: (item.subject || '').trim() || '(Sin asunto)',
    from: item.from ? mapGraphRecipients([item.from]) : [],
    to: mapGraphRecipients(item.toRecipients),
    date: item.receivedDateTime || new Date().toISOString(),
    preview: (item.bodyPreview || '').trim(),
    isRead: Boolean(item.isRead),
    hasAttachments: Boolean(item.hasAttachments) || downloadableAtts.length > 0,
    attachmentCount: downloadableAtts.length,
    attachmentNames: downloadableAtts.map((a) => a.name || 'adjunto'),
    size: totalAttSize,
  };
}

export async function listAllGraphMessageIds(
  accountId: string,
  folderPath: string,
  filters?: Partial<MailSearchFilters>
): Promise<string[]> {
  const res = await fetchGraphMessages(accountId, '', folderPath, {
    page: 1,
    pageSize: 100,
    filters,
  });
  if (!filters?.query && res.total > res.allMatchingUids.length) {
    const folderId = folderPath && folderPath !== 'INBOX' ? folderPath : 'inbox';
    const ids: string[] = [];
    let nextUrl: string | undefined = `/me/mailFolders/${encodeURIComponent(
      folderId
    )}/messages?$select=id&$top=200&$orderby=receivedDateTime desc`;

    while (nextUrl && ids.length < 5000) {
      const pageRes: { value?: Array<{ id: string }>; '@odata.nextLink'?: string } =
        await graphFetch(accountId, nextUrl);
      for (const item of pageRes.value || []) ids.push(item.id);
      const rawNext = pageRes['@odata.nextLink'];
      nextUrl = rawNext ? rawNext.replace(GRAPH_API_BASE, '') : undefined;
    }
    return ids;
  }
  return res.allMatchingUids;
}

export async function fetchGraphRawEml(
  accountId: string,
  messageId: string
): Promise<Buffer> {
  return graphFetchRawBuffer(
    accountId,
    `/me/messages/${encodeURIComponent(messageId)}/$value`
  );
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

export async function fetchGraphMessageDetail(
  accountId: string,
  accountLabel: string,
  folderPath: string,
  messageId: string
): Promise<MailMessageDetail> {
  const meta = await graphFetch<{ isRead?: boolean }>(
    accountId,
    `/me/messages/${encodeURIComponent(messageId)}?$select=isRead`
  );
  const raw = await fetchGraphRawEml(accountId, messageId);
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
    isRead: Boolean(meta.isRead),
    hasAttachments: downloadable.length > 0,
    attachmentCount: downloadable.length,
    attachmentNames: downloadable.map((a) => a.filename),
    size: raw.length,
    html,
    text,
    attachments,
  };
}

export async function fetchGraphAttachment(
  accountId: string,
  messageId: string,
  index: number
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  const raw = await fetchGraphRawEml(accountId, messageId);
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

export async function setGraphReadState(
  accountId: string,
  messageId: string,
  read: boolean
): Promise<void> {
  await graphFetch(accountId, `/me/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isRead: read }),
  });
}
