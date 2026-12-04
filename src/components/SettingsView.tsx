import { useState } from 'react';
import {
  Activity,
  Bell,
  CheckCircle2,
  FolderCog,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AccountInfo, AppSettings, DownloadMode } from '../../shared/types.ts';
import { mailApi } from '../services/api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  accounts: AccountInfo[];
  onOpenAddAccount: () => void;
  onRemoveAccount: (account: AccountInfo) => void;
  onClearVault: () => Promise<void>;
}

function getAccountProtocolText(acc: AccountInfo): string {
  if (acc.provider === 'gmail' && acc.authType === 'oauth2') {
    return 'Gmail API (OAuth 2.0)';
  }
  if (acc.provider === 'outlook' && acc.authType === 'oauth2') {
    return 'Microsoft Graph API (OAuth 2.0)';
  }
  return `${acc.imapHost}:${acc.imapPort} · ${acc.authType === 'oauth2' ? 'XOAUTH2' : 'IMAP TLS'}`;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  accounts,
  onOpenAddAccount,
  onRemoveAccount,
  onClearVault,
}: SettingsViewProps) {
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClearVault, setConfirmClearVault] = useState(false);
  const [testingAccountId, setTestingAccountId] = useState<string | null>(null);
  const [accountTestResults, setAccountTestResults] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});

  const handleTestSavedAccount = async (acc: AccountInfo) => {
    setTestingAccountId(acc.id);
    try {
      const res = await mailApi.testSavedAccount(acc.id);
      setAccountTestResults((prev) => ({
        ...prev,
        [acc.id]: {
          ok: true,
          message: `Conexión verificada (${res.mailboxCount} carpetas accesibles).`,
        },
      }));
    } catch (err) {
      setAccountTestResults((prev) => ({
        ...prev,
        [acc.id]: {
          ok: false,
          message: err instanceof Error ? err.message : 'No se pudo verificar la conexión.',
        },
      }));
    } finally {
      setTestingAccountId(null);
    }
  };

  const patchSettings = (partial: Partial<AppSettings>) => {
    onUpdateSettings({ ...settings, ...partial });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const patchDownloadDefaults = (
    partial: Partial<AppSettings['defaultDownloadOptions']>
  ) => {
    patchSettings({
      defaultDownloadOptions: {
        ...settings.defaultDownloadOptions,
        ...partial,
      },
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-[#F3F5F9] dark:bg-[#16181D]">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              Configuración de MailDesk
            </h1>
            <p className="text-[13.5px] text-[#525B6C] dark:text-[#9CA3B2] mt-1">
              Administra tus cuentas conectadas, sincronización, descargas automáticas y privacidad.
            </p>
          </div>

          {savedNotice && (
            <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-[#16A34A] dark:text-[#4ADE80]">
              <CheckCircle2 className="w-4 h-4" />
              <span>Cambios guardados</span>
            </div>
          )}
        </div>

        {/* 1. Administrar cuentas */}
        <section className="rounded-xl bg-white dark:bg-[#1E2128] border border-[#DCE1EA] dark:border-[#2C313C] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
              <h2 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                Cuentas conectadas
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenAddAccount}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] text-white text-[12.5px] font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar cuenta</span>
            </button>
          </div>

          {accounts.length === 0 ? (
            <p className="text-[13px] text-[#6B7280] dark:text-[#9CA3B2]">
              No hay cuentas conectadas actualmente.
            </p>
          ) : (
            <div className="divide-y divide-[#EFF2F7] dark:divide-[#282D37] border border-[#E2E6EE] dark:border-[#2C313C] rounded-lg">
              {accounts.map((acc) => {
                const testResult = accountTestResults[acc.id];
                const isTesting = testingAccountId === acc.id;
                return (
                  <div
                    key={acc.id}
                    className="px-4 py-3 flex flex-col gap-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-[13.5px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
                          {acc.label}
                        </div>
                        <div className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2]">
                          {acc.email} · {getAccountProtocolText(acc)}
                          {acc.hasRefreshToken ? ' · Renovación automática activa' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isTesting}
                          onClick={() => handleTestSavedAccount(acc)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE1EA] dark:border-[#343A46] text-[12px] font-medium text-[#1A1D24] dark:text-[#E5E9F0] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] disabled:opacity-50 cursor-pointer"
                        >
                          <Activity className="w-3.5 h-3.5 text-[#0067C0] dark:text-[#60B6FF]" />
                          <span>{isTesting ? 'Probando...' : 'Probar conexión'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveAccount(acc)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] text-[12px] font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Eliminar</span>
                        </button>
                      </div>
                    </div>

                    {testResult && (
                      <div
                        className={`text-[12px] px-2.5 py-1.5 rounded-md ${
                          testResult.ok
                            ? 'bg-[#ECFDF5] dark:bg-[#064E3B]/40 text-[#065F46] dark:text-[#6EE7B7]'
                            : 'bg-[#FEF2F2] dark:bg-[#7F1D1D]/40 text-[#B91C1C] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {testResult.message}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2 & 3. Sincronización y Paginación */}
        <section className="rounded-xl bg-white dark:bg-[#1E2128] border border-[#DCE1EA] dark:border-[#2C313C] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
            <h2 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              Sincronización y visualización
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1.5">
                Frecuencia de sincronización automática
              </label>
              <select
                value={settings.syncIntervalMinutes}
                onChange={(e) =>
                  patchSettings({
                    syncIntervalMinutes: Number(e.target.value) as AppSettings['syncIntervalMinutes'],
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA]"
              >
                <option value={0}>Solo manual</option>
                <option value={1}>Cada 1 minuto</option>
                <option value={5}>Cada 5 minutos</option>
                <option value={15}>Cada 15 minutos</option>
                <option value={30}>Cada 30 minutos</option>
              </select>
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1.5">
                Cantidad de mensajes por página
              </label>
              <select
                value={settings.messagesPerPage}
                onChange={(e) =>
                  patchSettings({
                    messagesPerPage: Number(e.target.value) as AppSettings['messagesPerPage'],
                  })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA]"
              >
                <option value={15}>15 mensajes</option>
                <option value={25}>25 mensajes</option>
                <option value={50}>50 mensajes</option>
                <option value={100}>100 mensajes</option>
              </select>
            </div>
          </div>
        </section>

        {/* 4, 5, 6. Descargas y Organización */}
        <section className="rounded-xl bg-white dark:bg-[#1E2128] border border-[#DCE1EA] dark:border-[#2C313C] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FolderCog className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
            <h2 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              Carpeta predeterminada y organización de descargas
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1.5">
                Carpeta raíz predeterminada
              </label>
              <input
                type="text"
                value={settings.defaultDownloadOptions.baseFolderName}
                onChange={(e) =>
                  patchDownloadDefaults({ baseFolderName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA]"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-[#374151] dark:text-[#CBD2DF] mb-1.5">
                Formato predeterminado de descarga
              </label>
              <select
                value={settings.defaultDownloadOptions.mode}
                onChange={(e) =>
                  patchDownloadDefaults({ mode: e.target.value as DownloadMode })
                }
                className="w-full px-3 py-2 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#DCE1EA] dark:border-[#343A46] text-[13px] text-[#1A1D24] dark:text-[#F4F6FA]"
              >
                <option value="completo">Mensajes completos (.eml + adjuntos)</option>
                <option value="solo_adjuntos">Únicamente archivos adjuntos</option>
                <option value="solo_eml">Solo archivos .eml</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px]">
            <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.defaultDownloadOptions.createFoldersAuto}
                onChange={(e) =>
                  patchDownloadDefaults({ createFoldersAuto: e.target.checked })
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
                checked={settings.defaultDownloadOptions.organizeByAccount}
                onChange={(e) =>
                  patchDownloadDefaults({ organizeByAccount: e.target.checked })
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
                checked={settings.defaultDownloadOptions.organizeByDate}
                onChange={(e) =>
                  patchDownloadDefaults({ organizeByDate: e.target.checked })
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
                checked={settings.defaultDownloadOptions.compressZip}
                onChange={(e) =>
                  patchDownloadDefaults({ compressZip: e.target.checked })
                }
                className="rounded border-[#C5CEDB] text-[#0067C0]"
              />
              <span className="text-[#1A1D24] dark:text-[#E5E9F0]">
                Comprimir descargas masivas en ZIP
              </span>
            </label>
          </div>
        </section>

        {/* 7 & 8. Notificaciones, Privacidad y Seguridad */}
        <section className="rounded-xl bg-white dark:bg-[#1E2128] border border-[#DCE1EA] dark:border-[#2C313C] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
            <h2 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              Notificaciones, privacidad y seguridad
            </h2>
          </div>

          <div className="space-y-3 text-[13px]">
            <label className="flex items-center justify-between p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
              <div className="flex items-center gap-2.5">
                <Bell className="w-4 h-4 text-[#0067C0] dark:text-[#60B6FF]" />
                <div>
                  <div className="font-medium text-[#1A1D24] dark:text-[#E5E9F0]">
                    Notificaciones de sincronización y descargas
                  </div>
                  <div className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2]">
                    Mostrar avisos dentro de la aplicación cuando finalicen tareas de respaldo.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.notificationsEnabled}
                onChange={(e) =>
                  patchSettings({ notificationsEnabled: e.target.checked })
                }
                className="rounded border-[#C5CEDB] text-[#0067C0]"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-lg bg-[#F8F9FC] dark:bg-[#252932] border border-[#E2E6EE] dark:border-[#343A46] cursor-pointer">
              <div>
                <div className="font-medium text-[#1A1D24] dark:text-[#E5E9F0]">
                  Bloquear imágenes remotas automáticamente
                </div>
                <div className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2]">
                  Evita la carga automática de rastreadores externos en correos HTML (mantiene
                  imágenes incrustadas).
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.blockRemoteImages}
                onChange={(e) =>
                  patchSettings({ blockRemoteImages: e.target.checked })
                }
                className="rounded border-[#C5CEDB] text-[#0067C0]"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-[#E2E6EE] dark:border-[#2C313C] flex flex-wrap items-center justify-between gap-3">
            <p className="text-[12px] text-[#6B7280] dark:text-[#9CA3B2]">
              Las credenciales se protegen mediante cifrado simétrico AES-256-GCM en el servidor.
            </p>
            <button
              type="button"
              onClick={() => setConfirmClearVault(true)}
              className="px-3.5 py-2 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] text-[12.5px] font-medium text-[#DC2626] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#7F1D1D]/30 cursor-pointer"
            >
              Eliminar todas las credenciales guardadas
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        isOpen={confirmClearVault}
        title="Eliminar bóveda de credenciales"
        description="Se desconectarán todas las cuentas de correo y se eliminarán sus credenciales cifradas de MailDesk. Tendrás que volver a conectarlas manualmente."
        confirmLabel="Eliminar credenciales"
        destructive
        onConfirm={async () => {
          await onClearVault();
          setConfirmClearVault(false);
        }}
        onCancel={() => setConfirmClearVault(false)}
      />
    </div>
  );
}
