export type EmailProvider = 'gmail' | 'outlook' | 'yahoo' | 'imap';

export type AuthType = 'password' | 'oauth2';

export interface AccountInput {
  label: string;
  provider: EmailProvider;
  email: string;
  imapHost: string;
  imapPort: number;
  tls: boolean;
  authType: AuthType;
  secret: string;
}

export interface OAuthAccountTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope?: string;
}

export interface AccountInfo {
  id: string;
  label: string;
  provider: EmailProvider;
  email: string;
  imapHost: string;
  imapPort: number;
  tls: boolean;
  authType: AuthType;
  createdAt: string;
  lastSyncedAt: string | null;
  status: 'connected' | 'error' | 'needs_reauth';
  lastError?: string | null;
  hasRefreshToken?: boolean;
  tokenExpiresAt?: number | null;
}

export type FolderCategory =
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'archive'
  | 'spam'
  | 'trash'
  | 'other';

export interface MailFolder {
  path: string;
  name: string;
  displayName: string;
  category: FolderCategory;
  delimiter: string;
  totalMessages: number;
  unreadMessages: number;
  specialUse?: string;
}

export interface EmailAddressInfo {
  name: string;
  address: string;
}

export interface AttachmentMeta {
  index: number;
  filename: string;
  contentType: string;
  size: number;
  contentId?: string;
  inline: boolean;
}

export interface MailMessageSummary {
  uid: string;
  accountId: string;
  accountLabel: string;
  folderPath: string;
  messageId: string;
  subject: string;
  from: EmailAddressInfo[];
  to: EmailAddressInfo[];
  date: string;
  preview: string;
  isRead: boolean;
  hasAttachments: boolean;
  attachmentCount: number;
  attachmentNames: string[];
  size: number;
}

export interface MailMessageDetail extends MailMessageSummary {
  cc: EmailAddressInfo[];
  replyTo: EmailAddressInfo[];
  html: string | null;
  text: string | null;
  attachments: AttachmentMeta[];
}

export type SearchField = 'all' | 'from' | 'to' | 'subject' | 'body';
export type AttachmentTypeFilter = 'all' | 'pdf' | 'image' | 'document' | 'archive';
export type DatePreset = 'all' | 'today' | '7d' | '30d' | 'year' | 'custom';

export interface MailSearchFilters {
  query: string;
  searchField: SearchField;
  datePreset: DatePreset;
  dateFrom?: string;
  dateTo?: string;
  onlyWithAttachments: boolean;
  attachmentType: AttachmentTypeFilter;
  accountScope: 'current' | 'all';
}

export type DownloadMode = 'completo' | 'solo_adjuntos' | 'solo_eml';
export type DownloadScope = 'single' | 'selected' | 'folder' | 'search' | 'account';

export interface DownloadOrganizationOptions {
  baseFolderName: string;
  organizeByAccount: boolean;
  organizeByDate: boolean;
  classifyAttachments: boolean;
  createFoldersAuto: boolean;
  mode: DownloadMode;
  compressZip: boolean;
  saveOnServerCopy: boolean;
}

export interface BatchDownloadRequest {
  scope: DownloadScope;
  accountId: string;
  folderPath?: string;
  uids?: string[];
  filters?: MailSearchFilters;
  options: DownloadOrganizationOptions;
}

export interface DownloadJobProgress {
  jobId: string;
  status: 'running' | 'completed' | 'error' | 'cancelled';
  scope: DownloadScope;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  bytesWritten: number;
  currentItem: string;
  zipReady: boolean;
  zipFilename: string;
  filesCreated: string[];
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface ExportTreeNode {
  name: string;
  relativePath: string;
  type: 'directory' | 'file';
  size?: number;
  modifiedAt?: string;
  children?: ExportTreeNode[];
}

export interface AppSettings {
  theme: 'light' | 'dark';
  syncIntervalMinutes: 0 | 1 | 5 | 15 | 30;
  messagesPerPage: 15 | 25 | 50 | 100;
  defaultDownloadOptions: DownloadOrganizationOptions;
  notificationsEnabled: boolean;
  blockRemoteImages: boolean;
}
