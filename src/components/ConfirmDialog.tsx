import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl bg-white dark:bg-[#20242C] border border-[#DCE1EA] dark:border-[#343A46] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E6EE] dark:border-[#2E3440] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`w-4 h-4 ${
                destructive ? 'text-[#DC2626]' : 'text-[#0067C0]'
              }`}
            />
            <h3 className="font-display text-[15px] font-semibold text-[#1A1D24] dark:text-[#F4F6FA]">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar"
            className="p-1 rounded-md text-[#6B7280] hover:bg-[#F3F5F9] dark:hover:bg-[#2C313C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <p className="text-[13.5px] text-[#4B5563] dark:text-[#CBD2DF] leading-relaxed">
            {description}
          </p>
        </div>

        <div className="px-5 py-3.5 bg-[#FAFBFD] dark:bg-[#1B1E24] border-t border-[#E2E6EE] dark:border-[#2E3440] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-[13px] font-medium text-[#525B6C] dark:text-[#A0A8B8] hover:bg-[#EEF1F6] dark:hover:bg-[#282C35] cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-[13px] font-medium text-white transition-colors cursor-pointer ${
              destructive
                ? 'bg-[#DC2626] hover:bg-[#B91C1C]'
                : 'bg-[#0067C0] hover:bg-[#0058A6]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
