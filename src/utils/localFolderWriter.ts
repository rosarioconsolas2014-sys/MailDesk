export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

export function isLocalFolderPickerSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== 'function') return false;
  // Cross-origin iframes typically block showDirectoryPicker with SecurityError
  try {
    return window.self === window.top;
  } catch {
    return false;
  }
}

export async function pickLocalDirectory(): Promise<{
  handle: FileSystemDirectoryHandle | null;
  error?: string;
}> {
  const win = window as DirectoryPickerWindow;
  if (typeof win.showDirectoryPicker !== 'function') {
    return {
      handle: null,
      error:
        'Tu navegador actual no soporta escritura directa en carpetas locales. Se usará descarga ZIP estructurada.',
    };
  }
  try {
    const handle = await win.showDirectoryPicker({
      id: 'maildesk-downloads',
      mode: 'readwrite',
    });
    return { handle };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('abort')) {
      return { handle: null };
    }
    return {
      handle: null,
      error:
        'No fue posible abrir el selector de carpeta del sistema en este entorno. MailDesk guardará tus archivos en un paquete ZIP con toda la estructura de carpetas.',
    };
  }
}

export async function writeJobFilesToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  jobId: string,
  filePaths: string[],
  onFileWritten?: (index: number, total: number, current: string) => void
): Promise<number> {
  let written = 0;

  for (let i = 0; i < filePaths.length; i++) {
    const relPath = filePaths[i];
    const parts = relPath.split('/').filter(Boolean);
    if (parts.length === 0) continue;

    let currentDir = rootHandle;
    for (let d = 0; d < parts.length - 1; d++) {
      currentDir = await currentDir.getDirectoryHandle(parts[d], { create: true });
    }

    const fileName = parts[parts.length - 1];
    const response = await fetch(
      `/api/downloads/jobs/${encodeURIComponent(jobId)}/entry?path=${encodeURIComponent(relPath)}`
    );
    if (!response.ok) continue;

    const blob = await response.blob();
    const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    written += 1;
    onFileWritten?.(i + 1, filePaths.length, relPath);
  }

  return written;
}
