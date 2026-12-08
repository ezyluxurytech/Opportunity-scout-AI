import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, DbAccountRole, DbAccountStatus } from '../../src/lib/supabase/database.types.js';
import { hasPermission, Permission, STORAGE_BUCKETS } from '../../src/lib/rbac.js';
import { createUserSupabaseClient, getSupabaseAdminClient } from '../supabase.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: DbAccountRole;
  accountStatus: DbAccountStatus;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
  accessToken?: string;
  userSupabase?: SupabaseClient<Database>;
}

export interface AuthMiddlewareDeps {
  createUserClient: (accessToken: string) => SupabaseClient<Database> | null;
  getAdminClient: () => SupabaseClient<Database> | null;
}

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MAX_BEARER_TOKEN_LENGTH = 8192;
const DISALLOWED_TOKEN_CHARS = /[\s\u0000-\u001f\u007f]/;

/**
 * Extracts and validates a Bearer JWT from the Authorization header.
 * Rejects malformed headers, whitespace/control characters, and oversized tokens.
 */
export function extractBearerToken(req: Pick<Request, 'headers'>): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  if (
    token.length === 0 ||
    token.length > MAX_BEARER_TOKEN_LENGTH ||
    DISALLOWED_TOKEN_CHARS.test(token)
  ) {
    return null;
  }
  return token;
}

/**
 * Validates that a Storage object key is safely confined beneath an expected prefix
 * and contains no path traversal segments or control characters.
 */
export function isSafeConfinedStoragePath(storagePath: string, expectedPrefix: string): boolean {
  if (!storagePath || !expectedPrefix) return false;
  if (storagePath.startsWith('/') || storagePath.includes('\\')) return false;
  if (storagePath.includes('..') || /[\u0000-\u001f\u007f]/.test(storagePath)) return false;
  if (!storagePath.startsWith(expectedPrefix)) return false;
  const remainder = storagePath.slice(expectedPrefix.length);
  return remainder.length > 0 && !remainder.startsWith('/');
}

/**
 * Factory creating Express auth & authorization middleware with injectable
 * Supabase client providers for deterministic automated security testing.
 */
