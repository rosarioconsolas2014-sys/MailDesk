import type { AppSettings, EmailAddressInfo } from '../../shared/types.ts';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  if (sameYear) {
    return date.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
  }
  return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatFullDateTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('es-ES', {
    weekday: 'short',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatAddress(addr?: EmailAddressInfo): string {
  if (!addr) return 'Desconocido';
  if (addr.name && addr.address) return `${addr.name} <${addr.address}>`;
  return addr.name || addr.address || 'Desconocido';
}

export function formatAddressShort(list?: EmailAddressInfo[]): string {
  if (!list || list.length === 0) return 'Desconocido';
  const first = list[0];
  const label = first.name || first.address || 'Desconocido';
  if (list.length > 1) return `${label} +${list.length - 1}`;
  return label;
}

export function triggerBrowserDownload(url: string, filename?: string): void {
  const link = document.createElement('a');
  link.href = url;
  if (filename) link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

const SETTINGS_STORAGE_KEY = 'maildesk_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  syncIntervalMinutes: 5,
  messagesPerPage: 25,
  defaultDownloadOptions: {
    baseFolderName: 'MailDesk',
    organizeByAccount: true,
    organizeByDate: true,
    classifyAttachments: true,
    createFoldersAuto: true,
    mode: 'completo',
    compressZip: true,
    saveOnServerCopy: true,
  },
  notificationsEnabled: true,
  blockRemoteImages: false,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      defaultDownloadOptions: {
        ...DEFAULT_SETTINGS.defaultDownloadOptions,
        ...(parsed.defaultDownloadOptions || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}
