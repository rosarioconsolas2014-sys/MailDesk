import { useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderDown,
  Inbox,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type { AccountInfo, FolderCategory, MailFolder } from '../../shared/types.ts';

interface SidebarProps {
  accounts: AccountInfo[];
  activeAccountId: string | null;
  onSelectAccount: (id: string) => void;
  onOpenAddAccount: () => void;
  onRemoveAccount: (account: AccountInfo) => void;
  folders: MailFolder[];
  activeFolderPath: string;
  onSelectFolder: (folderPath: string) => void;
  isLoadingFolders: boolean;
  onDownloadFolder: () => void;
  onDownloadAccount: () => void;
}

function getFolderIcon(category: FolderCategory) {
  switch (category) {
    case 'inbox':
      return Inbox;
    case 'sent':
      return Send;
    case 'drafts':
      return FileText;
    case 'archive':
      return Archive;
    case 'spam':
      return ShieldAlert;
    case 'trash':
      return Trash2;
    default:
      return Folder;
  }
}

function getProviderLabel(provider: AccountInfo['provider']): string {
  switch (provider) {
    case 'gmail':
      return 'Gmail';
    case 'outlook':
      return 'Outlook';
    case 'yahoo':
      return 'Yahoo';
    default:
      return 'IMAP';
  }
}

export function Sidebar({
  accounts,
  activeAccountId,
  onSelectAccount,
  onOpenAddAccount,
  onRemoveAccount,
  folders,
  activeFolderPath,
  onSelectFolder,
  isLoadingFolders,
  onDownloadFolder,
  onDownloadAccount,
}: SidebarProps) {
  const [showAllFolders, setShowAllFolders] = useState(true);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || null;
  const primaryFolders = folders.filter((f) => f.category !== 'other');
  const providerFolders = folders.filter((f) => f.category === 'other');

  return (
    <aside className="w-[264px] shrink-0 bg-[#F8F9FC] dark:bg-[#1B1E24] border-r border-[#E2E6EE] dark:border-[#2C313C] flex flex-col h-full overflow-hidden select-none">
      {/* Account Switcher */}
      <div className="p-3.5 border-b border-[#E2E6EE] dark:border-[#2C313C]">
        <div className="text-[11px] font-medium text-[#6B7280] dark:text-[#8E96A8] mb-2 px-1">
          Cuenta activa
        </div>

        {accounts.length === 0 ? (
          <button
            type="button"
            onClick={onOpenAddAccount}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-[#C5CEDB] dark:border-[#3A4150] text-[13px] font-medium text-[#0067C0] dark:text-[#60B6FF] hover:bg-white dark:hover:bg-[#232730] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Conectar correo</span>
          </button>
        ) : (
          <div className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-white dark:bg-[#232730] border border-[#DCE1EA] dark:border-[#313744] hover:border-[#0067C0]/50 transition-colors text-left cursor-pointer"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
                  <span className="text-[13px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA] truncate">
                    {activeAccount?.label}
                  </span>
                </div>
                <div className="text-[11px] text-[#6B7280] dark:text-[#9CA3B2] truncate mt-0.5">
                  {getProviderLabel(activeAccount?.provider || 'imap')} · {activeAccount?.email}
                </div>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-[#6B7280] shrink-0 transition-transform ${
                  accountMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {accountMenuOpen && (
              <div className="mt-1.5 rounded-lg bg-white dark:bg-[#232730] border border-[#DCE1EA] dark:border-[#313744] shadow-lg py-1.5 z-30">
                {accounts.map((acc) => {
                  const isActive = acc.id === activeAccountId;
                  return (
                    <div
                      key={acc.id}
                      className={`flex items-center justify-between gap-1 px-2.5 py-1.5 text-[12px] ${
                        isActive
                          ? 'bg-[#EEF4FB] dark:bg-[#0067C0]/20 text-[#0067C0] dark:text-[#60B6FF]'
                          : 'text-[#374151] dark:text-[#D1D5DB] hover:bg-[#F3F5F9] dark:hover:bg-[#2A2F3A]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAccount(acc.id);
                          setAccountMenuOpen(false);
                        }}
                        className="flex-1 text-left min-w-0 cursor-pointer"
                      >
                        <div className="font-medium truncate">{acc.label}</div>
                        <div className="text-[11px] opacity-75 truncate">{acc.email}</div>
                      </button>
                      <button
                        type="button"
                        title={`Desconectar ${acc.email}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAccountMenuOpen(false);
                          onRemoveAccount(acc);
                        }}
                        className="p-1.5 rounded-md text-[#6B7280] hover:text-[#DC2626] hover:bg-[#FEE2E2]/60 dark:hover:bg-[#7F1D1D]/40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
                <div className="border-t border-[#E5E7EB] dark:border-[#313744] mt-1 pt-1 px-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenAddAccount();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[12px] font-medium text-[#0067C0] dark:text-[#60B6FF] hover:bg-[#EEF4FB] dark:hover:bg-[#0067C0]/15 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agregar otra cuenta</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Folders Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
        <div>
          <div className="px-2.5 mb-1.5 text-[11px] font-medium text-[#6B7280] dark:text-[#8E96A8]">
            Carpetas principales
          </div>

          {!activeAccount ? (
            <p className="px-2.5 py-2 text-[12px] text-[#6B7280] dark:text-[#8E96A8]">
              Conecta una cuenta para explorar sus carpetas reales.
            </p>
          ) : isLoadingFolders && folders.length === 0 ? (
            <div className="space-y-1.5 px-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-8 rounded-lg bg-[#EAEEF5] dark:bg-[#262A34] animate-pulse"
                />
              ))}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {primaryFolders.map((folder) => {
                const Icon = getFolderIcon(folder.category);
                const isSelected = folder.path === activeFolderPath;
                return (
                  <li key={folder.path}>
                    <button
                      type="button"
                      onClick={() => onSelectFolder(folder.path)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-[#252A34] text-[#0067C0] dark:text-[#60B6FF] font-semibold shadow-2xs border border-[#E2E6EE] dark:border-[#343B48]'
                          : 'text-[#374151] dark:text-[#CBD2DF] hover:bg-[#EEF1F6] dark:hover:bg-[#232730]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{folder.displayName}</span>
                      </span>
                      <span className="text-[12px] tabular-nums text-[#6B7280] dark:text-[#8E96A8] shrink-0">
                        {folder.unreadMessages > 0 ? (
                          <span className="font-semibold text-[#0067C0] dark:text-[#60B6FF]">
                            {folder.unreadMessages}
                          </span>
                        ) : (
                          <span>{folder.totalMessages > 0 ? folder.totalMessages : ''}</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* All other provider folders */}
        {providerFolders.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowAllFolders((prev) => !prev)}
              className="w-full flex items-center justify-between px-2.5 mb-1.5 text-[11px] font-medium text-[#6B7280] dark:text-[#8E96A8] hover:text-[#1A1D24] dark:hover:text-[#F4F6FA] cursor-pointer"
            >
              <span>Carpetas del proveedor ({providerFolders.length})</span>
              {showAllFolders ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>

            {showAllFolders && (
              <ul className="space-y-0.5">
                {providerFolders.map((folder) => {
                  const isSelected = folder.path === activeFolderPath;
                  return (
                    <li key={folder.path}>
                      <button
                        type="button"
                        onClick={() => onSelectFolder(folder.path)}
                        title={folder.path}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-white dark:bg-[#252A34] text-[#0067C0] dark:text-[#60B6FF] font-semibold border border-[#E2E6EE] dark:border-[#343B48]'
                            : 'text-[#4B5563] dark:text-[#B4BCCB] hover:bg-[#EEF1F6] dark:hover:bg-[#232730]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Folder className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          <span className="truncate">{folder.displayName}</span>
                        </span>
                        <span className="text-[11px] tabular-nums text-[#6B7280] dark:text-[#8E96A8] shrink-0">
                          {folder.totalMessages > 0 ? folder.totalMessages : ''}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Bulk Download Actions Footer */}
      {activeAccount && (
        <div className="p-3 border-t border-[#E2E6EE] dark:border-[#2C313C] space-y-2 bg-white/60 dark:bg-[#1E2128]/70">
          <button
            type="button"
            onClick={onDownloadFolder}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#D4DBE6] dark:border-[#343A46] bg-white dark:bg-[#252932] hover:bg-[#F3F5F9] dark:hover:bg-[#2D323D] text-[12.5px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] transition-colors cursor-pointer"
          >
            <FolderDown className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
            <span>Descargar carpeta actual</span>
          </button>

          <button
            type="button"
            onClick={onDownloadAccount}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#0067C0]/10 hover:bg-[#0067C0]/18 dark:bg-[#0067C0]/20 dark:hover:bg-[#0067C0]/30 text-[12.5px] font-medium text-[#0067C0] dark:text-[#60B6FF] transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Descargar toda la cuenta</span>
          </button>
        </div>
      )}
    </aside>
  );
}
