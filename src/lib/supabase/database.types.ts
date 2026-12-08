/**
 * OpportunityScout AI — Supabase PostgreSQL TypeScript Definitions
 * Mirrors supabase/migrations/0001_initial_schema.sql & 0002_rls_policies.sql
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type DbAccountRole = 'investor' | 'owner' | 'scout' | 'admin';
export type DbAccountStatus = 'active' | 'pending_verification' | 'suspended';
export type DbOpportunityCategory = 'Business' | 'Ideas' | 'Talent';
export type DbOpportunityStatus =
  | 'draft'
  | 'pending_review'
  | 'needs_info'
  | 'published'
  | 'archived'
  | 'rejected';
export type DbPrivacyMode = 'public' | 'protected';
export type DbDocumentAccessLevel = 'public_preview' | 'approved_only';
export type DbVerificationState = 'pending' | 'verified' | 'needs_info' | 'rejected';
export type DbInterestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';
export type DbConnectionStatus = 'active' | 'archived' | 'blocked';
export type DbSubscriptionPlan = 'free' | 'investor_premium' | 'investor_enterprise';
export type DbSubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceled' | 'incomplete';
export type DbPaymentProvider = 'paystack' | 'manual';
export type DbPaymentPurpose = 'subscription' | 'premium_report';
export type DbPaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';
export type DbScoutActivityType =
  | 'sourced_opportunity'
  | 'field_verification'
  | 'document_check'
  | 'note_added'
  | 'status_recommendation';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          role: DbAccountRole;
          account_status: DbAccountStatus;
          organization: string | null;
          location: string | null;
          bio: string | null;
          phone: string | null;
          avatar_url: string | null;
          default_privacy_mode: DbPrivacyMode;
          email_verified_at: string | null;
          last_active_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name: string;
          role?: DbAccountRole;
          account_status?: DbAccountStatus;
          organization?: string | null;
          location?: string | null;
          bio?: string | null;
          phone?: string | null;
          avatar_url?: string | null;
          default_privacy_mode?: DbPrivacyMode;
          email_verified_at?: string | null;
          last_active_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          email?: string;
          full_name?: string;
          role?: DbAccountRole;
          account_status?: DbAccountStatus;
          organization?: string | null;
          location?: string | null;
          bio?: string | null;
          phone?: string | null;
          avatar_url?: string | null;
          default_privacy_mode?: DbPrivacyMode;
          email_verified_at?: string | null;
          last_active_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      investor_profiles: {
        Row: {
          user_id: string;
          investor_type: string;
          firm_name: string | null;
          focus_sectors: string[];
          preferred_categories: DbOpportunityCategory[];
          preferred_locations: string[];
          preferred_stages: string[];
          ticket_min_usd: number | null;
          ticket_max_usd: number | null;
          investment_thesis: string | null;
          linkedin_url: string | null;
          is_accredited: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          investor_type?: string;
          firm_name?: string | null;
          focus_sectors?: string[];
          preferred_categories?: DbOpportunityCategory[];
          preferred_locations?: string[];
          preferred_stages?: string[];
          ticket_min_usd?: number | null;
          ticket_max_usd?: number | null;
          investment_thesis?: string | null;
          linkedin_url?: string | null;
          is_accredited?: boolean;
        };
        Update: {
          investor_type?: string;
          firm_name?: string | null;
          focus_sectors?: string[];
          preferred_categories?: DbOpportunityCategory[];
          preferred_locations?: string[];
          preferred_stages?: string[];
          ticket_min_usd?: number | null;
          ticket_max_usd?: number | null;
          investment_thesis?: string | null;
          linkedin_url?: string | null;
          is_accredited?: boolean;
        };
        Relationships: [];
      };
      owner_profiles: {
        Row: {
          user_id: string;
          company_name: string | null;
          headline: string | null;
          industry: string | null;
          country: string | null;
          city: string | null;
          website_url: string | null;
          linkedin_url: string | null;
          verification_state: DbVerificationState;
          verified_at: string | null;
          verified_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          company_name?: string | null;
          headline?: string | null;
          industry?: string | null;
          country?: string | null;
          city?: string | null;
          website_url?: string | null;
          linkedin_url?: string | null;
          verification_state?: DbVerificationState;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          company_name?: string | null;
          headline?: string | null;
          industry?: string | null;
          country?: string | null;
          city?: string | null;
          website_url?: string | null;
          linkedin_url?: string | null;
          verification_state?: DbVerificationState;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [];
      };
      scout_profiles: {
        Row: {
          user_id: string;
          assigned_regions: string[];
          assigned_sectors: string[];
          is_active: boolean;
          supervisor_admin_id: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          assigned_regions?: string[];
          assigned_sectors?: string[];
          is_active?: boolean;
          supervisor_admin_id?: string | null;
          notes?: string | null;
        };
        Update: {
          assigned_regions?: string[];
          assigned_sectors?: string[];
          is_active?: boolean;
          supervisor_admin_id?: string | null;
          notes?: string | null;
        };
        Relationships: [];
      };
      opportunities: {
        Row: {
          id: string;
          owner_id: string;
          assigned_scout_id: string | null;
          slug: string | null;
          title: string;
          category: DbOpportunityCategory;
          sector: string;
          location: string;
          stage: string;
          status: DbOpportunityStatus;
          verification_state: DbVerificationState;
          owner_privacy_mode: DbPrivacyMode;
          is_sample_data: boolean;
          short_description: string;
          full_description: string;
          background: string | null;
          goals_and_requirements: string | null;
          funding_target_label: string | null;
          funding_target_usd: number | null;
          cover_image_path: string | null;
          cover_image_alt: string | null;
          key_metrics: Json;
          milestones: Json;
          published_at: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_id: string;
          assigned_scout_id?: string | null;
          slug?: string | null;
          title: string;
          category: DbOpportunityCategory;
          sector: string;
          location: string;
          stage: string;
          status?: DbOpportunityStatus;
          verification_state?: DbVerificationState;
          owner_privacy_mode?: DbPrivacyMode;
          is_sample_data?: boolean;
          short_description: string;
          full_description: string;
          background?: string | null;
          goals_and_requirements?: string | null;
          funding_target_label?: string | null;
          funding_target_usd?: number | null;
          cover_image_path?: string | null;
          cover_image_alt?: string | null;
          key_metrics?: Json;
          milestones?: Json;
          published_at?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
        };
        Update: {
          assigned_scout_id?: string | null;
          slug?: string | null;
          title?: string;
          category?: DbOpportunityCategory;
          sector?: string;
          location?: string;
          stage?: string;
          status?: DbOpportunityStatus;
          verification_state?: DbVerificationState;
          owner_privacy_mode?: DbPrivacyMode;
          short_description?: string;
          full_description?: string;
          background?: string | null;
          goals_and_requirements?: string | null;
          funding_target_label?: string | null;
          funding_target_usd?: number | null;
          cover_image_path?: string | null;
          cover_image_alt?: string | null;
          key_metrics?: Json;
          milestones?: Json;
          published_at?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
        };
        Relationships: [];
      };
      saved_opportunities: {
        Row: {
          id: string;
          user_id: string;
          opportunity_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          opportunity_id: string;
        };
        Update: {
          opportunity_id?: string;
        };
        Relationships: [];
      };
      opportunity_documents: {
        Row: {
          id: string;
          opportunity_id: string;
          uploaded_by: string | null;
          title: string;
          description: string | null;
          document_category: string;
          access_level: DbDocumentAccessLevel;
          storage_bucket: string;
          storage_path: string;
          mime_type: string;
          file_size_bytes: number;
          checksum_sha256: string | null;
          verification_state: DbVerificationState;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          opportunity_id: string;
          uploaded_by?: string | null;
          title: string;
          description?: string | null;
          document_category?: string;
          access_level?: DbDocumentAccessLevel;
          storage_bucket?: string;
          storage_path: string;
          mime_type: string;
          file_size_bytes: number;
          checksum_sha256?: string | null;
          verification_state?: DbVerificationState;
        };
        Update: {
          title?: string;
          description?: string | null;
          document_category?: string;
          access_level?: DbDocumentAccessLevel;
          verification_state?: DbVerificationState;
        };
        Relationships: [];
      };
      opportunity_ai_analyses: {
        Row: {
          id: string;
          opportunity_id: string;
          requested_by: string | null;
          version_number: number;
          is_latest: boolean;
          provider: string;
          model_name: string;
          summary: string;
          suggested_category: string;
          missing_information: Json;
          review_questions: Json;
          investment_thesis: string | null;
          risk_considerations: Json;
          prompt_tokens: number | null;
          completion_tokens: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          opportunity_id: string;
          requested_by?: string | null;
          version_number: number;
          is_latest?: boolean;
          provider?: string;
          model_name: string;
          summary: string;
          suggested_category: string;
          missing_information?: Json;
          review_questions?: Json;
          investment_thesis?: string | null;
          risk_considerations?: Json;
          prompt_tokens?: number | null;
          completion_tokens?: number | null;
        };
        Update: {
          is_latest?: boolean;
        };
        Relationships: [];
      };
      interest_requests: {
        Row: {
          id: string;
          opportunity_id: string;
          investor_id: string;
          owner_id: string;
          indicative_ticket_range: string;
          intro_message: string;
          status: DbInterestStatus;
          owner_response_note: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          opportunity_id: string;
          investor_id: string;
          owner_id: string;
          indicative_ticket_range: string;
          intro_message: string;
          status?: DbInterestStatus;
          owner_response_note?: string | null;
          reviewed_at?: string | null;
        };
        Update: {
          status?: DbInterestStatus;
          owner_response_note?: string | null;
          reviewed_at?: string | null;
        };
        Relationships: [];
      };
      connections: {
        Row: {
          id: string;
          opportunity_id: string;
          interest_request_id: string | null;
          investor_id: string;
          owner_id: string;
          status: DbConnectionStatus;
          last_message_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          opportunity_id: string;
          interest_request_id?: string | null;
          investor_id: string;
          owner_id: string;
          status?: DbConnectionStatus;
          last_message_at?: string | null;
        };
        Update: {
          status?: DbConnectionStatus;
          last_message_at?: string | null;
        };
        Relationships: [];
      };
      messages: {
        Row: {
          id: string;
          connection_id: string;
          sender_id: string;
          body: string;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          connection_id: string;
          sender_id: string;
          body: string;
          read_at?: string | null;
        };
        Update: {
          read_at?: string | null;
        };
        Relationships: [];
      };
      message_attachments: {
        Row: {
          id: string;
          message_id: string;
          connection_id: string;
          uploaded_by: string;
          storage_bucket: string;
          storage_path: string;
          file_name: string;
          mime_type: string;
          file_size_bytes: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          message_id: string;
          connection_id: string;
          uploaded_by: string;
          storage_bucket?: string;
          storage_path: string;
          file_name: string;
          mime_type: string;
          file_size_bytes: number;
        };
        Update: never;
        Relationships: [];
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          type: string;
          title: string;
          body: string;
          action_url: string | null;
          metadata: Json;
          is_read: boolean;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          type: string;
          title: string;
          body: string;
          action_url?: string | null;
          metadata?: Json;
          is_read?: boolean;
          read_at?: string | null;
        };
        Update: {
          is_read?: boolean;
          read_at?: string | null;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          user_id: string;
          plan_code: DbSubscriptionPlan;
          status: DbSubscriptionStatus;
          provider: DbPaymentProvider;
          provider_customer_code: string | null;
          provider_subscription_code: string | null;
          current_period_start: string | null;
          current_period_end: string | null;
          cancel_at_period_end: boolean;
          canceled_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          plan_code?: DbSubscriptionPlan;
          status?: DbSubscriptionStatus;
          provider?: DbPaymentProvider;
          provider_customer_code?: string | null;
          provider_subscription_code?: string | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          cancel_at_period_end?: boolean;
          canceled_at?: string | null;
        };
        Update: {
          plan_code?: DbSubscriptionPlan;
          status?: DbSubscriptionStatus;
          provider?: DbPaymentProvider;
          provider_customer_code?: string | null;
          provider_subscription_code?: string | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          cancel_at_period_end?: boolean;
          canceled_at?: string | null;
        };
        Relationships: [];
      };
      payment_records: {
        Row: {
          id: string;
          user_id: string;
          subscription_id: string | null;
          opportunity_id: string | null;
          provider: DbPaymentProvider;
          purpose: DbPaymentPurpose;
          provider_reference: string;
          webhook_event_id: string | null;
          amount_minor: number;
          currency: string;
          status: DbPaymentStatus;
          metadata: Json;
          paid_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          subscription_id?: string | null;
          opportunity_id?: string | null;
          provider?: DbPaymentProvider;
          purpose?: DbPaymentPurpose;
          provider_reference: string;
          webhook_event_id?: string | null;
          amount_minor: number;
          currency?: string;
          status?: DbPaymentStatus;
          metadata?: Json;
          paid_at?: string | null;
        };
        Update: {
          subscription_id?: string | null;
          webhook_event_id?: string | null;
          status?: DbPaymentStatus;
          metadata?: Json;
          paid_at?: string | null;
        };
        Relationships: [];
      };
      scout_activities: {
        Row: {
          id: string;
          scout_id: string;
          opportunity_id: string | null;
          activity_type: DbScoutActivityType;
          summary: string;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          scout_id: string;
          opportunity_id?: string | null;
          activity_type: DbScoutActivityType;
          summary: string;
          details?: Json;
        };
        Update: never;
        Relationships: [];
      };
      admin_audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          actor_role: DbAccountRole;
          action: string;
          target_table: string;
          target_id: string | null;
          metadata: Json;
          ip_address: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          actor_id?: string | null;
          actor_role: DbAccountRole;
          action: string;
          target_table: string;
          target_id?: string | null;
          metadata?: Json;
          ip_address?: string | null;
        };
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      opportunity_public_owner_summary: {
        Row: {
          opportunity_id: string;
          owner_privacy_mode: DbPrivacyMode;
          display_name: string;
          location: string | null;
          public_summary: string | null;
        };
        Relationships: [];
      };
      connected_profile_summaries: {
        Row: {
          id: string;
          full_name: string;
          role: DbAccountRole;
          organization: string | null;
          location: string | null;
          avatar_url: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      is_active_account: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      current_user_role: {
        Args: Record<PropertyKey, never>;
        Returns: DbAccountRole | null;
      };
      is_admin: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_active_scout: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      is_opportunity_owner: {
        Args: { target_opp_id: string };
        Returns: boolean;
      };
      scout_can_review_opportunity: {
        Args: { target_opp_id: string };
        Returns: boolean;
      };
      has_approved_opportunity_access: {
        Args: { target_opp_id: string };
        Returns: boolean;
      };
      is_connection_participant: {
        Args: { target_conn_id: string };
        Returns: boolean;
      };
      is_active_connection_participant: {
        Args: { target_conn_id: string };
        Returns: boolean;
      };
      shares_connection_with: {
        Args: { target_user_id: string };
        Returns: boolean;
      };
      try_parse_uuid: {
        Args: { input_text: string };
        Returns: string | null;
      };
      complete_initial_account_type: {
        Args: { target_role: string };
        Returns: DbAccountRole;
      };
    };
    Enums: {
      account_role: DbAccountRole;
      account_status: DbAccountStatus;
      opportunity_category: DbOpportunityCategory;
      opportunity_status: DbOpportunityStatus;
      privacy_mode: DbPrivacyMode;
      document_access_level: DbDocumentAccessLevel;
      verification_state: DbVerificationState;
      interest_status: DbInterestStatus;
      connection_status: DbConnectionStatus;
      subscription_plan: DbSubscriptionPlan;
      subscription_status: DbSubscriptionStatus;
      payment_provider: DbPaymentProvider;
      payment_purpose: DbPaymentPurpose;
      payment_status: DbPaymentStatus;
      scout_activity_type: DbScoutActivityType;
    };
    CompositeTypes: Record<string, never>;
  };
}
