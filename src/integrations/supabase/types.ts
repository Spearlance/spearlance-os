export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_2fa_status: {
        Row: {
          created_at: string | null
          enrollment_required_by: string | null
          id: string
          is_enrolled: boolean
          last_verified_at: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          enrollment_required_by?: string | null
          id?: string
          is_enrolled?: boolean
          last_verified_at?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          enrollment_required_by?: string | null
          id?: string
          is_enrolled?: boolean
          last_verified_at?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      admin_audit_logs: {
        Row: {
          action: string
          admin_user_id: string | null
          created_at: string | null
          id: string
          new_value: Json | null
          old_value: Json | null
          target_client_id: string | null
          target_user_id: string | null
        }
        Insert: {
          action: string
          admin_user_id?: string | null
          created_at?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          target_client_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          admin_user_id?: string | null
          created_at?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          target_client_id?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      admin_rate_limits: {
        Row: {
          admin_user_id: string
          created_at: string | null
          id: string
          operation: string
          request_count: number
          updated_at: string | null
          window_start: string
        }
        Insert: {
          admin_user_id: string
          created_at?: string | null
          id?: string
          operation: string
          request_count?: number
          updated_at?: string | null
          window_start?: string
        }
        Update: {
          admin_user_id?: string
          created_at?: string | null
          id?: string
          operation?: string
          request_count?: number
          updated_at?: string | null
          window_start?: string
        }
        Relationships: []
      }
      ai_generated_reports: {
        Row: {
          client_id: string
          created_at: string | null
          created_by: string | null
          data_snapshot: Json | null
          date_range_end: string
          date_range_start: string
          executive_summary: string | null
          id: string
          report_content: string
          report_name: string
          report_type: string
          selected_channels: string[] | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          created_by?: string | null
          data_snapshot?: Json | null
          date_range_end: string
          date_range_start: string
          executive_summary?: string | null
          id?: string
          report_content: string
          report_name: string
          report_type: string
          selected_channels?: string[] | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          data_snapshot?: Json | null
          date_range_end?: string
          date_range_start?: string
          executive_summary?: string | null
          id?: string
          report_content?: string
          report_name?: string
          report_type?: string
          selected_channels?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_generated_reports_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_generated_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      analytics_workspace_keys: {
        Row: {
          active: boolean | null
          client_id: string
          created_at: string | null
          id: string
          last_event_at: string | null
          site_name: string | null
          workspace_key: string
        }
        Insert: {
          active?: boolean | null
          client_id: string
          created_at?: string | null
          id?: string
          last_event_at?: string | null
          site_name?: string | null
          workspace_key: string
        }
        Update: {
          active?: boolean | null
          client_id?: string
          created_at?: string | null
          id?: string
          last_event_at?: string | null
          site_name?: string | null
          workspace_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "analytics_workspace_keys_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      api_error_logs: {
        Row: {
          client_id: string | null
          created_at: string
          error_message: string
          error_type: string | null
          function_name: string
          id: string
          metadata: Json | null
          resolved: boolean | null
          resolved_at: string | null
          resolved_by: string | null
          user_id: string | null
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          error_message: string
          error_type?: string | null
          function_name: string
          id?: string
          metadata?: Json | null
          resolved?: boolean | null
          resolved_at?: string | null
          resolved_by?: string | null
          user_id?: string | null
        }
        Update: {
          client_id?: string | null
          created_at?: string
          error_message?: string
          error_type?: string | null
          function_name?: string
          id?: string
          metadata?: Json | null
          resolved?: boolean | null
          resolved_at?: string | null
          resolved_by?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "api_error_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_records: {
        Row: {
          action_scope: string
          client_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          expires_at: string
          id: string
          payload_hash: string
          reason: string | null
          requested_by: string | null
          state: string
          target: string
          task_ref_id: string
        }
        Insert: {
          action_scope: string
          client_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at: string
          id?: string
          payload_hash: string
          reason?: string | null
          requested_by?: string | null
          state?: string
          target: string
          task_ref_id: string
        }
        Update: {
          action_scope?: string
          client_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          expires_at?: string
          id?: string
          payload_hash?: string
          reason?: string | null
          requested_by?: string | null
          state?: string
          target?: string
          task_ref_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_records_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "approval_records_task_fk"
            columns: ["client_id", "task_ref_id"]
            isOneToOne: false
            referencedRelation: "fulfillment_task_refs"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      asset_folders: {
        Row: {
          client_id: string
          color: string | null
          created_at: string | null
          created_by: string | null
          id: string
          name: string
          parent_folder_id: string | null
          thumbnail_asset_id: string | null
          updated_at: string | null
        }
        Insert: {
          client_id: string
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name: string
          parent_folder_id?: string | null
          thumbnail_asset_id?: string | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          color?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name?: string
          parent_folder_id?: string | null
          thumbnail_asset_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_folders_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_folders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_folders_parent_folder_id_fkey"
            columns: ["parent_folder_id"]
            isOneToOne: false
            referencedRelation: "asset_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_folders_thumbnail_asset_id_fkey"
            columns: ["thumbnail_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_versions: {
        Row: {
          asset_id: string
          created_at: string | null
          created_by: string | null
          file_url: string | null
          id: string
          notes: string | null
          upload_blob: string | null
          version_number: number
        }
        Insert: {
          asset_id: string
          created_at?: string | null
          created_by?: string | null
          file_url?: string | null
          id?: string
          notes?: string | null
          upload_blob?: string | null
          version_number: number
        }
        Update: {
          asset_id?: string
          created_at?: string | null
          created_by?: string | null
          file_url?: string | null
          id?: string
          notes?: string | null
          upload_blob?: string | null
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "asset_versions_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_versions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          ai_description: string | null
          ai_embedding: string | null
          ai_processed_at: string | null
          client_id: string
          created_at: string | null
          created_by: string | null
          current_version_id: string | null
          file_url: string | null
          folder_id: string | null
          id: string
          preview_url: string | null
          storage_type: Database["public"]["Enums"]["storage_type"]
          tags: string[] | null
          title: string
          type: Database["public"]["Enums"]["asset_type"] | null
          upload_blob: string | null
        }
        Insert: {
          ai_description?: string | null
          ai_embedding?: string | null
          ai_processed_at?: string | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          current_version_id?: string | null
          file_url?: string | null
          folder_id?: string | null
          id?: string
          preview_url?: string | null
          storage_type: Database["public"]["Enums"]["storage_type"]
          tags?: string[] | null
          title: string
          type?: Database["public"]["Enums"]["asset_type"] | null
          upload_blob?: string | null
        }
        Update: {
          ai_description?: string | null
          ai_embedding?: string | null
          ai_processed_at?: string | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          current_version_id?: string | null
          file_url?: string | null
          folder_id?: string | null
          id?: string
          preview_url?: string | null
          storage_type?: Database["public"]["Enums"]["storage_type"]
          tags?: string[] | null
          title?: string
          type?: Database["public"]["Enums"]["asset_type"] | null
          upload_blob?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assets_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_current_version_fkey"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "asset_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "asset_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      authority_baselines: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          measurement_scope: string
          metric_name: string
          metric_value: number
          platform: string
          record_key: string | null
          report_url: string | null
          reporting_month: string
          source_url: string | null
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          measurement_scope?: string
          metric_name: string
          metric_value: number
          platform?: string
          record_key?: string | null
          report_url?: string | null
          reporting_month: string
          source_url?: string | null
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          measurement_scope?: string
          metric_name?: string
          metric_value?: number
          platform?: string
          record_key?: string | null
          report_url?: string | null
          reporting_month?: string
          source_url?: string | null
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_baselines_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      authority_credentials: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          credential_id: string | null
          credential_name: string
          credential_status: string
          credential_type: string
          data_source: string | null
          entity_id: string
          expiry_date: string | null
          first_discovered_on: string | null
          id: string
          issued_date: string | null
          issuer: string
          last_verified_at: string | null
          record_key: string | null
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          credential_id?: string | null
          credential_name: string
          credential_status?: string
          credential_type?: string
          data_source?: string | null
          entity_id: string
          expiry_date?: string | null
          first_discovered_on?: string | null
          id?: string
          issued_date?: string | null
          issuer: string
          last_verified_at?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          credential_id?: string | null
          credential_name?: string
          credential_status?: string
          credential_type?: string
          data_source?: string | null
          entity_id?: string
          expiry_date?: string | null
          first_discovered_on?: string | null
          id?: string
          issued_date?: string | null
          issuer?: string
          last_verified_at?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_credentials_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_credentials_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_entities: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          description: string | null
          entity_type: string
          first_discovered_on: string | null
          id: string
          is_primary: boolean
          last_verified_at: string | null
          name: string
          record_key: string | null
          role_title: string | null
          source_url: string | null
          status: string
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          entity_type: string
          first_discovered_on?: string | null
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          name: string
          record_key?: string | null
          role_title?: string | null
          source_url?: string | null
          status?: string
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          entity_type?: string
          first_discovered_on?: string | null
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          name?: string
          record_key?: string | null
          role_title?: string | null
          source_url?: string | null
          status?: string
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_entities_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      authority_entity_profiles: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          entity_id: string
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          platform_name: string
          profile_type: string
          profile_url: string
          record_key: string | null
          sameas_eligibility: string
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          platform_name: string
          profile_type?: string
          profile_url: string
          record_key?: string | null
          sameas_eligibility?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          platform_name?: string
          profile_type?: string
          profile_url?: string
          record_key?: string | null
          sameas_eligibility?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_entity_profiles_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_entity_profiles_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_memberships: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          entity_id: string
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          membership_status: string
          organization: string
          record_key: string | null
          relationship_type: string
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          membership_status?: string
          organization: string
          record_key?: string | null
          relationship_type?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          membership_status?: string
          organization?: string
          record_key?: string | null
          relationship_type?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_memberships_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_memberships_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_opportunities: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          entity_id: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          opportunity_deadline: string | null
          opportunity_rationale: string | null
          opportunity_stage: string
          opportunity_target: string | null
          opportunity_type: string
          organization: string | null
          provider_result_id: string | null
          record_key: string
          source_url: string | null
          title: string
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          opportunity_deadline?: string | null
          opportunity_rationale?: string | null
          opportunity_stage?: string
          opportunity_target?: string | null
          opportunity_type: string
          organization?: string | null
          provider_result_id?: string | null
          record_key: string
          source_url?: string | null
          title: string
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          opportunity_deadline?: string | null
          opportunity_rationale?: string | null
          opportunity_stage?: string
          opportunity_target?: string | null
          opportunity_type?: string
          organization?: string | null
          provider_result_id?: string | null
          record_key?: string
          source_url?: string | null
          title?: string
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_opportunities_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_opportunities_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_opportunity_services: {
        Row: {
          client_id: string
          created_at: string
          opportunity_id: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          opportunity_id: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          opportunity_id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_opportunity_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_opportunity_services_opp_fk"
            columns: ["client_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "authority_opportunities"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_opportunity_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_project_service_areas: {
        Row: {
          client_id: string
          created_at: string
          project_id: string
          service_area_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          project_id: string
          service_area_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          project_id?: string
          service_area_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_project_service_areas_area_fk"
            columns: ["client_id", "service_area_id"]
            isOneToOne: false
            referencedRelation: "service_areas"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_project_service_areas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_project_service_areas_project_fk"
            columns: ["client_id", "project_id"]
            isOneToOne: false
            referencedRelation: "authority_projects"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_project_services: {
        Row: {
          client_id: string
          created_at: string
          project_id: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          project_id: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          project_id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_project_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_project_services_project_fk"
            columns: ["client_id", "project_id"]
            isOneToOne: false
            referencedRelation: "authority_projects"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_project_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_projects: {
        Row: {
          case_study_page_id: string | null
          client_id: string
          completion_date: string | null
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          project_code: string
          project_location: string | null
          project_summary: string | null
          publication_permission: string
          record_key: string | null
          source_url: string | null
          title: string
          updated_at: string
          verification_status: string
        }
        Insert: {
          case_study_page_id?: string | null
          client_id: string
          completion_date?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          project_code: string
          project_location?: string | null
          project_summary?: string | null
          publication_permission?: string
          record_key?: string | null
          source_url?: string | null
          title: string
          updated_at?: string
          verification_status?: string
        }
        Update: {
          case_study_page_id?: string | null
          client_id?: string
          completion_date?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          project_code?: string
          project_location?: string | null
          project_summary?: string | null
          publication_permission?: string
          record_key?: string | null
          source_url?: string | null
          title?: string
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_projects_page_fk"
            columns: ["client_id", "case_study_page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_review_service_areas: {
        Row: {
          client_id: string
          created_at: string
          review_id: string
          service_area_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          review_id: string
          service_area_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          review_id?: string
          service_area_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_review_service_areas_area_fk"
            columns: ["client_id", "service_area_id"]
            isOneToOne: false
            referencedRelation: "service_areas"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_review_service_areas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_review_service_areas_review_fk"
            columns: ["client_id", "review_id"]
            isOneToOne: false
            referencedRelation: "authority_reviews"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_review_services: {
        Row: {
          client_id: string
          created_at: string
          review_id: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          review_id: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          review_id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_review_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_review_services_review_fk"
            columns: ["client_id", "review_id"]
            isOneToOne: false
            referencedRelation: "authority_reviews"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_review_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      authority_reviews: {
        Row: {
          client_id: string
          client_location_id: string | null
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          maps_listing_id: string | null
          platform: string
          platform_review_id: string
          published_date: string | null
          rating: number | null
          record_key: string | null
          response_status: string
          review_response_text: string | null
          review_text: string | null
          review_url: string | null
          reviewer: string | null
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          maps_listing_id?: string | null
          platform: string
          platform_review_id: string
          published_date?: string | null
          rating?: number | null
          record_key?: string | null
          response_status?: string
          review_response_text?: string | null
          review_text?: string | null
          review_url?: string | null
          reviewer?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          maps_listing_id?: string | null
          platform?: string
          platform_review_id?: string
          published_date?: string | null
          rating?: number | null
          record_key?: string | null
          response_status?: string
          review_response_text?: string | null
          review_text?: string | null
          review_url?: string | null
          reviewer?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "authority_reviews_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "authority_reviews_listing_fk"
            columns: ["client_id", "maps_listing_id"]
            isOneToOne: false
            referencedRelation: "maps_listings"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "authority_reviews_location_fk"
            columns: ["client_id", "client_location_id"]
            isOneToOne: false
            referencedRelation: "client_locations"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      automation_routine_tools: {
        Row: {
          client_id: string
          created_at: string
          routine_id: string
          tool_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          routine_id: string
          tool_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          routine_id?: string
          tool_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_routine_tools_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_routine_tools_routine_id_fkey"
            columns: ["routine_id"]
            isOneToOne: false
            referencedRelation: "automation_routines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_routine_tools_tool_fk"
            columns: ["client_id", "tool_id"]
            isOneToOne: false
            referencedRelation: "marketing_tools"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      automation_routines: {
        Row: {
          activation_approved_at: string | null
          activation_approved_by: string | null
          client_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          last_run_note: string | null
          last_verified_at: string | null
          module_key: string | null
          name: string
          notes: string | null
          reads_from: string | null
          record_key: string | null
          routine_key: string
          routine_last_run_at: string | null
          routine_last_successful_run: string | null
          routine_run_status: string
          routine_schedule: string | null
          routine_trigger_owner: string
          state: string
          updated_at: string
          uses_llm: boolean | null
          verification_status: string
          writes_to: string | null
        }
        Insert: {
          activation_approved_at?: string | null
          activation_approved_by?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          last_run_note?: string | null
          last_verified_at?: string | null
          module_key?: string | null
          name: string
          notes?: string | null
          reads_from?: string | null
          record_key?: string | null
          routine_key: string
          routine_last_run_at?: string | null
          routine_last_successful_run?: string | null
          routine_run_status?: string
          routine_schedule?: string | null
          routine_trigger_owner?: string
          state?: string
          updated_at?: string
          uses_llm?: boolean | null
          verification_status?: string
          writes_to?: string | null
        }
        Update: {
          activation_approved_at?: string | null
          activation_approved_by?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          last_run_note?: string | null
          last_verified_at?: string | null
          module_key?: string | null
          name?: string
          notes?: string | null
          reads_from?: string | null
          record_key?: string | null
          routine_key?: string
          routine_last_run_at?: string | null
          routine_last_successful_run?: string | null
          routine_run_status?: string
          routine_schedule?: string | null
          routine_trigger_owner?: string
          state?: string
          updated_at?: string
          uses_llm?: boolean | null
          verification_status?: string
          writes_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "automation_routines_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_routines_module_key_fkey"
            columns: ["module_key"]
            isOneToOne: false
            referencedRelation: "fulfillment_modules"
            referencedColumns: ["key"]
          },
        ]
      }
      avatar_evidence: {
        Row: {
          avatar_id: string
          created_at: string | null
          evidence_type: string
          excerpt_text: string | null
          id: string
          source_url: string | null
          uploaded_file: string | null
        }
        Insert: {
          avatar_id: string
          created_at?: string | null
          evidence_type: string
          excerpt_text?: string | null
          id?: string
          source_url?: string | null
          uploaded_file?: string | null
        }
        Update: {
          avatar_id?: string
          created_at?: string | null
          evidence_type?: string
          excerpt_text?: string | null
          id?: string
          source_url?: string | null
          uploaded_file?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "avatar_evidence_avatar_id_fkey"
            columns: ["avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
        ]
      }
      avatars: {
        Row: {
          ad_hooks: string[] | null
          ai_summary: string | null
          ai_summary_generated_at: string | null
          avatar_name: string
          channels: string[] | null
          client_id: string
          demographics: string | null
          firmographics: string | null
          generated_image_url: string | null
          generated_image_urls: string[] | null
          goals: string | null
          id: string
          keywords: string[] | null
          motivators: string | null
          objections: string | null
          pains: string | null
          price_range: string | null
          pricing_model: string | null
          primary_image_url: string | null
          service_areas: string[] | null
          tone_voice: string | null
          updated_at: string | null
        }
        Insert: {
          ad_hooks?: string[] | null
          ai_summary?: string | null
          ai_summary_generated_at?: string | null
          avatar_name: string
          channels?: string[] | null
          client_id: string
          demographics?: string | null
          firmographics?: string | null
          generated_image_url?: string | null
          generated_image_urls?: string[] | null
          goals?: string | null
          id?: string
          keywords?: string[] | null
          motivators?: string | null
          objections?: string | null
          pains?: string | null
          price_range?: string | null
          pricing_model?: string | null
          primary_image_url?: string | null
          service_areas?: string[] | null
          tone_voice?: string | null
          updated_at?: string | null
        }
        Update: {
          ad_hooks?: string[] | null
          ai_summary?: string | null
          ai_summary_generated_at?: string | null
          avatar_name?: string
          channels?: string[] | null
          client_id?: string
          demographics?: string | null
          firmographics?: string | null
          generated_image_url?: string | null
          generated_image_urls?: string[] | null
          goals?: string | null
          id?: string
          keywords?: string[] | null
          motivators?: string | null
          objections?: string | null
          pains?: string | null
          price_range?: string | null
          pricing_model?: string | null
          primary_image_url?: string | null
          service_areas?: string[] | null
          tone_voice?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "avatars_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      backlink_observations: {
        Row: {
          backlink_id: string
          client_id: string
          created_at: string
          data_source: string
          id: string
          link_status: string
          provider_domain_rank: number | null
          provider_link_rank: number | null
          provider_spam_score: number | null
          snapshot_date: string
          source_http_status: number | null
          target_http_status: number | null
        }
        Insert: {
          backlink_id: string
          client_id: string
          created_at?: string
          data_source?: string
          id?: string
          link_status?: string
          provider_domain_rank?: number | null
          provider_link_rank?: number | null
          provider_spam_score?: number | null
          snapshot_date: string
          source_http_status?: number | null
          target_http_status?: number | null
        }
        Update: {
          backlink_id?: string
          client_id?: string
          created_at?: string
          data_source?: string
          id?: string
          link_status?: string
          provider_domain_rank?: number | null
          provider_link_rank?: number | null
          provider_spam_score?: number | null
          snapshot_date?: string
          source_http_status?: number | null
          target_http_status?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "backlink_observations_backlink_fk"
            columns: ["client_id", "backlink_id"]
            isOneToOne: false
            referencedRelation: "backlinks"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "backlink_observations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      backlinks: {
        Row: {
          anchor_text: string | null
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          destination_url: string
          first_discovered_on: string | null
          first_seen_on: string | null
          id: string
          last_seen_on: string | null
          last_verified_at: string | null
          link_quality: string
          link_type: string
          linking_url: string
          provider_result_id: string | null
          record_key: string | null
          referring_domain: string
          review_flag: string | null
          source_url: string | null
          target_page_id: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          anchor_text?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          destination_url: string
          first_discovered_on?: string | null
          first_seen_on?: string | null
          id?: string
          last_seen_on?: string | null
          last_verified_at?: string | null
          link_quality?: string
          link_type?: string
          linking_url: string
          provider_result_id?: string | null
          record_key?: string | null
          referring_domain: string
          review_flag?: string | null
          source_url?: string | null
          target_page_id?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          anchor_text?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          destination_url?: string
          first_discovered_on?: string | null
          first_seen_on?: string | null
          id?: string
          last_seen_on?: string | null
          last_verified_at?: string | null
          link_quality?: string
          link_type?: string
          linking_url?: string
          provider_result_id?: string | null
          record_key?: string | null
          referring_domain?: string
          review_flag?: string | null
          source_url?: string | null
          target_page_id?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "backlinks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "backlinks_page_fk"
            columns: ["client_id", "target_page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      billing_plans: {
        Row: {
          created_at: string | null
          features: string[] | null
          id: string
          is_portal_only: boolean | null
          max_team_members: number | null
          name: string
          price_monthly: number
        }
        Insert: {
          created_at?: string | null
          features?: string[] | null
          id?: string
          is_portal_only?: boolean | null
          max_team_members?: number | null
          name: string
          price_monthly: number
        }
        Update: {
          created_at?: string | null
          features?: string[] | null
          id?: string
          is_portal_only?: boolean | null
          max_team_members?: number | null
          name?: string
          price_monthly?: number
        }
        Relationships: []
      }
      blog_ai_preferences: {
        Row: {
          client_id: string
          created_at: string
          custom_instructions: string | null
          id: string
          topics_to_avoid: string | null
          updated_at: string
        }
        Insert: {
          client_id: string
          created_at?: string
          custom_instructions?: string | null
          id?: string
          topics_to_avoid?: string | null
          updated_at?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          custom_instructions?: string | null
          id?: string
          topics_to_avoid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_ai_preferences_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_auto_runs: {
        Row: {
          articles_flagged: number
          articles_generated: number
          articles_passed_gate: number
          client_id: string
          completed_at: string | null
          created_at: string
          error_log: string | null
          id: string
          research_summary: Json | null
          status: string
          topics_generated: number
          trigger_type: string
          triggered_at: string
        }
        Insert: {
          articles_flagged?: number
          articles_generated?: number
          articles_passed_gate?: number
          client_id: string
          completed_at?: string | null
          created_at?: string
          error_log?: string | null
          id?: string
          research_summary?: Json | null
          status?: string
          topics_generated?: number
          trigger_type: string
          triggered_at?: string
        }
        Update: {
          articles_flagged?: number
          articles_generated?: number
          articles_passed_gate?: number
          client_id?: string
          completed_at?: string | null
          created_at?: string
          error_log?: string | null
          id?: string
          research_summary?: Json | null
          status?: string
          topics_generated?: number
          trigger_type?: string
          triggered_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_auto_runs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_content_strategy: {
        Row: {
          client_id: string
          content_mix: Json
          created_at: string | null
          id: string
          is_global: boolean | null
          month: number | null
          posting_frequency: string
          selected_days: number[] | null
          updated_at: string | null
          year: number | null
        }
        Insert: {
          client_id: string
          content_mix?: Json
          created_at?: string | null
          id?: string
          is_global?: boolean | null
          month?: number | null
          posting_frequency?: string
          selected_days?: number[] | null
          updated_at?: string | null
          year?: number | null
        }
        Update: {
          client_id?: string
          content_mix?: Json
          created_at?: string | null
          id?: string
          is_global?: boolean | null
          month?: number | null
          posting_frequency?: string
          selected_days?: number[] | null
          updated_at?: string | null
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_content_strategy_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_post_revisions: {
        Row: {
          blog_post_id: string
          content: string | null
          created_at: string | null
          created_by: string | null
          featured_image_url: string | null
          id: string
          meta_description: string | null
          notes: string | null
          revision_number: number
          title: string | null
        }
        Insert: {
          blog_post_id: string
          content?: string | null
          created_at?: string | null
          created_by?: string | null
          featured_image_url?: string | null
          id?: string
          meta_description?: string | null
          notes?: string | null
          revision_number: number
          title?: string | null
        }
        Update: {
          blog_post_id?: string
          content?: string | null
          created_at?: string | null
          created_by?: string | null
          featured_image_url?: string | null
          id?: string
          meta_description?: string | null
          notes?: string | null
          revision_number?: number
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_post_revisions_blog_post_id_fkey"
            columns: ["blog_post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_post_revisions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          ai_model: string | null
          auto_run_id: string | null
          avatar_id: string | null
          body_images: Json | null
          client_id: string
          content: string | null
          created_at: string | null
          created_by: string | null
          duda_page_id: string | null
          duda_publish_url: string | null
          excerpt: string | null
          featured_image_alt: string | null
          featured_image_url: string | null
          focus_keyword: string | null
          generation_metadata: Json | null
          generation_prompt: string | null
          id: string
          images_generated: boolean | null
          last_edited_by: string | null
          meta_description: string | null
          published_at: string | null
          quality_scores: Json | null
          readability_score: number | null
          rejection_reason: string | null
          revision_count: number
          scheduled_for: string | null
          scheduled_publish_date: string | null
          seo_score: number | null
          slug: string
          status: string | null
          target_keywords: string[] | null
          title: string
          topic_category: string | null
          topic_id: string | null
          updated_at: string | null
        }
        Insert: {
          ai_model?: string | null
          auto_run_id?: string | null
          avatar_id?: string | null
          body_images?: Json | null
          client_id: string
          content?: string | null
          created_at?: string | null
          created_by?: string | null
          duda_page_id?: string | null
          duda_publish_url?: string | null
          excerpt?: string | null
          featured_image_alt?: string | null
          featured_image_url?: string | null
          focus_keyword?: string | null
          generation_metadata?: Json | null
          generation_prompt?: string | null
          id?: string
          images_generated?: boolean | null
          last_edited_by?: string | null
          meta_description?: string | null
          published_at?: string | null
          quality_scores?: Json | null
          readability_score?: number | null
          rejection_reason?: string | null
          revision_count?: number
          scheduled_for?: string | null
          scheduled_publish_date?: string | null
          seo_score?: number | null
          slug: string
          status?: string | null
          target_keywords?: string[] | null
          title: string
          topic_category?: string | null
          topic_id?: string | null
          updated_at?: string | null
        }
        Update: {
          ai_model?: string | null
          auto_run_id?: string | null
          avatar_id?: string | null
          body_images?: Json | null
          client_id?: string
          content?: string | null
          created_at?: string | null
          created_by?: string | null
          duda_page_id?: string | null
          duda_publish_url?: string | null
          excerpt?: string | null
          featured_image_alt?: string | null
          featured_image_url?: string | null
          focus_keyword?: string | null
          generation_metadata?: Json | null
          generation_prompt?: string | null
          id?: string
          images_generated?: boolean | null
          last_edited_by?: string | null
          meta_description?: string | null
          published_at?: string | null
          quality_scores?: Json | null
          readability_score?: number | null
          rejection_reason?: string | null
          revision_count?: number
          scheduled_for?: string | null
          scheduled_publish_date?: string | null
          seo_score?: number | null
          slug?: string
          status?: string | null
          target_keywords?: string[] | null
          title?: string
          topic_category?: string | null
          topic_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_posts_auto_run_id_fkey"
            columns: ["auto_run_id"]
            isOneToOne: false
            referencedRelation: "blog_auto_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_avatar_id_fkey"
            columns: ["avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_last_edited_by_fkey"
            columns: ["last_edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_posts_topic_id_fkey"
            columns: ["topic_id"]
            isOneToOne: false
            referencedRelation: "blog_topics"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_strategy_batches: {
        Row: {
          client_id: string
          completed_at: string | null
          created_at: string | null
          id: string
          month: number
          topics_with_articles: number | null
          topics_with_outlines: number | null
          total_topics: number | null
          year: number
        }
        Insert: {
          client_id: string
          completed_at?: string | null
          created_at?: string | null
          id?: string
          month: number
          topics_with_articles?: number | null
          topics_with_outlines?: number | null
          total_topics?: number | null
          year: number
        }
        Update: {
          client_id?: string
          completed_at?: string | null
          created_at?: string | null
          id?: string
          month?: number
          topics_with_articles?: number | null
          topics_with_outlines?: number | null
          total_topics?: number | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "blog_strategy_batches_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_topics: {
        Row: {
          ai_generated: boolean | null
          avatar_id: string | null
          blog_post_id: string | null
          category: string | null
          client_id: string
          created_at: string | null
          description: string | null
          id: string
          keywords: string[] | null
          priority: string | null
          status: string | null
          strategy_batch_id: string | null
          suggested_publish_date: string | null
          summary: string | null
          topic_title: string
        }
        Insert: {
          ai_generated?: boolean | null
          avatar_id?: string | null
          blog_post_id?: string | null
          category?: string | null
          client_id: string
          created_at?: string | null
          description?: string | null
          id?: string
          keywords?: string[] | null
          priority?: string | null
          status?: string | null
          strategy_batch_id?: string | null
          suggested_publish_date?: string | null
          summary?: string | null
          topic_title: string
        }
        Update: {
          ai_generated?: boolean | null
          avatar_id?: string | null
          blog_post_id?: string | null
          category?: string | null
          client_id?: string
          created_at?: string | null
          description?: string | null
          id?: string
          keywords?: string[] | null
          priority?: string | null
          status?: string | null
          strategy_batch_id?: string | null
          suggested_publish_date?: string | null
          summary?: string | null
          topic_title?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_topics_avatar_id_fkey"
            columns: ["avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_topics_blog_post_id_fkey"
            columns: ["blog_post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_topics_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_topics_strategy_batch_id_fkey"
            columns: ["strategy_batch_id"]
            isOneToOne: false
            referencedRelation: "blog_strategy_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      brand_guides: {
        Row: {
          accent_color: string | null
          aesthetic: string | null
          brand_personality: Json | null
          client_id: string
          color_usage_notes: string | null
          created_at: string | null
          dos_and_donts: Json | null
          font_pairing_style: string | null
          id: string
          imagery_style: string | null
          logo_usage_guidelines: string | null
          primary_color: string | null
          primary_font: string | null
          secondary_color: string | null
          secondary_font: string | null
          typography_notes: string | null
          updated_at: string | null
        }
        Insert: {
          accent_color?: string | null
          aesthetic?: string | null
          brand_personality?: Json | null
          client_id: string
          color_usage_notes?: string | null
          created_at?: string | null
          dos_and_donts?: Json | null
          font_pairing_style?: string | null
          id?: string
          imagery_style?: string | null
          logo_usage_guidelines?: string | null
          primary_color?: string | null
          primary_font?: string | null
          secondary_color?: string | null
          secondary_font?: string | null
          typography_notes?: string | null
          updated_at?: string | null
        }
        Update: {
          accent_color?: string | null
          aesthetic?: string | null
          brand_personality?: Json | null
          client_id?: string
          color_usage_notes?: string | null
          created_at?: string | null
          dos_and_donts?: Json | null
          font_pairing_style?: string | null
          id?: string
          imagery_style?: string | null
          logo_usage_guidelines?: string | null
          primary_color?: string | null
          primary_font?: string | null
          secondary_color?: string | null
          secondary_font?: string | null
          typography_notes?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "brand_guides_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      bug_reports: {
        Row: {
          actual_behavior: string | null
          admin_notes: string | null
          assigned_to: string | null
          browser_info: Json | null
          client_id: string
          created_at: string | null
          denial_reason: string | null
          denied_at: string | null
          denied_by: string | null
          description: string
          device_info: Json | null
          expected_behavior: string | null
          id: string
          page_url: string | null
          related_ticket_id: string | null
          reporter_user_id: string
          resolved_at: string | null
          reward_awarded: boolean | null
          reward_points: number | null
          screenshot_urls: string[] | null
          severity: Database["public"]["Enums"]["bug_report_severity"] | null
          status: Database["public"]["Enums"]["bug_report_status"] | null
          steps_to_reproduce: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          actual_behavior?: string | null
          admin_notes?: string | null
          assigned_to?: string | null
          browser_info?: Json | null
          client_id: string
          created_at?: string | null
          denial_reason?: string | null
          denied_at?: string | null
          denied_by?: string | null
          description: string
          device_info?: Json | null
          expected_behavior?: string | null
          id?: string
          page_url?: string | null
          related_ticket_id?: string | null
          reporter_user_id: string
          resolved_at?: string | null
          reward_awarded?: boolean | null
          reward_points?: number | null
          screenshot_urls?: string[] | null
          severity?: Database["public"]["Enums"]["bug_report_severity"] | null
          status?: Database["public"]["Enums"]["bug_report_status"] | null
          steps_to_reproduce?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          actual_behavior?: string | null
          admin_notes?: string | null
          assigned_to?: string | null
          browser_info?: Json | null
          client_id?: string
          created_at?: string | null
          denial_reason?: string | null
          denied_at?: string | null
          denied_by?: string | null
          description?: string
          device_info?: Json | null
          expected_behavior?: string | null
          id?: string
          page_url?: string | null
          related_ticket_id?: string | null
          reporter_user_id?: string
          resolved_at?: string | null
          reward_awarded?: boolean | null
          reward_points?: number | null
          screenshot_urls?: string[] | null
          severity?: Database["public"]["Enums"]["bug_report_severity"] | null
          status?: Database["public"]["Enums"]["bug_report_status"] | null
          steps_to_reproduce?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bug_reports_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bug_reports_denied_by_fkey"
            columns: ["denied_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bug_reports_related_ticket_id_fkey"
            columns: ["related_ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      business_citations: {
        Row: {
          client_id: string
          client_location_id: string | null
          created_at: string
          created_by: string | null
          data_source: string | null
          directory_platform: string
          entity_id: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          listed_address: string | null
          listed_business_name: string | null
          listed_phone: string | null
          listed_website: string | null
          listing_id: string | null
          listing_status: string
          listing_url: string | null
          nap_status: string
          record_key: string
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          directory_platform: string
          entity_id?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          listed_address?: string | null
          listed_business_name?: string | null
          listed_phone?: string | null
          listed_website?: string | null
          listing_id?: string | null
          listing_status?: string
          listing_url?: string | null
          nap_status?: string
          record_key: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          directory_platform?: string
          entity_id?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          listed_address?: string | null
          listed_business_name?: string | null
          listed_phone?: string | null
          listed_website?: string | null
          listing_id?: string | null
          listing_status?: string
          listing_url?: string | null
          nap_status?: string
          record_key?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_citations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_citations_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "business_citations_location_fk"
            columns: ["client_id", "client_location_id"]
            isOneToOne: false
            referencedRelation: "client_locations"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_journey_stages: {
        Row: {
          description: string | null
          key: string
          label: string
          sort_order: number
        }
        Insert: {
          description?: string | null
          key: string
          label: string
          sort_order: number
        }
        Update: {
          description?: string | null
          key?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      buyer_question_evaluations: {
        Row: {
          answer_score: number | null
          client_id: string
          coverage: string
          created_at: string
          current_answer: string | null
          evaluated_at: string
          evaluated_by: string | null
          id: string
          method: string | null
          method_version: string | null
          question_id: string
          rationale: string | null
          recommended_answer: string | null
        }
        Insert: {
          answer_score?: number | null
          client_id: string
          coverage: string
          created_at?: string
          current_answer?: string | null
          evaluated_at?: string
          evaluated_by?: string | null
          id?: string
          method?: string | null
          method_version?: string | null
          question_id: string
          rationale?: string | null
          recommended_answer?: string | null
        }
        Update: {
          answer_score?: number | null
          client_id?: string
          coverage?: string
          created_at?: string
          current_answer?: string | null
          evaluated_at?: string
          evaluated_by?: string | null
          id?: string
          method?: string | null
          method_version?: string | null
          question_id?: string
          rationale?: string | null
          recommended_answer?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "buyer_question_evaluations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_question_evaluations_question_fk"
            columns: ["client_id", "question_id"]
            isOneToOne: false
            referencedRelation: "buyer_questions"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_question_evidence: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          evidence_ref: Json
          evidence_type: string
          id: string
          observed_on: string | null
          original_wording: string | null
          provider_result_id: string | null
          question_id: string
          source_description: string | null
          source_url: string | null
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          evidence_ref?: Json
          evidence_type: string
          id?: string
          observed_on?: string | null
          original_wording?: string | null
          provider_result_id?: string | null
          question_id: string
          source_description?: string | null
          source_url?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          evidence_ref?: Json
          evidence_type?: string
          id?: string
          observed_on?: string | null
          original_wording?: string | null
          provider_result_id?: string | null
          question_id?: string
          source_description?: string | null
          source_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "buyer_question_evidence_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_question_evidence_question_fk"
            columns: ["client_id", "question_id"]
            isOneToOne: false
            referencedRelation: "buyer_questions"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_question_pages: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          page_id: string
          question_id: string
          relation_state: string
          relation_type: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id: string
          question_id: string
          relation_state?: string
          relation_type?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id?: string
          question_id?: string
          relation_state?: string
          relation_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_question_pages_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_question_pages_question_fk"
            columns: ["client_id", "question_id"]
            isOneToOne: false
            referencedRelation: "buyer_questions"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "buyer_question_pages_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_question_service_areas: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          question_id: string
          relation_state: string
          service_area_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          question_id: string
          relation_state?: string
          service_area_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          question_id?: string
          relation_state?: string
          service_area_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_question_service_areas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_question_service_areas_question_fk"
            columns: ["client_id", "question_id"]
            isOneToOne: false
            referencedRelation: "buyer_questions"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "buyer_question_service_areas_area_fk"
            columns: ["client_id", "service_area_id"]
            isOneToOne: false
            referencedRelation: "service_areas"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_question_services: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          question_id: string
          relation_state: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          question_id: string
          relation_state?: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          question_id?: string
          relation_state?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "buyer_question_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_question_services_question_fk"
            columns: ["client_id", "question_id"]
            isOneToOne: false
            referencedRelation: "buyer_questions"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "buyer_question_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      buyer_questions: {
        Row: {
          client_id: string
          client_stage_text: string | null
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          id: string
          intent: string | null
          last_verified_at: string | null
          locale: string
          normalized_question: string | null
          priority: string | null
          question_text: string
          record_key: string | null
          source_lineage: Json
          source_url: string | null
          stage_key: string | null
          status: string
          topic: string | null
          updated_at: string
          verification_status: string | null
        }
        Insert: {
          client_id: string
          client_stage_text?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          intent?: string | null
          last_verified_at?: string | null
          locale?: string
          priority?: string | null
          question_text: string
          record_key?: string | null
          source_lineage?: Json
          source_url?: string | null
          stage_key?: string | null
          status?: string
          topic?: string | null
          updated_at?: string
          verification_status?: string | null
        }
        Update: {
          client_id?: string
          client_stage_text?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          intent?: string | null
          last_verified_at?: string | null
          locale?: string
          priority?: string | null
          question_text?: string
          record_key?: string | null
          source_lineage?: Json
          source_url?: string | null
          stage_key?: string | null
          status?: string
          topic?: string | null
          updated_at?: string
          verification_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "buyer_questions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_questions_stage_key_fkey"
            columns: ["stage_key"]
            isOneToOne: false
            referencedRelation: "buyer_journey_stages"
            referencedColumns: ["key"]
          },
        ]
      }
      cal_webhook_logs: {
        Row: {
          created_at: string | null
          error_message: string | null
          event_type: string
          id: string
          payload: Json
          processed: boolean | null
        }
        Insert: {
          created_at?: string | null
          error_message?: string | null
          event_type: string
          id?: string
          payload: Json
          processed?: boolean | null
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          event_type?: string
          id?: string
          payload?: Json
          processed?: boolean | null
        }
        Relationships: []
      }
      channel_weekly_kpis: {
        Row: {
          campaign_id: string | null
          channel_id: string
          created_at: string | null
          created_by: string | null
          id: string
          kpi_data: Json
          updated_at: string | null
          week_start_date: string
        }
        Insert: {
          campaign_id?: string | null
          channel_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          kpi_data?: Json
          updated_at?: string | null
          week_start_date: string
        }
        Update: {
          campaign_id?: string | null
          channel_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          kpi_data?: Json
          updated_at?: string | null
          week_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_weekly_kpis_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_weekly_kpis_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_weekly_kpis_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_audit_logs: {
        Row: {
          client_id: string
          created_at: string
          error: string | null
          function_name: string
          id: string
          parameters: Json | null
          result_count: number | null
          user_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          error?: string | null
          function_name: string
          id?: string
          parameters?: Json | null
          result_count?: number | null
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          error?: string | null
          function_name?: string
          id?: string
          parameters?: Json | null
          result_count?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_audit_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_conversations: {
        Row: {
          archived_at: string | null
          auto_delete_at: string
          client_id: string
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          archived_at?: string | null
          auto_delete_at?: string
          client_id: string
          created_at?: string
          id?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          archived_at?: string | null
          auto_delete_at?: string
          client_id?: string
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_conversations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_rate_limits: {
        Row: {
          created_at: string
          id: string
          request_count: number
          updated_at: string
          user_id: string
          window_start: string
        }
        Insert: {
          created_at?: string
          id?: string
          request_count?: number
          updated_at?: string
          user_id: string
          window_start: string
        }
        Update: {
          created_at?: string
          id?: string
          request_count?: number
          updated_at?: string
          user_id?: string
          window_start?: string
        }
        Relationships: []
      }
      clarity_configs: {
        Row: {
          api_token: string
          client_id: string
          created_at: string | null
          id: string
          is_active: boolean | null
          last_synced_at: string | null
          project_id: string
          updated_at: string | null
        }
        Insert: {
          api_token: string
          client_id: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_synced_at?: string | null
          project_id: string
          updated_at?: string | null
        }
        Update: {
          api_token?: string
          client_id?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_synced_at?: string | null
          project_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clarity_configs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clarity_daily_metrics: {
        Row: {
          client_id: string
          dead_click_count: number | null
          distinct_users: number | null
          engagement_time_seconds: number | null
          id: string
          javascript_error_count: number | null
          metric_date: string
          pages_per_session: number | null
          quick_back_count: number | null
          rage_click_count: number | null
          raw_response: Json | null
          scroll_depth: number | null
          synced_at: string | null
          total_sessions: number | null
        }
        Insert: {
          client_id: string
          dead_click_count?: number | null
          distinct_users?: number | null
          engagement_time_seconds?: number | null
          id?: string
          javascript_error_count?: number | null
          metric_date: string
          pages_per_session?: number | null
          quick_back_count?: number | null
          rage_click_count?: number | null
          raw_response?: Json | null
          scroll_depth?: number | null
          synced_at?: string | null
          total_sessions?: number | null
        }
        Update: {
          client_id?: string
          dead_click_count?: number | null
          distinct_users?: number | null
          engagement_time_seconds?: number | null
          id?: string
          javascript_error_count?: number | null
          metric_date?: string
          pages_per_session?: number | null
          quick_back_count?: number | null
          rage_click_count?: number | null
          raw_response?: Json | null
          scroll_depth?: number | null
          synced_at?: string | null
          total_sessions?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "clarity_daily_metrics_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clarity_daily_pages: {
        Row: {
          client_id: string
          engagement_time_seconds: number | null
          id: string
          metric_date: string
          page_title: string | null
          page_url: string
          scroll_depth: number | null
          sessions: number | null
          synced_at: string | null
          users: number | null
        }
        Insert: {
          client_id: string
          engagement_time_seconds?: number | null
          id?: string
          metric_date: string
          page_title?: string | null
          page_url: string
          scroll_depth?: number | null
          sessions?: number | null
          synced_at?: string | null
          users?: number | null
        }
        Update: {
          client_id?: string
          engagement_time_seconds?: number | null
          id?: string
          metric_date?: string
          page_title?: string | null
          page_url?: string
          scroll_depth?: number | null
          sessions?: number | null
          synced_at?: string | null
          users?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "clarity_daily_pages_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clarity_daily_sources: {
        Row: {
          client_id: string
          id: string
          medium: string | null
          metric_date: string
          sessions: number | null
          source: string
          synced_at: string | null
          users: number | null
        }
        Insert: {
          client_id: string
          id?: string
          medium?: string | null
          metric_date: string
          sessions?: number | null
          source: string
          synced_at?: string | null
          users?: number | null
        }
        Update: {
          client_id?: string
          id?: string
          medium?: string | null
          metric_date?: string
          sessions?: number | null
          source?: string
          synced_at?: string | null
          users?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "clarity_daily_sources_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clarity_weekly_reports: {
        Row: {
          ai_insights: string | null
          avg_engagement_time_seconds: number | null
          avg_pages_per_session: number | null
          avg_scroll_depth: number | null
          client_id: string
          created_at: string | null
          engagement_change_percent: number | null
          id: string
          sessions_change_percent: number | null
          total_dead_clicks: number | null
          total_distinct_users: number | null
          total_js_errors: number | null
          total_quick_backs: number | null
          total_rage_clicks: number | null
          total_sessions: number | null
          users_change_percent: number | null
          week_end_date: string
          week_start_date: string
        }
        Insert: {
          ai_insights?: string | null
          avg_engagement_time_seconds?: number | null
          avg_pages_per_session?: number | null
          avg_scroll_depth?: number | null
          client_id: string
          created_at?: string | null
          engagement_change_percent?: number | null
          id?: string
          sessions_change_percent?: number | null
          total_dead_clicks?: number | null
          total_distinct_users?: number | null
          total_js_errors?: number | null
          total_quick_backs?: number | null
          total_rage_clicks?: number | null
          total_sessions?: number | null
          users_change_percent?: number | null
          week_end_date: string
          week_start_date: string
        }
        Update: {
          ai_insights?: string | null
          avg_engagement_time_seconds?: number | null
          avg_pages_per_session?: number | null
          avg_scroll_depth?: number | null
          client_id?: string
          created_at?: string | null
          engagement_change_percent?: number | null
          id?: string
          sessions_change_percent?: number | null
          total_dead_clicks?: number | null
          total_distinct_users?: number | null
          total_js_errors?: number | null
          total_quick_backs?: number | null
          total_rage_clicks?: number | null
          total_sessions?: number | null
          users_change_percent?: number | null
          week_end_date?: string
          week_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "clarity_weekly_reports_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clickup_webhook_events: {
        Row: {
          event: string | null
          event_key: string
          outcome: string | null
          processed_at: string | null
          received_at: string
          task_id: string | null
          webhook_id: string
        }
        Insert: {
          event?: string | null
          event_key: string
          outcome?: string | null
          processed_at?: string | null
          received_at?: string
          task_id?: string | null
          webhook_id: string
        }
        Update: {
          event?: string | null
          event_key?: string
          outcome?: string | null
          processed_at?: string | null
          received_at?: string
          task_id?: string | null
          webhook_id?: string
        }
        Relationships: []
      }
      client_activity_metrics: {
        Row: {
          assets_uploaded: number | null
          avatar_evidence_added: number | null
          avatars_created: number | null
          client_id: string
          created_at: string | null
          engagement_score: number | null
          flowchart_views: number | null
          folders_created: number | null
          id: string
          launchpad_completion_percentage: number | null
          launchpad_stages_completed: number | null
          marketing_channels_created: number | null
          marketing_ideas_created: number | null
          meetings_logged: number | null
          metric_date: string
          tasks_completed: number | null
          tasks_created: number | null
          team_members_count: number | null
          updated_at: string | null
        }
        Insert: {
          assets_uploaded?: number | null
          avatar_evidence_added?: number | null
          avatars_created?: number | null
          client_id: string
          created_at?: string | null
          engagement_score?: number | null
          flowchart_views?: number | null
          folders_created?: number | null
          id?: string
          launchpad_completion_percentage?: number | null
          launchpad_stages_completed?: number | null
          marketing_channels_created?: number | null
          marketing_ideas_created?: number | null
          meetings_logged?: number | null
          metric_date: string
          tasks_completed?: number | null
          tasks_created?: number | null
          team_members_count?: number | null
          updated_at?: string | null
        }
        Update: {
          assets_uploaded?: number | null
          avatar_evidence_added?: number | null
          avatars_created?: number | null
          client_id?: string
          created_at?: string | null
          engagement_score?: number | null
          flowchart_views?: number | null
          folders_created?: number | null
          id?: string
          launchpad_completion_percentage?: number | null
          launchpad_stages_completed?: number | null
          marketing_channels_created?: number | null
          marketing_ideas_created?: number | null
          meetings_logged?: number | null
          metric_date?: string
          tasks_completed?: number | null
          tasks_created?: number | null
          team_members_count?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_activity_metrics_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_brand_voice: {
        Row: {
          client_id: string
          created_at: string | null
          id: string
          story_completed: boolean | null
          story_recording_asset_id: string | null
          story_recording_url: string | null
          story_summary: Json | null
          story_transcript: string | null
          tone: string | null
          updated_at: string | null
          words_to_avoid: string | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          id?: string
          story_completed?: boolean | null
          story_recording_asset_id?: string | null
          story_recording_url?: string | null
          story_summary?: Json | null
          story_transcript?: string | null
          tone?: string | null
          updated_at?: string | null
          words_to_avoid?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          id?: string
          story_completed?: boolean | null
          story_recording_asset_id?: string | null
          story_recording_url?: string | null
          story_summary?: Json | null
          story_transcript?: string | null
          tone?: string | null
          updated_at?: string | null
          words_to_avoid?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_brand_voice_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_business_model: {
        Row: {
          annual_revenue_goal: number | null
          aov: number | null
          client_id: string
          created_at: string | null
          current_state_constraints: string | null
          current_state_not_working: string | null
          current_state_working: string | null
          id: string
          ltv: number | null
          sales_process: string | null
          updated_at: string | null
        }
        Insert: {
          annual_revenue_goal?: number | null
          aov?: number | null
          client_id: string
          created_at?: string | null
          current_state_constraints?: string | null
          current_state_not_working?: string | null
          current_state_working?: string | null
          id?: string
          ltv?: number | null
          sales_process?: string | null
          updated_at?: string | null
        }
        Update: {
          annual_revenue_goal?: number | null
          aov?: number | null
          client_id?: string
          created_at?: string | null
          current_state_constraints?: string | null
          current_state_not_working?: string | null
          current_state_working?: string | null
          id?: string
          ltv?: number | null
          sales_process?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_business_model_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_clickup_lists: {
        Row: {
          client_id: string
          created_at: string
          list_id: string
          list_name: string | null
          module_key: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          client_id: string
          created_at?: string
          list_id: string
          list_name?: string | null
          module_key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string
          list_id?: string
          list_name?: string | null
          module_key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_clickup_lists_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_clickup_lists_module_key_fkey"
            columns: ["module_key"]
            isOneToOne: false
            referencedRelation: "fulfillment_modules"
            referencedColumns: ["key"]
          },
        ]
      }
      client_knowledge_embeddings: {
        Row: {
          client_id: string
          content_text: string
          created_at: string | null
          embedding: string
          id: string
          metadata: Json | null
          source_id: string
          source_table: string
          updated_at: string | null
        }
        Insert: {
          client_id: string
          content_text: string
          created_at?: string | null
          embedding: string
          id?: string
          metadata?: Json | null
          source_id: string
          source_table: string
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          content_text?: string
          created_at?: string | null
          embedding?: string
          id?: string
          metadata?: Json | null
          source_id?: string
          source_table?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_knowledge_embeddings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_clickup_mappings: {
        Row: {
          board_url: string | null
          board_view_id: string | null
          client_id: string
          created_at: string
          folder_id: string | null
          id: string
          mapping_state: string
          mapping_version: number
          primary_list_id: string | null
          space_id: string | null
          updated_at: string
          updated_by: string | null
          verified_at: string | null
          verified_by: string | null
          workspace_id: string | null
        }
        Insert: {
          board_url?: string | null
          board_view_id?: string | null
          client_id: string
          created_at?: string
          folder_id?: string | null
          id?: string
          mapping_state?: string
          mapping_version?: number
          primary_list_id?: string | null
          space_id?: string | null
          updated_at?: string
          updated_by?: string | null
          verified_at?: string | null
          verified_by?: string | null
          workspace_id?: string | null
        }
        Update: {
          board_url?: string | null
          board_view_id?: string | null
          client_id?: string
          created_at?: string
          folder_id?: string | null
          id?: string
          mapping_state?: string
          mapping_version?: number
          primary_list_id?: string | null
          space_id?: string | null
          updated_at?: string
          updated_by?: string | null
          verified_at?: string | null
          verified_by?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_clickup_mappings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_contacts: {
        Row: {
          approval_authority: string
          client_contact_email: string | null
          client_contact_role: string | null
          client_id: string
          created_at: string
          created_by: string | null
          full_name: string
          id: string
          is_primary: boolean
          last_verified_at: string | null
          notes: string | null
          phone: string | null
          record_key: string | null
          status: string
          updated_at: string
        }
        Insert: {
          approval_authority?: string
          client_contact_email?: string | null
          client_contact_role?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          full_name: string
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          notes?: string | null
          phone?: string | null
          record_key?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          approval_authority?: string
          client_contact_email?: string | null
          client_contact_role?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          full_name?: string
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          notes?: string | null
          phone?: string | null
          record_key?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_domain_accounts: {
        Row: {
          account_role: string
          client_id: string
          created_at: string
          domain_id: string
          tool_id: string
        }
        Insert: {
          account_role?: string
          client_id: string
          created_at?: string
          domain_id: string
          tool_id: string
        }
        Update: {
          account_role?: string
          client_id?: string
          created_at?: string
          domain_id?: string
          tool_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_domain_accounts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_domain_accounts_domain_fk"
            columns: ["client_id", "domain_id"]
            isOneToOne: false
            referencedRelation: "client_domains"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "client_domain_accounts_tool_fk"
            columns: ["client_id", "tool_id"]
            isOneToOne: false
            referencedRelation: "marketing_tools"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      client_domains: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          dns_provider: string | null
          domain: string
          domain_auto_renewal: string
          domain_nameservers: string[] | null
          domain_registrar: string | null
          expiry_date: string | null
          first_discovered_on: string | null
          hosting_provider: string | null
          id: string
          is_primary: boolean
          last_verified_at: string | null
          record_key: string | null
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          dns_provider?: string | null
          domain: string
          domain_auto_renewal?: string
          domain_nameservers?: string[] | null
          domain_registrar?: string | null
          expiry_date?: string | null
          first_discovered_on?: string | null
          hosting_provider?: string | null
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          dns_provider?: string | null
          domain?: string
          domain_auto_renewal?: string
          domain_nameservers?: string[] | null
          domain_registrar?: string | null
          expiry_date?: string | null
          first_discovered_on?: string | null
          hosting_provider?: string | null
          id?: string
          is_primary?: boolean
          last_verified_at?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_domains_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_fulfillment_modules: {
        Row: {
          approved_account_scopes: Json
          approved_cadence: string | null
          client_id: string
          created_at: string
          effective_from: string | null
          effective_to: string | null
          id: string
          module_key: string
          notes: string | null
          readiness: Json
          state: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          approved_account_scopes?: Json
          approved_cadence?: string | null
          client_id: string
          created_at?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          module_key: string
          notes?: string | null
          readiness?: Json
          state?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          approved_account_scopes?: Json
          approved_cadence?: string | null
          client_id?: string
          created_at?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          module_key?: string
          notes?: string | null
          readiness?: Json
          state?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_fulfillment_modules_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_fulfillment_modules_module_key_fkey"
            columns: ["module_key"]
            isOneToOne: false
            referencedRelation: "fulfillment_modules"
            referencedColumns: ["key"]
          },
        ]
      }
      client_locations: {
        Row: {
          address_line1: string | null
          address_line2: string | null
          business_name: string | null
          city: string | null
          client_id: string
          country: string
          created_at: string
          email: string | null
          gbp_location_id: string | null
          google_place_id: string | null
          hours: Json
          hours_note: string | null
          id: string
          is_primary: boolean
          label: string
          notes: string | null
          phone: string | null
          phone_digits: string | null
          postal_code: string | null
          state: string | null
          updated_at: string
        }
        Insert: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          client_id: string
          country?: string
          created_at?: string
          email?: string | null
          gbp_location_id?: string | null
          google_place_id?: string | null
          hours?: Json
          hours_note?: string | null
          id?: string
          is_primary?: boolean
          label?: string
          notes?: string | null
          phone?: string | null
          phone_digits?: string | null
          postal_code?: string | null
          state?: string | null
          updated_at?: string
        }
        Update: {
          address_line1?: string | null
          address_line2?: string | null
          business_name?: string | null
          city?: string | null
          client_id?: string
          country?: string
          created_at?: string
          email?: string | null
          gbp_location_id?: string | null
          google_place_id?: string | null
          hours?: Json
          hours_note?: string | null
          id?: string
          is_primary?: boolean
          label?: string
          notes?: string | null
          phone?: string | null
          phone_digits?: string | null
          postal_code?: string | null
          state?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_locations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_primary_contacts: {
        Row: {
          client_id: string
          created_at: string | null
          created_by: string | null
          id: string
          user_id: string
        }
        Insert: {
          client_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_primary_contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_quick_links: {
        Row: {
          client_id: string
          created_at: string | null
          created_by: string | null
          display_order: number | null
          icon: string | null
          id: string
          label: string
          url: string
        }
        Insert: {
          client_id: string
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          label: string
          url: string
        }
        Update: {
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          display_order?: number | null
          icon?: string | null
          id?: string
          label?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_quick_links_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_quick_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      client_service_locations: {
        Row: {
          active: boolean | null
          city: string
          client_id: string
          created_at: string | null
          discovered_by: string | null
          has_page: boolean | null
          id: string
          is_expansion_target: boolean | null
          location_code: number | null
          page_url: string | null
          priority: string | null
          service_name: string
          service_slug: string
          state: string
        }
        Insert: {
          active?: boolean | null
          city: string
          client_id: string
          created_at?: string | null
          discovered_by?: string | null
          has_page?: boolean | null
          id?: string
          is_expansion_target?: boolean | null
          location_code?: number | null
          page_url?: string | null
          priority?: string | null
          service_name: string
          service_slug: string
          state: string
        }
        Update: {
          active?: boolean | null
          city?: string
          client_id?: string
          created_at?: string | null
          discovered_by?: string | null
          has_page?: boolean | null
          id?: string
          is_expansion_target?: boolean | null
          location_code?: number | null
          page_url?: string | null
          priority?: string | null
          service_name?: string
          service_slug?: string
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_service_locations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_success_logs: {
        Row: {
          business_outcomes: Json | null
          client_id: string
          created_at: string | null
          created_by: string | null
          health_status: string | null
          id: string
          kpis: Json | null
          manual_wins: Json | null
          needs_from_client: Json | null
          notes: string | null
          open_threads: Json | null
          risks_blockers: Json | null
          updated_at: string | null
          week_start_date: string
        }
        Insert: {
          business_outcomes?: Json | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          health_status?: string | null
          id?: string
          kpis?: Json | null
          manual_wins?: Json | null
          needs_from_client?: Json | null
          notes?: string | null
          open_threads?: Json | null
          risks_blockers?: Json | null
          updated_at?: string | null
          week_start_date: string
        }
        Update: {
          business_outcomes?: Json | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          health_status?: string | null
          id?: string
          kpis?: Json | null
          manual_wins?: Json | null
          needs_from_client?: Json | null
          notes?: string | null
          open_threads?: Json | null
          risks_blockers?: Json | null
          updated_at?: string | null
          week_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_success_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_success_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      client_team_invitations: {
        Row: {
          client_id: string
          created_at: string | null
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["app_role"] | null
          status: string | null
          token: string
        }
        Insert: {
          client_id: string
          created_at?: string | null
          email: string
          expires_at: string
          id?: string
          invited_by: string
          role?: Database["public"]["Enums"]["app_role"] | null
          status?: string | null
          token: string
        }
        Update: {
          client_id?: string
          created_at?: string | null
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["app_role"] | null
          status?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_team_invitations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_team_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      client_webhook_tokens: {
        Row: {
          active: boolean
          client_id: string
          created_at: string
          id: string
          last_used_at: string | null
          source: string
          token: string
        }
        Insert: {
          active?: boolean
          client_id: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          source?: string
          token: string
        }
        Update: {
          active?: boolean
          client_id?: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          source?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_webhook_tokens_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          access_locked: boolean | null
          account_type: string | null
          asset_share_enabled: boolean | null
          asset_share_expires_at: string | null
          asset_share_password_hash: string | null
          asset_share_token: string | null
          auto_blog_mode: string
          auto_blog_schedule: string | null
          billing_method: string | null
          billing_plan_id: string | null
          billing_status: Database["public"]["Enums"]["billing_status"] | null
          booking_permissions: string | null
          brand_name: string | null
          business_outcomes: Json | null
          canva_folder_url: string | null
          company_name: string | null
          created_at: string | null
          csm_owner_id: string | null
          decision_makers: string[] | null
          delivery_owner_ids: string[] | null
          domain: string | null
          drive_folder_url: string | null
          front_tag: string
          grace_period_end: string | null
          hq_city: string | null
          id: string
          industry: string | null
          kpis: Json | null
          last_front_sync_at: string | null
          legal_name: string | null
          logo_url: string | null
          meeting_cadence: string | null
          name: string
          oviond_url: string | null
          primary_contact_email: string | null
          primary_contact_name: string | null
          primary_contact_user_id: string | null
          segment: string | null
          service_areas: string[] | null
          site_id: string | null
          status: Database["public"]["Enums"]["client_status"] | null
          stripe_customer_id: string | null
          stripe_plan_name: string | null
          stripe_subscription_id: string | null
          subscription_status: string | null
          timezone: string | null
          trial_end_date: string | null
          trial_start_date: string | null
          updated_at: string | null
          website_unlocked: boolean | null
          website_url: string | null
        }
        Insert: {
          access_locked?: boolean | null
          account_type?: string | null
          asset_share_enabled?: boolean | null
          asset_share_expires_at?: string | null
          asset_share_password_hash?: string | null
          asset_share_token?: string | null
          auto_blog_mode?: string
          auto_blog_schedule?: string | null
          billing_method?: string | null
          billing_plan_id?: string | null
          billing_status?: Database["public"]["Enums"]["billing_status"] | null
          booking_permissions?: string | null
          brand_name?: string | null
          business_outcomes?: Json | null
          canva_folder_url?: string | null
          company_name?: string | null
          created_at?: string | null
          csm_owner_id?: string | null
          decision_makers?: string[] | null
          delivery_owner_ids?: string[] | null
          domain?: string | null
          drive_folder_url?: string | null
          front_tag: string
          grace_period_end?: string | null
          hq_city?: string | null
          id?: string
          industry?: string | null
          kpis?: Json | null
          last_front_sync_at?: string | null
          legal_name?: string | null
          logo_url?: string | null
          meeting_cadence?: string | null
          name: string
          oviond_url?: string | null
          primary_contact_email?: string | null
          primary_contact_name?: string | null
          primary_contact_user_id?: string | null
          segment?: string | null
          service_areas?: string[] | null
          site_id?: string | null
          status?: Database["public"]["Enums"]["client_status"] | null
          stripe_customer_id?: string | null
          stripe_plan_name?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          timezone?: string | null
          trial_end_date?: string | null
          trial_start_date?: string | null
          updated_at?: string | null
          website_unlocked?: boolean | null
          website_url?: string | null
        }
        Update: {
          access_locked?: boolean | null
          account_type?: string | null
          asset_share_enabled?: boolean | null
          asset_share_expires_at?: string | null
          asset_share_password_hash?: string | null
          asset_share_token?: string | null
          auto_blog_mode?: string
          auto_blog_schedule?: string | null
          billing_method?: string | null
          billing_plan_id?: string | null
          billing_status?: Database["public"]["Enums"]["billing_status"] | null
          booking_permissions?: string | null
          brand_name?: string | null
          business_outcomes?: Json | null
          canva_folder_url?: string | null
          company_name?: string | null
          created_at?: string | null
          csm_owner_id?: string | null
          decision_makers?: string[] | null
          delivery_owner_ids?: string[] | null
          domain?: string | null
          drive_folder_url?: string | null
          front_tag?: string
          grace_period_end?: string | null
          hq_city?: string | null
          id?: string
          industry?: string | null
          kpis?: Json | null
          last_front_sync_at?: string | null
          legal_name?: string | null
          logo_url?: string | null
          meeting_cadence?: string | null
          name?: string
          oviond_url?: string | null
          primary_contact_email?: string | null
          primary_contact_name?: string | null
          primary_contact_user_id?: string | null
          segment?: string | null
          service_areas?: string[] | null
          site_id?: string | null
          status?: Database["public"]["Enums"]["client_status"] | null
          stripe_customer_id?: string | null
          stripe_plan_name?: string | null
          stripe_subscription_id?: string | null
          subscription_status?: string | null
          timezone?: string | null
          trial_end_date?: string | null
          trial_start_date?: string | null
          updated_at?: string | null
          website_unlocked?: boolean | null
          website_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clients_billing_plan_id_fkey"
            columns: ["billing_plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clients_csm_owner_id_fkey"
            columns: ["csm_owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clients_primary_contact_fkey"
            columns: ["primary_contact_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      communication_logs: {
        Row: {
          attachments: Json | null
          call_duration_minutes: number | null
          call_recording_url: string | null
          client_id: string
          created_at: string | null
          created_by: string | null
          front_conversation_id: string | null
          front_conversation_url: string | null
          id: string
          internal_notes: string | null
          last_message_at: string | null
          message_thread: Json
          participants: Json
          search_vector: unknown
          source: string
          subject_line: string
          tags: string[] | null
          type: Database["public"]["Enums"]["communication_type"]
        }
        Insert: {
          attachments?: Json | null
          call_duration_minutes?: number | null
          call_recording_url?: string | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          front_conversation_id?: string | null
          front_conversation_url?: string | null
          id?: string
          internal_notes?: string | null
          last_message_at?: string | null
          message_thread?: Json
          participants?: Json
          search_vector?: unknown
          source?: string
          subject_line: string
          tags?: string[] | null
          type: Database["public"]["Enums"]["communication_type"]
        }
        Update: {
          attachments?: Json | null
          call_duration_minutes?: number | null
          call_recording_url?: string | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          front_conversation_id?: string | null
          front_conversation_url?: string | null
          id?: string
          internal_notes?: string | null
          last_message_at?: string | null
          message_thread?: Json
          participants?: Json
          search_vector?: unknown
          source?: string
          subject_line?: string
          tags?: string[] | null
          type?: Database["public"]["Enums"]["communication_type"]
        }
        Relationships: [
          {
            foreignKeyName: "communication_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "communication_logs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      competitor_keyword_gaps: {
        Row: {
          client_id: string
          competitor_domain: string
          competitor_id: string | null
          cpc: number | null
          cpc_currency: string
          created_at: string
          data_source: string | null
          device: string
          first_discovered_on: string | null
          id: string
          keyword: string
          keyword_difficulty: number | null
          keyword_intent_text: string | null
          keyword_normalized: string | null
          last_verified_at: string | null
          locale: string
          organic_position: number | null
          provider_result_id: string | null
          record_key: string | null
          relevance: string | null
          search_engine: string
          search_volume: number | null
          snapshot_date: string
          source_url: string | null
          target_market: string
          verification_status: string
        }
        Insert: {
          client_id: string
          competitor_domain: string
          competitor_id?: string | null
          cpc?: number | null
          cpc_currency?: string
          created_at?: string
          data_source?: string | null
          device?: string
          first_discovered_on?: string | null
          id?: string
          keyword: string
          keyword_difficulty?: number | null
          keyword_intent_text?: string | null
          last_verified_at?: string | null
          locale?: string
          organic_position?: number | null
          provider_result_id?: string | null
          record_key?: string | null
          relevance?: string | null
          search_engine?: string
          search_volume?: number | null
          snapshot_date: string
          source_url?: string | null
          target_market?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          competitor_domain?: string
          competitor_id?: string | null
          cpc?: number | null
          cpc_currency?: string
          created_at?: string
          data_source?: string | null
          device?: string
          first_discovered_on?: string | null
          id?: string
          keyword?: string
          keyword_difficulty?: number | null
          keyword_intent_text?: string | null
          last_verified_at?: string | null
          locale?: string
          organic_position?: number | null
          provider_result_id?: string | null
          record_key?: string | null
          relevance?: string | null
          search_engine?: string
          search_volume?: number | null
          snapshot_date?: string
          source_url?: string | null
          target_market?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitor_keyword_gaps_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitor_keyword_gaps_competitor_fk"
            columns: ["client_id", "competitor_id"]
            isOneToOne: false
            referencedRelation: "competitors"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      competitor_observations: {
        Row: {
          average_position: number | null
          client_id: string
          competitor_id: string
          created_at: string
          data_source: string
          estimated_organic_keywords: number | null
          estimated_organic_traffic: number | null
          id: string
          provider_result_id: string | null
          shared_keywords: number | null
          snapshot_date: string
        }
        Insert: {
          average_position?: number | null
          client_id: string
          competitor_id: string
          created_at?: string
          data_source?: string
          estimated_organic_keywords?: number | null
          estimated_organic_traffic?: number | null
          id?: string
          provider_result_id?: string | null
          shared_keywords?: number | null
          snapshot_date: string
        }
        Update: {
          average_position?: number | null
          client_id?: string
          competitor_id?: string
          created_at?: string
          data_source?: string
          estimated_organic_keywords?: number | null
          estimated_organic_traffic?: number | null
          id?: string
          provider_result_id?: string | null
          shared_keywords?: number | null
          snapshot_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "competitor_observations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitor_observations_competitor_fk"
            columns: ["client_id", "competitor_id"]
            isOneToOne: false
            referencedRelation: "competitors"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      competitors: {
        Row: {
          client_id: string
          competitor_type: string | null
          created_at: string | null
          created_by: string | null
          data_source: string | null
          description: string | null
          domain: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          name: string
          notes: string | null
          pricing_strategy: string | null
          provider_result_id: string | null
          record_key: string | null
          source_url: string | null
          strengths: string | null
          target_market: string | null
          updated_at: string | null
          verification_status: string | null
          weaknesses: string | null
          website_url: string | null
          why_we_are_better: string | null
        }
        Insert: {
          client_id: string
          competitor_type?: string | null
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          domain?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          name: string
          notes?: string | null
          pricing_strategy?: string | null
          provider_result_id?: string | null
          record_key?: string | null
          source_url?: string | null
          strengths?: string | null
          target_market?: string | null
          updated_at?: string | null
          verification_status?: string | null
          weaknesses?: string | null
          website_url?: string | null
          why_we_are_better?: string | null
        }
        Update: {
          client_id?: string
          competitor_type?: string | null
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          domain?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          name?: string
          notes?: string | null
          pricing_strategy?: string | null
          provider_result_id?: string | null
          record_key?: string | null
          source_url?: string | null
          strengths?: string | null
          target_market?: string | null
          updated_at?: string | null
          verification_status?: string | null
          weaknesses?: string | null
          website_url?: string | null
          why_we_are_better?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitors_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "competitors_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversion_events: {
        Row: {
          client_id: string
          created_at: string | null
          engagement_score: number | null
          event_type: string
          fbclid: string | null
          form_name: string | null
          forwarded_to: Json | null
          gclid: string | null
          id: string
          is_bot: boolean | null
          li_fat_id: string | null
          msclkid: string | null
          page_url: string | null
          phone_number: string | null
          session_id: string
        }
        Insert: {
          client_id: string
          created_at?: string | null
          engagement_score?: number | null
          event_type: string
          fbclid?: string | null
          form_name?: string | null
          forwarded_to?: Json | null
          gclid?: string | null
          id?: string
          is_bot?: boolean | null
          li_fat_id?: string | null
          msclkid?: string | null
          page_url?: string | null
          phone_number?: string | null
          session_id: string
        }
        Update: {
          client_id?: string
          created_at?: string | null
          engagement_score?: number | null
          event_type?: string
          fbclid?: string | null
          form_name?: string | null
          forwarded_to?: Json | null
          gclid?: string | null
          id?: string
          is_bot?: boolean | null
          li_fat_id?: string | null
          msclkid?: string | null
          page_url?: string | null
          phone_number?: string | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversion_events_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      cwv_metrics: {
        Row: {
          client_id: string
          cls: number | null
          created_at: string | null
          device: string | null
          fcp_ms: number | null
          id: string
          inp_ms: number | null
          lcp_ms: number | null
          ttfb_ms: number | null
          url: string
        }
        Insert: {
          client_id: string
          cls?: number | null
          created_at?: string | null
          device?: string | null
          fcp_ms?: number | null
          id?: string
          inp_ms?: number | null
          lcp_ms?: number | null
          ttfb_ms?: number | null
          url: string
        }
        Update: {
          client_id?: string
          cls?: number | null
          created_at?: string | null
          device?: string | null
          fcp_ms?: number | null
          id?: string
          inp_ms?: number | null
          lcp_ms?: number | null
          ttfb_ms?: number | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "cwv_metrics_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_action_plans: {
        Row: {
          avatar_story: string | null
          client_id: string
          context_summary: string | null
          created_at: string | null
          data_snapshot: Json | null
          generated_at: string
          id: string
          plan_date: string
          priority_actions: Json
        }
        Insert: {
          avatar_story?: string | null
          client_id: string
          context_summary?: string | null
          created_at?: string | null
          data_snapshot?: Json | null
          generated_at?: string
          id?: string
          plan_date?: string
          priority_actions?: Json
        }
        Update: {
          avatar_story?: string | null
          client_id?: string
          context_summary?: string | null
          created_at?: string | null
          data_snapshot?: Json | null
          generated_at?: string
          id?: string
          plan_date?: string
          priority_actions?: Json
        }
        Relationships: [
          {
            foreignKeyName: "daily_action_plans_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      dataforseo_configs: {
        Row: {
          client_id: string
          created_at: string | null
          id: string
          is_active: boolean | null
          language_code: string | null
          last_synced_at: string | null
          location_code: number | null
          tracked_keywords: string[] | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          language_code?: string | null
          last_synced_at?: string | null
          location_code?: number | null
          tracked_keywords?: string[] | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          language_code?: string | null
          last_synced_at?: string | null
          location_code?: number | null
          tracked_keywords?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "dataforseo_configs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      duda_conversation_comments: {
        Row: {
          author_account: string | null
          author_user_id: string | null
          comment_text: string
          conversation_id: string
          created_at: string | null
          duda_comment_uuid: string
          editor_link: string | null
          id: string
          is_internal_reply: boolean | null
          updated_at: string | null
          visibility: string | null
        }
        Insert: {
          author_account?: string | null
          author_user_id?: string | null
          comment_text: string
          conversation_id: string
          created_at?: string | null
          duda_comment_uuid: string
          editor_link?: string | null
          id?: string
          is_internal_reply?: boolean | null
          updated_at?: string | null
          visibility?: string | null
        }
        Update: {
          author_account?: string | null
          author_user_id?: string | null
          comment_text?: string
          conversation_id?: string
          created_at?: string | null
          duda_comment_uuid?: string
          editor_link?: string | null
          id?: string
          is_internal_reply?: boolean | null
          updated_at?: string | null
          visibility?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duda_conversation_comments_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duda_conversation_comments_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "duda_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      duda_conversations: {
        Row: {
          client_id: string | null
          conversation_number: number | null
          created_at: string | null
          created_by_account: string | null
          deleted: boolean | null
          device: string | null
          duda_conversation_uuid: string
          duda_page_uuid: string | null
          id: string
          linked_task_id: string | null
          resolved_at: string | null
          site_id: string
          status: string | null
          title: string | null
          updated_at: string | null
        }
        Insert: {
          client_id?: string | null
          conversation_number?: number | null
          created_at?: string | null
          created_by_account?: string | null
          deleted?: boolean | null
          device?: string | null
          duda_conversation_uuid: string
          duda_page_uuid?: string | null
          id?: string
          linked_task_id?: string | null
          resolved_at?: string | null
          site_id: string
          status?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string | null
          conversation_number?: number | null
          created_at?: string | null
          created_by_account?: string | null
          deleted?: boolean | null
          device?: string | null
          duda_conversation_uuid?: string
          duda_page_uuid?: string | null
          id?: string
          linked_task_id?: string | null
          resolved_at?: string | null
          site_id?: string
          status?: string | null
          title?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "duda_conversations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "duda_conversations_linked_task_id_fkey"
            columns: ["linked_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      email_templates: {
        Row: {
          created_at: string | null
          created_by: string | null
          html_body: string
          id: string
          is_active: boolean | null
          is_default: boolean | null
          subject: string
          template_key: string
          template_name: string
          updated_at: string | null
          variables: Json | null
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          html_body: string
          id?: string
          is_active?: boolean | null
          is_default?: boolean | null
          subject: string
          template_key: string
          template_name: string
          updated_at?: string | null
          variables?: Json | null
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          html_body?: string
          id?: string
          is_active?: boolean | null
          is_default?: boolean | null
          subject?: string
          template_key?: string
          template_name?: string
          updated_at?: string | null
          variables?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "email_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      execution_receipts: {
        Row: {
          actor_id: string | null
          actor_kind: string
          changes: Json
          client_id: string
          cost: Json
          created_at: string
          evidence: Json
          external_ids: Json
          id: string
          idempotency_key: string
          result: string
          run_id: string
          summary: string
          task_ref_id: string
        }
        Insert: {
          actor_id?: string | null
          actor_kind: string
          changes?: Json
          client_id: string
          cost?: Json
          created_at?: string
          evidence?: Json
          external_ids?: Json
          id?: string
          idempotency_key: string
          result: string
          run_id: string
          summary: string
          task_ref_id: string
        }
        Update: {
          actor_id?: string | null
          actor_kind?: string
          changes?: Json
          client_id?: string
          cost?: Json
          created_at?: string
          evidence?: Json
          external_ids?: Json
          id?: string
          idempotency_key?: string
          result?: string
          run_id?: string
          summary?: string
          task_ref_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "execution_receipts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "execution_receipts_task_fk"
            columns: ["client_id", "task_ref_id"]
            isOneToOne: false
            referencedRelation: "fulfillment_task_refs"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      feature_flags: {
        Row: {
          category: string
          created_at: string | null
          description: string | null
          enabled: boolean
          id: string
          key: string
          name: string
          updated_at: string | null
        }
        Insert: {
          category?: string
          created_at?: string | null
          description?: string | null
          enabled?: boolean
          id?: string
          key: string
          name: string
          updated_at?: string | null
        }
        Update: {
          category?: string
          created_at?: string | null
          description?: string | null
          enabled?: boolean
          id?: string
          key?: string
          name?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      front_webhook_logs: {
        Row: {
          client_id: string | null
          communication_log_id: string | null
          created_at: string | null
          error_message: string | null
          id: string
          payload: Json
          processed: boolean | null
        }
        Insert: {
          client_id?: string | null
          communication_log_id?: string | null
          created_at?: string | null
          error_message?: string | null
          id?: string
          payload: Json
          processed?: boolean | null
        }
        Update: {
          client_id?: string | null
          communication_log_id?: string | null
          created_at?: string | null
          error_message?: string | null
          id?: string
          payload?: Json
          processed?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "front_webhook_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "front_webhook_logs_communication_log_id_fkey"
            columns: ["communication_log_id"]
            isOneToOne: false
            referencedRelation: "communication_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      fulfillment_agent_clients: {
        Row: {
          agent_user_id: string
          client_id: string
          created_at: string
          created_by: string | null
        }
        Insert: {
          agent_user_id: string
          client_id: string
          created_at?: string
          created_by?: string | null
        }
        Update: {
          agent_user_id?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fulfillment_agent_clients_agent_user_id_fkey"
            columns: ["agent_user_id"]
            isOneToOne: false
            referencedRelation: "fulfillment_agents"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "fulfillment_agent_clients_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      fulfillment_agents: {
        Row: {
          agent_key: string
          created_at: string
          created_by: string | null
          label: string
          revoked_at: string | null
          revoked_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          agent_key: string
          created_at?: string
          created_by?: string | null
          label: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          agent_key?: string
          created_at?: string
          created_by?: string | null
          label?: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      fulfillment_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          after: Json | null
          before: Json | null
          client_id: string | null
          created_at: string
          id: string
          record_id: string | null
          table_name: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          client_id?: string | null
          created_at?: string
          id?: string
          record_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          after?: Json | null
          before?: Json | null
          client_id?: string | null
          created_at?: string
          id?: string
          record_id?: string | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "fulfillment_audit_log_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      fulfillment_modules: {
        Row: {
          created_at: string
          is_available: boolean
          key: string
          label: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          is_available?: boolean
          key: string
          label: string
          sort_order: number
        }
        Update: {
          created_at?: string
          is_available?: boolean
          key?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      fulfillment_outbox: {
        Row: {
          attempts: number
          client_id: string
          created_at: string
          id: string
          idempotency_key: string
          kind: string
          last_error: string | null
          locked_at: string | null
          max_attempts: number
          next_attempt_at: string
          state: string
          task_ref_id: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          client_id: string
          created_at?: string
          id?: string
          idempotency_key: string
          kind: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          next_attempt_at?: string
          state?: string
          task_ref_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          client_id?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          kind?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          next_attempt_at?: string
          state?: string
          task_ref_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fulfillment_outbox_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fulfillment_outbox_task_fk"
            columns: ["client_id", "task_ref_id"]
            isOneToOne: false
            referencedRelation: "fulfillment_task_refs"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      fulfillment_qa_requests: {
        Row: {
          checks: Json
          client_id: string
          created_at: string
          decided_at: string | null
          id: string
          maker_id: string | null
          receipt_id: string
          requested_by: string | null
          result_notes: string | null
          state: string
          task_ref_id: string
          verifier_id: string | null
        }
        Insert: {
          checks?: Json
          client_id: string
          created_at?: string
          decided_at?: string | null
          id?: string
          maker_id?: string | null
          receipt_id: string
          requested_by?: string | null
          result_notes?: string | null
          state?: string
          task_ref_id: string
          verifier_id?: string | null
        }
        Update: {
          checks?: Json
          client_id?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          maker_id?: string | null
          receipt_id?: string
          requested_by?: string | null
          result_notes?: string | null
          state?: string
          task_ref_id?: string
          verifier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fulfillment_qa_requests_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fulfillment_qa_requests_receipt_fk"
            columns: ["client_id", "receipt_id"]
            isOneToOne: false
            referencedRelation: "execution_receipts"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "fulfillment_qa_requests_task_fk"
            columns: ["client_id", "task_ref_id"]
            isOneToOne: false
            referencedRelation: "fulfillment_task_refs"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      fulfillment_task_refs: {
        Row: {
          acceptance_criteria: string
          action_scope: string | null
          cached_at: string | null
          cached_status: string | null
          cached_status_type: string | null
          clickup_folder_id: string | null
          clickup_list_id: string
          clickup_task_id: string | null
          clickup_task_url: string | null
          client_id: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          dedupe_key: string
          description: string | null
          id: string
          mapping_version: number
          module_key: string
          risk_level: string
          source_id: string | null
          source_type: string
          sync_state: string
          title: string
          updated_at: string
          work_state: string
        }
        Insert: {
          acceptance_criteria: string
          action_scope?: string | null
          cached_at?: string | null
          cached_status?: string | null
          cached_status_type?: string | null
          clickup_folder_id?: string | null
          clickup_list_id: string
          clickup_task_id?: string | null
          clickup_task_url?: string | null
          client_id: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          dedupe_key: string
          description?: string | null
          id?: string
          mapping_version: number
          module_key: string
          risk_level?: string
          source_id?: string | null
          source_type?: string
          sync_state?: string
          title: string
          updated_at?: string
          work_state?: string
        }
        Update: {
          acceptance_criteria?: string
          action_scope?: string | null
          cached_at?: string | null
          cached_status?: string | null
          cached_status_type?: string | null
          clickup_folder_id?: string | null
          clickup_list_id?: string
          clickup_task_id?: string | null
          clickup_task_url?: string | null
          client_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          dedupe_key?: string
          description?: string | null
          id?: string
          mapping_version?: number
          module_key?: string
          risk_level?: string
          source_id?: string | null
          source_type?: string
          sync_state?: string
          title?: string
          updated_at?: string
          work_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "fulfillment_task_refs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fulfillment_task_refs_module_key_fkey"
            columns: ["module_key"]
            isOneToOne: false
            referencedRelation: "fulfillment_modules"
            referencedColumns: ["key"]
          },
        ]
      }
      ga4_configs: {
        Row: {
          api_secret: string
          client_id: string
          created_at: string | null
          id: string
          is_active: boolean | null
          last_synced_at: string | null
          measurement_id: string
          updated_at: string | null
        }
        Insert: {
          api_secret: string
          client_id: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_synced_at?: string | null
          measurement_id: string
          updated_at?: string | null
        }
        Update: {
          api_secret?: string
          client_id?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          last_synced_at?: string | null
          measurement_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ga4_configs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      keyword_target_pages: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          keyword_id: string
          page_id: string
          relation_state: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          keyword_id: string
          page_id: string
          relation_state?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          keyword_id?: string
          page_id?: string
          relation_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "keyword_target_pages_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "keyword_target_pages_keyword_fk"
            columns: ["client_id", "keyword_id"]
            isOneToOne: false
            referencedRelation: "keywords"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "keyword_target_pages_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      keywords: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          device: string
          first_discovered_on: string | null
          id: string
          keyword: string
          keyword_intent: string
          keyword_normalized: string | null
          last_verified_at: string | null
          locale: string
          provider_result_id: string | null
          record_key: string | null
          search_engine: string
          source_url: string | null
          status: string
          target_market: string
          target_url_raw: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          device?: string
          first_discovered_on?: string | null
          id?: string
          keyword: string
          keyword_intent?: string
          last_verified_at?: string | null
          locale?: string
          provider_result_id?: string | null
          record_key?: string | null
          search_engine?: string
          source_url?: string | null
          status?: string
          target_market?: string
          target_url_raw?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          device?: string
          first_discovered_on?: string | null
          id?: string
          keyword?: string
          keyword_intent?: string
          last_verified_at?: string | null
          locale?: string
          provider_result_id?: string | null
          record_key?: string | null
          search_engine?: string
          source_url?: string | null
          status?: string
          target_market?: string
          target_url_raw?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "keywords_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      late_connection_invites: {
        Row: {
          created_at: string | null
          expires_at: string
          id: string
          invite_token: string
          invite_url: string
          inviter_user_id: string | null
          is_used: boolean | null
          late_invite_id: string
          late_profile_id: string
          platform: string
        }
        Insert: {
          created_at?: string | null
          expires_at: string
          id?: string
          invite_token: string
          invite_url: string
          inviter_user_id?: string | null
          is_used?: boolean | null
          late_invite_id: string
          late_profile_id: string
          platform: string
        }
        Update: {
          created_at?: string | null
          expires_at?: string
          id?: string
          invite_token?: string
          invite_url?: string
          inviter_user_id?: string | null
          is_used?: boolean | null
          late_invite_id?: string
          late_profile_id?: string
          platform?: string
        }
        Relationships: [
          {
            foreignKeyName: "late_connection_invites_inviter_user_id_fkey"
            columns: ["inviter_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "late_connection_invites_late_profile_id_fkey"
            columns: ["late_profile_id"]
            isOneToOne: false
            referencedRelation: "late_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      late_profiles: {
        Row: {
          client_id: string
          created_at: string | null
          id: string
          late_profile_id: string
          late_profile_name: string
          team_invite_created_at: string | null
          team_invite_expires_at: string | null
          team_invite_token: string | null
          team_invite_url: string | null
          updated_at: string | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          id?: string
          late_profile_id: string
          late_profile_name: string
          team_invite_created_at?: string | null
          team_invite_expires_at?: string | null
          team_invite_token?: string | null
          team_invite_url?: string | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          id?: string
          late_profile_id?: string
          late_profile_name?: string
          team_invite_created_at?: string | null
          team_invite_expires_at?: string | null
          team_invite_token?: string | null
          team_invite_url?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "late_profiles_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      late_social_accounts: {
        Row: {
          created_at: string | null
          display_name: string | null
          id: string
          is_active: boolean | null
          late_account_id: string
          late_profile_id: string
          platform: string
          platform_specific_data: Json | null
          profile_picture_url: string | null
          requires_approval: boolean | null
          token_expires_at: string | null
          updated_at: string | null
          username: string | null
        }
        Insert: {
          created_at?: string | null
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          late_account_id: string
          late_profile_id: string
          platform: string
          platform_specific_data?: Json | null
          profile_picture_url?: string | null
          requires_approval?: boolean | null
          token_expires_at?: string | null
          updated_at?: string | null
          username?: string | null
        }
        Update: {
          created_at?: string | null
          display_name?: string | null
          id?: string
          is_active?: boolean | null
          late_account_id?: string
          late_profile_id?: string
          platform?: string
          platform_specific_data?: Json | null
          profile_picture_url?: string | null
          requires_approval?: boolean | null
          token_expires_at?: string | null
          updated_at?: string | null
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "late_social_accounts_late_profile_id_fkey"
            columns: ["late_profile_id"]
            isOneToOne: false
            referencedRelation: "late_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      launchpad_submissions: {
        Row: {
          avatar_completeness: number | null
          avatar_image_url: string | null
          brand_colors: Json | null
          client_id: string
          completed_at: Json
          created_at: string | null
          discovery_completeness: number | null
          id: string
          ideal_client_story: string | null
          insights_summary: string | null
          marketing_completeness: number | null
          onboarding_conversation_id: string | null
          onboarding_mode: string | null
          responses_json: Json | null
          stage: Database["public"]["Enums"]["launchpad_stage"] | null
          updated_at: string | null
        }
        Insert: {
          avatar_completeness?: number | null
          avatar_image_url?: string | null
          brand_colors?: Json | null
          client_id: string
          completed_at?: Json
          created_at?: string | null
          discovery_completeness?: number | null
          id?: string
          ideal_client_story?: string | null
          insights_summary?: string | null
          marketing_completeness?: number | null
          onboarding_conversation_id?: string | null
          onboarding_mode?: string | null
          responses_json?: Json | null
          stage?: Database["public"]["Enums"]["launchpad_stage"] | null
          updated_at?: string | null
        }
        Update: {
          avatar_completeness?: number | null
          avatar_image_url?: string | null
          brand_colors?: Json | null
          client_id?: string
          completed_at?: Json
          created_at?: string | null
          discovery_completeness?: number | null
          id?: string
          ideal_client_story?: string | null
          insights_summary?: string | null
          marketing_completeness?: number | null
          onboarding_conversation_id?: string | null
          onboarding_mode?: string | null
          responses_json?: Json | null
          stage?: Database["public"]["Enums"]["launchpad_stage"] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "launchpad_submissions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "launchpad_submissions_onboarding_conversation_id_fkey"
            columns: ["onboarding_conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          additional_notes: string | null
          ai_score: number | null
          ai_summary: string | null
          assigned_to: string | null
          budget: string | null
          business_type: string | null
          client_id: string
          company: string | null
          created_at: string
          email: string
          id: string
          industry: string | null
          name: string
          next_action: string | null
          pain_points: string[] | null
          phone: string | null
          status: string
          submission_id: string | null
          timeline: string | null
          updated_at: string
          urgency: string | null
        }
        Insert: {
          additional_notes?: string | null
          ai_score?: number | null
          ai_summary?: string | null
          assigned_to?: string | null
          budget?: string | null
          business_type?: string | null
          client_id: string
          company?: string | null
          created_at?: string
          email: string
          id?: string
          industry?: string | null
          name: string
          next_action?: string | null
          pain_points?: string[] | null
          phone?: string | null
          status?: string
          submission_id?: string | null
          timeline?: string | null
          updated_at?: string
          urgency?: string | null
        }
        Update: {
          additional_notes?: string | null
          ai_score?: number | null
          ai_summary?: string | null
          assigned_to?: string | null
          budget?: string | null
          business_type?: string | null
          client_id?: string
          company?: string | null
          created_at?: string
          email?: string
          id?: string
          industry?: string | null
          name?: string
          next_action?: string | null
          pain_points?: string[] | null
          phone?: string | null
          status?: string
          submission_id?: string | null
          timeline?: string | null
          updated_at?: string
          urgency?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_submission_id_fkey"
            columns: ["submission_id"]
            isOneToOne: false
            referencedRelation: "website_form_submissions"
            referencedColumns: ["id"]
          },
        ]
      }
      lighthouse_audits: {
        Row: {
          audit_data: Json | null
          client_id: string
          cls: number | null
          created_at: string | null
          fcp_ms: number | null
          id: string
          inp_ms: number | null
          lcp_ms: number | null
          performance_score: number | null
          si_ms: number | null
          strategy: string
          tbt_ms: number | null
          ttfb_ms: number | null
          url: string
        }
        Insert: {
          audit_data?: Json | null
          client_id: string
          cls?: number | null
          created_at?: string | null
          fcp_ms?: number | null
          id?: string
          inp_ms?: number | null
          lcp_ms?: number | null
          performance_score?: number | null
          si_ms?: number | null
          strategy: string
          tbt_ms?: number | null
          ttfb_ms?: number | null
          url: string
        }
        Update: {
          audit_data?: Json | null
          client_id?: string
          cls?: number | null
          created_at?: string | null
          fcp_ms?: number | null
          id?: string
          inp_ms?: number | null
          lcp_ms?: number | null
          performance_score?: number | null
          si_ms?: number | null
          strategy?: string
          tbt_ms?: number | null
          ttfb_ms?: number | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "lighthouse_audits_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      magic_link_requests: {
        Row: {
          email: string
          expires_at: string | null
          id: string
          ip_address: string | null
          requested_at: string | null
          used: boolean | null
        }
        Insert: {
          email: string
          expires_at?: string | null
          id?: string
          ip_address?: string | null
          requested_at?: string | null
          used?: boolean | null
        }
        Update: {
          email?: string
          expires_at?: string | null
          id?: string
          ip_address?: string | null
          requested_at?: string | null
          used?: boolean | null
        }
        Relationships: []
      }
      maps_listing_observations: {
        Row: {
          client_id: string
          created_at: string
          data_source: string
          id: string
          listing_id: string
          maps_position: number | null
          maps_query: string
          rating: number | null
          review_count: number | null
          search_center: string
          snapshot_date: string
        }
        Insert: {
          client_id: string
          created_at?: string
          data_source?: string
          id?: string
          listing_id: string
          maps_position?: number | null
          maps_query?: string
          rating?: number | null
          review_count?: number | null
          search_center?: string
          snapshot_date: string
        }
        Update: {
          client_id?: string
          created_at?: string
          data_source?: string
          id?: string
          listing_id?: string
          maps_position?: number | null
          maps_query?: string
          rating?: number | null
          review_count?: number | null
          search_center?: string
          snapshot_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "maps_listing_observations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maps_listing_observations_listing_fk"
            columns: ["client_id", "listing_id"]
            isOneToOne: false
            referencedRelation: "maps_listings"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      maps_listings: {
        Row: {
          client_id: string
          client_location_id: string | null
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          google_place_id: string | null
          id: string
          is_client: boolean
          last_verified_at: string | null
          listed_address: string | null
          listed_business_name: string
          listed_phone: string | null
          maps_category: string | null
          maps_claimed: boolean | null
          provider_result_id: string | null
          record_key: string
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          google_place_id?: string | null
          id?: string
          is_client?: boolean
          last_verified_at?: string | null
          listed_address?: string | null
          listed_business_name: string
          listed_phone?: string | null
          maps_category?: string | null
          maps_claimed?: boolean | null
          provider_result_id?: string | null
          record_key: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          client_location_id?: string | null
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          google_place_id?: string | null
          id?: string
          is_client?: boolean
          last_verified_at?: string | null
          listed_address?: string | null
          listed_business_name?: string
          listed_phone?: string | null
          maps_category?: string | null
          maps_claimed?: boolean | null
          provider_result_id?: string | null
          record_key?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "maps_listings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "maps_listings_location_fk"
            columns: ["client_id", "client_location_id"]
            isOneToOne: false
            referencedRelation: "client_locations"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      marketing_flow_campaigns: {
        Row: {
          channel_id: string
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          name: string
          status: string | null
          updated_at: string | null
        }
        Insert: {
          channel_id: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          channel_id?: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_campaigns_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flow_channel_notes: {
        Row: {
          body: string
          channel_id: string
          created_at: string | null
          created_by: string | null
          id: string
          visibility: string | null
        }
        Insert: {
          body: string
          channel_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          visibility?: string | null
        }
        Update: {
          body?: string
          channel_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          visibility?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_channel_notes_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_channel_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flow_channels: {
        Row: {
          assigned_to: string | null
          created_at: string | null
          created_by: string | null
          id: string
          name: string
          ownership: Database["public"]["Enums"]["channel_ownership"]
          progress: number | null
          stage_id: string
          status: Database["public"]["Enums"]["channel_status"] | null
          updated_at: string | null
        }
        Insert: {
          assigned_to?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name: string
          ownership: Database["public"]["Enums"]["channel_ownership"]
          progress?: number | null
          stage_id: string
          status?: Database["public"]["Enums"]["channel_status"] | null
          updated_at?: string | null
        }
        Update: {
          assigned_to?: string | null
          created_at?: string | null
          created_by?: string | null
          id?: string
          name?: string
          ownership?: Database["public"]["Enums"]["channel_ownership"]
          progress?: number | null
          stage_id?: string
          status?: Database["public"]["Enums"]["channel_status"] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_channels_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_channels_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_channels_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flow_stages: {
        Row: {
          created_at: string | null
          description: string | null
          flow_id: string
          id: string
          name: string
          order_index: number
          standard_stage_id: string
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          flow_id: string
          id?: string
          name: string
          order_index: number
          standard_stage_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          flow_id?: string
          id?: string
          name?: string
          order_index?: number
          standard_stage_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_stages_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "marketing_flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_stages_standard_stage_id_fkey"
            columns: ["standard_stage_id"]
            isOneToOne: false
            referencedRelation: "standard_marketing_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flow_task_links: {
        Row: {
          channel_id: string
          created_at: string | null
          created_by: string | null
          id: string
          task_id: string
        }
        Insert: {
          channel_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          task_id: string
        }
        Update: {
          channel_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_task_links_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_task_links_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_task_links_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flow_task_templates: {
        Row: {
          cadence: string | null
          channel_name: string
          client_dependency: boolean | null
          client_dependency_notes: string | null
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          impact: string | null
          links_required: string | null
          owner_role: string | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          sla_target: string | null
          standard_stage_id: string | null
          task_type: string
          title: string
        }
        Insert: {
          cadence?: string | null
          channel_name: string
          client_dependency?: boolean | null
          client_dependency_notes?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          impact?: string | null
          links_required?: string | null
          owner_role?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          sla_target?: string | null
          standard_stage_id?: string | null
          task_type?: string
          title: string
        }
        Update: {
          cadence?: string | null
          channel_name?: string
          client_dependency?: boolean | null
          client_dependency_notes?: string | null
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          impact?: string | null
          links_required?: string | null
          owner_role?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          sla_target?: string | null
          standard_stage_id?: string | null
          task_type?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flow_task_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flow_task_templates_standard_stage_id_fkey"
            columns: ["standard_stage_id"]
            isOneToOne: false
            referencedRelation: "standard_marketing_stages"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_flows: {
        Row: {
          client_id: string
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string
          title: string | null
          updated_at: string | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          title?: string | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string
          title?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_flows_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_flows_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_ideas: {
        Row: {
          client_id: string
          content: Json
          created_at: string | null
          created_by: string | null
          id: string
          idea_type: string
          marketing_channel_id: string | null
          marketing_stage_id: string | null
          notes: string | null
          offer_type: string | null
          parent_idea_id: string | null
          source_conversation_id: string | null
          status: string | null
          tags: string[] | null
          target_avatar_id: string | null
          title: string
          updated_at: string | null
          version: number | null
        }
        Insert: {
          client_id: string
          content: Json
          created_at?: string | null
          created_by?: string | null
          id?: string
          idea_type?: string
          marketing_channel_id?: string | null
          marketing_stage_id?: string | null
          notes?: string | null
          offer_type?: string | null
          parent_idea_id?: string | null
          source_conversation_id?: string | null
          status?: string | null
          tags?: string[] | null
          target_avatar_id?: string | null
          title: string
          updated_at?: string | null
          version?: number | null
        }
        Update: {
          client_id?: string
          content?: Json
          created_at?: string | null
          created_by?: string | null
          id?: string
          idea_type?: string
          marketing_channel_id?: string | null
          marketing_stage_id?: string | null
          notes?: string | null
          offer_type?: string | null
          parent_idea_id?: string | null
          source_conversation_id?: string | null
          status?: string | null
          tags?: string[] | null
          target_avatar_id?: string | null
          title?: string
          updated_at?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_ideas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_ideas_marketing_channel_id_fkey"
            columns: ["marketing_channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_ideas_marketing_stage_id_fkey"
            columns: ["marketing_stage_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_ideas_parent_idea_id_fkey"
            columns: ["parent_idea_id"]
            isOneToOne: false
            referencedRelation: "marketing_ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_ideas_source_conversation_id_fkey"
            columns: ["source_conversation_id"]
            isOneToOne: false
            referencedRelation: "chat_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_ideas_target_avatar_id_fkey"
            columns: ["target_avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
        ]
      }
      marketing_tools: {
        Row: {
          affiliate_url: string | null
          category: string
          client_id: string
          cost_per_month: number | null
          created_at: string | null
          created_by: string | null
          credentials_notes: string | null
          description: string | null
          id: string
          last_verified_at: string | null
          logo_url: string | null
          name: string
          owner: string | null
          record_key: string | null
          tool_access_status: string | null
          tool_account_id: string | null
          tool_permissions: string | null
          updated_at: string | null
          url: string
          website_execution_platform: string | null
        }
        Insert: {
          affiliate_url?: string | null
          category: string
          client_id: string
          cost_per_month?: number | null
          created_at?: string | null
          created_by?: string | null
          credentials_notes?: string | null
          description?: string | null
          id?: string
          last_verified_at?: string | null
          logo_url?: string | null
          name: string
          owner?: string | null
          record_key?: string | null
          tool_access_status?: string | null
          tool_account_id?: string | null
          tool_permissions?: string | null
          updated_at?: string | null
          url: string
          website_execution_platform?: string | null
        }
        Update: {
          affiliate_url?: string | null
          category?: string
          client_id?: string
          cost_per_month?: number | null
          created_at?: string | null
          created_by?: string | null
          credentials_notes?: string | null
          description?: string | null
          id?: string
          last_verified_at?: string | null
          logo_url?: string | null
          name?: string
          owner?: string | null
          record_key?: string | null
          tool_access_status?: string | null
          tool_account_id?: string | null
          tool_permissions?: string | null
          updated_at?: string | null
          url?: string
          website_execution_platform?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketing_tools_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketing_tools_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      materialized_view_refreshes: {
        Row: {
          client_id: string | null
          created_at: string
          last_refreshed_at: string
          view_name: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          last_refreshed_at?: string
          view_name: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          last_refreshed_at?: string
          view_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "materialized_view_refreshes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      media_feature_services: {
        Row: {
          client_id: string
          created_at: string
          media_feature_id: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          media_feature_id: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          media_feature_id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_feature_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_feature_services_feature_fk"
            columns: ["client_id", "media_feature_id"]
            isOneToOne: false
            referencedRelation: "media_features"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "media_feature_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      media_features: {
        Row: {
          client_id: string
          coverage_type: string
          created_at: string
          created_by: string | null
          data_source: string | null
          entity_id: string | null
          feature_url: string
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          mentioned_entity: string | null
          publication: string
          published_date: string | null
          record_key: string | null
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          client_id: string
          coverage_type?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string | null
          feature_url: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          mentioned_entity?: string | null
          publication: string
          published_date?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          client_id?: string
          coverage_type?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          entity_id?: string | null
          feature_url?: string
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          mentioned_entity?: string | null
          publication?: string
          published_date?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_features_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "media_features_entity_fk"
            columns: ["client_id", "entity_id"]
            isOneToOne: false
            referencedRelation: "authority_entities"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      meeting_tasks: {
        Row: {
          created_at: string | null
          id: string
          meeting_id: string
          task_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          meeting_id: string
          task_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          meeting_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_tasks_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_tasks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          attendees: string | null
          cal_attendee_emails: string[] | null
          cal_booking_id: string | null
          cal_event_id: string | null
          cal_event_type_id: string | null
          cal_organizer_email: string | null
          client_id: string
          created_at: string | null
          created_by: string | null
          date_time: string
          decisions: string[] | null
          id: string
          join_url: string | null
          last_edited_at: string | null
          last_edited_by: string | null
          next_steps: string[] | null
          recording_url: string | null
          source_system: string | null
          status: string | null
          summary: string
          tags: string[] | null
          timezone: string | null
          transcript_text: string | null
        }
        Insert: {
          attendees?: string | null
          cal_attendee_emails?: string[] | null
          cal_booking_id?: string | null
          cal_event_id?: string | null
          cal_event_type_id?: string | null
          cal_organizer_email?: string | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          date_time: string
          decisions?: string[] | null
          id?: string
          join_url?: string | null
          last_edited_at?: string | null
          last_edited_by?: string | null
          next_steps?: string[] | null
          recording_url?: string | null
          source_system?: string | null
          status?: string | null
          summary: string
          tags?: string[] | null
          timezone?: string | null
          transcript_text?: string | null
        }
        Update: {
          attendees?: string | null
          cal_attendee_emails?: string[] | null
          cal_booking_id?: string | null
          cal_event_id?: string | null
          cal_event_type_id?: string | null
          cal_organizer_email?: string | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          date_time?: string
          decisions?: string[] | null
          id?: string
          join_url?: string | null
          last_edited_at?: string | null
          last_edited_by?: string | null
          next_steps?: string[] | null
          recording_url?: string | null
          source_system?: string | null
          status?: string | null
          summary?: string
          tags?: string[] | null
          timezone?: string | null
          transcript_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meetings_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_last_edited_by_fkey"
            columns: ["last_edited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      mood_boards: {
        Row: {
          brand_guide_id: string | null
          client_id: string
          color_palette_preview: Json | null
          created_at: string | null
          description: string | null
          generated_images: Json | null
          id: string
          inspiration_keywords: string[] | null
          is_ai_generated: boolean | null
          style_direction: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          brand_guide_id?: string | null
          client_id: string
          color_palette_preview?: Json | null
          created_at?: string | null
          description?: string | null
          generated_images?: Json | null
          id?: string
          inspiration_keywords?: string[] | null
          is_ai_generated?: boolean | null
          style_direction?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          brand_guide_id?: string | null
          client_id?: string
          color_palette_preview?: Json | null
          created_at?: string | null
          description?: string | null
          generated_images?: Json | null
          id?: string
          inspiration_keywords?: string[] | null
          is_ai_generated?: boolean | null
          style_direction?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mood_boards_brand_guide_id_fkey"
            columns: ["brand_guide_id"]
            isOneToOne: false
            referencedRelation: "brand_guides"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mood_boards_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          action_url: string | null
          client_id: string | null
          created_at: string | null
          description: string | null
          id: string
          payload_json: Json | null
          priority: string | null
          read_flag: boolean | null
          title: string | null
          type: string
          user_id: string
        }
        Insert: {
          action_url?: string | null
          client_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          payload_json?: Json | null
          priority?: string | null
          read_flag?: boolean | null
          title?: string | null
          type: string
          user_id: string
        }
        Update: {
          action_url?: string | null
          client_id?: string | null
          created_at?: string | null
          description?: string | null
          id?: string
          payload_json?: Json | null
          priority?: string | null
          read_flag?: boolean | null
          title?: string | null
          type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      optimization_cycles: {
        Row: {
          client_id: string
          created_at: string | null
          cycle_date: string
          data_sources_used: string[] | null
          doctrine_version: string | null
          id: string
          pages_analyzed: number | null
          recommendations_generated: number | null
          status: string | null
          summary: Json | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          cycle_date: string
          data_sources_used?: string[] | null
          doctrine_version?: string | null
          id?: string
          pages_analyzed?: number | null
          recommendations_generated?: number | null
          status?: string | null
          summary?: Json | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          cycle_date?: string
          data_sources_used?: string[] | null
          doctrine_version?: string | null
          id?: string
          pages_analyzed?: number | null
          recommendations_generated?: number | null
          status?: string | null
          summary?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "optimization_cycles_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      optimization_recommendations: {
        Row: {
          ai_reasoning: string | null
          applied_at: string | null
          applied_by: string | null
          baseline_metrics: Json | null
          category: string
          check_14d_at: string | null
          check_21d_at: string | null
          check_7d_at: string | null
          client_id: string
          created_at: string | null
          current_value: string | null
          cycle_id: string | null
          doctrine_rule: string | null
          expires_at: string | null
          id: string
          outcome_metrics: Json | null
          page_url: string | null
          priority: string
          proposed_value: string | null
          status: string
          subcategory: string
        }
        Insert: {
          ai_reasoning?: string | null
          applied_at?: string | null
          applied_by?: string | null
          baseline_metrics?: Json | null
          category: string
          check_14d_at?: string | null
          check_21d_at?: string | null
          check_7d_at?: string | null
          client_id: string
          created_at?: string | null
          current_value?: string | null
          cycle_id?: string | null
          doctrine_rule?: string | null
          expires_at?: string | null
          id?: string
          outcome_metrics?: Json | null
          page_url?: string | null
          priority: string
          proposed_value?: string | null
          status?: string
          subcategory: string
        }
        Update: {
          ai_reasoning?: string | null
          applied_at?: string | null
          applied_by?: string | null
          baseline_metrics?: Json | null
          category?: string
          check_14d_at?: string | null
          check_21d_at?: string | null
          check_7d_at?: string | null
          client_id?: string
          created_at?: string | null
          current_value?: string | null
          cycle_id?: string | null
          doctrine_rule?: string | null
          expires_at?: string | null
          id?: string
          outcome_metrics?: Json | null
          page_url?: string | null
          priority?: string
          proposed_value?: string | null
          status?: string
          subcategory?: string
        }
        Relationships: [
          {
            foreignKeyName: "optimization_recommendations_applied_by_fkey"
            columns: ["applied_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "optimization_recommendations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "optimization_recommendations_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "optimization_cycles"
            referencedColumns: ["id"]
          },
        ]
      }
      page_audits: {
        Row: {
          client_id: string
          crawled_at: string | null
          external_link_count: number | null
          h1_count: number | null
          h1_text: string | null
          h2_count: number | null
          h2_texts: string[] | null
          has_breadcrumb_schema: boolean | null
          has_faq_schema: boolean | null
          has_local_schema: boolean | null
          has_org_schema: boolean | null
          id: string
          internal_link_count: number | null
          meta_description: string | null
          page_type: string | null
          raw_html_hash: string | null
          title: string | null
          url: string
          word_count: number | null
        }
        Insert: {
          client_id: string
          crawled_at?: string | null
          external_link_count?: number | null
          h1_count?: number | null
          h1_text?: string | null
          h2_count?: number | null
          h2_texts?: string[] | null
          has_breadcrumb_schema?: boolean | null
          has_faq_schema?: boolean | null
          has_local_schema?: boolean | null
          has_org_schema?: boolean | null
          id?: string
          internal_link_count?: number | null
          meta_description?: string | null
          page_type?: string | null
          raw_html_hash?: string | null
          title?: string | null
          url: string
          word_count?: number | null
        }
        Update: {
          client_id?: string
          crawled_at?: string | null
          external_link_count?: number | null
          h1_count?: number | null
          h1_text?: string | null
          h2_count?: number | null
          h2_texts?: string[] | null
          has_breadcrumb_schema?: boolean | null
          has_faq_schema?: boolean | null
          has_local_schema?: boolean | null
          has_org_schema?: boolean | null
          id?: string
          internal_link_count?: number | null
          meta_description?: string | null
          page_type?: string | null
          raw_html_hash?: string | null
          title?: string | null
          url?: string
          word_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "page_audits_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      page_content_analysis: {
        Row: {
          analyzed_at: string | null
          analyzed_by: string | null
          avatar_alignment_score: number | null
          avatar_id: string | null
          brevity_score: number | null
          clarity_score: number | null
          client_id: string
          created_at: string | null
          id: string
          match_confidence: number | null
          match_reasoning: string | null
          matched_avatar_id: string | null
          overall_score: number | null
          page_id: string
          recommendations: Json | null
          strengths: string[] | null
          tone_score: number | null
          weaknesses: string[] | null
        }
        Insert: {
          analyzed_at?: string | null
          analyzed_by?: string | null
          avatar_alignment_score?: number | null
          avatar_id?: string | null
          brevity_score?: number | null
          clarity_score?: number | null
          client_id: string
          created_at?: string | null
          id?: string
          match_confidence?: number | null
          match_reasoning?: string | null
          matched_avatar_id?: string | null
          overall_score?: number | null
          page_id: string
          recommendations?: Json | null
          strengths?: string[] | null
          tone_score?: number | null
          weaknesses?: string[] | null
        }
        Update: {
          analyzed_at?: string | null
          analyzed_by?: string | null
          avatar_alignment_score?: number | null
          avatar_id?: string | null
          brevity_score?: number | null
          clarity_score?: number | null
          client_id?: string
          created_at?: string | null
          id?: string
          match_confidence?: number | null
          match_reasoning?: string | null
          matched_avatar_id?: string | null
          overall_score?: number | null
          page_id?: string
          recommendations?: Json | null
          strengths?: string[] | null
          tone_score?: number | null
          weaknesses?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "page_content_analysis_analyzed_by_fkey"
            columns: ["analyzed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_content_analysis_avatar_id_fkey"
            columns: ["avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_content_analysis_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_content_analysis_matched_avatar_id_fkey"
            columns: ["matched_avatar_id"]
            isOneToOne: false
            referencedRelation: "avatars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "page_content_analysis_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          associated_client_ids: string[] | null
          avatar_url: string | null
          bio: string | null
          cal_access_token: string | null
          cal_availability_view_only: boolean | null
          cal_booking_enabled: boolean | null
          cal_connected: boolean | null
          cal_event_type_id: string | null
          cal_managed_user_id: string | null
          cal_refresh_token: string | null
          cal_token_expires_at: string | null
          cal_username: string | null
          created_at: string | null
          department: string | null
          email: string
          expertise_level: string | null
          focus_areas: string[] | null
          ical_feed_token: string | null
          id: string
          job_title: string | null
          last_login_at: string | null
          name: string
          preferred_communication_style: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        Insert: {
          associated_client_ids?: string[] | null
          avatar_url?: string | null
          bio?: string | null
          cal_access_token?: string | null
          cal_availability_view_only?: boolean | null
          cal_booking_enabled?: boolean | null
          cal_connected?: boolean | null
          cal_event_type_id?: string | null
          cal_managed_user_id?: string | null
          cal_refresh_token?: string | null
          cal_token_expires_at?: string | null
          cal_username?: string | null
          created_at?: string | null
          department?: string | null
          email: string
          expertise_level?: string | null
          focus_areas?: string[] | null
          ical_feed_token?: string | null
          id: string
          job_title?: string | null
          last_login_at?: string | null
          name: string
          preferred_communication_style?: string | null
          role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          associated_client_ids?: string[] | null
          avatar_url?: string | null
          bio?: string | null
          cal_access_token?: string | null
          cal_availability_view_only?: boolean | null
          cal_booking_enabled?: boolean | null
          cal_connected?: boolean | null
          cal_event_type_id?: string | null
          cal_managed_user_id?: string | null
          cal_refresh_token?: string | null
          cal_token_expires_at?: string | null
          cal_username?: string | null
          created_at?: string | null
          department?: string | null
          email?: string
          expertise_level?: string | null
          focus_areas?: string[] | null
          ical_feed_token?: string | null
          id?: string
          job_title?: string | null
          last_login_at?: string | null
          name?: string
          preferred_communication_style?: string | null
          role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: []
      }
      quarterly_goals: {
        Row: {
          client_id: string
          completed_at: string | null
          created_at: string | null
          created_by: string | null
          goal_text: string
          id: string
          notes: string | null
          quarter: number
          status: string
          updated_at: string | null
          year: number
        }
        Insert: {
          client_id: string
          completed_at?: string | null
          created_at?: string | null
          created_by?: string | null
          goal_text: string
          id?: string
          notes?: string | null
          quarter: number
          status?: string
          updated_at?: string | null
          year: number
        }
        Update: {
          client_id?: string
          completed_at?: string | null
          created_at?: string | null
          created_by?: string | null
          goal_text?: string
          id?: string
          notes?: string | null
          quarter?: number
          status?: string
          updated_at?: string | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "quarterly_goals_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quarterly_goals_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      recommended_tools: {
        Row: {
          category: string
          created_at: string | null
          created_by: string | null
          description: string
          id: string
          is_active: boolean | null
          logo_url: string | null
          name: string
          pricing_model: string | null
          sort_order: number | null
          updated_at: string | null
          url: string
          why_we_recommend: string | null
        }
        Insert: {
          category: string
          created_at?: string | null
          created_by?: string | null
          description: string
          id?: string
          is_active?: boolean | null
          logo_url?: string | null
          name: string
          pricing_model?: string | null
          sort_order?: number | null
          updated_at?: string | null
          url: string
          why_we_recommend?: string | null
        }
        Update: {
          category?: string
          created_at?: string | null
          created_by?: string | null
          description?: string
          id?: string
          is_active?: boolean | null
          logo_url?: string | null
          name?: string
          pricing_model?: string | null
          sort_order?: number | null
          updated_at?: string | null
          url?: string
          why_we_recommend?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recommended_tools_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          client_id: string
          created_at: string | null
          date_range_end: string | null
          date_range_start: string | null
          id: string
          name: string
          oviond_url: string
          owner_user_id: string | null
          pinned: boolean | null
          status: string | null
          summary: string | null
          tags: string[] | null
          updated_at: string | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          date_range_end?: string | null
          date_range_start?: string | null
          id?: string
          name: string
          oviond_url: string
          owner_user_id?: string | null
          pinned?: boolean | null
          status?: string | null
          summary?: string | null
          tags?: string[] | null
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          date_range_end?: string | null
          date_range_start?: string | null
          id?: string
          name?: string
          oviond_url?: string
          owner_user_id?: string | null
          pinned?: boolean | null
          status?: string | null
          summary?: string | null
          tags?: string[] | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "reports_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_keywords: {
        Row: {
          best_position: number | null
          clicks: number | null
          client_id: string
          created_at: string | null
          id: string
          keyword: string
          position: number | null
          position_change: number | null
          position_start: number | null
          ranking_url: string | null
          region: string | null
          search_engine: string | null
          search_volume: number | null
          seo_report_id: string
        }
        Insert: {
          best_position?: number | null
          clicks?: number | null
          client_id: string
          created_at?: string | null
          id?: string
          keyword: string
          position?: number | null
          position_change?: number | null
          position_start?: number | null
          ranking_url?: string | null
          region?: string | null
          search_engine?: string | null
          search_volume?: number | null
          seo_report_id: string
        }
        Update: {
          best_position?: number | null
          clicks?: number | null
          client_id?: string
          created_at?: string | null
          id?: string
          keyword?: string
          position?: number | null
          position_change?: number | null
          position_start?: number | null
          ranking_url?: string | null
          region?: string | null
          search_engine?: string | null
          search_volume?: number | null
          seo_report_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seo_keywords_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_keywords_seo_report_id_fkey"
            columns: ["seo_report_id"]
            isOneToOne: false
            referencedRelation: "seo_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      seo_reports: {
        Row: {
          average_position: number | null
          client_id: string
          created_at: string | null
          created_by: string | null
          data_source: string | null
          date_range_end: string | null
          date_range_start: string | null
          first_discovered_on: string | null
          id: string
          keywords_top_10: number | null
          keywords_top_3: number | null
          keywords_top_30: number | null
          keywords_total: number | null
          last_verified_at: string | null
          measurement_scope: string | null
          organic_clicks: number | null
          organic_impressions: number | null
          pdf_url: string | null
          rankings_dataset_id: string | null
          raw_extraction: Json | null
          record_key: string | null
          report_date: string
          search_engine: string | null
          source_url: string | null
          target_market: string | null
          verification_status: string | null
          visibility_score: number | null
        }
        Insert: {
          average_position?: number | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          date_range_end?: string | null
          date_range_start?: string | null
          first_discovered_on?: string | null
          id?: string
          keywords_top_10?: number | null
          keywords_top_3?: number | null
          keywords_top_30?: number | null
          keywords_total?: number | null
          last_verified_at?: string | null
          measurement_scope?: string | null
          organic_clicks?: number | null
          organic_impressions?: number | null
          pdf_url?: string | null
          rankings_dataset_id?: string | null
          raw_extraction?: Json | null
          record_key?: string | null
          report_date: string
          search_engine?: string | null
          source_url?: string | null
          target_market?: string | null
          verification_status?: string | null
          visibility_score?: number | null
        }
        Update: {
          average_position?: number | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          date_range_end?: string | null
          date_range_start?: string | null
          first_discovered_on?: string | null
          id?: string
          keywords_top_10?: number | null
          keywords_top_3?: number | null
          keywords_top_30?: number | null
          keywords_total?: number | null
          last_verified_at?: string | null
          measurement_scope?: string | null
          organic_clicks?: number | null
          organic_impressions?: number | null
          pdf_url?: string | null
          rankings_dataset_id?: string | null
          raw_extraction?: Json | null
          record_key?: string | null
          report_date?: string
          search_engine?: string | null
          source_url?: string | null
          target_market?: string | null
          verification_status?: string | null
          visibility_score?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "seo_reports_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seo_reports_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      serp_snapshots: {
        Row: {
          client_id: string
          competitor_urls: Json | null
          cpc: number | null
          data_source: string | null
          device: string | null
          id: string
          keyword: string
          keyword_difficulty: number | null
          keyword_id: string | null
          locale: string | null
          location: string | null
          position: number | null
          provider_result_id: string | null
          search_engine: string | null
          search_volume: number | null
          serp_features: string[] | null
          snapshot_date: string
          url: string | null
        }
        Insert: {
          client_id: string
          competitor_urls?: Json | null
          cpc?: number | null
          data_source?: string | null
          device?: string | null
          id?: string
          keyword: string
          keyword_difficulty?: number | null
          keyword_id?: string | null
          locale?: string | null
          location?: string | null
          position?: number | null
          provider_result_id?: string | null
          search_engine?: string | null
          search_volume?: number | null
          serp_features?: string[] | null
          snapshot_date?: string
          url?: string | null
        }
        Update: {
          client_id?: string
          competitor_urls?: Json | null
          cpc?: number | null
          data_source?: string | null
          device?: string | null
          id?: string
          keyword?: string
          keyword_difficulty?: number | null
          keyword_id?: string | null
          locale?: string | null
          location?: string | null
          position?: number | null
          provider_result_id?: string | null
          search_engine?: string | null
          search_volume?: number | null
          serp_features?: string[] | null
          snapshot_date?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "serp_snapshots_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "serp_snapshots_keyword_fk"
            columns: ["client_id", "keyword_id"]
            isOneToOne: false
            referencedRelation: "keywords"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      service_areas: {
        Row: {
          city: string | null
          client_id: string
          client_location_id: string | null
          country: string
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string | null
          id: string
          last_verified_at: string | null
          market_type: string
          name: string
          postal_code: string | null
          record_key: string | null
          region: string | null
          source_url: string | null
          status: string
          updated_at: string
          verification_status: string | null
        }
        Insert: {
          city?: string | null
          client_id: string
          client_location_id?: string | null
          country?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          market_type?: string
          name: string
          postal_code?: string | null
          record_key?: string | null
          region?: string | null
          source_url?: string | null
          status?: string
          updated_at?: string
          verification_status?: string | null
        }
        Update: {
          city?: string | null
          client_id?: string
          client_location_id?: string | null
          country?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string | null
          id?: string
          last_verified_at?: string | null
          market_type?: string
          name?: string
          postal_code?: string | null
          record_key?: string | null
          region?: string | null
          source_url?: string | null
          status?: string
          updated_at?: string
          verification_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_areas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_areas_location_fk"
            columns: ["client_id", "client_location_id"]
            isOneToOne: false
            referencedRelation: "client_locations"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      service_slug_aliases: {
        Row: {
          alias_slug: string
          client_id: string
          created_at: string
          id: string
          service_id: string
        }
        Insert: {
          alias_slug: string
          client_id: string
          created_at?: string
          id?: string
          service_id: string
        }
        Update: {
          alias_slug?: string
          client_id?: string
          created_at?: string
          id?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_slug_aliases_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_slug_aliases_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      services: {
        Row: {
          client_id: string
          created_at: string | null
          created_by: string | null
          data_source: string | null
          description: string | null
          differentiators: string | null
          id: string
          key_benefits: string[] | null
          last_verified_at: string | null
          name: string
          record_key: string | null
          slug: string | null
          status: string | null
          target_page_id: string | null
          updated_at: string | null
          verification_status: string | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          differentiators?: string | null
          id?: string
          key_benefits?: string[] | null
          last_verified_at?: string | null
          name: string
          record_key?: string | null
          slug?: string | null
          status?: string | null
          target_page_id?: string | null
          updated_at?: string | null
          verification_status?: string | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          data_source?: string | null
          description?: string | null
          differentiators?: string | null
          id?: string
          key_benefits?: string[] | null
          last_verified_at?: string | null
          name?: string
          record_key?: string | null
          slug?: string | null
          status?: string | null
          target_page_id?: string | null
          updated_at?: string | null
          verification_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      social_media_generation_batches: {
        Row: {
          client_id: string
          completed_at: string | null
          created_at: string | null
          id: string
          month: number
          posts_with_captions: number | null
          posts_with_images: number | null
          total_posts: number | null
          year: number
        }
        Insert: {
          client_id: string
          completed_at?: string | null
          created_at?: string | null
          id?: string
          month: number
          posts_with_captions?: number | null
          posts_with_images?: number | null
          total_posts?: number | null
          year: number
        }
        Update: {
          client_id?: string
          completed_at?: string | null
          created_at?: string | null
          id?: string
          month?: number
          posts_with_captions?: number | null
          posts_with_images?: number | null
          total_posts?: number | null
          year?: number
        }
        Relationships: [
          {
            foreignKeyName: "social_media_generation_batches_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      social_media_posts: {
        Row: {
          ai_caption_options: Json | null
          ai_post_ideas: Json | null
          brand_asset_id: string | null
          brand_colors_used: Json | null
          caption_text: string | null
          caption_tone: string | null
          client_id: string
          created_at: string | null
          created_by: string | null
          fonts_used: Json | null
          generation_batch_id: string | null
          hashtags: string[] | null
          id: string
          image_source: string | null
          image_url: string | null
          late_error_message: string | null
          late_post_id: string | null
          late_published_urls: Json | null
          late_status: string | null
          logo_used: boolean | null
          mood_board_reference: string | null
          nano_banana_prompt: string | null
          platform: string[] | null
          post_idea_json: Json | null
          posted_at: string | null
          scheduled_date: string | null
          status: string
          synced_to_late_at: string | null
          topic_category: string
          updated_at: string | null
        }
        Insert: {
          ai_caption_options?: Json | null
          ai_post_ideas?: Json | null
          brand_asset_id?: string | null
          brand_colors_used?: Json | null
          caption_text?: string | null
          caption_tone?: string | null
          client_id: string
          created_at?: string | null
          created_by?: string | null
          fonts_used?: Json | null
          generation_batch_id?: string | null
          hashtags?: string[] | null
          id?: string
          image_source?: string | null
          image_url?: string | null
          late_error_message?: string | null
          late_post_id?: string | null
          late_published_urls?: Json | null
          late_status?: string | null
          logo_used?: boolean | null
          mood_board_reference?: string | null
          nano_banana_prompt?: string | null
          platform?: string[] | null
          post_idea_json?: Json | null
          posted_at?: string | null
          scheduled_date?: string | null
          status?: string
          synced_to_late_at?: string | null
          topic_category: string
          updated_at?: string | null
        }
        Update: {
          ai_caption_options?: Json | null
          ai_post_ideas?: Json | null
          brand_asset_id?: string | null
          brand_colors_used?: Json | null
          caption_text?: string | null
          caption_tone?: string | null
          client_id?: string
          created_at?: string | null
          created_by?: string | null
          fonts_used?: Json | null
          generation_batch_id?: string | null
          hashtags?: string[] | null
          id?: string
          image_source?: string | null
          image_url?: string | null
          late_error_message?: string | null
          late_post_id?: string | null
          late_published_urls?: Json | null
          late_status?: string | null
          logo_used?: boolean | null
          mood_board_reference?: string | null
          nano_banana_prompt?: string | null
          platform?: string[] | null
          post_idea_json?: Json | null
          posted_at?: string | null
          scheduled_date?: string | null
          status?: string
          synced_to_late_at?: string | null
          topic_category?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_media_posts_brand_asset_id_fkey"
            columns: ["brand_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_media_posts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_media_posts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_media_posts_mood_board_reference_fkey"
            columns: ["mood_board_reference"]
            isOneToOne: false
            referencedRelation: "mood_boards"
            referencedColumns: ["id"]
          },
        ]
      }
      social_media_strategy: {
        Row: {
          client_id: string
          created_at: string | null
          id: string
          is_global: boolean | null
          month: number | null
          posting_frequency: string
          selected_days: number[] | null
          topic_distribution: Json | null
          updated_at: string | null
          year: number | null
        }
        Insert: {
          client_id: string
          created_at?: string | null
          id?: string
          is_global?: boolean | null
          month?: number | null
          posting_frequency?: string
          selected_days?: number[] | null
          topic_distribution?: Json | null
          updated_at?: string | null
          year?: number | null
        }
        Update: {
          client_id?: string
          created_at?: string | null
          id?: string
          is_global?: boolean | null
          month?: number | null
          posting_frequency?: string
          selected_days?: number[] | null
          topic_distribution?: Json | null
          updated_at?: string | null
          year?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "social_media_strategy_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      social_post_analytics: {
        Row: {
          clicks: number | null
          client_id: string | null
          comments: number | null
          created_at: string | null
          engagement: number | null
          external_id: string | null
          id: string
          impressions: number | null
          late_post_id: string
          likes: number | null
          platform: string
          post_id: string | null
          published_at: string | null
          raw_analytics: Json | null
          reach: number | null
          saves: number | null
          shares: number | null
          synced_at: string | null
          updated_at: string | null
        }
        Insert: {
          clicks?: number | null
          client_id?: string | null
          comments?: number | null
          created_at?: string | null
          engagement?: number | null
          external_id?: string | null
          id?: string
          impressions?: number | null
          late_post_id: string
          likes?: number | null
          platform: string
          post_id?: string | null
          published_at?: string | null
          raw_analytics?: Json | null
          reach?: number | null
          saves?: number | null
          shares?: number | null
          synced_at?: string | null
          updated_at?: string | null
        }
        Update: {
          clicks?: number | null
          client_id?: string | null
          comments?: number | null
          created_at?: string | null
          engagement?: number | null
          external_id?: string | null
          id?: string
          impressions?: number | null
          late_post_id?: string
          likes?: number | null
          platform?: string
          post_id?: string | null
          published_at?: string | null
          raw_analytics?: Json | null
          reach?: number | null
          saves?: number | null
          shares?: number | null
          synced_at?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_post_analytics_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_analytics_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "social_media_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      social_post_comments: {
        Row: {
          comment_text: string
          created_at: string | null
          id: string
          post_id: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          comment_text: string
          created_at?: string | null
          id?: string
          post_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          comment_text?: string
          created_at?: string | null
          id?: string
          post_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_post_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "social_media_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_post_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      standard_marketing_stages: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          name: string
          order_index: number
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
          order_index: number
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
          order_index?: number
        }
        Relationships: []
      }
      subscription_pricing: {
        Row: {
          billing_plan_id: string | null
          created_at: string | null
          currency: string | null
          id: string
          interval: string
          is_active: boolean | null
          price_amount: number
          stripe_price_id: string
        }
        Insert: {
          billing_plan_id?: string | null
          created_at?: string | null
          currency?: string | null
          id?: string
          interval: string
          is_active?: boolean | null
          price_amount: number
          stripe_price_id: string
        }
        Update: {
          billing_plan_id?: string | null
          created_at?: string | null
          currency?: string | null
          id?: string
          interval?: string
          is_active?: boolean | null
          price_amount?: number
          stripe_price_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_pricing_billing_plan_id_fkey"
            columns: ["billing_plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      support_article_feedback: {
        Row: {
          article_id: string
          created_at: string | null
          id: string
          is_helpful: boolean
          user_id: string | null
        }
        Insert: {
          article_id: string
          created_at?: string | null
          id?: string
          is_helpful: boolean
          user_id?: string | null
        }
        Update: {
          article_id?: string
          created_at?: string | null
          id?: string
          is_helpful?: boolean
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_article_feedback_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "support_articles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_article_translations: {
        Row: {
          article_id: string
          created_at: string | null
          id: string
          lang: string
          source_hash: string
          translated_content: string
          translated_excerpt: string | null
          translated_title: string
          updated_at: string | null
        }
        Insert: {
          article_id: string
          created_at?: string | null
          id?: string
          lang: string
          source_hash: string
          translated_content: string
          translated_excerpt?: string | null
          translated_title: string
          updated_at?: string | null
        }
        Update: {
          article_id?: string
          created_at?: string | null
          id?: string
          lang?: string
          source_hash?: string
          translated_content?: string
          translated_excerpt?: string | null
          translated_title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_article_translations_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "support_articles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_article_views: {
        Row: {
          article_id: string
          id: string
          user_id: string | null
          viewed_at: string | null
        }
        Insert: {
          article_id: string
          id?: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Update: {
          article_id?: string
          id?: string
          user_id?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_article_views_article_id_fkey"
            columns: ["article_id"]
            isOneToOne: false
            referencedRelation: "support_articles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_articles: {
        Row: {
          audience: string
          category: string
          content: string
          created_at: string | null
          created_by: string | null
          excerpt: string | null
          featured_order: number | null
          helpful_count: number | null
          id: string
          is_published: boolean | null
          not_helpful_count: number | null
          published_at: string | null
          slug: string
          subcategory: string | null
          tags: string[] | null
          title: string
          updated_at: string | null
          view_count: number | null
        }
        Insert: {
          audience?: string
          category: string
          content: string
          created_at?: string | null
          created_by?: string | null
          excerpt?: string | null
          featured_order?: number | null
          helpful_count?: number | null
          id?: string
          is_published?: boolean | null
          not_helpful_count?: number | null
          published_at?: string | null
          slug: string
          subcategory?: string | null
          tags?: string[] | null
          title: string
          updated_at?: string | null
          view_count?: number | null
        }
        Update: {
          audience?: string
          category?: string
          content?: string
          created_at?: string | null
          created_by?: string | null
          excerpt?: string | null
          featured_order?: number | null
          helpful_count?: number | null
          id?: string
          is_published?: boolean | null
          not_helpful_count?: number | null
          published_at?: string | null
          slug?: string
          subcategory?: string | null
          tags?: string[] | null
          title?: string
          updated_at?: string | null
          view_count?: number | null
        }
        Relationships: []
      }
      support_categories: {
        Row: {
          audience: string
          color: string
          created_at: string | null
          description: string
          icon: string
          id: string
          is_active: boolean
          name: string
          slug: string
          sort_order: number
          updated_at: string | null
        }
        Insert: {
          audience?: string
          color?: string
          created_at?: string | null
          description?: string
          icon?: string
          id?: string
          is_active?: boolean
          name: string
          slug: string
          sort_order?: number
          updated_at?: string | null
        }
        Update: {
          audience?: string
          color?: string
          created_at?: string | null
          description?: string
          icon?: string
          id?: string
          is_active?: boolean
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string | null
        }
        Relationships: []
      }
      task_assignees: {
        Row: {
          created_at: string | null
          id: string
          task_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_assignees_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_columns: {
        Row: {
          client_id: string
          color: string | null
          created_at: string | null
          display_order: number
          id: string
          is_default: boolean | null
          key: string
          mapped_status: Database["public"]["Enums"]["task_status"] | null
          name: string
          updated_at: string | null
        }
        Insert: {
          client_id: string
          color?: string | null
          created_at?: string | null
          display_order?: number
          id?: string
          is_default?: boolean | null
          key: string
          mapped_status?: Database["public"]["Enums"]["task_status"] | null
          name: string
          updated_at?: string | null
        }
        Update: {
          client_id?: string
          color?: string | null
          created_at?: string | null
          display_order?: number
          id?: string
          is_default?: boolean | null
          key?: string
          mapped_status?: Database["public"]["Enums"]["task_status"] | null
          name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_columns_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      task_comment_mentions: {
        Row: {
          comment_id: string
          created_at: string | null
          id: string
          mentioned_user_id: string
        }
        Insert: {
          comment_id: string
          created_at?: string | null
          id?: string
          mentioned_user_id: string
        }
        Update: {
          comment_id?: string
          created_at?: string | null
          id?: string
          mentioned_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_comment_mentions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "task_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comment_mentions_mentioned_user_id_fkey"
            columns: ["mentioned_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_comments: {
        Row: {
          body: string
          created_at: string | null
          id: string
          task_id: string
          user_id: string | null
        }
        Insert: {
          body: string
          created_at?: string | null
          id?: string
          task_id: string
          user_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string | null
          id?: string
          task_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_comments_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      task_qa_runs: {
        Row: {
          acked_at: string | null
          agent_thread_path: string | null
          client_id: string | null
          client_record_hash: string | null
          closed_by: string | null
          doctrine_version: string | null
          evidence: Json
          findings: Json
          finished_at: string | null
          id: string
          started_at: string
          submitted_by: string | null
          superseded_by: string | null
          supersedes: string | null
          target_state: string | null
          target_url: string | null
          task_id: string
          verdict: string | null
        }
        Insert: {
          acked_at?: string | null
          agent_thread_path?: string | null
          client_id?: string | null
          client_record_hash?: string | null
          closed_by?: string | null
          doctrine_version?: string | null
          evidence?: Json
          findings?: Json
          finished_at?: string | null
          id?: string
          started_at?: string
          submitted_by?: string | null
          superseded_by?: string | null
          supersedes?: string | null
          target_state?: string | null
          target_url?: string | null
          task_id: string
          verdict?: string | null
        }
        Update: {
          acked_at?: string | null
          agent_thread_path?: string | null
          client_id?: string | null
          client_record_hash?: string | null
          closed_by?: string | null
          doctrine_version?: string | null
          evidence?: Json
          findings?: Json
          finished_at?: string | null
          id?: string
          started_at?: string
          submitted_by?: string | null
          superseded_by?: string | null
          supersedes?: string | null
          target_state?: string | null
          target_url?: string | null
          task_id?: string
          verdict?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_qa_runs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_qa_runs_submitted_by_fkey"
            columns: ["submitted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_qa_runs_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "task_qa_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_qa_runs_supersedes_fkey"
            columns: ["supersedes"]
            isOneToOne: false
            referencedRelation: "task_qa_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_qa_runs_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_recurrence_history: {
        Row: {
          created_at: string | null
          generated_at: string | null
          generated_task_id: string
          id: string
          recurring_task_id: string
          scheduled_for: string
        }
        Insert: {
          created_at?: string | null
          generated_at?: string | null
          generated_task_id: string
          id?: string
          recurring_task_id: string
          scheduled_for: string
        }
        Update: {
          created_at?: string | null
          generated_at?: string | null
          generated_task_id?: string
          id?: string
          recurring_task_id?: string
          scheduled_for?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_recurrence_history_generated_task_id_fkey"
            columns: ["generated_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_recurrence_history_recurring_task_id_fkey"
            columns: ["recurring_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_tag_links: {
        Row: {
          tag_id: string
          task_id: string
        }
        Insert: {
          tag_id: string
          task_id: string
        }
        Update: {
          tag_id?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_tag_links_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "task_tags"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_tag_links_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      task_tags: {
        Row: {
          client_id: string
          color: string | null
          created_at: string | null
          id: string
          name: string
        }
        Insert: {
          client_id: string
          color?: string | null
          created_at?: string | null
          id?: string
          name: string
        }
        Update: {
          client_id?: string
          color?: string | null
          created_at?: string | null
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_tags_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      task_watchers: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          notify_on_complete: boolean | null
          notify_on_status_change: boolean | null
          task_id: string
          user_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          notify_on_complete?: boolean | null
          notify_on_status_change?: boolean | null
          task_id: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          notify_on_complete?: boolean | null
          notify_on_status_change?: boolean | null
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_watchers_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          acceptance_criteria: string | null
          activity_log: string | null
          assignee_user_id: string | null
          client_id: string
          color: string | null
          column_id: string | null
          completed_at: string | null
          created_at: string | null
          creator_user_id: string | null
          description: string | null
          due_date: string | null
          external_ref: string | null
          external_source: string | null
          id: string
          is_recurring: boolean | null
          is_recurring_instance: boolean | null
          linked_channel_id: string | null
          next_occurrence_date: string | null
          original_due_date: string | null
          parent_recurring_task_id: string | null
          parent_task_id: string | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          qa_attempts: number
          qa_credential_ref: string | null
          qa_state: string | null
          qa_state_changed_at: string | null
          qa_target_state: string | null
          qa_target_url: string | null
          recurrence_pattern: Json | null
          related_asset_ids: string[] | null
          related_meeting_ids: string[] | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"] | null
          subtask_order: number | null
          title: string
          updated_at: string | null
          viktor_thread_path: string | null
        }
        Insert: {
          acceptance_criteria?: string | null
          activity_log?: string | null
          assignee_user_id?: string | null
          client_id: string
          color?: string | null
          column_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          creator_user_id?: string | null
          description?: string | null
          due_date?: string | null
          external_ref?: string | null
          external_source?: string | null
          id?: string
          is_recurring?: boolean | null
          is_recurring_instance?: boolean | null
          linked_channel_id?: string | null
          next_occurrence_date?: string | null
          original_due_date?: string | null
          parent_recurring_task_id?: string | null
          parent_task_id?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          qa_attempts?: number
          qa_credential_ref?: string | null
          qa_state?: string | null
          qa_state_changed_at?: string | null
          qa_target_state?: string | null
          qa_target_url?: string | null
          recurrence_pattern?: Json | null
          related_asset_ids?: string[] | null
          related_meeting_ids?: string[] | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          subtask_order?: number | null
          title: string
          updated_at?: string | null
          viktor_thread_path?: string | null
        }
        Update: {
          acceptance_criteria?: string | null
          activity_log?: string | null
          assignee_user_id?: string | null
          client_id?: string
          color?: string | null
          column_id?: string | null
          completed_at?: string | null
          created_at?: string | null
          creator_user_id?: string | null
          description?: string | null
          due_date?: string | null
          external_ref?: string | null
          external_source?: string | null
          id?: string
          is_recurring?: boolean | null
          is_recurring_instance?: boolean | null
          linked_channel_id?: string | null
          next_occurrence_date?: string | null
          original_due_date?: string | null
          parent_recurring_task_id?: string | null
          parent_task_id?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          qa_attempts?: number
          qa_credential_ref?: string | null
          qa_state?: string | null
          qa_state_changed_at?: string | null
          qa_target_state?: string | null
          qa_target_url?: string | null
          recurrence_pattern?: Json | null
          related_asset_ids?: string[] | null
          related_meeting_ids?: string[] | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          subtask_order?: number | null
          title?: string
          updated_at?: string | null
          viktor_thread_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_user_id_fkey"
            columns: ["assignee_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_column_id_fkey"
            columns: ["column_id"]
            isOneToOne: false
            referencedRelation: "task_columns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_creator_user_id_fkey"
            columns: ["creator_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_linked_channel_id_fkey"
            columns: ["linked_channel_id"]
            isOneToOne: false
            referencedRelation: "marketing_flow_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_parent_recurring_task_id_fkey"
            columns: ["parent_recurring_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_parent_task_id_fkey"
            columns: ["parent_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      technical_seo_issue_pages: {
        Row: {
          client_id: string
          created_at: string
          issue_id: string
          page_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          issue_id: string
          page_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          issue_id?: string
          page_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "technical_seo_issue_pages_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "technical_seo_issue_pages_issue_fk"
            columns: ["client_id", "issue_id"]
            isOneToOne: false
            referencedRelation: "technical_seo_issues"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "technical_seo_issue_pages_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      technical_seo_issues: {
        Row: {
          affected_url: string
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          first_discovered_on: string
          h1: string | null
          http_status: number | null
          id: string
          issue_state: string
          issue_type: string
          last_verified_at: string | null
          notes: string | null
          on_page_score: number | null
          provider_result_id: string | null
          record_key: string | null
          resolved_on: string | null
          seo_severity: string
          snapshot_date: string
          source_url: string | null
          updated_at: string
          verification_status: string
        }
        Insert: {
          affected_url?: string
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string
          h1?: string | null
          http_status?: number | null
          id?: string
          issue_state?: string
          issue_type: string
          last_verified_at?: string | null
          notes?: string | null
          on_page_score?: number | null
          provider_result_id?: string | null
          record_key?: string | null
          resolved_on?: string | null
          seo_severity?: string
          snapshot_date?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Update: {
          affected_url?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          first_discovered_on?: string
          h1?: string | null
          http_status?: number | null
          id?: string
          issue_state?: string
          issue_type?: string
          last_verified_at?: string | null
          notes?: string | null
          on_page_score?: number | null
          provider_result_id?: string | null
          record_key?: string | null
          resolved_on?: string | null
          seo_severity?: string
          snapshot_date?: string
          source_url?: string | null
          updated_at?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "technical_seo_issues_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      temp_passwords: {
        Row: {
          created_at: string | null
          expires_at: string | null
          id: string
          password_hash: string
          used: boolean | null
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          expires_at?: string | null
          id?: string
          password_hash: string
          used?: boolean | null
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          expires_at?: string | null
          id?: string
          password_hash?: string
          used?: boolean | null
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "temp_passwords_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_messages: {
        Row: {
          attachments: string[] | null
          author_user_id: string
          body_richtext: string
          created_at: string | null
          id: string
          is_internal_note: boolean | null
          ticket_id: string
        }
        Insert: {
          attachments?: string[] | null
          author_user_id: string
          body_richtext: string
          created_at?: string | null
          id?: string
          is_internal_note?: boolean | null
          ticket_id: string
        }
        Update: {
          attachments?: string[] | null
          author_user_id?: string
          body_richtext?: string
          created_at?: string | null
          id?: string
          is_internal_note?: boolean | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_messages_author_user_id_fkey"
            columns: ["author_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          category: Database["public"]["Enums"]["ticket_category"] | null
          client_id: string
          created_at: string | null
          first_response_at: string | null
          id: string
          owner_user_id: string | null
          priority: Database["public"]["Enums"]["task_priority"] | null
          related_asset_ids: string[] | null
          related_task_ids: string[] | null
          requester_user_id: string
          resolved_at: string | null
          response_time_minutes: number | null
          sla_due_at: string | null
          status: Database["public"]["Enums"]["ticket_status"] | null
          tags: string[] | null
          title: string
          updated_at: string | null
        }
        Insert: {
          category?: Database["public"]["Enums"]["ticket_category"] | null
          client_id: string
          created_at?: string | null
          first_response_at?: string | null
          id?: string
          owner_user_id?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          related_asset_ids?: string[] | null
          related_task_ids?: string[] | null
          requester_user_id: string
          resolved_at?: string | null
          response_time_minutes?: number | null
          sla_due_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"] | null
          tags?: string[] | null
          title: string
          updated_at?: string | null
        }
        Update: {
          category?: Database["public"]["Enums"]["ticket_category"] | null
          client_id?: string
          created_at?: string | null
          first_response_at?: string | null
          id?: string
          owner_user_id?: string | null
          priority?: Database["public"]["Enums"]["task_priority"] | null
          related_asset_ids?: string[] | null
          related_task_ids?: string[] | null
          requester_user_id?: string
          resolved_at?: string | null
          response_time_minutes?: number | null
          sla_due_at?: string | null
          status?: Database["public"]["Enums"]["ticket_status"] | null
          tags?: string[] | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tickets_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_requester_user_id_fkey"
            columns: ["requester_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_activity_logs: {
        Row: {
          action_details: Json | null
          action_type: string
          client_id: string | null
          created_at: string
          id: string
          ip_address: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          action_details?: Json | null
          action_type: string
          client_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          action_details?: Json | null
          action_type?: string
          client_id?: string | null
          created_at?: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_activity_logs_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      user_notification_preferences: {
        Row: {
          client_id: string
          created_at: string | null
          enabled: boolean | null
          id: string
          notification_method: string | null
          notification_time: string | null
          notification_type: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          client_id: string
          created_at?: string | null
          enabled?: boolean | null
          id?: string
          notification_method?: string | null
          notification_time?: string | null
          notification_type: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string | null
          enabled?: boolean | null
          id?: string
          notification_method?: string | null
          notification_time?: string | null
          notification_type?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_notification_preferences_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_notification_preferences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      web_events: {
        Row: {
          client_id: string
          content_type: string | null
          created_at: string | null
          engaged_seconds: number | null
          entry: boolean | null
          fbclid: string | null
          form: string | null
          gclid: string | null
          id: number
          ip_hash: string | null
          is_bot: boolean | null
          medium: string | null
          meta: Json | null
          msclkid: string | null
          path: string | null
          received_at: string
          referrer: string | null
          scroll_depth: number | null
          sid: string
          slug: string | null
          source: string | null
          title: string | null
          ts_ms: number
          type: string
          ua_device: string | null
          ua_family: string | null
          uid: string | null
          url: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
          value: number | null
        }
        Insert: {
          client_id: string
          content_type?: string | null
          created_at?: string | null
          engaged_seconds?: number | null
          entry?: boolean | null
          fbclid?: string | null
          form?: string | null
          gclid?: string | null
          id?: number
          ip_hash?: string | null
          is_bot?: boolean | null
          medium?: string | null
          meta?: Json | null
          msclkid?: string | null
          path?: string | null
          received_at?: string
          referrer?: string | null
          scroll_depth?: number | null
          sid: string
          slug?: string | null
          source?: string | null
          title?: string | null
          ts_ms: number
          type: string
          ua_device?: string | null
          ua_family?: string | null
          uid?: string | null
          url?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          value?: number | null
        }
        Update: {
          client_id?: string
          content_type?: string | null
          created_at?: string | null
          engaged_seconds?: number | null
          entry?: boolean | null
          fbclid?: string | null
          form?: string | null
          gclid?: string | null
          id?: number
          ip_hash?: string | null
          is_bot?: boolean | null
          medium?: string | null
          meta?: Json | null
          msclkid?: string | null
          path?: string | null
          received_at?: string
          referrer?: string | null
          scroll_depth?: number | null
          sid?: string
          slug?: string | null
          source?: string | null
          title?: string | null
          ts_ms?: number
          type?: string
          ua_device?: string | null
          ua_family?: string | null
          uid?: string | null
          url?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "web_events_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      website_build_pages: {
        Row: {
          ai_content: string | null
          ai_generated_content: Json | null
          ai_prompt_template: string | null
          build_id: string
          content_notes: string | null
          created_at: string
          dev_notes: string | null
          id: string
          page_name: string
          page_type: string | null
          sort_order: number
          status: string
          updated_at: string
        }
        Insert: {
          ai_content?: string | null
          ai_generated_content?: Json | null
          ai_prompt_template?: string | null
          build_id: string
          content_notes?: string | null
          created_at?: string
          dev_notes?: string | null
          id?: string
          page_name: string
          page_type?: string | null
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Update: {
          ai_content?: string | null
          ai_generated_content?: Json | null
          ai_prompt_template?: string | null
          build_id?: string
          content_notes?: string | null
          created_at?: string
          dev_notes?: string | null
          id?: string
          page_name?: string
          page_type?: string | null
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_build_pages_build_id_fkey"
            columns: ["build_id"]
            isOneToOne: false
            referencedRelation: "website_builds"
            referencedColumns: ["id"]
          },
        ]
      }
      website_build_tasks: {
        Row: {
          build_id: string
          created_at: string
          id: string
          page_id: string | null
          task_id: string
        }
        Insert: {
          build_id: string
          created_at?: string
          id?: string
          page_id?: string | null
          task_id: string
        }
        Update: {
          build_id?: string
          created_at?: string
          id?: string
          page_id?: string | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_build_tasks_build_id_fkey"
            columns: ["build_id"]
            isOneToOne: false
            referencedRelation: "website_builds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_build_tasks_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "website_build_pages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_build_tasks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      website_builds: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          dev_notes: string | null
          id: string
          name: string
          scope_summary: string | null
          status: string
          target_launch_date: string | null
          updated_at: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          dev_notes?: string | null
          id?: string
          name: string
          scope_summary?: string | null
          status?: string
          target_launch_date?: string | null
          updated_at?: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          dev_notes?: string | null
          id?: string
          name?: string
          scope_summary?: string | null
          status?: string
          target_launch_date?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_builds_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_builds_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      website_form_submissions: {
        Row: {
          assigned_to: string | null
          client_id: string | null
          created_at: string | null
          form_data: Json
          form_name: string | null
          id: string
          ip_address: string | null
          notes: string | null
          page_url: string | null
          site_id: string
          status: string | null
          submission_source: string | null
          submitted_at: string
          updated_at: string | null
          user_agent: string | null
        }
        Insert: {
          assigned_to?: string | null
          client_id?: string | null
          created_at?: string | null
          form_data: Json
          form_name?: string | null
          id?: string
          ip_address?: string | null
          notes?: string | null
          page_url?: string | null
          site_id: string
          status?: string | null
          submission_source?: string | null
          submitted_at: string
          updated_at?: string | null
          user_agent?: string | null
        }
        Update: {
          assigned_to?: string | null
          client_id?: string | null
          created_at?: string | null
          form_data?: Json
          form_name?: string | null
          id?: string
          ip_address?: string | null
          notes?: string | null
          page_url?: string | null
          site_id?: string
          status?: string | null
          submission_source?: string | null
          submitted_at?: string
          updated_at?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "website_form_submissions_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_form_submissions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      website_health_checks: {
        Row: {
          check_date: string
          checked_at: string
          checks_tested: number | null
          client_id: string
          collector: string
          created_at: string
          created_by: string | null
          domain_expires_on: string | null
          domain_expiry: string
          domain_id: string | null
          findings: Json
          homepage_content: string
          http_status: number | null
          https_redirect: string
          id: string
          indexability: string
          overall_status: string | null
          reachability: string
          reports: number
          response_time_ms: number | null
          robots_txt: string
          site_url: string
          sitemap: string
          tls: string
          tls_expires_on: string | null
          updated_at: string
        }
        Insert: {
          check_date: string
          checked_at?: string
          client_id: string
          collector: string
          created_at?: string
          created_by?: string | null
          domain_expires_on?: string | null
          domain_expiry?: string
          domain_id?: string | null
          findings?: Json
          homepage_content?: string
          http_status?: number | null
          https_redirect?: string
          id?: string
          indexability?: string
          reachability?: string
          reports?: number
          response_time_ms?: number | null
          robots_txt?: string
          site_url: string
          sitemap?: string
          tls?: string
          tls_expires_on?: string | null
          updated_at?: string
        }
        Update: {
          check_date?: string
          checked_at?: string
          client_id?: string
          collector?: string
          created_at?: string
          created_by?: string | null
          domain_expires_on?: string | null
          domain_expiry?: string
          domain_id?: string | null
          findings?: Json
          homepage_content?: string
          http_status?: number | null
          https_redirect?: string
          id?: string
          indexability?: string
          reachability?: string
          reports?: number
          response_time_ms?: number | null
          robots_txt?: string
          site_url?: string
          sitemap?: string
          tls?: string
          tls_expires_on?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_health_checks_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_health_checks_domain_fk"
            columns: ["client_id", "domain_id"]
            isOneToOne: false
            referencedRelation: "client_domains"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      website_page_aliases: {
        Row: {
          alias_url: string
          client_id: string
          created_at: string
          data_source: string | null
          id: string
          observed_at: string
          page_id: string
          reason: string
        }
        Insert: {
          alias_url: string
          client_id: string
          created_at?: string
          data_source?: string | null
          id?: string
          observed_at?: string
          page_id: string
          reason?: string
        }
        Update: {
          alias_url?: string
          client_id?: string
          created_at?: string
          data_source?: string | null
          id?: string
          observed_at?: string
          page_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_page_aliases_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_page_aliases_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      website_page_assets: {
        Row: {
          asset_id: string
          created_at: string | null
          created_by: string | null
          id: string
          page_id: string
        }
        Insert: {
          asset_id: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          page_id: string
        }
        Update: {
          asset_id?: string
          created_at?: string | null
          created_by?: string | null
          id?: string
          page_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_page_assets_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_page_assets_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "website_build_pages"
            referencedColumns: ["id"]
          },
        ]
      }
      website_page_prompt_templates: {
        Row: {
          created_at: string | null
          id: string
          is_default: boolean | null
          output_structure: Json | null
          page_type: string
          prompt_template: string
          template_name: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          output_structure?: Json | null
          page_type: string
          prompt_template: string
          template_name: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          is_default?: boolean | null
          output_structure?: Json | null
          page_type?: string
          prompt_template?: string
          template_name?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      website_page_service_areas: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          page_id: string
          relation_state: string
          service_area_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id: string
          relation_state?: string
          service_area_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id?: string
          relation_state?: string
          service_area_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_page_service_areas_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_page_service_areas_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "website_page_service_areas_area_fk"
            columns: ["client_id", "service_area_id"]
            isOneToOne: false
            referencedRelation: "service_areas"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      website_page_services: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          data_source: string | null
          page_id: string
          relation_state: string
          service_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id: string
          relation_state?: string
          service_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          data_source?: string | null
          page_id?: string
          relation_state?: string
          service_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "website_page_services_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "website_page_services_page_fk"
            columns: ["client_id", "page_id"]
            isOneToOne: false
            referencedRelation: "website_pages"
            referencedColumns: ["client_id", "id"]
          },
          {
            foreignKeyName: "website_page_services_service_fk"
            columns: ["client_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["client_id", "id"]
          },
        ]
      }
      website_pages: {
        Row: {
          canonical_url: string | null
          classification_status: string | null
          client_id: string
          content_status: string | null
          content_topic: string | null
          created_at: string | null
          data_source: string | null
          discovery_method: string | null
          first_discovered_on: string | null
          full_content: string | null
          h1: string | null
          http_status: number | null
          id: string
          index_status: string | null
          is_indexable: boolean | null
          last_crawled_at: string | null
          last_verified_at: string | null
          meta_description: string | null
          page_path: string
          page_title: string | null
          page_type: string | null
          provider_result_id: string | null
          published_on: string | null
          record_key: string | null
          source_url: string | null
          updated_at: string | null
          url: string | null
          verification_status: string | null
          word_count: number | null
        }
        Insert: {
          canonical_url?: string | null
          classification_status?: string | null
          client_id: string
          content_status?: string | null
          content_topic?: string | null
          created_at?: string | null
          data_source?: string | null
          discovery_method?: string | null
          first_discovered_on?: string | null
          full_content?: string | null
          h1?: string | null
          http_status?: number | null
          id?: string
          index_status?: string | null
          is_indexable?: boolean | null
          last_crawled_at?: string | null
          last_verified_at?: string | null
          meta_description?: string | null
          page_path: string
          page_title?: string | null
          page_type?: string | null
          provider_result_id?: string | null
          published_on?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string | null
          url?: string | null
          verification_status?: string | null
          word_count?: number | null
        }
        Update: {
          canonical_url?: string | null
          classification_status?: string | null
          client_id?: string
          content_status?: string | null
          content_topic?: string | null
          created_at?: string | null
          data_source?: string | null
          discovery_method?: string | null
          first_discovered_on?: string | null
          full_content?: string | null
          h1?: string | null
          http_status?: number | null
          id?: string
          index_status?: string | null
          is_indexable?: boolean | null
          last_crawled_at?: string | null
          last_verified_at?: string | null
          meta_description?: string | null
          page_path?: string
          page_title?: string | null
          page_type?: string | null
          provider_result_id?: string | null
          published_on?: string | null
          record_key?: string | null
          source_url?: string | null
          updated_at?: string | null
          url?: string | null
          verification_status?: string | null
          word_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "website_pages_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      buyer_question_current: {
        Row: {
          answer_score: number | null
          client_id: string | null
          client_stage_text: string | null
          coverage_state: string | null
          created_at: string | null
          current_answer: string | null
          data_source: string | null
          evaluation_method: string | null
          evaluation_method_version: string | null
          evaluation_rationale: string | null
          evidence_count: number | null
          id: string | null
          intent: string | null
          last_evaluated_at: string | null
          last_observed_on: string | null
          last_verified_at: string | null
          locale: string | null
          priority: string | null
          question_text: string | null
          recommended_answer: string | null
          record_key: string | null
          stage_key: string | null
          status: string | null
          strongest_evidence_type: string | null
          topic: string | null
          updated_at: string | null
          verification_status: string | null
        }
        Relationships: [
          {
            foreignKeyName: "buyer_questions_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "buyer_questions_stage_key_fkey"
            columns: ["stage_key"]
            isOneToOne: false
            referencedRelation: "buyer_journey_stages"
            referencedColumns: ["key"]
          },
        ]
      }
      content_daily: {
        Row: {
          client_id: string | null
          content_type: string | null
          day: string | null
          entry_sessions: number | null
          leads_same_session: number | null
          slug: string | null
          total_views: number | null
          unique_visitors: number | null
        }
        Relationships: [
          {
            foreignKeyName: "web_events_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      page_daily: {
        Row: {
          avg_engaged_seconds: number | null
          client_id: string | null
          day: string | null
          entry_sessions: number | null
          leads_started: number | null
          path: string | null
          total_pageviews: number | null
          unique_sessions: number | null
        }
        Relationships: [
          {
            foreignKeyName: "web_events_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      sources_daily: {
        Row: {
          client_id: string | null
          day: string | null
          leads: number | null
          medium: string | null
          pageviews: number | null
          sessions: number | null
          source: string | null
        }
        Relationships: [
          {
            foreignKeyName: "web_events_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      can_access_fulfillment: {
        Args: { _client_id: string; _user_id: string }
        Returns: boolean
      }
      client_locations_set_primary: {
        Args: { p_location: string }
        Returns: undefined
      }
      fulfillment_authority_graph: {
        Args: { _client_id: string }
        Returns: Json
      }
      fulfillment_caller_kind: { Args: never; Returns: string }
      fulfillment_decide_approval: {
        Args: { _approval_id: string; _approve: boolean; _reason?: string }
        Returns: Json
      }
      fulfillment_list_clients: {
        Args: never
        Returns: {
          id: string
          name: string
          website_url: string
        }[]
      }
      fulfillment_list_tools: {
        Args: { _client_id: string }
        Returns: {
          category: string
          id: string
          last_verified_at: string | null
          name: string
          owner: string | null
          tool_access_status: string | null
          tool_account_id: string | null
          url: string
          website_execution_platform: string | null
        }[]
      }
      fulfillment_record_health_check: {
        Args: {
          _check_date: string
          _checks: Json
          _client_id: string
          _collector: string
          _findings?: Json
          _measurements?: Json
          _site_url: string
        }
        Returns: Json
      }
      fulfillment_record_qa_result: {
        Args: {
          _checks?: Json
          _notes: string
          _passed: boolean
          _qa_request_id: string
        }
        Returns: Json
      }
      fulfillment_report_routine_run: {
        Args: {
          _client_id?: string
          _note?: string
          _routine_key: string
          _succeeded: boolean
        }
        Returns: Json
      }
      fulfillment_upsert_authority_entity: {
        Args: {
          _client_id: string
          _data_source?: string
          _description?: string
          _entity_type: string
          _is_primary?: boolean
          _name: string
          _role_title?: string
          _source_url?: string
          _status?: string
          _verification_status?: string
        }
        Returns: Json
      }
      fulfillment_upsert_authority_opportunity: {
        Args: {
          _client_id: string
          _data_source?: string
          _entity_id?: string
          _opportunity_deadline?: string
          _opportunity_rationale?: string
          _opportunity_stage?: string
          _opportunity_target?: string
          _opportunity_type: string
          _organization?: string
          _record_key: string
          _service_ids?: string[]
          _source_url?: string
          _title: string
        }
        Returns: Json
      }
      fulfillment_upsert_authority_profile: {
        Args: {
          _client_id: string
          _data_source?: string
          _entity_id: string
          _platform_name: string
          _profile_type?: string
          _profile_url: string
          _sameas_eligibility?: string
          _source_url?: string
          _verification_status?: string
        }
        Returns: Json
      }
      fulfillment_upsert_keyword: {
        Args: {
          _client_id: string
          _data_source?: string
          _device?: string
          _keyword: string
          _keyword_intent?: string
          _locale?: string
          _search_engine?: string
          _source_url?: string
          _status?: string
          _target_market?: string
          _target_page_ids?: string[]
          _verification_status?: string
        }
        Returns: Json
      }
      fulfillment_upsert_technical_issue: {
        Args: {
          _affected_url?: string
          _client_id: string
          _data_source?: string
          _h1?: string
          _http_status?: number
          _issue_state?: string
          _issue_type: string
          _notes?: string
          _on_page_score?: number
          _seo_severity?: string
          _source_url?: string
          _verification_status?: string
        }
        Returns: Json
      }
      get_public_tables: { Args: never; Returns: string[] }
      has_client_access: {
        Args: { _client_id: string; _user_id: string }
        Returns: boolean
      }
      has_fulfillment_module: {
        Args: { _client_id: string; _module_key: string }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      initialize_default_task_columns: {
        Args: { p_client_id: string }
        Returns: undefined
      }
      initialize_marketing_flow: {
        Args: { p_client_id: string; p_user_id: string }
        Returns: string
      }
      is_internal_staff: { Args: { _user_id: string }; Returns: boolean }
      match_assets: {
        Args: {
          match_client_id: string
          match_count?: number
          match_threshold?: number
          query_embedding: string
        }
        Returns: {
          ai_description: string
          file_url: string
          id: string
          preview_url: string
          similarity: number
          title: string
        }[]
      }
      match_knowledge: {
        Args: {
          match_client_id: string
          match_count?: number
          match_threshold?: number
          query_embedding: string
          source_types?: string[]
        }
        Returns: {
          content_text: string
          id: string
          metadata: Json
          similarity: number
          source_id: string
          source_table: string
        }[]
      }
      normalize_page_url: { Args: { _url: string }; Returns: string }
      refresh_materialized_view: {
        Args: { view_name: string }
        Returns: undefined
      }
      task_qa_reap: {
        Args: { p_now?: string }
        Returns: {
          o_attempts: number
          o_next_state: string
          o_reason: string
          o_run_id: string
          o_task_id: string
        }[]
      }
      task_qa_resolve_credential: { Args: { p_ref: string }; Returns: string }
      task_qa_supersede_run: {
        Args: { p_new: string; p_old: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "fmm" | "client" | "web_designer"
      asset_type: "image" | "video" | "copy" | "doc" | "link" | "other"
      billing_status: "good" | "delinquent" | "cancelled"
      bug_report_severity: "critical" | "high" | "medium" | "low" | "cosmetic"
      bug_report_status:
        | "submitted"
        | "triaged"
        | "in_progress"
        | "fixed"
        | "wont_fix"
        | "duplicate"
        | "denied"
      channel_ownership: "spearlance" | "client" | "both"
      channel_status: "active" | "in_progress" | "paused" | "not_used"
      client_status: "active" | "paused" | "archived"
      communication_type: "email" | "text" | "call"
      launchpad_stage:
        | "discovery"
        | "marketing"
        | "assets"
        | "avatar"
        | "complete"
      storage_type: "upload" | "url"
      task_priority: "low" | "normal" | "high" | "urgent"
      task_status: "to_do" | "in_progress" | "blocked" | "done" | "cancelled"
      ticket_category: "website" | "ads" | "seo" | "billing" | "other"
      ticket_status: "open" | "in_progress" | "waiting_on_client" | "resolved"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "fmm", "client", "web_designer"],
      asset_type: ["image", "video", "copy", "doc", "link", "other"],
      billing_status: ["good", "delinquent", "cancelled"],
      bug_report_severity: ["critical", "high", "medium", "low", "cosmetic"],
      bug_report_status: [
        "submitted",
        "triaged",
        "in_progress",
        "fixed",
        "wont_fix",
        "duplicate",
        "denied",
      ],
      channel_ownership: ["spearlance", "client", "both"],
      channel_status: ["active", "in_progress", "paused", "not_used"],
      client_status: ["active", "paused", "archived"],
      communication_type: ["email", "text", "call"],
      launchpad_stage: [
        "discovery",
        "marketing",
        "assets",
        "avatar",
        "complete",
      ],
      storage_type: ["upload", "url"],
      task_priority: ["low", "normal", "high", "urgent"],
      task_status: ["to_do", "in_progress", "blocked", "done", "cancelled"],
      ticket_category: ["website", "ads", "seo", "billing", "other"],
      ticket_status: ["open", "in_progress", "waiting_on_client", "resolved"],
    },
  },
} as const
