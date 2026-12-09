import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './server/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

/**
 * Local development (Google AI Studio / Vite middleware) and standalone Node entry point.
 * For Vercel Production/Preview deployments, Vercel serves static assets from dist/
 * and invokes api/index.ts for all /api/* serverless routes.
 */
async function startServer() {
  const app = createApiApp();
  let viteMiddlewares: express.RequestHandler | null = null;

  if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
      if (viteMiddlewares) {
        return viteMiddlewares(req, res, next);
      }
      return next();
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`OpportunityScout AI server listening on http://localhost:${PORT}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    viteMiddlewares = vite.middlewares;
  }
}

startServer();
