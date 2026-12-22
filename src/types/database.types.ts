export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      app_update_policies: {
        Row: {
          id: number;
          latest_build: string;
          latest_version: string;
          minimum_supported_build: string | null;
          minimum_supported_version: string | null;
          platform: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          latest_build: string;
          latest_version: string;
          minimum_supported_build?: string | null;
          minimum_supported_version?: string | null;
          platform: string;
        };
        Update: {
          id?: never;
          latest_build?: string;
          latest_version?: string;
          minimum_supported_build?: string | null;
          minimum_supported_version?: string | null;
          platform?: string;
        };
        Relationships: [
          {
            foreignKeyName: "app_update_policies_latest_release_fkey";
            columns: ["platform", "latest_version", "latest_build"];
            isOneToOne: false;
            referencedRelation: "app_update_releases";
            referencedColumns: ["platform", "version", "build"];
          },
          {
            foreignKeyName: "app_update_policies_minimum_release_fkey";
            columns: ["platform", "minimum_supported_version", "minimum_supported_build"];
            isOneToOne: false;
            referencedRelation: "app_update_releases";
            referencedColumns: ["platform", "version", "build"];
          },
        ];
      };
      app_update_releases: {
        Row: {
          build: string;
          changes: string[];
          id: number;
          minor_change: string | null;
          platform: string;
          published_at: string | null;
          title: string;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          build: string;
          changes: string[];
          id?: never;
          minor_change?: string | null;
          platform: string;
          published_at?: string | null;
          title: string;
          version: string;
        };
        Update: {
          build?: string;
          changes?: string[];
          id?: never;
          minor_change?: string | null;
          platform?: string;
          published_at?: string | null;
          title?: string;
          version?: string;
        };
        Relationships: [];
      };
      folders: {
        Row: {
          created_at: string;
          csv_source_name: string | null;
          id: number;
          kind: Database["public"]["Enums"]["folder_kind"];
          last_added_at: string | null;
          name: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          csv_source_name?: string | null;
          id?: never;
          kind?: Database["public"]["Enums"]["folder_kind"];
          last_added_at?: string | null;
          name: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          csv_source_name?: string | null;
          id?: never;
          kind?: Database["public"]["Enums"]["folder_kind"];
          last_added_at?: string | null;
          name?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "folders_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      import_failures: {
        Row: {
          id: number;
          job_id: number;
          product_name: string | null;
          reason: Database["public"]["Enums"]["import_fail_reason"];
          row_number: number;
          source_folder_name: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          job_id: number;
          product_name?: string | null;
          reason: Database["public"]["Enums"]["import_fail_reason"];
          row_number: number;
          source_folder_name?: string | null;
          user_id: string;
        };
        Update: {
          id?: never;
          job_id?: number;
          product_name?: string | null;
          reason?: Database["public"]["Enums"]["import_fail_reason"];
          row_number?: number;
          source_folder_name?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "import_failures_job_id_user_id_fkey";
            columns: ["job_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "import_jobs";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "import_failures_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      import_jobs: {
        Row: {
          duplicate_count: number;
          failed_count: number;
          finished_at: string | null;
          id: number;
          request_id: string;
          result: Json | null;
          started_at: string;
          status: Database["public"]["Enums"]["import_status"];
          success_count: number;
          total_count: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          duplicate_count?: number;
          failed_count?: number;
          finished_at?: string | null;
          id?: never;
          request_id: string;
          result?: Json | null;
          started_at?: string;
          status?: Database["public"]["Enums"]["import_status"];
          success_count?: number;
          total_count: number;
          user_id: string;
        };
        Update: {
          duplicate_count?: number;
          failed_count?: number;
          finished_at?: string | null;
          id?: never;
          request_id?: string;
          result?: Json | null;
          started_at?: string;
          status?: Database["public"]["Enums"]["import_status"];
          success_count?: number;
          total_count?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "import_jobs_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      legal_policies: {
        Row: {
          created_at: string;
          document_url: string;
          effective_at: string;
          id: number;
          kind: string;
          requires_reconsent: boolean;
          version: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          document_url: string;
          effective_at: string;
          id?: never;
          kind: string;
          requires_reconsent?: boolean;
          version: string;
        };
        Update: {
          created_at?: string;
          document_url?: string;
          effective_at?: string;
          id?: never;
          kind?: string;
          requires_reconsent?: boolean;
          version?: string;
        };
        Relationships: [];
      };
      product_folders: {
        Row: {
          created_at: string;
          folder_id: number;
          product_id: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          folder_id: number;
          product_id: number;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          folder_id?: number;
          product_id?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "product_folders_folder_fkey";
            columns: ["folder_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "folders";
            referencedColumns: ["id", "user_id"];
          },
          {
            foreignKeyName: "product_folders_product_fkey";
            columns: ["product_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      products: {
        Row: {
          brand: string | null;
          created_at: string;
          id: number;
          image_checked_at: string | null;
          image_url: string | null;
          name: string;
          owned_previous_wish_level: Database["public"]["Enums"]["wish_level"] | null;
          price: number | null;
          restriction_labels: string[];
          saved_at: string;
          source: string | null;
          updated_at: string;
          url: string;
          user_id: string;
          wish_level: Database["public"]["Enums"]["wish_level"] | null;
        };
        ComputedFields: never;
        Insert: {
          brand?: string | null;
          created_at?: string;
          id?: never;
          image_checked_at?: string | null;
          image_url?: string | null;
          name: string;
          owned_previous_wish_level?: Database["public"]["Enums"]["wish_level"] | null;
          price?: number | null;
          restriction_labels?: string[];
          saved_at?: string;
          source?: string | null;
          updated_at?: string;
          url: string;
          user_id?: string;
          wish_level?: Database["public"]["Enums"]["wish_level"] | null;
        };
        Update: {
          brand?: string | null;
          created_at?: string;
          id?: never;
          image_checked_at?: string | null;
          image_url?: string | null;
          name?: string;
          owned_previous_wish_level?: Database["public"]["Enums"]["wish_level"] | null;
          price?: number | null;
          restriction_labels?: string[];
          saved_at?: string;
          source?: string | null;
          updated_at?: string;
          url?: string;
          user_id?: string;
          wish_level?: Database["public"]["Enums"]["wish_level"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          age_confirmed_at: string | null;
          avatar_path: string | null;
          community_policy_agreed_at: string | null;
          created_at: string;
          id: string;
          nickname: string;
          restricted_until: string | null;
          signup_completed_at: string | null;
          status: Database["public"]["Enums"]["account_status"];
          suspended_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          age_confirmed_at?: string | null;
          avatar_path?: string | null;
          community_policy_agreed_at?: string | null;
          created_at?: string;
          id: string;
          nickname: string;
          restricted_until?: string | null;
          signup_completed_at?: string | null;
          status?: Database["public"]["Enums"]["account_status"];
          suspended_at?: string | null;
          updated_at?: string;
        };
        Update: {
          age_confirmed_at?: string | null;
          avatar_path?: string | null;
          community_policy_agreed_at?: string | null;
          created_at?: string;
          id?: string;
          nickname?: string;
          restricted_until?: string | null;
          signup_completed_at?: string | null;
          status?: Database["public"]["Enums"]["account_status"];
          suspended_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      push_tokens: {
        Row: {
          created_at: string;
          id: number;
          platform: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          platform: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: never;
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "push_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_policy: { Args: { target_policy_id: number }; Returns: undefined };
      acknowledge_sanction_notice: { Args: { sanction_id: number }; Returns: undefined };
      add_products_to_folders: {
        Args: { folder_ids: number[]; target_product_ids: number[] };
        Returns: undefined;
      };
      admin_console: {
        Args: {
          actor: string;
          actor_session: string;
          page_number?: number;
          report_id?: number;
          resource: string;
          search_query?: string;
          status_filter?: string;
          type_filter?: string;
        };
        Returns: Json;
      };
      admin_content_action: {
        Args: {
          actor: string;
          actor_session: string;
          category: string;
          explanation: string;
          new_status: string;
          operation: string;
          report: number;
          request_id: string;
        };
        Returns: string;
      };
      admin_find_analytics_consent_member: {
        Args: { actor: string; actor_session: string; search_query: string };
        Returns: Json;
      };
      admin_notice: {
        Args: {
          actor: string;
          actor_session: string;
          operation: string;
          payload?: Json;
          request_id?: string;
          target_id?: number;
        };
        Returns: Json;
      };
      admin_prepare_sanction: {
        Args: {
          actor: string;
          actor_session: string;
          category: string;
          explanation: string;
          operation: string;
          report?: number;
          request_id: string;
          target_user: string;
        };
        Returns: Json;
      };
      admin_report_detail: {
        Args: { actor: string; actor_session: string; before_report_id?: number; report: number };
        Returns: Json;
      };
      admin_report_group_status: {
        Args: {
          actor: string;
          actor_session: string;
          category: string;
          explanation: string;
          new_status: string;
          report: number;
          request_id: string;
        };
        Returns: string;
      };
      admin_report_groups: {
        Args: { actor: string; actor_session: string; before_id?: number };
        Returns: Json;
      };
      admin_sanction_request: {
        Args: { actor: string; actor_session: string; mark_failed?: boolean; request_id: string };
        Returns: Json;
      };
      admin_set_retention_hold: {
        Args: {
          actor: string;
          actor_session: string;
          hold_id: number;
          hold_type: string;
          is_held: boolean;
        };
        Returns: boolean;
      };
      admin_withdraw_analytics_consent: {
        Args: {
          actor: string;
          actor_session: string;
          target_email: string;
          withdraw_overseas_transfer?: boolean;
          withdraw_usage_analysis?: boolean;
        };
        Returns: Json;
      };
      admin_withdraw_analytics_consent_member: {
        Args: {
          actor: string;
          actor_session: string;
          target_user: string;
          withdraw_overseas_transfer: boolean;
          withdraw_usage_analysis: boolean;
        };
        Returns: Json;
      };
      agree_community_policy: { Args: Record<PropertyKey, never>; Returns: string };
      block_community_author: {
        Args: { target_id: number; target_type: string };
        Returns: undefined;
      };
      claim_amplitude_deletions: { Args: Record<PropertyKey, never>; Returns: Json };
      claim_notification_pushes: { Args: { receipts?: boolean }; Returns: Json };
      claim_signup_completion: { Args: Record<PropertyKey, never>; Returns: boolean };
      claim_underage_deletion: { Args: { target: string }; Returns: boolean };
      complete_login_consent: {
        Args: { age_confirmed: boolean; privacy_policy_id: number; terms_policy_id: number };
        Returns: undefined;
      };
      create_comment: {
        Args: {
          comment_content: string;
          parent_comment_id?: number;
          request_id: string;
          target_post_id: number;
        };
        Returns: Json;
      };
      create_post: {
        Args: {
          post_content: string;
          post_kind: Database["public"]["Enums"]["post_type"];
          product_ids: number[];
          request_id: string;
        };
        Returns: string;
      };
      delete_comment: { Args: { target_comment_id: number }; Returns: undefined };
      delete_community_post: { Args: { target_post_id: number }; Returns: undefined };
      delete_product_memo: { Args: { target_product_id: number }; Returns: string };
      delete_products: { Args: { target_product_ids: number[] }; Returns: number };
      dismiss_first_visit_guide: {
        Args: { target_guide_kind: string; target_user_id: string };
        Returns: undefined;
      };
      due_underage_deletions: {
        Args: Record<PropertyKey, never>;
        Returns: {
          apple_refresh_token: string;
          user_id: string;
        }[];
      };
      fill_product_image: {
        Args: { product_image_url?: string; target_product_id: number };
        Returns: string;
      };
      finish_amplitude_deletions: {
        Args: { claim_id: string; error_code?: string; succeeded: boolean };
        Returns: number;
      };
      finish_notification_push: {
        Args: {
          claim_id: string;
          delivery_id: number;
          error_code?: string;
          outcome: string;
          ticket?: string;
        };
        Returns: boolean;
      };
      get_account_access: { Args: Record<PropertyKey, never>; Returns: Json };
      get_analytics_consent: { Args: Record<PropertyKey, never>; Returns: Json };
      get_app_notifications: {
        Args: { after_created_at?: string; after_key?: string };
        Returns: Json;
      };
      get_community_comments: {
        Args: { after_created_at?: string; after_id?: number; target_post_id: number };
        Returns: Json;
      };
      get_community_feed: {
        Args: { after_created_at?: string; after_id?: number; feed_type?: string };
        Returns: Json;
      };
      get_community_post: { Args: { target_post_id: number }; Returns: Json };
      get_featured_notice: { Args: Record<PropertyKey, never>; Returns: Json };
      get_first_visit_guides: { Args: { target_user_id: string }; Returns: string[] };
      get_my_community_activity: {
        Args: { activity_type: string; after_activity_at?: string; after_id?: number };
        Returns: Json;
      };
      get_notifications: { Args: { after_created_at?: string; after_id?: number }; Returns: Json };
      get_pending_policies: {
        Args: Record<PropertyKey, never>;
        Returns: {
          created_at: string;
          document_url: string;
          effective_at: string;
          id: number;
          kind: string;
          requires_reconsent: boolean;
          version: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "legal_policies";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      get_product_memo: { Args: { target_product_id: number }; Returns: string };
      get_push_enabled: { Args: Record<PropertyKey, never>; Returns: boolean };
      has_unread_notices: { Args: Record<PropertyKey, never>; Returns: boolean };
      has_unread_notifications: { Args: Record<PropertyKey, never>; Returns: boolean };
      import_csv: { Args: { import_plan: Json; request_id: string }; Returns: Json };
      lookup_login_policy_status: {
        Args: { identity_provider: string; identity_subject: string };
        Returns: Json;
      };
      lookup_suspended_identity: {
        Args: { identity_provider: string; identity_subject: string };
        Returns: Json;
      };
      mark_notifications_checked: { Args: Record<PropertyKey, never>; Returns: string };
      move_products_to_folder: {
        Args: {
          keep_other_folders?: boolean;
          source_folder_id: number;
          target_folder_id: number;
          target_product_ids: number[];
        };
        Returns: number;
      };
      record_withdrawal_survey: {
        Args: { custom_text: string; reasons: Database["public"]["Enums"]["withdrawal_reason"][] };
        Returns: undefined;
      };
      register_push_token: {
        Args: { new_platform: string; new_token: string };
        Returns: undefined;
      };
      remove_products_from_folder: {
        Args: { folder_id: number; target_product_ids: number[] };
        Returns: number;
      };
      report_community_content: {
        Args: {
          report_detail?: string;
          report_reason: string;
          target_id: number;
          target_type: string;
        };
        Returns: string;
      };
      save_product: {
        Args: {
          folder_ids?: number[];
          product_brand?: string;
          product_image_url?: string;
          product_name: string;
          product_price?: number;
          product_restriction_labels?: string[];
          product_source?: string;
          product_url: string;
          product_wish_level?: Database["public"]["Enums"]["wish_level"];
        };
        Returns: {
          is_duplicate: boolean;
          product_id: number;
        }[];
      };
      set_analytics_consent: {
        Args: { consent_source: string; overseas_transfer: boolean; usage_analysis: boolean };
        Returns: Json;
      };
      set_avatar: { Args: { new_path: string }; Returns: undefined };
      set_comment_like: { Args: { is_liked: boolean; target_comment_id: number }; Returns: Json };
      set_community_like: { Args: { is_liked: boolean; target_post_id: number }; Returns: Json };
      set_community_vote: { Args: { target_post_id: number; vote_option: string }; Returns: Json };
      set_owned: {
        Args: {
          is_owned: boolean;
          keep_other_folders?: boolean;
          new_wish_level?: Database["public"]["Enums"]["wish_level"];
          target_product_id: number;
        };
        Returns: undefined;
      };
      set_product_folders: {
        Args: { folder_ids: number[]; target_product_id: number };
        Returns: undefined;
      };
      set_product_memo: { Args: { memo_body: string; target_product_id: number }; Returns: string };
      set_push_enabled: { Args: { enabled: boolean }; Returns: boolean };
      store_apple_refresh_token: {
        Args: { refresh_token: string; target_user: string };
        Returns: undefined;
      };
      update_comment: {
        Args: { comment_content: string; target_comment_id: number };
        Returns: Json;
      };
      update_nickname: { Args: { new_nickname: string }; Returns: string };
    };
    Enums: {
      account_status: "active" | "warning" | "community_restricted" | "suspended";
      folder_kind: "custom" | "owned";
      import_fail_reason:
        | "EMPTY_PRODUCT_NAME"
        | "EMPTY_PRODUCT_URL"
        | "INVALID_PRODUCT_URL"
        | "CSV_ROW_PARSE_ERROR"
        | "INVALID_PRODUCT_DATA"
        | "RESTRICTED_PRODUCT"
        | "FOLDER_LIMIT_EXCEEDED"
        | "FOLDER_SAVE_FAILED";
      import_status: "processing" | "completed" | "failed";
      notification_type: "vote_ended" | "post_commented" | "post_liked" | "comment_liked";
      post_type: "post" | "vote";
      report_reason: "abuse" | "spam" | "inappropriate" | "other" | "underage";
      report_status: "received" | "reviewing" | "resolved" | "rejected";
      report_target: "post" | "comment";
      vote_choice: "buy" | "not";
      wish_level: "high" | "medium" | "low";
      withdrawal_reason:
        "rarely_used" | "missing_feature" | "other_service" | "hard_to_use" | "frequent_error";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      account_status: ["active", "warning", "community_restricted", "suspended"],
      folder_kind: ["custom", "owned"],
      import_fail_reason: [
        "EMPTY_PRODUCT_NAME",
        "EMPTY_PRODUCT_URL",
        "INVALID_PRODUCT_URL",
        "CSV_ROW_PARSE_ERROR",
        "INVALID_PRODUCT_DATA",
        "RESTRICTED_PRODUCT",
        "FOLDER_LIMIT_EXCEEDED",
        "FOLDER_SAVE_FAILED",
      ],
      import_status: ["processing", "completed", "failed"],
      notification_type: ["vote_ended", "post_commented", "post_liked", "comment_liked"],
      post_type: ["post", "vote"],
      report_reason: ["abuse", "spam", "inappropriate", "other", "underage"],
      report_status: ["received", "reviewing", "resolved", "rejected"],
      report_target: ["post", "comment"],
      vote_choice: ["buy", "not"],
      wish_level: ["high", "medium", "low"],
      withdrawal_reason: [
        "rarely_used",
        "missing_feature",
        "other_service",
        "hard_to_use",
        "frequent_error",
      ],
    },
  },
} as const;