export function createAuthMiddleware(customDeps?: Partial<AuthMiddlewareDeps>) {
  const deps: AuthMiddlewareDeps = {
    createUserClient: customDeps?.createUserClient ?? createUserSupabaseClient,
    getAdminClient: customDeps?.getAdminClient ?? getSupabaseAdminClient,
  };

  /**
   * Express middleware: verifies Supabase Auth JWT server-side and loads
   * authoritative role & account status from public.profiles (never trusting
   * client-editable JWT user_metadata for permissions).
   */
  async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Provide a valid Bearer access token.' });
      return;
    }

    const userSupabase = deps.createUserClient(token);
    if (!userSupabase) {
      res.status(503).json({
        error: 'Supabase authentication is not configured yet on this server.',
      });
      return;
    }

    try {
      // Cryptographically verifies the JWT with Supabase Auth
      const { data: authData, error: authError } = await userSupabase.auth.getUser(token);
      if (authError || !authData.user) {
        res.status(401).json({ error: 'Invalid or expired authentication session.' });
        return;
      }

      // Load authoritative role & status from public.profiles under the user's RLS context
      const { data: profile, error: profileError } = await userSupabase
        .from('profiles')
        .select('id, email, full_name, role, account_status')
        .eq('id', authData.user.id)
        .single();

      if (profileError || !profile) {
        res.status(403).json({ error: 'User profile record not found or inaccessible.' });
        return;
      }

      if (profile.account_status === 'suspended') {
        res.status(403).json({ error: 'Account is suspended. Contact platform administration.' });
        return;
      }

      req.accessToken = token;
      req.userSupabase = userSupabase;
      req.authUser = {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role,
        accountStatus: profile.account_status,
      };

      next();
    } catch (err: unknown) {
      console.error('Auth verification error:', err instanceof Error ? err.message : 'Unknown error');
      res.status(500).json({ error: 'Unable to verify authentication session.' });
    }
  }

  /**
   * Enforces that the authenticated account is fully active (blocks both suspended
   * and unverified pending_verification accounts from privileged resources).
   */
  function requireActiveAccount(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.accountStatus !== 'active') {
      res.status(403).json({
        error: 'Account must be active and verified to access this resource.',
      });
      return;
    }
    next();
  }

  /**
   * Enforces that the authenticated caller is active and holds one of the allowed roles.
   */
  function requireRole(...allowedRoles: DbAccountRole[]) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (req.authUser.accountStatus !== 'active') {
        res.status(403).json({ error: 'Account is not active.' });
        return;
      }
      if (!allowedRoles.includes(req.authUser.role)) {
        res.status(403).json({ error: 'Forbidden: your account role cannot access this resource.' });
        return;
      }
      next();
    };
  }

  /**
   * Enforces fine-grained RBAC permissions defined in src/lib/rbac.ts for active accounts.
   */
  function requirePermission(permission: Permission) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (req.authUser.accountStatus !== 'active') {
        res.status(403).json({ error: 'Account is not active.' });
        return;
      }
      if (!hasPermission(req.authUser.role, permission)) {
        res.status(403).json({ error: `Forbidden: missing required permission (${permission}).` });
        return;
      }
      next();
    };
  }

  /**
   * Enforces resource-level ownership for opportunity mutations (Active Owner of record or Active Admin).
   */
  function requireOpportunityOwnershipOrAdmin(paramName = 'opportunityId') {
    return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
      if (!req.authUser || !req.userSupabase) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (req.authUser.accountStatus !== 'active') {
        res.status(403).json({ error: 'Account is not active.' });
        return;
      }

      const opportunityId = req.params[paramName];
      if (!opportunityId || !UUID_PATTERN.test(opportunityId)) {
        res.status(400).json({ error: 'Invalid opportunity identifier.' });
        return;
      }

      if (req.authUser.role === 'admin') {
        next();
        return;
      }

      const { data: opp, error } = await req.userSupabase
        .from('opportunities')
        .select('id, owner_id')
        .eq('id', opportunityId)
        .single();

      if (error || !opp) {
        res.status(404).json({ error: 'Opportunity not found or access denied.' });
        return;
      }

      if (opp.owner_id !== req.authUser.id) {
        res.status(403).json({
          error: 'Forbidden: only the opportunity owner or an admin may perform this action.',
        });
        return;
      }

      next();
    };
  }

  /**
   * Safely generates a short-lived signed Storage download URL for a private opportunity document
   * ONLY AFTER verifying caller status and access via the caller's RLS-enforced Supabase client.
   */
  async function issueAuthorizedDocumentSignedUrl(
    req: AuthenticatedRequest,
    documentId: string,
    expiresInSeconds = 60
  ): Promise<{ signedUrl: string; fileName: string } | { error: string; status: number }> {
    if (!req.authUser || !req.userSupabase) {
      return { error: 'Authentication required.', status: 401 };
    }
    if (req.authUser.accountStatus !== 'active') {
      return { error: 'Account must be active to access private documents.', status: 403 };
    }
    if (!UUID_PATTERN.test(documentId)) {
      return { error: 'Invalid document identifier.', status: 400 };
    }

    // RLS on public.opportunity_documents guarantees unauthorized users cannot retrieve this row
    const { data: doc, error } = await req.userSupabase
      .from('opportunity_documents')
      .select('id, opportunity_id, title, storage_bucket, storage_path')
      .eq('id', documentId)
      .single();

    if (error || !doc) {
      return { error: 'Document not found or authorization required.', status: 403 };
    }

    const expectedPrefix = `${doc.opportunity_id}/`;
    if (
      doc.storage_bucket !== STORAGE_BUCKETS.opportunityDocuments ||
      !isSafeConfinedStoragePath(doc.storage_path, expectedPrefix)
    ) {
      return { error: 'Invalid document storage reference.', status: 400 };
    }

    const adminSupabase = deps.getAdminClient();
    if (!adminSupabase) {
      return { error: 'Storage signing service is not configured on the server.', status: 503 };
    }

    const ttl = Math.min(Math.max(Math.floor(expiresInSeconds), 30), 300);
    const { data: signedData, error: signError } = await adminSupabase.storage
      .from(doc.storage_bucket)
      .createSignedUrl(doc.storage_path, ttl);

    if (signError || !signedData?.signedUrl) {
      return { error: 'Unable to generate temporary download link.', status: 500 };
    }

    return { signedUrl: signedData.signedUrl, fileName: doc.title };
  }

  /**
   * Safely generates a short-lived signed Storage download URL for a private message attachment
   * ONLY AFTER verifying active connection membership via the caller's RLS-enforced Supabase client.
   */
  async function issueAuthorizedMessageAttachmentSignedUrl(
    req: AuthenticatedRequest,
    attachmentId: string,
    expiresInSeconds = 60
  ): Promise<{ signedUrl: string; fileName: string } | { error: string; status: number }> {
    if (!req.authUser || !req.userSupabase) {
      return { error: 'Authentication required.', status: 401 };
    }
    if (req.authUser.accountStatus !== 'active') {
      return { error: 'Account must be active to access message attachments.', status: 403 };
    }
    if (!UUID_PATTERN.test(attachmentId)) {
      return { error: 'Invalid attachment identifier.', status: 400 };
    }

    // RLS on public.message_attachments guarantees only connection participants or active admins can retrieve this row
    const { data: attachment, error } = await req.userSupabase
      .from('message_attachments')
      .select('id, connection_id, message_id, file_name, storage_bucket, storage_path')
      .eq('id', attachmentId)
      .single();

    if (error || !attachment) {
      return { error: 'Attachment not found or authorization required.', status: 403 };
    }

    const expectedPrefix = `${attachment.connection_id}/${attachment.message_id}/`;
    if (
      attachment.storage_bucket !== STORAGE_BUCKETS.messageAttachments ||
      !isSafeConfinedStoragePath(attachment.storage_path, expectedPrefix)
    ) {
      return { error: 'Invalid attachment storage reference.', status: 400 };
    }

    const adminSupabase = deps.getAdminClient();
    if (!adminSupabase) {
      return { error: 'Storage signing service is not configured on the server.', status: 503 };
    }

    const ttl = Math.min(Math.max(Math.floor(expiresInSeconds), 30), 300);
    const { data: signedData, error: signError } = await adminSupabase.storage
      .from(attachment.storage_bucket)
      .createSignedUrl(attachment.storage_path, ttl);

    if (signError || !signedData?.signedUrl) {
      return { error: 'Unable to generate temporary attachment link.', status: 500 };
    }

    return { signedUrl: signedData.signedUrl, fileName: attachment.file_name };
  }

  return {
    requireAuth,
    requireActiveAccount,
    requireRole,
    requirePermission,
    requireOpportunityOwnershipOrAdmin,
    issueAuthorizedDocumentSignedUrl,
    issueAuthorizedMessageAttachmentSignedUrl,
  };
}

const defaultAuthMiddleware = createAuthMiddleware();

export const requireAuth = defaultAuthMiddleware.requireAuth;
export const requireActiveAccount = defaultAuthMiddleware.requireActiveAccount;
export const requireRole = defaultAuthMiddleware.requireRole;
export const requirePermission = defaultAuthMiddleware.requirePermission;
export const requireOpportunityOwnershipOrAdmin =
  defaultAuthMiddleware.requireOpportunityOwnershipOrAdmin;
export const issueAuthorizedDocumentSignedUrl =
  defaultAuthMiddleware.issueAuthorizedDocumentSignedUrl;
export const issueAuthorizedMessageAttachmentSignedUrl =
  defaultAuthMiddleware.issueAuthorizedMessageAttachmentSignedUrl;
