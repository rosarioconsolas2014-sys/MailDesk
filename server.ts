import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import type {
  AccountInput,
  BatchDownloadRequest,
  MailMessageSummary,
  MailSearchFilters,
} from './shared/types.ts';
import { accountStore } from './server/accounts/accountStore.ts';
import {
  buildOAuthAuthorizationUrl,
  consumeOAuthState,
  exchangeGoogleCode,
  exchangeMicrosoftCode,
  formatOAuthProviderError,
  getOAuthConfigurationStatus,
  revokeGoogleToken,
} from './server/auth/oauthManager.ts';
import {
  downloadManager,
  EXPORTS_BASE_DIR,
} from './server/downloads/downloadManager.ts';
import { testImapConnection } from './server/mail/imapClient.ts';
import { verifyGmailToken } from './server/providers/gmailProvider.ts';
import { verifyMicrosoftToken } from './server/providers/graphProvider.ts';
import {
  fetchProviderAttachment,
  fetchProviderMessageDetail,
  fetchProviderMessages,
  fetchProviderRawEml,
  listProviderFolders,
  setProviderReadState,
  testSavedAccountConnection,
} from './server/providers/mailRouter.ts';
import {
  resolveConfinedRelativePath,
  sanitizePathSegment,
} from './server/security/crypto.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

function validateImapAccountInput(body: Partial<AccountInput>): AccountInput {
  if (!body || typeof body !== 'object') {
    throw new Error('Datos de cuenta inválidos.');
  }
  const provider = body.provider || 'imap';
  if (provider === 'gmail' || provider === 'outlook') {
    throw new Error(
      provider === 'gmail'
        ? 'Gmail utiliza autenticación oficial OAuth 2.0 de Google. Usa el botón "Continuar con Google".'
        : 'Outlook / Hotmail utiliza autenticación oficial OAuth 2.0 de Microsoft. Usa el botón "Continuar con Microsoft".'
    );
  }

  const email = (body.email || '').trim();
  const imapHost = (body.imapHost || '').trim();
  const imapPort = Number(body.imapPort);
  const secret = body.secret || '';
  const authType = body.authType === 'oauth2' ? 'oauth2' : 'password';

  if (!email || !email.includes('@')) {
    throw new Error('Ingresa una dirección de correo electrónico válida.');
  }
  if (!imapHost) {
    throw new Error('Ingresa el servidor IMAP.');
  }
  if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) {
    throw new Error('Puerto IMAP inválido.');
  }
  if (!secret || secret.trim().length === 0) {
    throw new Error(
      authType === 'oauth2'
        ? 'Ingresa el token de acceso OAuth2.'
        : 'Ingresa la contraseña de aplicación o contraseña IMAP.'
    );
  }

  return {
    label: (body.label || email).trim(),
    provider,
    email,
    imapHost,
    imapPort,
    tls: body.tls !== false,
    authType,
    secret,
  };
}

