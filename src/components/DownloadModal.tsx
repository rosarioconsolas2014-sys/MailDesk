import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  Package,
  X,
} from 'lucide-react';
import type {
  AccountInfo,
  BatchDownloadRequest,
  DownloadJobProgress,
  DownloadMode,
  DownloadOrganizationOptions,
  DownloadScope,
  MailSearchFilters,
} from '../../shared/types.ts';
import { mailApi } from '../services/api.ts';
import { formatBytes, triggerBrowserDownload } from '../utils/formatters.ts';
import {
  isLocalFolderPickerSupported,
  pickLocalDirectory,
  writeJobFilesToDirectory,
} from '../utils/localFolderWriter.ts';

interface DownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: AccountInfo | null;
  scope: DownloadScope;
  folderPath: string;
  folderDisplayName: string;
  selectedUids: string[];
  filters: MailSearchFilters;
  defaultOptions: DownloadOrganizationOptions;
  onDownloadComplete?: (job: DownloadJobProgress) => void;
}

const SCOPE_LABELS: Record<DownloadScope, string> = {
  single: 'Mensaje individual',
  selected: 'Mensajes seleccionados',
  folder: 'Toda la carpeta actual',
  search: 'Resultados de búsqueda',
  account: 'Toda la cuenta de correo',
};

