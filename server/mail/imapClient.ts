import { ImapFlow, type FetchMessageObject, type MessageStructureObject } from 'imapflow';
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import type {
  AccountInfo,
  AccountInput,
  AttachmentMeta,
  AttachmentTypeFilter,
  EmailAddressInfo,
  FolderCategory,
  MailFolder,
  MailMessageDetail,
  MailMessageSummary,
  MailSearchFilters,
} from '../../shared/types.ts';
import { assertSafeImapHost, sanitizePathSegment } from '../security/crypto.ts';

function formatImapError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { responseText?: string; code?: string; responseStatus?: string })?.responseText || '';
  const combined = `${msg} ${code}`.toLowerCase();

  if (
    combined.includes('authenticationfailed') ||
    combined.includes('invalid credentials') ||
    combined.includes('login failed') ||
    combined.includes('eauth') ||
    combined.includes('application-specific password') ||
    combined.includes('invalid password')
  ) {
    return 'Credenciales IMAP rechazadas por el servidor. Para Yahoo, utiliza una contraseña de aplicación; para otros proveedores IMAP, verifica usuario y contraseña.';
  }
  if (combined.includes('enotfound') || combined.includes('eai_again')) {
    return 'No se encontró el servidor IMAP especificado. Verifica el nombre del host.';
  }
  if (combined.includes('etimedout') || combined.includes('timeout')) {
    return 'Tiempo de espera agotado al conectar con el servidor IMAP. Verifica el puerto y la conectividad.';
  }
  if (combined.includes('econnrefused')) {
    return 'Conexión rechazada por el servidor IMAP. Comprueba el puerto (habitualmente 993 con SSL/TLS).';
  }
  if (combined.includes('certificate') || combined.includes('tls') || combined.includes('ssl')) {
    return 'Error en el certificado TLS/SSL del servidor IMAP. Verifica la configuración de cifrado.';
  }
  return msg || 'Error desconocido al comunicarse con el servidor IMAP.';
}

async function createImapClient(
  host: string,
  port: number,
  tls: boolean,
  email: string,
  authType: 'password' | 'oauth2',
  secret: string
): Promise<ImapFlow> {
  await assertSafeImapHost(host, port);

  return new ImapFlow({
    host: host.trim(),
    port: Number(port),
    secure: Boolean(tls),
    auth:
      authType === 'oauth2'
        ? { user: email.trim(), accessToken: secret }
        : { user: email.trim(), pass: secret },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });
}