function renderPopupCallbackHtml(payload: Record<string, unknown>, messageText: string): string {
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const safeText = messageText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>MailDesk OAuth2</title></head>
<body style="font-family:Segoe UI,sans-serif;padding:24px;color:#1A1D24;background:#F3F5F9;">
  <p>${safeText}</p>
  <script>
    (function() {
      var payload = ${safeJson};
      if (window.opener) {
        window.opener.postMessage(payload, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    })();
  </script>
</body>
</html>`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // OAuth2 Status & Official Google / Microsoft Authorization URLs
  app.get('/api/auth/status', (_req, res) => {
    res.json(getOAuthConfigurationStatus());
  });

  app.get('/api/auth/google/url', (_req, res) => {
    try {
      const url = buildOAuthAuthorizationUrl('gmail');
      res.json({ url });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo iniciar Google OAuth 2.0.',
      });
    }
  });

  app.get('/api/auth/microsoft/url', (_req, res) => {
    try {
      const url = buildOAuthAuthorizationUrl('outlook');
      res.json({ url });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo iniciar Microsoft OAuth 2.0.',
      });
    }
  });

  app.get(['/auth/google/callback', '/auth/google/callback/'], async (req, res) => {
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    if (errorParam) {
      const msg = formatOAuthProviderError('gmail', errorParam, errorDesc);
      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_ERROR', provider: 'gmail', error: msg },
          msg
        )
      );
      return;
    }

    try {
      const entry = consumeOAuthState(state, 'gmail');
      const tokens = await exchangeGoogleCode(code, entry.codeVerifier);
      const verified = await verifyGmailToken(tokens.accessToken);
      const account = await accountStore.addOrUpdateOAuthAccount({
        provider: 'gmail',
        email: verified.email,
        label: verified.displayName || verified.email,
        tokens,
      });

      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_CONNECTED', account },
          'Cuenta de Google verificada y conectada. Regresando a MailDesk...'
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error en autenticación con Google.';
      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_ERROR', provider: 'gmail', error: msg },
          msg
        )
      );
    }
  });

  app.get(['/auth/microsoft/callback', '/auth/microsoft/callback/'], async (req, res) => {
    const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';

    if (errorParam) {
      const msg = formatOAuthProviderError('outlook', errorParam, errorDesc);
      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_ERROR', provider: 'outlook', error: msg },
          msg
        )
      );
      return;
    }

    try {
      const entry = consumeOAuthState(state, 'outlook');
      const tokens = await exchangeMicrosoftCode(code, entry.codeVerifier);
      const verified = await verifyMicrosoftToken(tokens.accessToken);
      const account = await accountStore.addOrUpdateOAuthAccount({
        provider: 'outlook',
        email: verified.email,
        label: verified.displayName || verified.email,
        tokens,
      });

      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_CONNECTED', account },
          'Cuenta de Microsoft verificada y conectada. Regresando a MailDesk...'
        )
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error en autenticación con Microsoft.';
      res.send(
        renderPopupCallbackHtml(
          { type: 'MAILDESK_OAUTH_ERROR', provider: 'outlook', error: msg },
          msg
        )
      );
    }
  });

  // Accounts API
  app.get('/api/accounts', async (_req, res) => {
    try {
      const accounts = await accountStore.listAccounts();
      res.json({ accounts });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al obtener cuentas.',
      });
    }
  });

  app.post('/api/accounts/:id/test', async (req, res) => {
    try {
      const result = await testSavedAccountConnection(req.params.id);
      await accountStore.updateSyncStatus(req.params.id, 'connected', null);
      res.json({ ok: true, mailboxCount: result.mailboxCount });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al probar conexión.';
      await accountStore.updateSyncStatus(req.params.id, 'error', msg);
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/accounts/test', async (req, res) => {
    try {
      const input = validateImapAccountInput(req.body);
      const result = await testImapConnection(input);
      res.json({ ok: true, mailboxCount: result.mailboxCount });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'No se pudo conectar al servidor IMAP.',
      });
    }
  });

  app.post('/api/accounts', async (req, res) => {
    try {
      const input = validateImapAccountInput(req.body);
      await testImapConnection(input);
      const account = await accountStore.addOrUpdateImapAccount(input);
      res.json({ account });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'No se pudo agregar la cuenta.',
      });
    }
  });

  app.delete('/api/accounts/:id', async (req, res) => {
    try {
      const existing = await accountStore.getAccountCredentials(req.params.id);
      if (existing?.info.provider === 'gmail' && existing.oauth) {
        await revokeGoogleToken(existing.oauth.refreshToken || existing.oauth.accessToken);
      }

      const removed = await accountStore.removeAccount(req.params.id);
      if (!removed) {
        res.status(404).json({ error: 'Cuenta no encontrada.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al eliminar la cuenta.',
      });
    }
  });

  app.post('/api/accounts/clear-vault', async (_req, res) => {
    try {
      const accounts = await accountStore.listAccounts();
      for (const acc of accounts) {
        if (acc.provider === 'gmail') {
          const creds = await accountStore.getAccountCredentials(acc.id);
          if (creds?.oauth) {
            await revokeGoogleToken(creds.oauth.refreshToken || creds.oauth.accessToken);
          }
        }
      }
      await accountStore.clearAll();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al limpiar credenciales.',
      });
    }
  });

  // Folders & Messages API (Gmail API + Microsoft Graph API + IMAP)
  app.get('/api/mail/:accountId/folders', async (req, res) => {
    try {
      const folders = await listProviderFolders(req.params.accountId);
      await accountStore.updateSyncStatus(req.params.accountId, 'connected', null);
      res.json({ folders });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al listar carpetas.';
      await accountStore.updateSyncStatus(req.params.accountId, 'error', msg);
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/mail/:accountId/messages', async (req, res) => {
    const folderPath =
      typeof req.body?.folderPath === 'string' && req.body.folderPath.trim()
        ? req.body.folderPath
        : 'INBOX';
    const page = Number(req.body?.page) || 1;
    const pageSize = Number(req.body?.pageSize) || 25;
    const filters = (req.body?.filters || {}) as Partial<MailSearchFilters>;

    try {
      const result = await fetchProviderMessages(req.params.accountId, folderPath, {
        page,
        pageSize,
        filters,
      });
      await accountStore.updateSyncStatus(req.params.accountId, 'connected', null);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al obtener mensajes.';
      await accountStore.updateSyncStatus(req.params.accountId, 'error', msg);
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/mail/search-all', async (req, res) => {
    try {
      const accounts = await accountStore.listAccounts();
      const folderPath =
        typeof req.body?.folderPath === 'string' && req.body.folderPath.trim()
          ? req.body.folderPath
          : 'INBOX';
      const pageSize = Number(req.body?.pageSize) || 25;
      const filters = (req.body?.filters || {}) as Partial<MailSearchFilters>;

      const combined: MailMessageSummary[] = [];
      let total = 0;

      for (const acc of accounts) {
        try {
          const result = await fetchProviderMessages(acc.id, folderPath, {
            page: 1,
            pageSize,
            filters,
          });
          combined.push(...result.messages);
          total += result.total;
        } catch {
          // Continue other accounts if folder doesn't exist
        }
      }

      combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      res.json({
        messages: combined.slice(0, pageSize),
        total,
        allMatchingUids: [],
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al buscar en todas las cuentas.',
      });
    }
  });

  app.get('/api/mail/:accountId/message', async (req, res) => {
    const uid = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const folderPath =
      typeof req.query.folder === 'string' && req.query.folder.trim()
        ? req.query.folder
        : 'INBOX';

    if (!uid) {
      res.status(400).json({ error: 'ID de mensaje inválido.' });
      return;
    }

    try {
      const detail = await fetchProviderMessageDetail(req.params.accountId, folderPath, uid);
      res.json({ message: detail });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'No se pudo cargar el mensaje.',
      });
    }
  });

  app.post('/api/mail/:accountId/read', async (req, res) => {
    const uid = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath : 'INBOX';
    const read = Boolean(req.body?.read);

    if (!uid) {
      res.status(400).json({ error: 'ID de mensaje inválido.' });
      return;
    }

    try {
      await setProviderReadState(req.params.accountId, folderPath, uid, read);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'No se pudo actualizar el estado de lectura.',
      });
    }
  });

  app.get('/api/mail/:accountId/eml', async (req, res) => {
    const uid = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const folderPath =
      typeof req.query.folder === 'string' && req.query.folder.trim()
        ? req.query.folder
        : 'INBOX';
    const subjectHint =
      typeof req.query.subject === 'string' ? req.query.subject : `mensaje_${uid}`;

    if (!uid) {
      res.status(400).json({ error: 'ID de mensaje requerido.' });
      return;
    }

    try {
      const raw = await fetchProviderRawEml(req.params.accountId, folderPath, uid);
      const filename = `${sanitizePathSegment(subjectHint, 'mensaje')}.eml`;
      res.setHeader('Content-Type', 'message/rfc822');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(filename)}"`
      );
      res.send(raw);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Error al descargar el archivo .eml.',
      });
    }
  });

  app.get('/api/mail/:accountId/attachment', async (req, res) => {
    const uid = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const index = Number(req.query.index);
    const folderPath =
      typeof req.query.folder === 'string' && req.query.folder.trim()
        ? req.query.folder
        : 'INBOX';

    if (!uid || !Number.isInteger(index) || index < 0) {
      res.status(400).json({ error: 'Parámetros de adjunto inválidos.' });
      return;
    }

    try {
      const att = await fetchProviderAttachment(req.params.accountId, folderPath, uid, index);
      res.setHeader('Content-Type', att.contentType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(att.filename)}"`
      );
      res.send(att.content);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Error al descargar el archivo adjunto.',
      });
    }
  });

  // Batch & Organized Download Jobs
  app.post('/api/downloads/batch', async (req, res) => {
    try {
      const body = req.body as BatchDownloadRequest;
      if (!body?.accountId || !body?.scope || !body?.options) {
        res.status(400).json({ error: 'Solicitud de descarga incompleta.' });
        return;
      }
      const job = downloadManager.startBatchJob(body);
      res.json({ job });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Error al iniciar la descarga.',
      });
    }
  });

  app.get('/api/downloads/jobs/:jobId', (req, res) => {
    const job = downloadManager.getJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Trabajo de descarga no encontrado.' });
      return;
    }
    res.json({ job });
  });

  app.post('/api/downloads/jobs/:jobId/cancel', (req, res) => {
    const cancelled = downloadManager.cancelJob(req.params.jobId);
    res.json({ cancelled });
  });

  app.get('/api/downloads/jobs/:jobId/zip', async (req, res) => {
    const job = downloadManager.getJob(req.params.jobId);
    const zipPath = downloadManager.getZipPath(req.params.jobId);
    if (!job || !zipPath) {
      res.status(404).json({ error: 'Archivo ZIP no disponible.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(job.zipFilename)}"`
    );
    const buf = await fs.readFile(zipPath);
    res.send(buf);
  });

  app.get('/api/downloads/jobs/:jobId/entry', async (req, res) => {
    const zipPath = downloadManager.getZipPath(req.params.jobId);
    const entryPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!zipPath || !entryPath) {
      res.status(404).json({ error: 'Elemento no encontrado.' });
      return;
    }
    try {
      const buf = await fs.readFile(zipPath);
      const zip = await JSZip.loadAsync(buf);
      const file = zip.file(entryPath);
      if (!file) {
        res.status(404).json({ error: 'Archivo no encontrado en el paquete.' });
        return;
      }
      const content = await file.async('nodebuffer');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.send(content);
    } catch {
      res.status(500).json({ error: 'Error al leer archivo del paquete.' });
    }
  });

  app.get('/api/exports/tree', async (_req, res) => {
    try {
      const tree = await downloadManager.getExportTree();
      res.json({ baseDir: EXPORTS_BASE_DIR, tree });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al explorar descargas.',
      });
    }
  });

  app.get('/api/exports/file', async (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!relPath) {
      res.status(400).json({ error: 'Ruta requerida.' });
      return;
    }
    try {
      const target = resolveConfinedRelativePath(EXPORTS_BASE_DIR, relPath);
      const stat = await fs.stat(target);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'Archivo no encontrado.' });
        return;
      }
      const filename = path.basename(target);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(filename)}"`
      );
      const buf = await fs.readFile(target);
      res.send(buf);
    } catch {
      res.status(404).json({ error: 'Archivo no disponible o ruta inválida.' });
    }
  });

  app.delete('/api/exports', async (_req, res) => {
    try {
      await downloadManager.clearExportsDirectory();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Error al limpiar carpeta local.',
      });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MailDesk server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MailDesk server:', err);
  process.exit(1);
});
