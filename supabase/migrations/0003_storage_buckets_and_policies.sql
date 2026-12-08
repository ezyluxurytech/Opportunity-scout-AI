-- ============================================================================
-- OpportunityScout AI — Migration 0003: Supabase Storage Buckets & Policies
-- Target: Supabase Storage (storage.buckets & storage.objects)
-- Path Conventions (enforced by RLS):
--   1. opportunity-documents (PRIVATE):  {opportunity_id}/{document_id}/{filename}
--   2. message-attachments   (PRIVATE):  {connection_id}/{message_id}/{filename}
--   3. opportunity-covers    (PUBLIC):   {owner_id}/{opportunity_id}/{filename}
--   4. user-avatars          (PUBLIC):   {user_id}/{filename}
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CREATE STORAGE BUCKETS WITH MIME & FILE SIZE LIMITS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'opportunity-documents',
    'opportunity-documents',
    FALSE,
    26214400, -- 25 MB
    ARRAY[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'image/png',
      'image/jpeg',
      'image/webp'
    ]
  ),
  (
    'message-attachments',
    'message-attachments',
    FALSE,
    15728640, -- 15 MB
    ARRAY[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/png',
      'image/jpeg',
      'image/webp'
    ]
  ),
  (
    'opportunity-covers',
    'opportunity-covers',
    TRUE,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'user-avatars',
    'user-avatars',
    TRUE,
    2097152, -- 2 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. SAFE UUID PARSER FOR STORAGE FOLDER PREFIXES (Hardened search_path)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.try_parse_uuid(input_text TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN input_text::UUID;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.try_parse_uuid(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.try_parse_uuid(TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. PRIVATE BUCKET: opportunity-documents
--    Path format: {opportunity_id}/{document_id}/{filename}
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "storage_opp_docs_select_authorized" ON storage.objects;
CREATE POLICY "storage_opp_docs_select_authorized"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'opportunity-documents'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (
      public.is_admin()
      OR public.scout_can_review_opportunity(public.try_parse_uuid((storage.foldername(name))[1]))
      OR public.is_opportunity_owner(public.try_parse_uuid((storage.foldername(name))[1]))
      OR EXISTS (
        SELECT 1
        FROM public.opportunity_documents od
        JOIN public.opportunities o ON o.id = od.opportunity_id
        WHERE od.storage_path = name
          AND (
            (od.access_level = 'public_preview' AND o.status = 'published')
            OR (od.access_level = 'approved_only' AND public.has_approved_opportunity_access(od.opportunity_id))
          )
      )
    )
  );

DROP POLICY IF EXISTS "storage_opp_docs_insert_owner_or_admin" ON storage.objects;
CREATE POLICY "storage_opp_docs_insert_owner_or_admin"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'opportunity-documents'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      public.is_admin()
      OR public.is_opportunity_owner(public.try_parse_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "storage_opp_docs_delete_owner_or_admin" ON storage.objects;
CREATE POLICY "storage_opp_docs_delete_owner_or_admin"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'opportunity-documents'
    AND public.is_active_account()
    AND (
      public.is_admin()
      OR public.is_opportunity_owner(public.try_parse_uuid((storage.foldername(name))[1]))
    )
  );

-- ----------------------------------------------------------------------------
-- 4. PRIVATE BUCKET: message-attachments
--    Path format: {connection_id}/{message_id}/{filename}
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "storage_msg_attachments_select_participants" ON storage.objects;
CREATE POLICY "storage_msg_attachments_select_participants"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (
      public.is_admin()
      OR public.is_connection_participant(public.try_parse_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "storage_msg_attachments_insert_active_participants" ON storage.objects;
CREATE POLICY "storage_msg_attachments_insert_active_participants"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'message-attachments'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND array_length(storage.foldername(name), 1) >= 2
    AND (
      public.is_admin()
      OR public.is_active_connection_participant(public.try_parse_uuid((storage.foldername(name))[1]))
    )
  );

DROP POLICY IF EXISTS "storage_msg_attachments_delete_admin_only" ON storage.objects;
CREATE POLICY "storage_msg_attachments_delete_admin_only"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 5. PUBLIC-READ BUCKET: opportunity-covers
--    Path format: {owner_id}/{opportunity_id}/{filename}
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "storage_opp_covers_public_read" ON storage.objects;
CREATE POLICY "storage_opp_covers_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'opportunity-covers');

DROP POLICY IF EXISTS "storage_opp_covers_owner_write" ON storage.objects;
CREATE POLICY "storage_opp_covers_owner_write"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'opportunity-covers'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (
      public.is_admin()
      OR (
        (storage.foldername(name))[1] = auth.uid()::TEXT
        AND public.is_opportunity_owner(public.try_parse_uuid((storage.foldername(name))[2]))
      )
    )
  );

DROP POLICY IF EXISTS "storage_opp_covers_owner_update" ON storage.objects;
CREATE POLICY "storage_opp_covers_owner_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'opportunity-covers'
    AND public.is_active_account()
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = auth.uid()::TEXT
    )
  )
  WITH CHECK (
    bucket_id = 'opportunity-covers'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (
      public.is_admin()
      OR (
        (storage.foldername(name))[1] = auth.uid()::TEXT
        AND public.is_opportunity_owner(public.try_parse_uuid((storage.foldername(name))[2]))
      )
    )
  );

DROP POLICY IF EXISTS "storage_opp_covers_owner_delete" ON storage.objects;
CREATE POLICY "storage_opp_covers_owner_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'opportunity-covers'
    AND public.is_active_account()
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = auth.uid()::TEXT
    )
  );

-- ----------------------------------------------------------------------------
-- 6. PUBLIC-READ BUCKET: user-avatars
--    Path format: {user_id}/{filename}
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "storage_avatars_public_read" ON storage.objects;
CREATE POLICY "storage_avatars_public_read"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'user-avatars');

DROP POLICY IF EXISTS "storage_avatars_self_write" ON storage.objects;
CREATE POLICY "storage_avatars_self_write"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'user-avatars'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "storage_avatars_self_update" ON storage.objects;
CREATE POLICY "storage_avatars_self_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'user-avatars'
    AND public.is_active_account()
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  )
  WITH CHECK (
    bucket_id = 'user-avatars'
    AND public.is_active_account()
    AND name NOT LIKE '%..%'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "storage_avatars_self_delete" ON storage.objects;
CREATE POLICY "storage_avatars_self_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'user-avatars'
    AND public.is_active_account()
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );
