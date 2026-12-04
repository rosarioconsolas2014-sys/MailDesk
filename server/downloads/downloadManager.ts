import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { simpleParser } from 'mailparser';
import type {
  AccountInfo,
  BatchDownloadRequest,
  DownloadJobProgress,
  DownloadOrganizationOptions,
  ExportTreeNode,
} from '../../shared/types.ts';
import { accountStore } from '../accounts/accountStore.ts';
import {
  fetchProviderRawEml,
  listAllProviderMessageIds,
  listProviderFolders,
} from '../providers/mailRouter.ts';
import {
  resolveConfinedRelativePath,
  sanitizePathSegment,
} from '../security/crypto.ts';

export const EXPORTS_BASE_DIR = path.resolve(process.cwd(), 'MailDesk_Descargas');
const JOBS_ZIPS_DIR = path.resolve(process.cwd(), '.maildesk_data', 'zips');

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function formatFolderLabelForPath(folderPath: string): string {
  const lower = folderPath.toLowerCase();
  if (lower === 'inbox') return 'Bandeja_Entrada';
  if (lower.includes('sent') || lower.includes('enviado')) return 'Enviados';
  if (lower.includes('draft') || lower.includes('borrador')) return 'Borradores';
  if (lower.includes('archive') || lower.includes('archivad') || lower === 'all_mail') return 'Archivados';
  if (lower.includes('spam') || lower.includes('junk')) return 'Spam';
  if (lower.includes('trash') || lower.includes('deleted') || lower.includes('papelera')) return 'Papelera';
  return sanitizePathSegment(folderPath.replace(/\//g, '_'));
}

function classifyAttachmentFolder(filename: string, contentType: string): 'Imagenes' | 'Documentos' | 'Adjuntos' {
  const lowerName = filename.toLowerCase();
  const mime = contentType.toLowerCase();
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|bmp|svg|heic|tiff?)$/i.test(lowerName)
  ) {
    return 'Imagenes';
  }
  if (
    mime === 'application/pdf' ||
    mime.includes('word') ||
    mime.includes('excel') ||
    mime.includes('spreadsheet') ||
    mime.includes('presentation') ||
    mime.includes('officedocument') ||
    /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|csv|rtf)$/i.test(lowerName)
  ) {
    return 'Documentos';
  }
  return 'Adjuntos';
}

function buildMessageSegments(
  account: AccountInfo,
  folderPath: string,
  date: Date,
  options: DownloadOrganizationOptions
): string[] {
  const segments: string[] = [];
  if (options.baseFolderName.trim()) {
    segments.push(sanitizePathSegment(options.baseFolderName.trim(), 'MailDesk'));
  }
  if (options.organizeByAccount) {
    const providerTag =
      account.provider === 'gmail'
        ? 'Gmail'
        : account.provider === 'outlook'
        ? 'Outlook'
        : account.provider === 'yahoo'
        ? 'Yahoo'
        : 'IMAP';
    segments.push(sanitizePathSegment(`Cuenta_${providerTag}_${account.email}`));
  }
  segments.push(formatFolderLabelForPath(folderPath));
  if (options.organizeByDate) {
    const year = String(date.getFullYear());
    const month = SPANISH_MONTHS[date.getMonth()] || 'Mes';
    segments.push(year, month);
  }
  return segments;
}

class DownloadManager {
  private jobs = new Map<string, DownloadJobProgress>();
  private cancelledJobs = new Set<string>();
  private zipBuffers = new Map<string, string>();

  getJob(jobId: string): DownloadJobProgress | null {
    return this.jobs.get(jobId) || null;
  }

  getZipPath(jobId: string): string | null {
    return this.zipBuffers.get(jobId) || null;
  }

  cancelJob(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'running') return false;
    this.cancelledJobs.add(jobId);
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    return true;
  }

  startBatchJob(request: BatchDownloadRequest): DownloadJobProgress {
    const jobId = crypto.randomUUID();
    const timestamp = new Date().toISOString().slice(0, 10);
    const zipFilename =
      sanitizePathSegment(`MailDesk_${request.scope}_${timestamp}_${jobId.slice(0, 6)}`) +
      '.zip';

    const job: DownloadJobProgress = {
      jobId,
      status: 'running',
      scope: request.scope,
      total: 0,
      processed: 0,
      succeeded: 0,
      failed: 0,
      bytesWritten: 0,
      currentItem: 'Preparando lista de mensajes...',
      zipReady: false,
      zipFilename,
      filesCreated: [],
      startedAt: new Date().toISOString(),
    };

    this.jobs.set(jobId, job);

    void this.executeBatchJob(job, request).catch((err) => {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Error durante la descarga.';
      job.finishedAt = new Date().toISOString();
    });

    return { ...job };
  }

  private async executeBatchJob(
    job: DownloadJobProgress,
    request: BatchDownloadRequest
  ): Promise<void> {
    const accountData = await accountStore.getAccountCredentials(request.accountId);
    if (!accountData) {
      throw new Error('La cuenta seleccionada no está disponible o requiere reconexión.');
    }

    const account = accountData.info;
    const zip = new JSZip();

    const targets: Array<{ folderPath: string; folderLabel: string; uids: string[] }> = [];

    if (request.scope === 'account') {
      job.currentItem = 'Consultando carpetas de la cuenta...';
      const folders = await listProviderFolders(account.id);
      const exportFolders = folders.filter(
        (f) => f.category !== 'trash' && f.category !== 'spam' && f.path !== 'ALL_MAIL'
      );

      for (const folder of exportFolders) {
        if (this.cancelledJobs.has(job.jobId)) return;
        const uids = await listAllProviderMessageIds(account.id, folder.path);
        if (uids.length > 0) {
          targets.push({
            folderPath: folder.path,
            folderLabel: folder.displayName,
            uids,
          });
        }
      }
    } else if (request.scope === 'selected' || request.scope === 'single') {
      const folderPath = request.folderPath || 'INBOX';
      const uids = (request.uids || []).map((u) => String(u));
      if (uids.length > 0) {
        targets.push({ folderPath, folderLabel: folderPath, uids });
      }
    } else {
      const folderPath = request.folderPath || 'INBOX';
      const uids = await listAllProviderMessageIds(
        account.id,
        folderPath,
        request.filters
      );
      if (uids.length > 0) {
        targets.push({ folderPath, folderLabel: folderPath, uids });
      }
    }

    job.total = targets.reduce((sum, t) => sum + t.uids.length, 0);
    if (job.total === 0) {
      throw new Error('No se encontraron mensajes para descargar con el criterio seleccionado.');
    }

    await fs.mkdir(JOBS_ZIPS_DIR, { recursive: true });
    if (request.options.saveOnServerCopy) {
      await fs.mkdir(EXPORTS_BASE_DIR, { recursive: true });
    }

    const processedMessageKeys = new Set<string>();

    for (const target of targets) {
      if (this.cancelledJobs.has(job.jobId)) break;

      for (const uid of target.uids) {
        if (this.cancelledJobs.has(job.jobId)) break;

        const dedupKey = `${target.folderPath}:${uid}`;
        if (processedMessageKeys.has(dedupKey)) continue;
        processedMessageKeys.add(dedupKey);

        try {
          const rawBuffer = await fetchProviderRawEml(account.id, target.folderPath, uid);
          const parsed = await simpleParser(rawBuffer);
          const msgDate = parsed.date ? new Date(parsed.date) : new Date();
          const safeSubject = sanitizePathSegment(
            (parsed.subject || 'Sin_asunto').trim(),
            'Sin_asunto'
          ).slice(0, 64);

          job.currentItem = `${parsed.subject || '(Sin asunto)'}`;

          const folderSegments = buildMessageSegments(
            account,
            target.folderLabel || target.folderPath,
            msgDate,
            request.options
          );

          const safeIdTag = sanitizePathSegment(uid).slice(-12);
          const messagePrefix = `${safeSubject}_${safeIdTag}`;

          if (request.options.mode !== 'solo_adjuntos') {
            const emlRelParts = [...folderSegments, `${messagePrefix}.eml`];
            const zipEntryPath = emlRelParts.join('/');
            zip.file(zipEntryPath, rawBuffer);
            job.bytesWritten += rawBuffer.length;
            job.filesCreated.push(zipEntryPath);

            if (request.options.saveOnServerCopy) {
              const fullPath = resolveConfinedRelativePath(EXPORTS_BASE_DIR, zipEntryPath);
              await fs.mkdir(path.dirname(fullPath), { recursive: true });
              await fs.writeFile(fullPath, rawBuffer);
            }
          }

          if (
            request.options.mode !== 'solo_eml' &&
            parsed.attachments &&
            parsed.attachments.length > 0
          ) {
            for (let idx = 0; idx < parsed.attachments.length; idx++) {
              const att = parsed.attachments[idx];
              if (att.contentDisposition === 'inline' && att.related && !att.filename) {
                continue;
              }
              const attName = sanitizePathSegment(att.filename || `adjunto_${idx + 1}`);
              const categoryFolder = request.options.classifyAttachments
                ? classifyAttachmentFolder(attName, att.contentType || '')
                : 'Adjuntos';

              const attRelParts = [
                ...folderSegments,
                categoryFolder,
                `${safeIdTag}_${attName}`,
              ];
              const attZipPath = attRelParts.join('/');
              zip.file(attZipPath, att.content);
              job.bytesWritten += att.content.length;
              job.filesCreated.push(attZipPath);

              if (request.options.saveOnServerCopy) {
                const fullAttPath = resolveConfinedRelativePath(
                  EXPORTS_BASE_DIR,
                  attZipPath
                );
                await fs.mkdir(path.dirname(fullAttPath), { recursive: true });
                await fs.writeFile(fullAttPath, att.content);
              }
            }
          }

          job.succeeded += 1;
        } catch {
          job.failed += 1;
        } finally {
          job.processed += 1;
        }
      }
    }

    if (this.cancelledJobs.has(job.jobId)) {
      return;
    }

    job.currentItem = 'Comprimiendo paquete ZIP...';
    const zipBuffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    const zipDiskPath = path.join(JOBS_ZIPS_DIR, `${job.jobId}.zip`);
    await fs.writeFile(zipDiskPath, zipBuffer);
    this.zipBuffers.set(job.jobId, zipDiskPath);

    job.zipReady = true;
    job.status = 'completed';
    job.currentItem = 'Descarga completada';
    job.finishedAt = new Date().toISOString();
  }

  async getExportTree(): Promise<ExportTreeNode[]> {
    try {
      await fs.access(EXPORTS_BASE_DIR);
    } catch {
      return [];
    }

    const walk = async (dir: string, relBase: string): Promise<ExportTreeNode[]> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const nodes: ExportTreeNode[] = [];

      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          const children = await walk(full, rel);
          nodes.push({
            name: entry.name,
            relativePath: rel,
            type: 'directory',
            children,
          });
        } else if (entry.isFile()) {
          const stat = await fs.stat(full);
          nodes.push({
            name: entry.name,
            relativePath: rel,
            type: 'file',
            size: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          });
        }
      }

      nodes.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name, 'es');
      });

      return nodes;
    };

    return walk(EXPORTS_BASE_DIR, '');
  }

  async clearExportsDirectory(): Promise<void> {
    await fs.rm(EXPORTS_BASE_DIR, { recursive: true, force: true });
  }
}

export const downloadManager = new DownloadManager();
