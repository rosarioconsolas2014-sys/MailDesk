import {
  ChevronLeft,
  ChevronRight,
  Download,
  Mail,
  MailOpen,
  Paperclip,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { MailMessageSummary } from '../../shared/types.ts';
import { formatAddressShort, formatShortDate } from '../utils/formatters.ts';

interface MessageListProps {
  hasAccount: boolean;
  folderDisplayName: string;
  messages: MailMessageSummary[];
  totalMessages: number;
  page: number;
  pageSize: number;
  selectedMessageKey: string | null;
  checkedKeys: Set<string>;
  isLoading: boolean;
  error: string | null;
  onSelectMessage: (msg: MailMessageSummary) => void;
  onToggleCheck: (msg: MailMessageSummary) => void;
  onToggleSelectAllPage: () => void;
  onClearSelection: () => void;
  onDownloadSelected: () => void;
  onPageChange: (nextPage: number) => void;
  onRefresh: () => void;
  onOpenAddAccount: () => void;
  onResetFilters: () => void;
}

export function makeMessageKey(msg: Pick<MailMessageSummary, 'accountId' | 'folderPath' | 'uid'>): string {
  return `${msg.accountId}:${msg.folderPath}:${msg.uid}`;
}

export function MessageList({
  hasAccount,
  folderDisplayName,
  messages,
  totalMessages,
  page,
  pageSize,
  selectedMessageKey,
  checkedKeys,
  isLoading,
  error,
  onSelectMessage,
  onToggleCheck,
  onToggleSelectAllPage,
  onClearSelection,
  onDownloadSelected,
  onPageChange,
  onRefresh,
  onOpenAddAccount,
  onResetFilters,
}: MessageListProps) {
  const safeMessages = Array.isArray(messages) ? messages : [];
  const totalPages = Math.max(1, Math.ceil((totalMessages || 0) / pageSize));
  const allPageChecked =
    safeMessages.length > 0 && safeMessages.every((m) => checkedKeys.has(makeMessageKey(m)));
  const checkedCount = checkedKeys.size;

  if (!hasAccount) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-white dark:bg-[#1E2128]">
        <div className="max-w-md text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EEF4FB] dark:bg-[#0067C0]/20 text-[#0067C0] dark:text-[#60B6FF] flex items-center justify-center mx-auto">
            <Mail className="w-7 h-7" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#1A1D24] dark:text-[#F4F6FA] text-balance">
            Conecta tu primera cuenta de correo
          </h2>
          <p className="text-[14px] text-[#525B6C] dark:text-[#9CA3B2] leading-relaxed">
            Agrega una cuenta de Gmail, Outlook, Yahoo o cualquier proveedor compatible con IMAP
            para consultar tu bandeja, buscar correos y descargar mensajes y adjuntos organizados en
            carpetas.
          </p>
          <button
            type="button"
            onClick={onOpenAddAccount}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[13.5px] font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Agregar cuenta de correo</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full lg:w-[440px] xl:w-[480px] shrink-0 bg-white dark:bg-[#1E2128] border-r border-[#E2E6EE] dark:border-[#2C313C] flex flex-col h-full overflow-hidden">
      {/* List Header / Selection Action Bar */}
      <div className="px-3.5 py-2.5 border-b border-[#E2E6EE] dark:border-[#2C313C] flex items-center justify-between gap-2 bg-[#FAFBFD] dark:bg-[#22262E]">
        <div className="flex items-center gap-2.5 min-w-0">
          <input
            type="checkbox"
            checked={allPageChecked}
            onChange={onToggleSelectAllPage}
            disabled={safeMessages.length === 0}
            aria-label="Seleccionar todos los mensajes visibles"
            className="w-4 h-4 rounded border-[#C5CEDB] text-[#0067C0] focus:ring-[#0067C0] cursor-pointer"
          />

          {checkedCount > 0 ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[12.5px] font-semibold text-[#0067C0] dark:text-[#60B6FF] tabular-nums whitespace-nowrap">
                {checkedCount} seleccionados
              </span>
              <button
                type="button"
                onClick={onDownloadSelected}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0067C0] hover:bg-[#0058A6] text-white text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar seleccionados</span>
              </button>
              <button
                type="button"
                onClick={onClearSelection}
                className="text-[12px] text-[#6B7280] hover:text-[#1A1D24] dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                Limpiar
              </button>
            </div>
          ) : (
            <div className="flex items-baseline gap-2 min-w-0">
              <h2 className="font-display text-[14px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA] truncate">
                {folderDisplayName}
              </h2>
              <span className="text-[12px] text-[#6B7280] dark:text-[#8E96A8] tabular-nums shrink-0">
                {totalMessages} {totalMessages === 1 ? 'mensaje' : 'mensajes'}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          title="Sincronizar carpeta"
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] font-medium text-[#525B6C] dark:text-[#A0A8B8] hover:bg-[#EEF1F6] dark:hover:bg-[#2C313C] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Sincronizar</span>
        </button>
      </div>

      {/* Message Items */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#EFF2F7] dark:divide-[#282D37]">
        {error ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-[13px] text-[#DC2626] dark:text-[#F87171]">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="px-3.5 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] text-[12.5px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] cursor-pointer"
            >
              Reintentar sincronización
            </button>
          </div>
        ) : isLoading && safeMessages.length === 0 ? (
          <div className="p-3 space-y-2">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#242832] space-y-2 animate-pulse"
              >
                <div className="flex justify-between">
                  <div className="h-3.5 w-36 bg-[#E2E6EE] dark:bg-[#323744] rounded" />
                  <div className="h-3 w-12 bg-[#E2E6EE] dark:bg-[#323744] rounded" />
                </div>
                <div className="h-3.5 w-3/4 bg-[#E2E6EE] dark:bg-[#323744] rounded" />
                <div className="h-3 w-full bg-[#EAEEF5] dark:bg-[#2B303C] rounded" />
              </div>
            ))}
          </div>
        ) : safeMessages.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <MailOpen className="w-9 h-9 text-[#9CA3B2] mx-auto" />
            <div className="text-[14px] font-medium text-[#1A1D24] dark:text-[#F4F6FA]">
              No hay mensajes para mostrar
            </div>
            <p className="text-[12.5px] text-[#6B7280] dark:text-[#9CA3B2]">
              Esta carpeta está vacía o ningún correo coincide con tus filtros actuales.
            </p>
            <button
              type="button"
              onClick={onResetFilters}
              className="px-3.5 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] text-[12.5px] font-medium text-[#0067C0] dark:text-[#60B6FF] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] cursor-pointer"
            >
              Ver todos los mensajes
            </button>
          </div>
        ) : (
          safeMessages.map((msg) => {
            const key = makeMessageKey(msg);
            const isSelected = key === selectedMessageKey;
            const isChecked = checkedKeys.has(key);
            const senderText = formatAddressShort(msg.from);
            const recipientText = formatAddressShort(msg.to);
            const attachmentNames = Array.isArray(msg.attachmentNames) ? msg.attachmentNames : [];

            return (
              <div
                key={key}
                onClick={() => onSelectMessage(msg)}
                className={`group flex items-start gap-2.5 px-3.5 py-3 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#EEF4FB] dark:bg-[#0067C0]/20'
                    : isChecked
                    ? 'bg-[#F5F8FD] dark:bg-[#232A36]'
                    : 'hover:bg-[#F8F9FC] dark:hover:bg-[#242832]'
                }`}
              >
                <div
                  className="pt-1 shrink-0 flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => onToggleCheck(msg)}
                    aria-label={`Seleccionar ${msg.subject}`}
                    className="w-4 h-4 rounded border-[#C5CEDB] text-[#0067C0] focus:ring-[#0067C0] cursor-pointer"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  {/* Top row: Sender + Unread indicator + Date */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!msg.isRead && (
                        <span
                          title="No leído"
                          className="w-2 h-2 rounded-full bg-[#0067C0] dark:bg-[#4CC2FF] shrink-0"
                        />
                      )}
                      <span
                        className={`text-[13px] truncate ${
                          msg.isRead
                            ? 'font-medium text-[#374151] dark:text-[#CBD2DF]'
                            : 'font-bold text-[#111827] dark:text-white'
                        }`}
                      >
                        {senderText}
                      </span>
                    </div>

                    <span className="text-[11.5px] text-[#6B7280] dark:text-[#8E96A8] tabular-nums whitespace-nowrap shrink-0">
                      {formatShortDate(msg.date)}
                    </span>
                  </div>

                  {/* Subject */}
                  <div
                    className={`text-[13px] truncate ${
                      msg.isRead
                        ? 'font-normal text-[#1F2937] dark:text-[#E5E9F0]'
                        : 'font-semibold text-[#111827] dark:text-white'
                    }`}
                  >
                    {msg.subject}
                  </div>

                  {/* Recipient + Preview */}
                  <div className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2] truncate">
                    <span>Para: {recipientText}</span>
                    {msg.preview && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{msg.preview}</span>
                      </>
                    )}
                  </div>

                  {/* Clean unboxed attachment metadata */}
                  {msg.hasAttachments && (
                    <div className="flex items-center gap-1.5 text-[11.5px] text-[#0067C0] dark:text-[#60B6FF] pt-0.5">
                      <Paperclip className="w-3.5 h-3.5 shrink-0" />
                      <span className="tabular-nums truncate">
                        {msg.attachmentCount}{' '}
                        {msg.attachmentCount === 1 ? 'adjunto' : 'adjuntos'}
                        {attachmentNames.length > 0
                          ? ` · ${attachmentNames.slice(0, 2).join(', ')}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Footer */}
      {totalMessages > 0 && (
        <div className="px-3.5 py-2 border-t border-[#E2E6EE] dark:border-[#2C313C] bg-[#FAFBFD] dark:bg-[#22262E] flex items-center justify-between text-[12px] text-[#525B6C] dark:text-[#A0A8B8]">
          <span className="tabular-nums">
            Página {page} de {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => onPageChange(page - 1)}
              className="p-1.5 rounded-md hover:bg-[#EEF1F6] dark:hover:bg-[#2C313C] disabled:opacity-40 cursor-pointer"
              aria-label="Página anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages || isLoading}
              onClick={() => onPageChange(page + 1)}
              className="p-1.5 rounded-md hover:bg-[#EEF1F6] dark:hover:bg-[#2C313C] disabled:opacity-40 cursor-pointer"
              aria-label="Página siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
