import { apiApp } from '../server/app.js';

/**
 * Vercel Serverless Function entrypoint for all /api/* routes.
 * Exports the reusable Express API application directly without calling app.listen()
 * and without importing the Vite development server.
 */
export default apiApp;