export function DownloadModal({
  isOpen,
  onClose,
  account,
  scope,
  folderPath,
  folderDisplayName,
  selectedUids,
  filters,
  defaultOptions,
  onDownloadComplete,
}: DownloadModalProps) {
  const [options, setOptions] = useState<DownloadOrganizationOptions>(defaultOptions);
  const [localDirHandle, setLocalDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [localDirNotice, setLocalDirNotice] = useState<string | null>(null);
  const [job, setJob] = useState<DownloadJobProgress | null>(null);
  const [writingLocalProgress, setWritingLocalProgress] = useState<{
    done: number;
    total: number;
    current: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const pickerSupported = isLocalFolderPickerSupported();

  useEffect(() => {
    if (isOpen) {
      setOptions(defaultOptions);
      setJob(null);
      setError(null);
      setWritingLocalProgress(null);
      setLocalDirNotice(null);
    }
  }, [isOpen, defaultOptions]);

  useEffect(() => {
    if (!job || job.status !== 'running') return;

    const timer = window.setInterval(async () => {
      try {
        const updated = await mailApi.getJobProgress(job.jobId);
        setJob(updated);

        if (updated.status === 'completed') {
          window.clearInterval(timer);
          if (localDirHandle && updated.filesCreated.length > 0) {
            try {
              await writeJobFilesToDirectory(
                localDirHandle,
                updated.jobId,
                updated.filesCreated,
                (done, total, current) => {
                  setWritingLocalProgress({ done, total, current });
                }
              );
              setWritingLocalProgress(null);
            } catch {
              setLocalDirNotice(
                'No se pudo escribir directamente en la carpeta local; puedes descargar el paquete ZIP completo.'
              );
            }
          } else if (updated.zipReady && options.compressZip) {
            triggerBrowserDownload(mailApi.getJobZipUrl(updated.jobId), updated.zipFilename);
          }
          onDownloadComplete?.(updated);
        } else if (updated.status === 'error' || updated.status === 'cancelled') {
          window.clearInterval(timer);
          if (updated.error) setError(updated.error);
        }
      } catch (err) {
        window.clearInterval(timer);
        setError(err instanceof Error ? err.message : 'Error al consultar progreso.');
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [job, localDirHandle, options.compressZip, onDownloadComplete]);

  if (!isOpen || !account) return null;

  const handleChooseLocalFolder = async () => {
    setLocalDirNotice(null);
    const { handle, error: pickErr } = await pickLocalDirectory();
    if (handle) {
      setLocalDirHandle(handle);
    } else if (pickErr) {
      setLocalDirNotice(pickErr);
    }
  };

  const handleStart = async () => {
    setError(null);
    setStarting(true);
    try {
      const request: BatchDownloadRequest = {
        scope,
        accountId: account.id,
        folderPath,
        uids: selectedUids,
        filters,
        options,
      };
      const created = await mailApi.startBatchDownload(request);
      setJob(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la descarga.');
    } finally {
      setStarting(false);
    }
  };

  const handleCancelJob = async () => {
    if (!job) return;
    await mailApi.cancelJob(job.jobId);
  };

  const previewSegments = [
    options.baseFolderName.trim() || 'MailDesk',
    options.organizeByAccount ? `Cuenta_${account.provider}_${account.email}` : null,
    scope === 'account' ? 'Bandeja_Entrada / Enviados / ...' : folderDisplayName.replace(/\s+/g, '_'),
    options.organizeByDate ? '2026 / Diciembre' : null,
  ].filter(Boolean);

  const progressPct =
    job && job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-[#20242C] border border-[#DCE1EA] dark:border-[#343A46] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E2E6EE] dark:border-[#2E3440] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Package className="w-5 h-5 text-[#0067C0] dark:text-[#60B6FF]" />
            <div>
              <h2
                id="download-modal-title"
                className="font-display text-[16px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]"
              >
                Descargar y organizar correos
              </h2>
              <p className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2]">
                {SCOPE_LABELS[scope]} · {account.email}
                {scope === 'selected' ? ` (${selectedUids.length} mensajes)` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-[#6B7280] hover:bg-[#F3F5F9] dark:hover:bg-[#2C313C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {!job ? (
            <>
              {/* Destination & Local folder */}
              <div className="space-y-2.5">
                <label className="block text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                  1. Carpeta de destino
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] text-[#6B7280] dark:text-[#9CA3B2] mb-1">
                      Nombre de carpeta raíz
                    </label>
                    <input
                      type="text"
                      value={options.baseFolderName}
                      onChange={(e) =>
                        setOptions({ ...options, baseFolderName: e.target.value })
                      }
                      placeholder="MailDesk"
                      className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA] focus:outline-none focus:border-[#0067C0]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] text-[#6B7280] dark:text-[#9CA3B2] mb-1">
                      Carpeta local en tu equipo
                    </label>
                    <button
                      type="button"
                      onClick={handleChooseLocalFolder}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] bg-[#F8F9FC] dark:bg-[#252932] hover:bg-[#EEF1F6] dark:hover:bg-[#2D323D] text-[12.5px] text-[#1A1D24] dark:text-[#E5E9F0] cursor-pointer"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <FolderOpen className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
                        <span className="truncate">
                          {localDirHandle
                            ? `Carpeta: ${localDirHandle.name}`
                            : pickerSupported
                            ? 'Elegir carpeta local...'
                            : 'Paquete ZIP + Carpeta MailDesk'}
                        </span>
                      </span>
                    </button>
                  </div>
                </div>

                {localDirNotice && (
                  <p className="text-[12px] text-[#B45309] dark:text-[#FBBF24]">
                    {localDirNotice}
                  </p>
                )}
              </div>

              {/* Download Mode */}
              <div className="space-y-2">
                <label className="block text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                  2. Contenido a descargar
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        value: 'completo',
                        title: 'Mensajes completos',
                        desc: 'Archivo .eml y todos sus adjuntos',
                      },
                      {
                        value: 'solo_adjuntos',
                        title: 'Únicamente adjuntos',
                        desc: 'Extrae solo archivos adjuntos',
                      },
                      {
                        value: 'solo_eml',
                        title: 'Solo mensajes .eml',
                        desc: 'Correo original sin extraer adjuntos',
                      },
                    ] as Array<{ value: DownloadMode; title: string; desc: string }>
                  ).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setOptions({ ...options, mode: item.value })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        options.mode === item.value
                          ? 'bg-[#EEF4FB] border-[#0067C0] dark:bg-[#0067C0]/20 dark:border-[#4CC2FF]'
                          : 'bg-[#F8F9FC] dark:bg-[#252932] border-[#DCE1EA] dark:border-[#343A46]'
                      }`}
                    >
                      <div className="text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                        {item.title}
                      </div>
                      <div className="text-[11.5px] text-[#6B7280] dark:text-[#9CA3B2] mt-0.5">
                        {item.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Organization Rules */}
              <div className="space-y-2">
                <label className="block text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                  3. Organización automática en carpetas
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px]">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.createFoldersAuto}
                      onChange={(e) =>
                        setOptions({ ...options, createFoldersAuto: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Crear carpetas automáticamente
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.organizeByAccount}
                      onChange={(e) =>
                        setOptions({ ...options, organizeByAccount: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Organizar por cuenta
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.organizeByDate}
                      onChange={(e) =>
                        setOptions({ ...options, organizeByDate: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Organizar por año y mes
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.classifyAttachments}
                      onChange={(e) =>
                        setOptions({ ...options, classifyAttachments: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Clasificar adjuntos (Docs / Imágenes)
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.compressZip}
                      onChange={(e) =>
                        setOptions({ ...options, compressZip: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Comprimir descarga en archivo ZIP
                    </span>
                  </label>

                  <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={options.saveOnServerCopy}
                      onChange={(e) =>
                        setOptions({ ...options, saveOnServerCopy: e.target.checked })
                      }
                      className="rounded border-[#C5CEDB] text-[#0067C0]"
                    />
                    <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                      Indexar en Descargas y Carpetas
                    </span>
                  </label>
                </div>
              </div>

              {/* Resulting folder tree preview */}
              <div className="p-3.5 rounded-lg bg-[#F8F9FC] dark:bg-[#191C22] border border-[#E2E6EE] dark:border-[#2C313C] space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#6B7280] dark:text-[#8E96A8]">
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Estructura de carpetas resultante:</span>
                </div>
                <div className="font-mono text-[12px] text-[#1A1D24] dark:text-[#E5E9F0] space-y-0.5 pl-1">
                  {previewSegments.map((seg, idx) => (
                    <div
                      key={`${seg}-${idx}`}
                      style={{ paddingLeft: `${idx * 14}px` }}
                      className="flex items-center gap-1.5"
                    >
                      <Folder className="w-3.5 h-3.5 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
                      <span className="truncate">{seg}/</span>
                    </div>
                  ))}
                  {options.mode !== 'solo_adjuntos' && (
                    <div
                      style={{ paddingLeft: `${previewSegments.length * 14}px` }}
                      className="text-[#6B7280] dark:text-[#9CA3B2]"
                    >
                      asunto_del_mensaje.eml
                    </div>
                  )}
                  {options.mode !== 'solo_eml' && options.classifyAttachments && (
                    <div
                      style={{ paddingLeft: `${previewSegments.length * 14}px` }}
                      className="text-[#6B7280] dark:text-[#9CA3B2]"
                    >
                      Documentos/ · Imagenes/ · Adjuntos/
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Live Progress View */
            <div className="py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  {job.status === 'running' ? (
                    <Loader2 className="w-5 h-5 text-[#0067C0] animate-spin" />
                  ) : job.status === 'completed' ? (
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
                  ) : (
                    <X className="w-5 h-5 text-[#DC2626]" />
                  )}
                  <span className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                    {job.status === 'running'
                      ? 'Descargando mensajes...'
                      : job.status === 'completed'
                      ? 'Descarga completada'
                      : job.status === 'cancelled'
                      ? 'Descarga cancelada'
                      : 'Error en la descarga'}
                  </span>
                </div>
                <span className="text-[13px] font-mono tabular-nums text-[#525B6C] dark:text-[#9CA3B2]">
                  {job.processed} / {job.total || '?'} ({progressPct}%)
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-[#E5E9F0] dark:bg-[#2C313C] overflow-hidden">
                <div
                  className="h-full bg-[#0067C0] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-3 text-[12.5px]">
                <div className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46]">
                  <div className="text-[#6B7280] dark:text-[#9CA3B2]">Procesados</div>
                  <div className="font-semibold text-[15px] tabular-nums text-[#1A1D24] dark:text-[#F4F6FA] mt-0.5">
                    {job.succeeded}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46]">
                  <div className="text-[#6B7280] dark:text-[#9CA3B2]">Archivos creados</div>
                  <div className="font-semibold text-[15px] tabular-nums text-[#1A1D24] dark:text-[#F4F6FA] mt-0.5">
                    {job.filesCreated.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46]">
                  <div className="text-[#6B7280] dark:text-[#9CA3B2]">Tamaño total</div>
                  <div className="font-semibold text-[15px] tabular-nums text-[#1A1D24] dark:text-[#F4F6FA] mt-0.5">
                    {formatBytes(job.bytesWritten)}
                  </div>
                </div>
              </div>

              <div className="text-[12.5px] text-[#525B6C] dark:text-[#A0A8B8] truncate">
                {writingLocalProgress
                  ? `Guardando en carpeta local: ${writingLocalProgress.done}/${writingLocalProgress.total} (${writingLocalProgress.current})`
                  : `Actual: ${job.currentItem}`}
              </div>

              {job.status === 'completed' && job.zipReady && (
                <div className="pt-2 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      triggerBrowserDownload(mailApi.getJobZipUrl(job.jobId), job.zipFilename)
                    }
                    className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[13px] font-medium cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Descargar archivo ZIP ({job.zipFilename})</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] dark:bg-[#7F1D1D]/40 border border-[#FECACA] dark:border-[#991B1B] text-[12.5px] text-[#B91C1C] dark:text-[#FCA5A5]">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#FAFBFD] dark:bg-[#1B1E24] border-t border-[#E2E6EE] dark:border-[#2E3440] flex items-center justify-end gap-2">
          {!job ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-[13px] font-medium text-[#525B6C] dark:text-[#9CA3B2] hover:bg-[#EEF1F6] dark:hover:bg-[#282C35] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleStart}
                disabled={starting}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] disabled:opacity-50 text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{starting ? 'Iniciando...' : 'Iniciar descarga'}</span>
              </button>
            </>
          ) : job.status === 'running' ? (
            <button
              type="button"
              onClick={handleCancelJob}
              className="px-4 py-2 rounded-lg border border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEF2F2] text-[13px] font-medium cursor-pointer"
            >
              Detener descarga
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[13px] font-medium cursor-pointer"
            >
              Cerrar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
