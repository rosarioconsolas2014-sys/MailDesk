import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { AccountInfo, ExportTreeNode } from '../../shared/types.ts';
import { mailApi } from '../services/api.ts';
import { formatBytes, triggerBrowserDownload } from '../utils/formatters.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface DownloadsViewProps {
  activeAccount: AccountInfo | null;
  onStartFullAccountBackup: () => void;
  onStartFolderBackup: () => void;
}

function TreeNodeItem({ node, depth }: { node: ExportTreeNode; depth: number }) {
  const [expanded, setExpanded] = useState(depth < 2);

  if (node.type === 'directory') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          style={{ paddingLeft: `${depth * 18 + 12}px` }}
          className="w-full flex items-center gap-2 py-2 pr-3 hover:bg-[#F3F5F9] dark:hover:bg-[#252932] text-left text-[13px] text-[#1A1D24] dark:text-[#E5E9F0] transition-colors cursor-pointer"
        >
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
          )}
          {expanded ? (
            <FolderOpen className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
          ) : (
            <Folder className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
          )}
          <span className="font-medium truncate">{node.name}</span>
          <span className="text-[11.5px] text-[#6B7280] dark:text-[#8E96A8] tabular-nums ml-auto">
            {node.children?.length || 0} elementos
          </span>
        </button>

        {expanded &&
          node.children?.map((child) => (
            <TreeNodeItem key={child.relativePath} node={child} depth={depth + 1} />
          ))}
      </div>
    );
  }

  return (
    <div
      style={{ paddingLeft: `${depth * 18 + 30}px` }}
      className="flex items-center justify-between gap-3 py-1.5 pr-4 hover:bg-[#F8F9FC] dark:hover:bg-[#242832] text-[12.5px]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <FileText className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
        <span className="text-[#374151] dark:text-[#CBD2DF] truncate">{node.name}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="text-[11.5px] text-[#6B7280] dark:text-[#8E96A8] tabular-nums">
          {formatBytes(node.size || 0)}
        </span>
        <button
          type="button"
          onClick={() =>
            triggerBrowserDownload(mailApi.getExportFileUrl(node.relativePath), node.name)
          }
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#DCE1EA] dark:border-[#343A46] hover:border-[#0067C0] text-[11.5px] font-medium text-[#0067C0] dark:text-[#60B6FF] cursor-pointer"
        >
          <Download className="w-3 h-3" />
          <span>Descargar</span>
        </button>
      </div>
    </div>
  );
}

export function DownloadsView({
  activeAccount,
  onStartFullAccountBackup,
  onStartFolderBackup,
}: DownloadsViewProps) {
  const [tree, setTree] = useState<ExportTreeNode[]>([]);
  const [baseDir, setBaseDir] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const loadTree = async () => {
    setLoading(true);
    try {
      const res = await mailApi.getExportTree();
      setTree(res.tree);
      setBaseDir(res.baseDir);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTree();
  }, []);

  const handleClearExports = async () => {
    await mailApi.clearExports();
    setConfirmClearOpen(false);
    await loadTree();
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-[#F3F5F9] dark:bg-[#16181D]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              Descargas y organización en carpetas
            </h1>
            <p className="text-[13.5px] text-[#525B6C] dark:text-[#9CA3B2] mt-1">
              Explora los correos .eml y archivos adjuntos organizados automáticamente por cuenta,
              carpeta, año y mes.
            </p>
          </div>

          {activeAccount && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onStartFolderBackup}
                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] bg-white dark:bg-[#20242C] hover:bg-[#F8F9FC] dark:hover:bg-[#282C35] text-[13px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] cursor-pointer"
              >
                <Folder className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
                <span>Descargar carpeta actual</span>
              </button>

              <button
                type="button"
                onClick={onStartFullAccountBackup}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[13px] font-medium cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Respaldar toda la cuenta</span>
              </button>
            </div>
          )}
        </div>

        {/* Local Repository Explorer */}
        <div className="rounded-xl bg-white dark:bg-[#1E2128] border border-[#DCE1EA] dark:border-[#2C313C] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E6EE] dark:border-[#2C313C] flex flex-wrap items-center justify-between gap-3 bg-[#FAFBFD] dark:bg-[#22262E]">
            <div className="flex items-center gap-2 min-w-0">
              <HardDrive className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
              <span className="text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                Repositorio local de descargas
              </span>
              {baseDir && (
                <span className="text-[12px] font-mono text-[#6B7280] dark:text-[#8E96A8] truncate">
                  · {baseDir}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadTree}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] bg-white dark:bg-[#252932] text-[12px] font-medium text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F3F5F9] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Actualizar</span>
              </button>

              {tree.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] text-[12px] font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Vaciar descargas</span>
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-[#EFF2F7] dark:divide-[#282D37]">
            {tree.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FolderOpen className="w-10 h-10 text-[#9CA3B2] mx-auto" />
                <div className="text-[14px] font-medium text-[#1A1D24] dark:text-[#F4F6FA]">
                  Aún no hay archivos descargados en el repositorio local
                </div>
                <p className="text-[13px] text-[#6B7280] dark:text-[#9CA3B2] max-w-md mx-auto">
                  Cuando descargues un mensaje individual, seleccionados, una carpeta o una cuenta
                  completa con la opción de indexación activada, aparecerán aquí organizados en su
                  árbol de carpetas.
                </p>
              </div>
            ) : (
              tree.map((node) => (
                <TreeNodeItem key={node.relativePath} node={node} depth={0} />
              ))
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmClearOpen}
        title="Vaciar repositorio de descargas"
        description="Se eliminarán todas las carpetas y archivos descargados almacenados en el repositorio local de MailDesk. Esta acción no afecta tus correos en el servidor."
        confirmLabel="Vaciar todo"
        destructive
        onConfirm={handleClearExports}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
