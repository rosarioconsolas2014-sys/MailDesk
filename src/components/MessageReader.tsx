import { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowLeft,
  Download,
  Eye,
  FileArchive,
  FileText,
  FolderDown,
  Image as ImageIcon,
  Mail,
  MailOpen,
  Paperclip,
  Shield,
} from 'lucide-react';
import type { AttachmentMeta, MailMessageDetail } from '../../shared/types.ts';
import { mailApi } from '../services/api.ts';
import {
  formatAddress,
  formatBytes,
  formatFullDateTime,
  triggerBrowserDownload,
} from '../utils/formatters.ts';

interface MessageReaderProps {
  message: MailMessageDetail | null;
  isLoading: boolean;
  error: string | null;
  blockRemoteImages: boolean;
  onDownloadPackage: (message: MailMessageDetail) => void;
  onToggleRead: (message: MailMessageDetail) => void;
  onBackToList?: () => void;
}

function getAttachmentIcon(att: AttachmentMeta) {
  const mime = att.contentType.toLowerCase();
  const name = att.filename.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(name)) {
    return ImageIcon;
  }
  if (mime.includes('zip') || /\.(zip|rar|7z|tar|gz)$/i.test(name)) {
    return FileArchive;
  }
  return FileText;
}

export function MessageReader({
  message,
  isLoading,
  error,
  blockRemoteImages,
  onDownloadPackage,
  onToggleRead,
  onBackToList,
}: MessageReaderProps) {
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');
  const [allowRemoteForMessageId, setAllowRemoteForMessageId] = useState<string | null>(null);

  const allowRemote =
    !blockRemoteImages ||
    (message !== null && allowRemoteForMessageId === `${message.accountId}:${message.uid}`);

  const { sanitizedSrcDoc, blockedRemoteCount } = useMemo(() => {
    if (!message?.html) {
      return { sanitizedSrcDoc: '', blockedRemoteCount: 0 };
    }

    let remoteImagesDetected = 0;
    const clean = DOMPurify.sanitize(message.html, {
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
      ALLOW_DATA_ATTR: false,
    });

    let processedHtml = clean;
    if (!allowRemote) {
      processedHtml = clean.replace(
        /(<img\b[^>]*?\bsrc\s*=\s*["'])(https?:\/\/[^"']+)(["'][^>]*>)/gi,
        (_match, p1, _url, p3) => {
          remoteImagesDetected += 1;
          return `${p1}data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7${p3}`;
        }
      );
    }

    const doc = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body {
    margin: 0;
    padding: 16px 20px;
    font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 14px;
    line-height: 1.6;
    color: #1A1D24;
    background: #FFFFFF;
    word-wrap: break-word;
  }
  img { max-width: 100%; height: auto; }
  a { color: #0067C0; }
  pre { white-space: pre-wrap; font-family: "JetBrains Mono", monospace; font-size: 13px; }
  blockquote { border-left: 2px solid #D1D5DB; margin: 12px 0; padding-left: 12px; color: #4B5563; }
</style>
</head>
<body>${processedHtml}</body>
</html>`;

    return { sanitizedSrcDoc: doc, blockedRemoteCount: remoteImagesDetected };
  }, [message, allowRemote]);

  if (isLoading) {
    return (
      <div className="flex-1 bg-white dark:bg-[#1E2128] p-8 space-y-5">
        <div className="h-6 w-2/3 bg-[#E5E9F0] dark:bg-[#2C313C] rounded animate-pulse" />
        <div className="h-4 w-1/2 bg-[#EEF1F6] dark:bg-[#262A34] rounded animate-pulse" />
        <div className="h-px bg-[#E2E6EE] dark:bg-[#2C313C]" />
        <div className="space-y-3">
          <div className="h-4 w-full bg-[#F3F5F9] dark:bg-[#242832] rounded animate-pulse" />
          <div className="h-4 w-5/6 bg-[#F3F5F9] dark:bg-[#242832] rounded animate-pulse" />
          <div className="h-4 w-4/6 bg-[#F3F5F9] dark:bg-[#242832] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 bg-white dark:bg-[#1E2128] flex items-center justify-center p-8">
        <div className="text-center max-w-md space-y-2">
          <p className="text-[14px] font-medium text-[#DC2626] dark:text-[#F87171]">{error}</p>
        </div>
      </div>
    );
  }

  if (!message) {
    return (
      <div className="flex-1 bg-[#FAFBFD] dark:bg-[#191C22] flex items-center justify-center p-8">
        <div className="text-center max-w-sm space-y-2.5">
          <Mail className="w-10 h-10 text-[#9CA3B2] mx-auto" />
          <h3 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
            Selecciona un correo para leerlo
          </h3>
          <p className="text-[13px] text-[#6B7280] dark:text-[#9CA3B2]">
            Aquí podrás visualizar el mensaje completo, ver imágenes incrustadas y descargar el
            archivo .eml o sus adjuntos.
          </p>
        </div>
      </div>
    );
  }

  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  const downloadableAttachments = attachments.filter(
    (att) => !att.inline || Boolean(att.filename)
  );

  const effectiveMode =
    viewMode === 'html' && message.html ? 'html' : 'text';

  return (
    <div className="flex-1 bg-white dark:bg-[#1E2128] flex flex-col h-full overflow-hidden">
      {/* Header & Action Bar */}
      <div className="px-6 py-4 border-b border-[#E2E6EE] dark:border-[#2C313C] space-y-3 shrink-0">
        {onBackToList && (
          <button
            type="button"
            onClick={onBackToList}
            className="lg:hidden inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#0067C0] dark:text-[#60B6FF] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver a la lista</span>
          </button>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="font-display text-[18px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA] leading-snug text-balance">
            {message.subject}
          </h1>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleRead(message)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] text-[12.5px] font-medium text-[#374151] dark:text-[#D1D5DB] transition-colors cursor-pointer"
            >
              {message.isRead ? (
                <>
                  <Mail className="w-3.5 h-3.5" />
                  <span>Marcar no leído</span>
                </>
              ) : (
                <>
                  <MailOpen className="w-3.5 h-3.5" />
                  <span>Marcar leído</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  mailApi.getSingleEmlUrl(
                    message.accountId,
                    message.folderPath,
                    message.uid,
                    message.subject
                  ),
                  `${message.subject}.eml`
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] text-[12.5px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0067C0] dark:text-[#60B6FF]" />
              <span>Descargar .eml</span>
            </button>

            <button
              type="button"
              onClick={() => onDownloadPackage(message)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[12.5px] font-medium transition-colors cursor-pointer"
            >
              <FolderDown className="w-3.5 h-3.5" />
              <span>Descargar completo</span>
            </button>
          </div>
        </div>

        {/* Metadata block */}
        <div className="space-y-1 text-[13px] text-[#4B5563] dark:text-[#A0A8B8]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <span className="font-medium text-[#1A1D24] dark:text-[#F4F6FA]">De: </span>
              <span>{(message.from || []).map(formatAddress).join(', ') || 'Desconocido'}</span>
            </div>
            <span className="text-[12px] text-[#6B7280] dark:text-[#8E96A8] tabular-nums">
              {formatFullDateTime(message.date)} · {formatBytes(message.size)}
            </span>
          </div>

          <div>
            <span className="font-medium text-[#1A1D24] dark:text-[#F4F6FA]">Para: </span>
            <span>{(message.to || []).map(formatAddress).join(', ') || '—'}</span>
          </div>

          {Array.isArray(message.cc) && message.cc.length > 0 && (
            <div>
              <span className="font-medium text-[#1A1D24] dark:text-[#F4F6FA]">CC: </span>
              <span>{message.cc.map(formatAddress).join(', ')}</span>
            </div>
          )}
        </div>

        {/* View switcher + privacy notice */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {message.html && (
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F3F5F9] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[12px]">
              <button
                type="button"
                onClick={() => setViewMode('html')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  effectiveMode === 'html'
                    ? 'bg-white dark:bg-[#313744] text-[#1A1D24] dark:text-white shadow-2xs'
                    : 'text-[#6B7280] dark:text-[#9CA3B2]'
                }`}
              >
                Vista enriquecida
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  effectiveMode === 'text'
                    ? 'bg-white dark:bg-[#313744] text-[#1A1D24] dark:text-white shadow-2xs'
                    : 'text-[#6B7280] dark:text-[#9CA3B2]'
                }`}
              >
                Texto plano
              </button>
            </div>
          )}

          {blockedRemoteCount > 0 && !allowRemote && (
            <div className="flex items-center gap-2 text-[12px] text-[#92400E] dark:text-[#FBBF24] bg-[#FEF3C7]/70 dark:bg-[#78350F]/30 px-3 py-1 rounded-lg">
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Imágenes externas bloqueadas por privacidad ({blockedRemoteCount})</span>
              <button
                type="button"
                onClick={() =>
                  setAllowRemoteForMessageId(`${message.accountId}:${message.uid}`)
                }
                className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span>Mostrar</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Attachments Bar */}
      {downloadableAttachments.length > 0 && (
        <div className="px-6 py-3 bg-[#F8F9FC] dark:bg-[#22262E] border-b border-[#E2E6EE] dark:border-[#2C313C] shrink-0">
          <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA] mb-2">
            <Paperclip className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
            <span className="tabular-nums">
              Archivos adjuntos ({downloadableAttachments.length})
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {downloadableAttachments.map((att) => {
              const Icon = getAttachmentIcon(att);
              return (
                <button
                  key={`${att.index}-${att.filename}`}
                  type="button"
                  onClick={() =>
                    triggerBrowserDownload(
                      mailApi.getAttachmentUrl(
                        message.accountId,
                        message.folderPath,
                        message.uid,
                        att.index
                      ),
                      att.filename
                    )
                  }
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white dark:bg-[#282C36] border border-[#DCE1EA] dark:border-[#343A46] hover:border-[#0067C0] text-left transition-colors group cursor-pointer max-w-[260px]"
                >
                  <Icon className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[#1A1D24] dark:text-[#F4F6FA] truncate">
                      {att.filename}
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-[#9CA3B2] tabular-nums">
                      {formatBytes(att.size)}
                    </div>
                  </div>
                  <Download className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#0067C0] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Body Content */}
      <div className="flex-1 overflow-y-auto bg-white dark:bg-[#1E2128]">
        {effectiveMode === 'html' && message.html ? (
          <iframe
            title={message.subject}
            srcDoc={sanitizedSrcDoc}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            className="w-full h-full min-h-[420px] border-0 bg-white"
          />
        ) : (
          <pre className="p-6 text-[13.5px] leading-relaxed text-[#1A1D24] dark:text-[#E5E9F0] whitespace-pre-wrap font-sans">
            {message.text || '(Este correo no contiene texto sin formato.)'}
          </pre>
        )}
      </div>
    </div>
  );
}
