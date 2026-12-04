import { Download, Mail, Moon, Plus, Settings, Sun } from 'lucide-react';

export type ActiveWorkspaceTab = 'mail' | 'downloads' | 'settings';

interface TopBarProps {
  activeTab: ActiveWorkspaceTab;
  onSelectTab: (tab: ActiveWorkspaceTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenAddAccount: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  onOpenAddAccount,
}: TopBarProps) {
  return (
    <header className="h-14 px-5 flex items-center justify-between gap-8 bg-white/90 dark:bg-[#1E2128]/90 backdrop-blur-md border-b border-[#E2E6EE] dark:border-[#2C313C] shrink-0 z-20">
      {/* Zone 1: Brand lockup (FileDesk family Fluent geometric emblem + wordmark) */}
      <div className="flex items-center gap-2.5 shrink-0">
        <svg
          width="28"
          height="28"
          viewBox="0 0 28 28"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="28" height="28" rx="7" fill="#0067C0" />
          <rect
            x="5"
            y="7.5"
            width="18"
            height="13"
            rx="2.5"
            fill="white"
            fillOpacity="0.96"
          />
          <path
            d="M6.2 8.7L14 14.7L21.8 8.7"
            stroke="#0067C0"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M19.5 16.5H23.5M21.5 14.5V18.5"
            stroke="#0067C0"
            strokeWidth="0"
          />
        </svg>
        <span className="font-display text-[17px] font-semibold tracking-tight text-[#1A1D24] dark:text-[#F4F6FA] whitespace-nowrap shrink-0">
          MailDesk
        </span>
      </div>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Navegación principal" className="flex items-center gap-1 sm:gap-2">
        <button
          type="button"
          onClick={() => onSelectTab('mail')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'mail'
              ? 'bg-[#EEF4FB] text-[#0067C0] dark:bg-[#0067C0]/20 dark:text-[#60B6FF]'
              : 'text-[#525B6C] hover:text-[#1A1D24] hover:bg-[#F3F5F9] dark:text-[#A0A8B8] dark:hover:text-[#F4F6FA] dark:hover:bg-[#282C35]'
          }`}
        >
          <Mail className="w-4 h-4 shrink-0" />
          <span>Bandeja</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('downloads')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'downloads'
              ? 'bg-[#EEF4FB] text-[#0067C0] dark:bg-[#0067C0]/20 dark:text-[#60B6FF]'
              : 'text-[#525B6C] hover:text-[#1A1D24] hover:bg-[#F3F5F9] dark:text-[#A0A8B8] dark:hover:text-[#F4F6FA] dark:hover:bg-[#282C35]'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Descargas y Carpetas</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-[#EEF4FB] text-[#0067C0] dark:bg-[#0067C0]/20 dark:text-[#60B6FF]'
              : 'text-[#525B6C] hover:text-[#1A1D24] hover:bg-[#F3F5F9] dark:text-[#A0A8B8] dark:hover:text-[#F4F6FA] dark:hover:bg-[#282C35]'
          }`}
        >
          <Settings className="w-4 h-4 shrink-0" />
          <span>Configuración</span>
        </button>
      </nav>

      {/* Zone 3: Theme switch + Primary Action */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
          aria-label={theme === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
          className="p-2 rounded-lg border border-[#E2E6EE] dark:border-[#2E3440] text-[#525B6C] dark:text-[#A0A8B8] hover:bg-[#F3F5F9] dark:hover:bg-[#282C35] transition-colors cursor-pointer"
        >
          {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onOpenAddAccount}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0067C0] hover:bg-[#0058A6] active:bg-[#004A8C] text-white text-[13px] font-medium transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Agregar cuenta</span>
        </button>
      </div>
    </header>
  );
}
