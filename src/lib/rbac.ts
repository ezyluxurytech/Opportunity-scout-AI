import type { AccountRole } from '../types.js';

export type Permission =
  | 'opportunities:read_published'
  | 'opportunities:create'
  | 'opportunities:edit_own'
  | 'opportunities:review_queue'
  | 'opportunities:verify_and_publish'
  | 'documents:upload_own'
  | 'documents:read_approved'
  | 'documents:audit_all'
  | 'ai_analysis:read_latest'
  | 'ai_analysis:trigger_own'
  | 'ai_analysis:trigger_any'
  | 'interest_requests:create'
  | 'interest_requests:decide_own'
  | 'connections:message_own'
  | 'scout_activities:log'
  | 'billing:view_own'
  | 'users:manage_all'
  | 'audit_logs:read';

/**
 * Authoritative Role-Based Access Control (RBAC) permission matrix.
 * Shared across frontend guards and Express backend authorization middleware,
 * and mirrored in PostgreSQL Row Level Security policies (0002_rls_policies.sql).
 */
export const ROLE_PERMISSIONS: Record<AccountRole, readonly Permission[]> = {
  investor: [
    'opportunities:read_published',
    'documents:read_approved',
    'ai_analysis:read_latest',
    'interest_requests:create',
    'connections:message_own',
    'billing:view_own',
  ],
  owner: [
    'opportunities:read_published',
    'opportunities:create',
    'opportunities:edit_own',
    'documents:upload_own',
    'documents:read_approved',
    'ai_analysis:read_latest',
    'ai_analysis:trigger_own',
    'interest_requests:decide_own',
    'connections:message_own',
    'billing:view_own',
  ],
  scout: [
    'opportunities:read_published',
    'opportunities:review_queue',
    'documents:read_approved',
    'ai_analysis:read_latest',
    'scout_activities:log',
  ],
  admin: [
    'opportunities:read_published',
    'opportunities:create',
    'opportunities:edit_own',
    'opportunities:review_queue',
    'opportunities:verify_and_publish',
    'documents:upload_own',
    'documents:read_approved',
    'documents:audit_all',
    'ai_analysis:read_latest',
    'ai_analysis:trigger_own',
    'ai_analysis:trigger_any',
    'interest_requests:decide_own',
    'connections:message_own',
    'scout_activities:log',
    'billing:view_own',
    'users:manage_all',
    'audit_logs:read',
  ],
} as const;

export function hasPermission(role: AccountRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const STORAGE_BUCKETS = {
  opportunityDocuments: 'opportunity-documents',
  messageAttachments: 'message-attachments',
  opportunityCovers: 'opportunity-covers',
  userAvatars: 'user-avatars',
} as const;
