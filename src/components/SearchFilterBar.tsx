import { Download, Filter, Paperclip, Search, X } from 'lucide-react';
import type {
  AttachmentTypeFilter,
  DatePreset,
  MailSearchFilters,
  SearchField,
} from '../../shared/types.ts';

interface SearchFilterBarProps {
  filters: MailSearchFilters;
  onChangeFilters: (next: MailSearchFilters) => void;
  onSubmitSearch: () => void;
  onResetFilters: () => void;
  onDownloadSearchResults: () => void;
  hasMultipleAccounts: boolean;
  disabled?: boolean;
}

export function SearchFilterBar({
  filters,
  onChangeFilters,
  onSubmitSearch,
  onResetFilters,
  onDownloadSearchResults,
  hasMultipleAccounts,
  disabled,
}: SearchFilterBarProps) {
  const hasActiveFilters =
    filters.query.trim().length > 0 ||
    filters.datePreset !== 'all' ||
    filters.onlyWithAttachments ||
    filters.attachmentType !== 'all' ||
    filters.accountScope === 'all';

  return (
    <div className="px-4 py-3 bg-white dark:bg-[#1E2128] border-b border-[#E2E6EE] dark:border-[#2C313C] space-y-2.5">
      {/* Primary search row */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <div className="flex-1 min-w-[240px] flex items-center bg-[#F3F5F9] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] focus-within:border-[#0067C0] focus-within:bg-white dark:focus-within:bg-[#1E2128] rounded-lg px-3 py-1.5 transition-colors">
          <Search className="w-4 h-4 text-[#6B7280] shrink-0 mr-2" />
          <input
            type="text"
            value={filters.query}
            disabled={disabled}
            onChange={(e) => onChangeFilters({ ...filters, query: e.target.value })}
            placeholder="Buscar por remitente, destinatario, asunto o contenido..."
            className="w-full bg-transparent text-[13px] text-[#1A1D24] dark:text-[#F4F6FA] placeholder-[#8A94A6] focus:outline-none"
          />
          {filters.query && (
            <button
              type="button"
              onClick={() => onChangeFilters({ ...filters, query: '' })}
              aria-label="Limpiar búsqueda"
              className="p-0.5 text-[#6B7280] hover:text-[#1A1D24] dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Campo de búsqueda"
          value={filters.searchField}
          disabled={disabled}
          onChange={(e) =>
            onChangeFilters({ ...filters, searchField: e.target.value as SearchField })
          }
          className="px-3 py-2 rounded-lg bg-[#F3F5F9] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[12.5px] text-[#1A1D24] dark:text-[#E5E9F0] focus:outline-none focus:border-[#0067C0]"
        >
          <option value="all">En todo el correo</option>
          <option value="from">Remitente</option>
          <option value="to">Destinatario</option>
          <option value="subject">Asunto</option>
          <option value="body">Contenido</option>
        </select>

        <button
          type="submit"
          disabled={disabled}
          className="px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] disabled:opacity-50 text-white text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Buscar
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onDownloadSearchResults}
          title="Descargar todos los correos que coinciden con la búsqueda actual"
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] bg-white dark:bg-[#252932] hover:bg-[#F3F5F9] dark:hover:bg-[#2E333E] disabled:opacity-50 text-[12.5px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#0067C0] dark:text-[#60B6FF]" />
          <span>Descargar búsqueda</span>
        </button>
      </form>

      {/* Filters row */}
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="flex items-center gap-1 text-[#6B7280] dark:text-[#9CA3B2] mr-1">
          <Filter className="w-3.5 h-3.5" />
          <span>Filtros:</span>
        </span>

        {/* Period filter */}
        <select
          aria-label="Período de fecha"
          value={filters.datePreset}
          disabled={disabled}
          onChange={(e) =>
            onChangeFilters({ ...filters, datePreset: e.target.value as DatePreset })
          }
          className="px-2.5 py-1.5 rounded-md bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] focus:outline-none focus:border-[#0067C0]"
        >
          <option value="all">Cualquier fecha</option>
          <option value="today">Hoy</option>
          <option value="7d">Últimos 7 días</option>
          <option value="30d">Últimos 30 días</option>
          <option value="year">Este año</option>
          <option value="custom">Rango personalizado</option>
        </select>

        {filters.datePreset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={filters.dateFrom || ''}
              onChange={(e) => onChangeFilters({ ...filters, dateFrom: e.target.value })}
              className="px-2 py-1 rounded-md bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] text-[12px]"
            />
            <span className="text-[#6B7280]">a</span>
            <input
              type="date"
              value={filters.dateTo || ''}
              onChange={(e) => onChangeFilters({ ...filters, dateTo: e.target.value })}
              className="px-2 py-1 rounded-md bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] text-[12px]"
            />
          </div>
        )}

        {/* Attachments toggle */}
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onChangeFilters({
              ...filters,
              onlyWithAttachments: !filters.onlyWithAttachments,
            })
          }
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border transition-colors cursor-pointer ${
            filters.onlyWithAttachments
              ? 'bg-[#EEF4FB] border-[#0067C0]/40 text-[#0067C0] dark:bg-[#0067C0]/20 dark:text-[#60B6FF]'
              : 'bg-[#F8F9FC] dark:bg-[#252932] border-[#E2E6EE] dark:border-[#343A46] text-[#4B5563] dark:text-[#CBD2DF]'
          }`}
        >
          <Paperclip className="w-3.5 h-3.5" />
          <span>Con adjuntos</span>
        </button>

        {/* File type filter */}
        <select
          aria-label="Tipo de archivo adjunto"
          value={filters.attachmentType}
          disabled={disabled}
          onChange={(e) =>
            onChangeFilters({
              ...filters,
              attachmentType: e.target.value as AttachmentTypeFilter,
            })
          }
          className="px-2.5 py-1.5 rounded-md bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] focus:outline-none focus:border-[#0067C0]"
        >
          <option value="all">Todos los archivos</option>
          <option value="pdf">Documentos PDF</option>
          <option value="image">Imágenes</option>
          <option value="document">Office / Texto</option>
          <option value="archive">Comprimidos (ZIP/RAR)</option>
        </select>

        {hasMultipleAccounts && (
          <select
            aria-label="Alcance de cuenta"
            value={filters.accountScope}
            disabled={disabled}
            onChange={(e) =>
              onChangeFilters({
                ...filters,
                accountScope: e.target.value as 'current' | 'all',
              })
            }
            className="px-2.5 py-1.5 rounded-md bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] text-[#374151] dark:text-[#D1D5DB] focus:outline-none focus:border-[#0067C0]"
          >
            <option value="current">Cuenta actual</option>
            <option value="all">Todas las cuentas</option>
          </select>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="px-2 py-1 text-[12px] font-medium text-[#0067C0] dark:text-[#60B6FF] hover:underline cursor-pointer"
          >
            Restablecer filtros
          </button>
        )}
      </div>
    </div>
  );
}