export async function testImapConnection(input: AccountInput): Promise<{ mailboxCount: number }> {
  const client = await createImapClient(
    input.imapHost,
    input.imapPort,
    input.tls,
    input.email,
    input.authType,
    input.secret
  );

  try {
    await client.connect();
    const list = await client.list();
    return { mailboxCount: list.length };
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

function classifyFolder(pathStr: string, nameStr: string, specialUse?: string): { category: FolderCategory; displayName: string } {
  const su = (specialUse || '').toLowerCase();
  const lower = pathStr.toLowerCase();
  const nameLower = nameStr.toLowerCase();

  if (su === '\\inbox' || lower === 'inbox') {
    return { category: 'inbox', displayName: 'Bandeja de entrada' };
  }
  if (su === '\\sent' || lower.includes('sent') || nameLower.includes('enviado')) {
    return { category: 'sent', displayName: 'Enviados' };
  }
  if (su === '\\drafts' || lower.includes('draft') || nameLower.includes('borrador')) {
    return { category: 'drafts', displayName: 'Borradores' };
  }
  if (su === '\\archive' || lower.includes('archive') || nameLower.includes('archivad')) {
    return { category: 'archive', displayName: 'Archivados' };
  }
  if (su === '\\junk' || lower.includes('spam') || lower.includes('junk') || nameLower.includes('correo no deseado')) {
    return { category: 'spam', displayName: 'Spam' };
  }
  if (su === '\\trash' || lower.includes('trash') || lower.includes('deleted') || nameLower.includes('papelera') || nameLower.includes('eliminad')) {
    return { category: 'trash', displayName: 'Papelera' };
  }
  if (su === '\\all' || lower.includes('all mail') || lower.includes('todos')) {
    return { category: 'other', displayName: 'Todos los mensajes' };
  }
  return { category: 'other', displayName: nameStr || pathStr };
}

export async function listImapFolders(account: AccountInfo, secret: string): Promise<MailFolder[]> {
  const client = await createImapClient(
    account.imapHost,
    account.imapPort,
    account.tls,
    account.email,
    account.authType,
    secret
  );

  try {
    await client.connect();
    const rawList = await client.list();
    const folders: MailFolder[] = [];

    for (const box of rawList) {
      // Skip non-selectable container-only folders (e.g. [Gmail] namespace root)
      if (box.flags?.has('\\Noselect')) {
        continue;
      }

      let totalMessages = 0;
      let unreadMessages = 0;
      try {
        const status = await client.status(box.path, { messages: true, unseen: true });
        if (status) {
          totalMessages = status.messages ?? 0;
          unreadMessages = status.unseen ?? 0;
        }
      } catch {
        // Some virtual folders deny STATUS
      }

      const { category, displayName } = classifyFolder(box.path, box.name, box.specialUse);
      folders.push({
        path: box.path,
        name: box.name,
        displayName,
        category,
        delimiter: box.delimiter || '/',
        totalMessages,
        unreadMessages,
        specialUse: box.specialUse,
      });
    }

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
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

interface ExtractedAttachmentInfo {
  filename: string;
  contentType: string;
}

function collectAttachmentsFromStructure(
  node: MessageStructureObject | undefined,
  acc: ExtractedAttachmentInfo[] = []
): ExtractedAttachmentInfo[] {
  if (!node) return acc;

  const disposition = (node.disposition || '').toLowerCase();
  const filename =
    node.dispositionParameters?.filename ||
    node.parameters?.name ||
    '';
  const type = (node.type || '').toLowerCase();

  if (
    filename &&
    (disposition === 'attachment' ||
      (disposition !== 'inline' && !type.startsWith('text/')) ||
      (disposition === 'inline' && !type.startsWith('text/') && !node.id))
  ) {
    acc.push({ filename, contentType: type || 'application/octet-stream' });
  } else if (disposition === 'attachment' && !type.startsWith('multipart/')) {
    acc.push({
      filename: filename || `adjunto_${acc.length + 1}`,
      contentType: type || 'application/octet-stream',
    });
  }

  if (Array.isArray(node.childNodes)) {
    for (const child of node.childNodes) {
      collectAttachmentsFromStructure(child, acc);
    }
  }
  return acc;
}

function findFirstTextPart(node: MessageStructureObject | undefined): { part: string; isHtml: boolean } | null {
  if (!node) return null;
  const type = (node.type || '').toLowerCase();
  if (type === 'text/plain' && node.part && node.disposition !== 'attachment') {
    return { part: node.part, isHtml: false };
  }
  if (Array.isArray(node.childNodes)) {
    for (const child of node.childNodes) {
      const found = findFirstTextPart(child);
      if (found && !found.isHtml) return found;
    }
    for (const child of node.childNodes) {
      const found = findFirstTextPart(child);
      if (found) return found;
    }
  }
  if (type === 'text/html' && node.part && node.disposition !== 'attachment') {
    return { part: node.part, isHtml: true };
  }
  return null;
}

function matchesAttachmentType(attachments: ExtractedAttachmentInfo[], filter: AttachmentTypeFilter): boolean {
  if (filter === 'all') return true;
  return attachments.some((att) => {
    const name = att.filename.toLowerCase();
    const mime = att.contentType.toLowerCase();
    if (filter === 'pdf') {
      return mime === 'application/pdf' || name.endsWith('.pdf');
    }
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
      return /\.(zip|rar|7z|tar|gz|bz2)$/i.test(name) || mime.includes('zip') || mime.includes('compressed');
    }
    return true;
  });
}

function buildImapSearchQuery(filters?: Partial<MailSearchFilters>): Record<string, unknown> {
  if (!filters) return { all: true };

  const query: Record<string, unknown> = {};
  const q = (filters.query || '').trim();

  if (q) {
    switch (filters.searchField) {
      case 'from':
        query.from = q;
        break;
      case 'to':
        query.to = q;
        break;
      case 'subject':
        query.subject = q;
        break;
      case 'body':
        query.body = q;
        break;
      default:
        query.or = [{ from: q }, { to: q }, { subject: q }, { body: q }];
        break;
    }
  }

  const now = new Date();
  if (filters.datePreset && filters.datePreset !== 'all') {
    if (filters.datePreset === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      query.since = start;
    } else if (filters.datePreset === '7d') {
      query.since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (filters.datePreset === '30d') {
      query.since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    } else if (filters.datePreset === 'year') {
      query.since = new Date(now.getFullYear(), 0, 1);
    } else if (filters.datePreset === 'custom') {
      if (filters.dateFrom) {
        query.since = new Date(filters.dateFrom);
      }
      if (filters.dateTo) {
        const end = new Date(filters.dateTo);
        end.setDate(end.getDate() + 1);
        query.before = end;
      }
    }
  }

  if (Object.keys(query).length === 0) {
    query.all = true;
  }
  return query;
}

function mapEnvelopeAddresses(list?: Array<{ name?: string; address?: string }>): EmailAddressInfo[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item.address || item.name)
    .map((item) => ({
      name: (item.name || '').trim(),
      address: (item.address || '').trim(),
    }));
}

function cleanPreviewText(raw: string, isHtml: boolean): string {
  let text = raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  if (isHtml) {
    text = text
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ');
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

export interface FetchMessagesResult {
  messages: MailMessageSummary[];
  total: number;
  allMatchingUids: string[];
}

export async function fetchImapMessages(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  options: {
    page: number;
    pageSize: number;
    filters?: Partial<MailSearchFilters>;
  }
): Promise<FetchMessagesResult> {
  const client = await createImapClient(
    account.imapHost,
    account.imapPort,
    account.tls,
    account.email,
    account.authType,
    secret
  );

  try {
    await client.connect();
    const lock = await client.getMailboxLock(folderPath);
    try {
      const searchObj = buildImapSearchQuery(options.filters);
      const rawUids = await client.search(searchObj, { uid: true });
      const uidList = Array.isArray(rawUids) ? [...rawUids].sort((a, b) => b - a) : [];

      if (uidList.length === 0) {
        return { messages: [], total: 0, allMatchingUids: [] };
      }

      const needsAttachmentFilter =
        Boolean(options.filters?.onlyWithAttachments) ||
        (options.filters?.attachmentType && options.filters.attachmentType !== 'all');

      let filteredUids = uidList;

      if (needsAttachmentFilter) {
        // Inspect recent 300 messages for attachment filters so queries remain responsive
        const scanUids = uidList.slice(0, 300);
        const matched: number[] = [];
        for await (const msg of client.fetch(scanUids, { uid: true, bodyStructure: true }, { uid: true })) {
          const atts = collectAttachmentsFromStructure(msg.bodyStructure);
          const hasAny = atts.length > 0;
          if (options.filters?.onlyWithAttachments && !hasAny) continue;
          if (
            options.filters?.attachmentType &&
            options.filters.attachmentType !== 'all' &&
            !matchesAttachmentType(atts, options.filters.attachmentType)
          ) {
            continue;
          }
          matched.push(msg.uid);
        }
        filteredUids = matched.sort((a, b) => b - a);
      }

      const total = filteredUids.length;
      if (total === 0) {
        return { messages: [], total: 0, allMatchingUids: [] };
      }

      const pageSize = Math.max(1, Math.min(100, options.pageSize));
      const page = Math.max(1, options.page);
      const start = (page - 1) * pageSize;
      const pageUids = filteredUids.slice(start, start + pageSize);

      if (pageUids.length === 0) {
        return {
          messages: [],
          total,
          allMatchingUids: filteredUids.map((u) => String(u)),
        };
      }

      const fetchedMap = new Map<number, FetchMessageObject>();
      for await (const msg of client.fetch(
        pageUids,
        { uid: true, flags: true, envelope: true, bodyStructure: true, size: true },
        { uid: true }
      )) {
        fetchedMap.set(msg.uid, msg);
      }

      // Deduplicate by UID and messageId
      const seenKeys = new Set<string>();
      const summaries: MailMessageSummary[] = [];

      for (const uid of pageUids) {
        const msg = fetchedMap.get(uid);
        if (!msg) continue;

        const messageId = msg.envelope?.messageId || `uid-${uid}`;
        const dedupKey = `${account.id}:${folderPath}:${uid}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const atts = collectAttachmentsFromStructure(msg.bodyStructure);
        let preview = '';

        // Fetch lightweight preview snippet from the primary text part
        const textPart = findFirstTextPart(msg.bodyStructure);
        if (textPart) {
          try {
            const downloaded = await client.download(String(uid), textPart.part, {
              uid: true,
              maxBytes: 2048,
            });
            if (downloaded?.content) {
              const chunks: Buffer[] = [];
              for await (const chunk of downloaded.content) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              preview = cleanPreviewText(Buffer.concat(chunks).toString('utf8'), textPart.isHtml);
            }
          } catch {
            preview = '';
          }
        }

        summaries.push({
          uid: String(msg.uid),
          accountId: account.id,
          accountLabel: account.label,
          folderPath,
          messageId,
          subject: (msg.envelope?.subject || '').trim() || '(Sin asunto)',
          from: mapEnvelopeAddresses(msg.envelope?.from),
          to: mapEnvelopeAddresses(msg.envelope?.to),
          date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : new Date().toISOString(),
          preview,
          isRead: msg.flags ? msg.flags.has('\\Seen') : false,
          hasAttachments: atts.length > 0,
          attachmentCount: atts.length,
          attachmentNames: atts.map((a) => a.filename),
          size: msg.size || 0,
        });
      }

      return {
        messages: summaries,
        total,
        allMatchingUids: filteredUids.map((u) => String(u)),
      };
    } finally {
      lock.release();
    }
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

export async function listAllFolderUids(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  filters?: Partial<MailSearchFilters>
): Promise<string[]> {
  const result = await fetchImapMessages(account, secret, folderPath, {
    page: 1,
    pageSize: 1,
    filters,
  });
  return result.allMatchingUids;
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
  if (parsed.attachments && parsed.attachments.length > 0) {
    for (const att of parsed.attachments) {
      if (att.contentId) {
        const cid = att.contentId.replace(/^<|>$/g, '');
        const dataUri = `data:${att.contentType};base64,${att.content.toString('base64')}`;
        processed = processed.split(`cid:${cid}`).join(dataUri);
      }
    }
  }
  // Defense-in-depth strip of scripts; DOMPurify runs in the browser as well
  processed = processed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '');
  return processed;
}

export async function fetchRawEmlBuffer(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  uid: string
): Promise<{ raw: Buffer; isRead: boolean }> {
  const client = await createImapClient(
    account.imapHost,
    account.imapPort,
    account.tls,
    account.email,
    account.authType,
    secret
  );

  try {
    await client.connect();
    const lock = await client.getMailboxLock(folderPath);
    try {
      const msg = await client.fetchOne(String(uid), { source: true, flags: true }, { uid: true });
      if (!msg || !msg.source) {
        throw new Error('No se encontró el mensaje solicitado en el servidor.');
      }
      return {
        raw: msg.source,
        isRead: msg.flags ? msg.flags.has('\\Seen') : false,
      };
    } finally {
      lock.release();
    }
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

export async function fetchImapMessageDetail(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  uid: string
): Promise<MailMessageDetail> {
  const { raw, isRead } = await fetchRawEmlBuffer(account, secret, folderPath, uid);
  const parsed = await simpleParser(raw);

  const html = typeof parsed.html === 'string' ? resolveCidImagesAndSanitize(parsed.html, parsed) : null;
  const text = parsed.text || null;

  const attachments: AttachmentMeta[] = (parsed.attachments || []).map((att, index) => ({
    index,
    filename: att.filename || `adjunto_${index + 1}`,
    contentType: att.contentType || 'application/octet-stream',
    size: att.size || att.content.length,
    contentId: att.contentId,
    inline: att.contentDisposition === 'inline' || Boolean(att.related),
  }));

  const downloadableAttachments = attachments.filter((a) => !a.inline || Boolean(a.filename));

  return {
    uid: String(uid),
    accountId: account.id,
    accountLabel: account.label,
    folderPath,
    messageId: parsed.messageId || `uid-${uid}`,
    subject: (parsed.subject || '').trim() || '(Sin asunto)',
    from: normalizeParsedAddresses(parsed.from),
    to: normalizeParsedAddresses(parsed.to),
    cc: normalizeParsedAddresses(parsed.cc),
    replyTo: normalizeParsedAddresses(parsed.replyTo),
    date: parsed.date ? parsed.date.toISOString() : new Date().toISOString(),
    preview: (text || '').replace(/\s+/g, ' ').trim().slice(0, 180),
    isRead,
    hasAttachments: downloadableAttachments.length > 0,
    attachmentCount: downloadableAttachments.length,
    attachmentNames: downloadableAttachments.map((a) => a.filename),
    size: raw.length,
    html,
    text,
    attachments,
  };
}

export async function fetchImapAttachmentContent(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  uid: string,
  attachmentIndex: number
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  const { raw } = await fetchRawEmlBuffer(account, secret, folderPath, uid);
  const parsed = await simpleParser(raw);
  const att = parsed.attachments?.[attachmentIndex];
  if (!att) {
    throw new Error('El archivo adjunto solicitado no existe.');
  }
  return {
    filename: sanitizePathSegment(att.filename || `adjunto_${attachmentIndex + 1}`),
    contentType: att.contentType || 'application/octet-stream',
    content: att.content,
  };
}

export async function setImapReadFlag(
  account: AccountInfo,
  secret: string,
  folderPath: string,
  uid: string,
  read: boolean
): Promise<void> {
  const client = await createImapClient(
    account.imapHost,
    account.imapPort,
    account.tls,
    account.email,
    account.authType,
    secret
  );

  try {
    await client.connect();
    const lock = await client.getMailboxLock(folderPath);
    try {
      if (read) {
        await client.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      } else {
        await client.messageFlagsRemove(String(uid), ['\\Seen'], { uid: true });
      }
    } finally {
      lock.release();
    }
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

export async function withImapSession<T>(
  account: AccountInfo,
  secret: string,
  fn: (client: ImapFlow) => Promise<T>
): Promise<T> {
  const client = await createImapClient(
    account.imapHost,
    account.imapPort,
    account.tls,
    account.email,
    account.authType,
    secret
  );
  try {
    await client.connect();
    return await fn(client);
  } catch (err) {
    throw new Error(formatImapError(err));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}
