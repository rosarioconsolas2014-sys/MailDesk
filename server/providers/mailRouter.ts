import type {
  MailFolder,
  MailMessageDetail,
  MailMessageSummary,
  MailSearchFilters,
} from '../../shared/types.ts';
import { accountStore } from '../accounts/accountStore.ts';
import {
  fetchImapAttachmentContent,
  fetchImapMessageDetail,
  fetchImapMessages,
  fetchRawEmlBuffer,
  listAllFolderUids,
  listImapFolders,
  setImapReadFlag,
  testImapConnection,
} from '../mail/imapClient.ts';
import {
  fetchGmailAttachment,
  fetchGmailMessageDetail,
  fetchGmailMessages,
  fetchGmailRawEml,
  listAllGmailMessageIds,
  listGmailFolders,
  setGmailReadState,
  testGmailAccountConnection,
} from './gmailProvider.ts';
import {
  fetchGraphAttachment,
  fetchGraphMessageDetail,
  fetchGraphMessages,
  fetchGraphRawEml,
  listAllGraphMessageIds,
  listGraphFolders,
  setGraphReadState,
  testMicrosoftAccountConnection,
} from './graphProvider.ts';

async function requireAccount(accountId: string) {
  const creds = await accountStore.getAccountCredentials(accountId);
  if (!creds) {
    throw new Error('Cuenta no encontrada o requiere reconexión.');
  }
  return creds;
}

export async function testSavedAccountConnection(
  accountId: string
): Promise<{ mailboxCount: number }> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return testGmailAccountConnection(accountId);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return testMicrosoftAccountConnection(accountId);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles; vuelve a conectar la cuenta.');
  }
  return testImapConnection({
    label: creds.info.label,
    provider: creds.info.provider,
    email: creds.info.email,
    imapHost: creds.info.imapHost,
    imapPort: creds.info.imapPort,
    tls: creds.info.tls,
    authType: creds.info.authType,
    secret: creds.secret,
  });
}

export async function listProviderFolders(accountId: string): Promise<MailFolder[]> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return listGmailFolders(accountId);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return listGraphFolders(accountId);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles; vuelve a conectar la cuenta.');
  }
  return listImapFolders(creds.info, creds.secret);
}

export async function fetchProviderMessages(
  accountId: string,
  folderPath: string,
  options: { page: number; pageSize: number; filters?: Partial<MailSearchFilters> }
): Promise<{ messages: MailMessageSummary[]; total: number; allMatchingUids: string[] }> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return fetchGmailMessages(accountId, creds.info.label, folderPath, options);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return fetchGraphMessages(accountId, creds.info.label, folderPath, options);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles; vuelve a conectar la cuenta.');
  }
  return fetchImapMessages(creds.info, creds.secret, folderPath, options);
}

export async function listAllProviderMessageIds(
  accountId: string,
  folderPath: string,
  filters?: Partial<MailSearchFilters>
): Promise<string[]> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return listAllGmailMessageIds(accountId, folderPath, filters);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return listAllGraphMessageIds(accountId, folderPath, filters);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles.');
  }
  return listAllFolderUids(creds.info, creds.secret, folderPath, filters);
}

export async function fetchProviderMessageDetail(
  accountId: string,
  folderPath: string,
  uid: string
): Promise<MailMessageDetail> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return fetchGmailMessageDetail(accountId, creds.info.label, folderPath, uid);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return fetchGraphMessageDetail(accountId, creds.info.label, folderPath, uid);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles.');
  }
  return fetchImapMessageDetail(creds.info, creds.secret, folderPath, uid);
}

export async function fetchProviderRawEml(
  accountId: string,
  folderPath: string,
  uid: string
): Promise<Buffer> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    const { raw } = await fetchGmailRawEml(accountId, uid);
    return raw;
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return fetchGraphRawEml(accountId, uid);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles.');
  }
  const { raw } = await fetchRawEmlBuffer(creds.info, creds.secret, folderPath, uid);
  return raw;
}

export async function fetchProviderAttachment(
  accountId: string,
  folderPath: string,
  uid: string,
  index: number
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    return fetchGmailAttachment(accountId, uid, index);
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    return fetchGraphAttachment(accountId, uid, index);
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles.');
  }
  return fetchImapAttachmentContent(creds.info, creds.secret, folderPath, uid, index);
}

export async function setProviderReadState(
  accountId: string,
  folderPath: string,
  uid: string,
  read: boolean
): Promise<void> {
  const creds = await requireAccount(accountId);
  if (creds.info.provider === 'gmail' && creds.oauth) {
    await setGmailReadState(accountId, uid, read);
    return;
  }
  if (creds.info.provider === 'outlook' && creds.oauth) {
    await setGraphReadState(accountId, uid, read);
    return;
  }
  if (!creds.secret) {
    throw new Error('Credenciales no disponibles.');
  }
  await setImapReadFlag(creds.info, creds.secret, folderPath, uid, read);
}
