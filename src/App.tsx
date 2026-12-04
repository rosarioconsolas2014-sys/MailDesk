import { useCallback, useEffect, useState } from 'react';
import { Bell, Menu, X } from 'lucide-react';
import type {
  AccountInfo,
  AppSettings,
  DownloadJobProgress,
  DownloadScope,
  MailFolder,
  MailMessageDetail,
  MailMessageSummary,
  MailSearchFilters,
} from '../shared/types.ts';
import { AccountModal } from './components/AccountModal.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { DownloadModal } from './components/DownloadModal.tsx';
import { DownloadsView } from './components/DownloadsView.tsx';
import { makeMessageKey, MessageList } from './components/MessageList.tsx';
import { MessageReader } from './components/MessageReader.tsx';
import { SearchFilterBar } from './components/SearchFilterBar.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { type ActiveWorkspaceTab, TopBar } from './components/TopBar.tsx';
import { mailApi } from './services/api.ts';
import { loadSettings, saveSettings } from './utils/formatters.ts';

const INITIAL_FILTERS: MailSearchFilters = {
  query: '',
  searchField: 'all',
  datePreset: 'all',
  onlyWithAttachments: false,
  attachmentType: 'all',
  accountScope: 'current',
};

interface DownloadDialogState {
  isOpen: boolean;
  scope: DownloadScope;
  uids: string[];
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeTab, setActiveTab] = useState<ActiveWorkspaceTab>('mail');

  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);

  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [activeFolderPath, setActiveFolderPath] = useState<string>('INBOX');
  const [isLoadingFolders, setIsLoadingFolders] = useState(false);

  const [filters, setFilters] = useState<MailSearchFilters>(INITIAL_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<MailSearchFilters>(INITIAL_FILTERS);
  const [page, setPage] = useState(1);

  const [messages, setMessages] = useState<MailMessageSummary[]>([]);
  const [totalMessages, setTotalMessages] = useState(0);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [selectedMessageKey, setSelectedMessageKey] = useState<string | null>(null);
  const [selectedMessageDetail, setSelectedMessageDetail] =
    useState<MailMessageDetail | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(new Set());

  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [accountToRemove, setAccountToRemove] = useState<AccountInfo | null>(null);
  const [downloadDialog, setDownloadDialog] = useState<DownloadDialogState>({
    isOpen: false,
    scope: 'folder',
    uids: [],
  });

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const notify = useCallback(
    (text: string) => {
      if (!settings.notificationsEnabled) return;
      setToastMessage(text);
    },
    [settings.notificationsEnabled]
  );

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 4000);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  // Sync Tailwind dark mode class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  // Load initial connected accounts
  const refreshAccounts = useCallback(async () => {
    try {
      const list = await mailApi.listAccounts();
      const safeList = Array.isArray(list) ? list : [];
      setAccounts(safeList);
      setActiveAccountId((prev) => {
        if (prev && safeList.some((a) => a.id === prev)) return prev;
        return safeList.length > 0 ? safeList[0].id : null;
      });
    } catch {
      // ignore initial error
    }
  }, []);

  useEffect(() => {
    void refreshAccounts();
  }, [refreshAccounts]);

  // Load folders when active account changes
  const loadFoldersForAccount = useCallback(async (accountId: string) => {
    setIsLoadingFolders(true);
    try {
      const list = await mailApi.listFolders(accountId);
      const safeFolders = Array.isArray(list) ? list : [];
      setFolders(safeFolders);
      setActiveFolderPath((prev) => {
        if (safeFolders.some((f) => f.path === prev)) return prev;
        const inbox = safeFolders.find((f) => f.category === 'inbox');
        return inbox ? inbox.path : safeFolders[0]?.path || 'INBOX';
      });
    } catch (err) {
      setFolders([]);
      setMessagesError(
        err instanceof Error ? err.message : 'No se pudieron cargar las carpetas.'
      );
    } finally {
      setIsLoadingFolders(false);
    }
  }, []);

  useEffect(() => {
    if (!activeAccountId) {
      setFolders([]);
      setMessages([]);
      setTotalMessages(0);
      setSelectedMessageDetail(null);
      setSelectedMessageKey(null);
      return;
    }
    void loadFoldersForAccount(activeAccountId);
  }, [activeAccountId, loadFoldersForAccount]);

  // Load messages
  const loadMessages = useCallback(async () => {
    if (!activeAccountId) return;
    setIsLoadingMessages(true);
    setMessagesError(null);
    try {
      if (appliedFilters.accountScope === 'all' && accounts.length > 1) {
        const res = await mailApi.searchAllAccounts(
          activeFolderPath,
          settings.messagesPerPage,
          appliedFilters
        );
        setMessages(Array.isArray(res.messages) ? res.messages : []);
        setTotalMessages(typeof res.total === 'number' ? res.total : 0);
      } else {
        const res = await mailApi.fetchMessages(
          activeAccountId,
          activeFolderPath,
          page,
          settings.messagesPerPage,
          appliedFilters
        );
        setMessages(Array.isArray(res.messages) ? res.messages : []);
        setTotalMessages(typeof res.total === 'number' ? res.total : 0);
      }
    } catch (err) {
      setMessagesError(
        err instanceof Error ? err.message : 'No se pudieron sincronizar los mensajes.'
      );
      setMessages([]);
      setTotalMessages(0);
    } finally {
      setIsLoadingMessages(false);
    }
  }, [
    activeAccountId,
    activeFolderPath,
    page,
    settings.messagesPerPage,
    appliedFilters,
    accounts.length,
  ]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Automatic background sync interval from Settings
  useEffect(() => {
    if (!activeAccountId || settings.syncIntervalMinutes === 0) return;
    const ms = settings.syncIntervalMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      void loadMessages();
      void loadFoldersForAccount(activeAccountId);
    }, ms);
    return () => window.clearInterval(timer);
  }, [activeAccountId, settings.syncIntervalMinutes, loadMessages, loadFoldersForAccount]);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || null;
  const activeFolder = folders.find((f) => f.path === activeFolderPath);
  const folderDisplayName = activeFolder?.displayName || activeFolderPath || 'Bandeja de entrada';

  const handleSelectMessage = async (summary: MailMessageSummary) => {
    const key = makeMessageKey(summary);
    setSelectedMessageKey(key);
    setIsLoadingDetail(true);
    setDetailError(null);
    try {
      const detail = await mailApi.fetchMessageDetail(
        summary.accountId,
        summary.folderPath,
        summary.uid
      );
      setSelectedMessageDetail(detail);

      if (!summary.isRead) {
        void mailApi.setReadState(summary.accountId, summary.folderPath, summary.uid, true);
        setMessages((prev) =>
          prev.map((m) => (makeMessageKey(m) === key ? { ...m, isRead: true } : m))
        );
        setSelectedMessageDetail((prev) => (prev ? { ...prev, isRead: true } : prev));
      }
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'No se pudo cargar el contenido del correo.'
      );
      setSelectedMessageDetail(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleToggleRead = async (detail: MailMessageDetail) => {
    const nextRead = !detail.isRead;
    try {
      await mailApi.setReadState(detail.accountId, detail.folderPath, detail.uid, nextRead);
      const key = makeMessageKey(detail);
      setSelectedMessageDetail((prev) => (prev ? { ...prev, isRead: nextRead } : prev));
      setMessages((prev) =>
        prev.map((m) => (makeMessageKey(m) === key ? { ...m, isRead: nextRead } : m))
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Error al cambiar estado de lectura.');
    }
  };

  const handleToggleCheck = (msg: MailMessageSummary) => {
    const key = makeMessageKey(msg);
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleToggleSelectAllPage = () => {
    const allChecked =
      messages.length > 0 && messages.every((m) => checkedKeys.has(makeMessageKey(m)));
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        for (const m of messages) next.delete(makeMessageKey(m));
      } else {
        for (const m of messages) next.add(makeMessageKey(m));
      }
      return next;
    });
  };

  const getCheckedUidsInActiveFolder = (): string[] => {
    const uids: string[] = [];
    for (const msg of messages) {
      if (checkedKeys.has(makeMessageKey(msg))) {
        uids.push(msg.uid);
      }
    }
    return uids;
  };

  const handleAccountAdded = (account: AccountInfo) => {
    setAccounts((prev) => {
      const without = prev.filter((a) => a.id !== account.id);
      return [...without, account];
    });
    setActiveAccountId(account.id);
    setActiveTab('mail');
    setPage(1);
    setCheckedKeys(new Set());
    notify(`Cuenta ${account.email} conectada correctamente.`);
  };

  const handleConfirmRemoveAccount = async () => {
    if (!accountToRemove) return;
    await mailApi.removeAccount(accountToRemove.id);
    const remaining = accounts.filter((a) => a.id !== accountToRemove.id);
    setAccounts(remaining);
    if (activeAccountId === accountToRemove.id) {
      setActiveAccountId(remaining[0]?.id || null);
      setSelectedMessageDetail(null);
      setSelectedMessageKey(null);
    }
    notify(`Cuenta ${accountToRemove.email} desconectada.`);
    setAccountToRemove(null);
  };

  const handleClearVault = async () => {
    await mailApi.clearVault();
    setAccounts([]);
    setActiveAccountId(null);
    setFolders([]);
    setMessages([]);
    setSelectedMessageDetail(null);
    setSelectedMessageKey(null);
    notify('Todas las credenciales guardadas han sido eliminadas.');
  };

  const handleDownloadCompleted = (job: DownloadJobProgress) => {
    notify(
      `Descarga finalizada: ${job.succeeded} mensajes y ${job.filesCreated.length} archivos guardados.`
    );
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F3F5F9] dark:bg-[#16181D] text-[#1A1D24] dark:text-[#F4F6FA]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        theme={settings.theme}
        onToggleTheme={() =>
          handleUpdateSettings({
            ...settings,
            theme: settings.theme === 'light' ? 'dark' : 'light',
          })
        }
        onOpenAddAccount={() => setIsAccountModalOpen(true)}
      />

      {activeTab === 'mail' ? (
        <div className="flex-1 flex overflow-hidden relative">
          {/* Desktop Sidebar & Mobile Drawer */}
          <div
            className={`${
              mobileSidebarOpen ? 'fixed inset-y-14 left-0 z-40 flex shadow-2xl' : 'hidden'
            } md:static md:flex md:shadow-none shrink-0`}
          >
            <Sidebar
              accounts={accounts}
              activeAccountId={activeAccountId}
              onSelectAccount={(id) => {
                setActiveAccountId(id);
                setPage(1);
                setCheckedKeys(new Set());
                setSelectedMessageDetail(null);
                setSelectedMessageKey(null);
                setMobileSidebarOpen(false);
              }}
              onOpenAddAccount={() => setIsAccountModalOpen(true)}
              onRemoveAccount={(acc) => setAccountToRemove(acc)}
              folders={folders}
              activeFolderPath={activeFolderPath}
              onSelectFolder={(fp) => {
                setActiveFolderPath(fp);
                setPage(1);
                setCheckedKeys(new Set());
                setSelectedMessageKey(null);
                setSelectedMessageDetail(null);
                setMobileSidebarOpen(false);
              }}
              isLoadingFolders={isLoadingFolders}
              onDownloadFolder={() =>
                setDownloadDialog({ isOpen: true, scope: 'folder', uids: [] })
              }
              onDownloadAccount={() =>
                setDownloadDialog({ isOpen: true, scope: 'account', uids: [] })
              }
            />
          </div>

          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <div className="md:hidden px-4 py-2 bg-white dark:bg-[#1E2128] border-b border-[#E2E6EE] dark:border-[#2C313C] flex items-center justify-between">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen((p) => !p)}
                className="flex items-center gap-2 text-[13px] font-medium text-[#1A1D24] dark:text-[#F4F6FA] cursor-pointer"
              >
                <Menu className="w-4 h-4" />
                <span>Cuentas y carpetas ({folderDisplayName})</span>
              </button>
            </div>
            <SearchFilterBar
              filters={filters}
              onChangeFilters={(next) => {
                setFilters(next);
                // Auto-apply non-text filters immediately
                if (
                  next.datePreset !== filters.datePreset ||
                  next.onlyWithAttachments !== filters.onlyWithAttachments ||
                  next.attachmentType !== filters.attachmentType ||
                  next.accountScope !== filters.accountScope
                ) {
                  setAppliedFilters(next);
                  setPage(1);
                }
              }}
              onSubmitSearch={() => {
                setAppliedFilters(filters);
                setPage(1);
              }}
              onResetFilters={() => {
                setFilters(INITIAL_FILTERS);
                setAppliedFilters(INITIAL_FILTERS);
                setPage(1);
              }}
              onDownloadSearchResults={() => {
                setAppliedFilters(filters);
                setDownloadDialog({ isOpen: true, scope: 'search', uids: [] });
              }}
              hasMultipleAccounts={accounts.length > 1}
              disabled={!activeAccount}
            />

            <div className="flex-1 flex overflow-hidden">
              <div
                className={`${
                  selectedMessageKey && accounts.length > 0 ? 'hidden lg:flex' : 'flex flex-1 lg:flex-none'
                } h-full overflow-hidden`}
              >
                <MessageList
                  hasAccount={accounts.length > 0}
                  folderDisplayName={folderDisplayName}
                  messages={messages}
                  totalMessages={totalMessages}
                  page={page}
                  pageSize={settings.messagesPerPage}
                  selectedMessageKey={selectedMessageKey}
                  checkedKeys={checkedKeys}
                  isLoading={isLoadingMessages}
                  error={messagesError}
                  onSelectMessage={handleSelectMessage}
                  onToggleCheck={handleToggleCheck}
                  onToggleSelectAllPage={handleToggleSelectAllPage}
                  onClearSelection={() => setCheckedKeys(new Set())}
                  onDownloadSelected={() =>
                    setDownloadDialog({
                      isOpen: true,
                      scope: 'selected',
                      uids: getCheckedUidsInActiveFolder(),
                    })
                  }
                  onPageChange={setPage}
                  onRefresh={() => {
                    void loadMessages();
                    if (activeAccountId) void loadFoldersForAccount(activeAccountId);
                  }}
                  onOpenAddAccount={() => setIsAccountModalOpen(true)}
                  onResetFilters={() => {
                    setFilters(INITIAL_FILTERS);
                    setAppliedFilters(INITIAL_FILTERS);
                    setPage(1);
                  }}
                />
              </div>

              {accounts.length > 0 && (
                <div
                  className={`${
                    selectedMessageKey ? 'flex flex-1' : 'hidden lg:flex lg:flex-1'
                  } h-full overflow-hidden`}
                >
                  <MessageReader
                    message={selectedMessageDetail}
                    isLoading={isLoadingDetail}
                    error={detailError}
                    blockRemoteImages={settings.blockRemoteImages}
                    onDownloadPackage={(msg) =>
                      setDownloadDialog({
                        isOpen: true,
                        scope: 'single',
                        uids: [msg.uid],
                      })
                    }
                    onToggleRead={handleToggleRead}
                    onBackToList={() => {
                      setSelectedMessageKey(null);
                      setSelectedMessageDetail(null);
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'downloads' ? (
        <DownloadsView
          activeAccount={activeAccount}
          onStartFolderBackup={() =>
            setDownloadDialog({ isOpen: true, scope: 'folder', uids: [] })
          }
          onStartFullAccountBackup={() =>
            setDownloadDialog({ isOpen: true, scope: 'account', uids: [] })
          }
        />
      ) : (
        <SettingsView
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          accounts={accounts}
          onOpenAddAccount={() => setIsAccountModalOpen(true)}
          onRemoveAccount={(acc) => setAccountToRemove(acc)}
          onClearVault={handleClearVault}
        />
      )}

      {/* Modals */}
      <AccountModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        onAccountAdded={handleAccountAdded}
      />

      <DownloadModal
        isOpen={downloadDialog.isOpen}
        onClose={() => setDownloadDialog((prev) => ({ ...prev, isOpen: false }))}
        account={activeAccount}
        scope={downloadDialog.scope}
        folderPath={activeFolderPath}
        folderDisplayName={folderDisplayName}
        selectedUids={downloadDialog.uids}
        filters={appliedFilters}
        defaultOptions={settings.defaultDownloadOptions}
        onDownloadComplete={handleDownloadCompleted}
      />

      <ConfirmDialog
        isOpen={Boolean(accountToRemove)}
        title="Desconectar cuenta de correo"
        description={
          accountToRemove
            ? `¿Deseas desconectar la cuenta ${accountToRemove.email} de MailDesk? Se eliminará el acceso guardado en esta sesión; tus correos en el servidor permanecerán intactos.`
            : ''
        }
        confirmLabel="Desconectar"
        destructive
        onConfirm={handleConfirmRemoveAccount}
        onCancel={() => setAccountToRemove(null)}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-white dark:bg-[#232730] border border-[#DCE1EA] dark:border-[#343A46] shadow-lg text-[13px] text-[#1A1D24] dark:text-[#F4F6FA] max-w-sm"
        >
          <Bell className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF] shrink-0" />
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Cerrar notificación"
            className="p-1 text-[#6B7280] hover:text-[#1A1D24] dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
