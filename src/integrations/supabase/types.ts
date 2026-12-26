
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "accounting_period_locks": {
                  Row: {
                    "id": string,"locked_at": string,"locked_by": string,"period_end": string,"period_start": string,"reason": string | null,"reopened_at": string | null,"reopened_by": string | null,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"locked_at"?: string,"locked_by"?: string,"period_end": string,"period_start": string,"reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "id"?: string,"locked_at"?: string,"locked_by"?: string,"period_end"?: string,"period_start"?: string,"reason"?: string | null,"reopened_at"?: string | null,"reopened_by"?: string | null,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_period_locks_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_periods": {
                  Row: {
                    "created_at": string,"end_date": string,"id": string,"locked_at": string | null,"locked_by": string | null,"name": string,"start_date": string,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"end_date": string,"id"?: string,"locked_at"?: string | null,"locked_by"?: string | null,"name": string,"start_date": string,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"end_date"?: string,"id"?: string,"locked_at"?: string | null,"locked_by"?: string | null,"name"?: string,"start_date"?: string,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounting_periods_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_insight_feedback": {
                  Row: {
                    "action": string,"category": string,"created_at": string,"created_by": string | null,"id": string,"insight_key": string,"note": string | null,"tenant_id": string,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"insight_key": string,"note"?: string | null,"tenant_id": string,"title"?: string | null
                  }
                  Update: {
                    "action"?: string,"category"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"insight_key"?: string,"note"?: string | null,"tenant_id"?: string,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_insight_feedback_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"api_webhook_logs": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "api_webhook_logs_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"app_logs": {
                  Row: {
                    "context": Json | null,"created_at": string,"id": string,"level": string,"message": string,"source": string | null,"stack": string | null,"tenant_id": string | null,"url": string | null,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "context"?: Json | null,"created_at"?: string,"id"?: string,"level": string,"message": string,"source"?: string | null,"stack"?: string | null,"tenant_id"?: string | null,"url"?: string | null,"user_id"?: string | null
                  }
                  Update: {
                    "context"?: Json | null,"created_at"?: string,"id"?: string,"level"?: string,"message"?: string,"source"?: string | null,"stack"?: string | null,"tenant_id"?: string | null,"url"?: string | null,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_logs_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_events": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": string | null,"created_at": string,"detail": string | null,"id": string,"module": string,"occurred_at": string,"payload": NonNullable<Json>,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role"?: string | null,"created_at"?: string,"detail"?: string | null,"id": string,"module": string,"occurred_at"?: string,"payload"?: NonNullable<Json>,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: string | null,"created_at"?: string,"detail"?: string | null,"id"?: string,"module"?: string,"occurred_at"?: string,"payload"?: NonNullable<Json>,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"changed_fields": (string)[] | null,"created_at": string,"id": string,"new_data": Json | null,"old_data": Json | null,"record_id": string | null,"table_name": string,"tenant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"changed_fields"?: (string)[] | null,"created_at"?: string,"id"?: string,"new_data"?: Json | null,"old_data"?: Json | null,"record_id"?: string | null,"table_name": string,"tenant_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"changed_fields"?: (string)[] | null,"created_at"?: string,"id"?: string,"new_data"?: Json | null,"old_data"?: Json | null,"record_id"?: string | null,"table_name"?: string,"tenant_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"business_contracts": {
                  Row: {
                    "amount": number | null,"customer": string | null,"fin": string | null,"metadata": NonNullable<Json>,"order_id": string | null,"product": string | null,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number | null,"customer"?: string | null,"fin"?: string | null,"metadata"?: NonNullable<Json>,"order_id"?: string | null,"product"?: string | null,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "amount"?: number | null,"customer"?: string | null,"fin"?: string | null,"metadata"?: NonNullable<Json>,"order_id"?: string | null,"product"?: string | null,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_contracts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_accounts": {
                  Row: {
                    "account_no": string | null,"code": string,"created_at": string,"currency": string,"fx_rate": number,"gl_account_id": string | null,"id": string,"is_active": boolean,"name": string,"opening_balance": number,"tenant_id": string,"type": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_no"?: string | null,"code": string,"created_at"?: string,"currency"?: string,"fx_rate"?: number,"gl_account_id"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"opening_balance"?: number,"tenant_id": string,"type"?: string,"updated_at"?: string
                  }
                  Update: {
                    "account_no"?: string | null,"code"?: string,"created_at"?: string,"currency"?: string,"fx_rate"?: number,"gl_account_id"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"opening_balance"?: number,"tenant_id"?: string,"type"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_accounts_gl_account_id_fkey"
      columns: ["gl_account_id"]
isOneToOne: false
      referencedRelation: "chart_of_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_accounts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_transactions": {
                  Row: {
                    "account_id": string,"amount": number,"category": string,"counterparty": string | null,"created_at": string,"created_by": string,"currency": string,"fx_rate": number,"customer_id": string | null,"description": string | null,"direction": string,"id": string,"occurred_at": string,"reference": string | null,"reference_id": string | null,"reference_type": string | null,"reversal_of": string | null,"tenant_id": string,"transaction_no": string,"updated_at": string,"vendor_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"category": string,"counterparty"?: string | null,"created_at"?: string,"created_by"?: string,"currency"?: string,"fx_rate"?: number,"customer_id"?: string | null,"description"?: string | null,"direction": string,"id"?: string,"occurred_at"?: string,"reference"?: string | null,"reference_id"?: string | null,"reference_type"?: string | null,"reversal_of"?: string | null,"tenant_id": string,"transaction_no"?: string,"updated_at"?: string,"vendor_id"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"category"?: string,"counterparty"?: string | null,"created_at"?: string,"created_by"?: string,"currency"?: string,"fx_rate"?: number,"customer_id"?: string | null,"description"?: string | null,"direction"?: string,"id"?: string,"occurred_at"?: string,"reference"?: string | null,"reference_id"?: string | null,"reference_type"?: string | null,"reversal_of"?: string | null,"tenant_id"?: string,"transaction_no"?: string,"updated_at"?: string,"vendor_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_transactions_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_transactions_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_transactions_reversal_of_fkey"
      columns: ["reversal_of"]
isOneToOne: false
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_transactions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cash_transactions_vendor_id_fkey"
      columns: ["vendor_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id"]
    }
                  ]
                },"chart_of_accounts": {
                  Row: {
                    "code": string,"created_at": string,"currency": string,"id": string,"is_active": boolean,"name": string,"parent_id": string | null,"tenant_id": string,"type": Database["public"]['Enums']["account_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"currency"?: string,"id"?: string,"is_active"?: boolean,"name": string,"parent_id"?: string | null,"tenant_id": string,"type": Database["public"]['Enums']["account_type"],"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"currency"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"parent_id"?: string | null,"tenant_id"?: string,"type"?: Database["public"]['Enums']["account_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "chart_of_accounts_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "chart_of_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "chart_of_accounts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_adjustments": {
                  Row: {
                    "adjustment_type": string,"approval_status": string,"created_at": string,"created_by": string,"credit_id": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"id": string,"installment_id": string | null,"new_value": NonNullable<Json>,"old_value": NonNullable<Json>,"reason": string,"requested_amount": number | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adjustment_type": string,"approval_status"?: string,"created_at"?: string,"created_by"?: string,"credit_id": string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"installment_id"?: string | null,"new_value"?: NonNullable<Json>,"old_value"?: NonNullable<Json>,"reason": string,"requested_amount"?: number | null,"tenant_id": string
                  }
                  Update: {
                    "adjustment_type"?: string,"approval_status"?: string,"created_at"?: string,"created_by"?: string,"credit_id"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"id"?: string,"installment_id"?: string | null,"new_value"?: NonNullable<Json>,"old_value"?: NonNullable<Json>,"reason"?: string,"requested_amount"?: number | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_adjustments_credit_id_fkey"
      columns: ["credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_adjustments_installment_id_fkey"
      columns: ["installment_id"]
isOneToOne: false
      referencedRelation: "credit_installments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_adjustments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_collection_events": {
                  Row: {
                    "created_at": string,"created_by": string | null,"credit_id": string,"id": string,"next_action_at": string | null,"note": string | null,"outcome": string | null,"stage": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"credit_id": string,"id"?: string,"next_action_at"?: string | null,"note"?: string | null,"outcome"?: string | null,"stage": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"credit_id"?: string,"id"?: string,"next_action_at"?: string | null,"note"?: string | null,"outcome"?: string | null,"stage"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_collection_events_credit_id_fkey"
      columns: ["credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_collection_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_contracts": {
                  Row: {
                    "closed_at": string | null,"closed_by": string | null,"collection_stage": string,"contract_no": string,"created_at": string,"created_by": string,"customer_id": string | null,"daily_penalty_rate": number,"id": string,"initial_payment": number,"last_risk_calculated_at": string | null,"order_id": string | null,"principal": number,"required_initial": number,"risk_score": number,"start_date": string | null,"status": string,"tenant_id": string,"term_months": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"collection_stage"?: string,"contract_no": string,"created_at"?: string,"created_by"?: string,"customer_id"?: string | null,"daily_penalty_rate"?: number,"id"?: string,"initial_payment"?: number,"last_risk_calculated_at"?: string | null,"order_id"?: string | null,"principal": number,"required_initial"?: number,"risk_score"?: number,"start_date"?: string | null,"status"?: string,"tenant_id": string,"term_months": number,"updated_at"?: string
                  }
                  Update: {
                    "closed_at"?: string | null,"closed_by"?: string | null,"collection_stage"?: string,"contract_no"?: string,"created_at"?: string,"created_by"?: string,"customer_id"?: string | null,"daily_penalty_rate"?: number,"id"?: string,"initial_payment"?: number,"last_risk_calculated_at"?: string | null,"order_id"?: string | null,"principal"?: number,"required_initial"?: number,"risk_score"?: number,"start_date"?: string | null,"status"?: string,"tenant_id"?: string,"term_months"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_contracts_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_contracts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_contracts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_installments": {
                  Row: {
                    "credit_id": string,"due_date": string,"id": string,"installment_no": number,"paid_at": string | null,"penalty_due": number,"penalty_paid": number,"principal_due": number,"principal_paid": number,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "credit_id": string,"due_date": string,"id"?: string,"installment_no": number,"paid_at"?: string | null,"penalty_due"?: number,"penalty_paid"?: number,"principal_due": number,"principal_paid"?: number,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "credit_id"?: string,"due_date"?: string,"id"?: string,"installment_no"?: number,"paid_at"?: string | null,"penalty_due"?: number,"penalty_paid"?: number,"principal_due"?: number,"principal_paid"?: number,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_installments_credit_id_fkey"
      columns: ["credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_installments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_payment_allocations": {
                  Row: {
                    "id": string,"installment_id": string,"payment_id": string,"penalty_amount": number,"principal_amount": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"installment_id": string,"payment_id": string,"penalty_amount"?: number,"principal_amount"?: number,"tenant_id": string
                  }
                  Update: {
                    "id"?: string,"installment_id"?: string,"payment_id"?: string,"penalty_amount"?: number,"principal_amount"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_payment_allocations_installment_id_fkey"
      columns: ["installment_id"]
isOneToOne: false
      referencedRelation: "credit_installments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_payment_allocations_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "credit_payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_payment_allocations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_payments": {
                  Row: {
                    "amount": number,"created_by": string,"credit_id": string,"id": string,"note": string | null,"paid_at": string,"payment_method": string,"penalty_amount": number,"principal_amount": number,"receipt_no": string,"reversal_reason": string | null,"reversed_at": string | null,"reversed_by": string | null,"tenant_id": string,"unallocated_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_by"?: string,"credit_id": string,"id"?: string,"note"?: string | null,"paid_at"?: string,"payment_method"?: string,"penalty_amount"?: number,"principal_amount"?: number,"receipt_no": string,"reversal_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null,"tenant_id": string,"unallocated_amount"?: number
                  }
                  Update: {
                    "amount"?: number,"created_by"?: string,"credit_id"?: string,"id"?: string,"note"?: string | null,"paid_at"?: string,"payment_method"?: string,"penalty_amount"?: number,"principal_amount"?: number,"receipt_no"?: string,"reversal_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null,"tenant_id"?: string,"unallocated_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_payments_credit_id_fkey"
      columns: ["credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"credit_restructures": {
                  Row: {
                    "approved_by": string | null,"created_at": string,"created_by": string,"id": string,"new_term_months": number,"previous_balance": number,"reason": string,"replacement_credit_id": string,"source_credit_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"new_term_months": number,"previous_balance": number,"reason": string,"replacement_credit_id": string,"source_credit_id": string,"tenant_id": string
                  }
                  Update: {
                    "approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"new_term_months"?: number,"previous_balance"?: number,"reason"?: string,"replacement_credit_id"?: string,"source_credit_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "credit_restructures_replacement_credit_id_fkey"
      columns: ["replacement_credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_restructures_source_credit_id_fkey"
      columns: ["source_credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "credit_restructures_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_activities": {
                  Row: {
                    "body": string | null,"created_at": string,"customer_id": string | null,"deal_id": string | null,"id": string,"occurred_at": string,"owner_id": string | null,"subject": string,"tenant_id": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"customer_id"?: string | null,"deal_id"?: string | null,"id"?: string,"occurred_at"?: string,"owner_id"?: string | null,"subject": string,"tenant_id": string,"type": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"customer_id"?: string | null,"deal_id"?: string | null,"id"?: string,"occurred_at"?: string,"owner_id"?: string | null,"subject"?: string,"tenant_id"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_activities_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_activities_deal_id_fkey"
      columns: ["deal_id"]
isOneToOne: false
      referencedRelation: "crm_deals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_activities_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_customer_tags": {
                  Row: {
                    "customer_id": string,"tag_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "customer_id": string,"tag_id": string,"tenant_id": string
                  }
                  Update: {
                    "customer_id"?: string,"tag_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_customer_tags_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_customer_tags_tag_id_fkey"
      columns: ["tag_id"]
isOneToOne: false
      referencedRelation: "crm_tags"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_customer_tags_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_deals": {
                  Row: {
                    "amount": number,"created_at": string,"currency": string,"customer_id": string | null,"expected_close": string | null,"id": string,"lost_reason": string | null,"notes": string | null,"owner_id": string | null,"pipeline_id": string,"sort_order": number,"stage_id": string,"status": string,"tenant_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"created_at"?: string,"currency"?: string,"customer_id"?: string | null,"expected_close"?: string | null,"id"?: string,"lost_reason"?: string | null,"notes"?: string | null,"owner_id"?: string | null,"pipeline_id": string,"sort_order"?: number,"stage_id": string,"status"?: string,"tenant_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"currency"?: string,"customer_id"?: string | null,"expected_close"?: string | null,"id"?: string,"lost_reason"?: string | null,"notes"?: string | null,"owner_id"?: string | null,"pipeline_id"?: string,"sort_order"?: number,"stage_id"?: string,"status"?: string,"tenant_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_deals_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_deals_pipeline_id_fkey"
      columns: ["pipeline_id"]
isOneToOne: false
      referencedRelation: "crm_pipelines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_deals_stage_id_fkey"
      columns: ["stage_id"]
isOneToOne: false
      referencedRelation: "crm_stages"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_deals_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_pipelines": {
                  Row: {
                    "created_at": string,"id": string,"is_default": boolean,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_pipelines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_stages": {
                  Row: {
                    "color": string,"created_at": string,"id": string,"is_lost": boolean,"is_won": boolean,"name": string,"pipeline_id": string,"probability": number,"sort_order": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"created_at"?: string,"id"?: string,"is_lost"?: boolean,"is_won"?: boolean,"name": string,"pipeline_id": string,"probability"?: number,"sort_order"?: number,"tenant_id": string
                  }
                  Update: {
                    "color"?: string,"created_at"?: string,"id"?: string,"is_lost"?: boolean,"is_won"?: boolean,"name"?: string,"pipeline_id"?: string,"probability"?: number,"sort_order"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_stages_pipeline_id_fkey"
      columns: ["pipeline_id"]
isOneToOne: false
      referencedRelation: "crm_pipelines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_stages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_tags": {
                  Row: {
                    "color": string,"created_at": string,"id": string,"name": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"created_at"?: string,"id"?: string,"name": string,"tenant_id": string
                  }
                  Update: {
                    "color"?: string,"created_at"?: string,"id"?: string,"name"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_tags_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"crm_tasks": {
                  Row: {
                    "assigned_to": string | null,"created_at": string,"created_by": string | null,"customer_id": string | null,"deal_id": string | null,"done": boolean,"due_at": string | null,"id": string,"priority": string,"tenant_id": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"deal_id"?: string | null,"done"?: boolean,"due_at"?: string | null,"id"?: string,"priority"?: string,"tenant_id": string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string | null,"deal_id"?: string | null,"done"?: boolean,"due_at"?: string | null,"id"?: string,"priority"?: string,"tenant_id"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crm_tasks_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_tasks_deal_id_fkey"
      columns: ["deal_id"]
isOneToOne: false
      referencedRelation: "crm_deals"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crm_tasks_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"currencies": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"is_base": boolean,"name": string,"symbol": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_base"?: boolean,"name": string,"symbol"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_base"?: boolean,"name"?: string,"symbol"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "currencies_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"currency_rate_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "currency_rate_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_documents": {
                  Row: {
                    "created_at": string,"created_by": string | null,"customer_id": string,"document_type": string,"expires_at": string | null,"file_name": string,"file_path": string,"file_size": number,"id": string,"mime_type": string | null,"tenant_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id": string,"document_type"?: string,"expires_at"?: string | null,"file_name": string,"file_path": string,"file_size"?: number,"id"?: string,"mime_type"?: string | null,"tenant_id": string,"title": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"customer_id"?: string,"document_type"?: string,"expires_at"?: string | null,"file_name"?: string,"file_path"?: string,"file_size"?: number,"id"?: string,"mime_type"?: string | null,"tenant_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_documents_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_documents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_level_settings": {
                  Row: {
                    "gold_min": number,"platinum_min": number,"silver_min": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "gold_min"?: number,"platinum_min"?: number,"silver_min"?: number,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "gold_min"?: number,"platinum_min"?: number,"silver_min"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_level_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_service_cases": {
                  Row: {
                    "case_no": string,"closed_at": string | null,"created_at": string,"created_by": string | null,"customer_id": string,"description": string | null,"id": string,"opened_at": string,"order_id": string | null,"product_id": string | null,"status": string,"subject": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "case_no": string,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id": string,"description"?: string | null,"id"?: string,"opened_at"?: string,"order_id"?: string | null,"product_id"?: string | null,"status"?: string,"subject": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "case_no"?: string,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"customer_id"?: string,"description"?: string | null,"id"?: string,"opened_at"?: string,"order_id"?: string | null,"product_id"?: string | null,"status"?: string,"subject"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_service_cases_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_service_cases_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_service_cases_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "customer_service_cases_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"birth_date": string | null,"created_at": string,"created_by": string | null,"credit_limit": number,"customer_level_override": string | null,"email": string | null,"fin": string | null,"id": string,"last_activity_at": string | null,"name": string,"notes": string | null,"owner_id": string | null,"phone": string | null,"segment": string,"tax_id": string | null,"telegram_chat_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"archived_at"?: string | null,"birth_date"?: string | null,"created_at"?: string,"created_by"?: string | null,"credit_limit"?: number,"customer_level_override"?: string | null,"email"?: string | null,"fin"?: string | null,"id"?: string,"last_activity_at"?: string | null,"name": string,"notes"?: string | null,"owner_id"?: string | null,"phone"?: string | null,"segment"?: string,"tax_id"?: string | null,"telegram_chat_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"archived_at"?: string | null,"birth_date"?: string | null,"created_at"?: string,"created_by"?: string | null,"credit_limit"?: number,"customer_level_override"?: string | null,"email"?: string | null,"fin"?: string | null,"id"?: string,"last_activity_at"?: string | null,"name"?: string,"notes"?: string | null,"owner_id"?: string | null,"phone"?: string | null,"segment"?: string,"tax_id"?: string | null,"telegram_chat_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"deliveries": {
                  Row: {
                    "acceptance_document_no": string | null,"acceptance_name": string | null,"acceptance_note": string | null,"acceptance_signature": string | null,"accepted_at": string | null,"created_at": string,"created_by": string,"delivered_at": string | null,"delivered_by": string | null,"delivery_no": string,"id": string,"order_id": string,"recipient_document": string | null,"recipient_name": string | null,"status": string,"tenant_id": string,"updated_at": string,"warehouse_employee_name": string | null,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acceptance_document_no"?: string | null,"acceptance_name"?: string | null,"acceptance_note"?: string | null,"acceptance_signature"?: string | null,"accepted_at"?: string | null,"created_at"?: string,"created_by"?: string,"delivered_at"?: string | null,"delivered_by"?: string | null,"delivery_no": string,"id"?: string,"order_id": string,"recipient_document"?: string | null,"recipient_name"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"warehouse_employee_name"?: string | null,"warehouse_id": string
                  }
                  Update: {
                    "acceptance_document_no"?: string | null,"acceptance_name"?: string | null,"acceptance_note"?: string | null,"acceptance_signature"?: string | null,"accepted_at"?: string | null,"created_at"?: string,"created_by"?: string,"delivered_at"?: string | null,"delivered_by"?: string | null,"delivery_no"?: string,"id"?: string,"order_id"?: string,"recipient_document"?: string | null,"recipient_name"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"warehouse_employee_name"?: string | null,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deliveries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deliveries_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"delivery_items": {
                  Row: {
                    "delivered_quantity": number,"delivery_id": string,"id": string,"product_id": string,"quantity": number,"reservation_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "delivered_quantity"?: number,"delivery_id": string,"id"?: string,"product_id": string,"quantity": number,"reservation_id": string,"tenant_id": string
                  }
                  Update: {
                    "delivered_quantity"?: number,"delivery_id"?: string,"id"?: string,"product_id"?: string,"quantity"?: number,"reservation_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "delivery_items_delivery_id_fkey"
      columns: ["delivery_id"]
isOneToOne: false
      referencedRelation: "deliveries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "delivery_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "delivery_items_reservation_id_fkey"
      columns: ["reservation_id"]
isOneToOne: false
      referencedRelation: "stock_reservations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "delivery_items_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"employee_events": {
                  Row: {
                    "amount": number,"approved_at": string | null,"approved_by": string | null,"created_at": string,"created_by": string,"employee_id": string,"end_date": string | null,"event_type": string,"id": string,"payload": NonNullable<Json>,"start_date": string | null,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"employee_id": string,"end_date"?: string | null,"event_type": string,"id"?: string,"payload"?: NonNullable<Json>,"start_date"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"employee_id"?: string,"end_date"?: string | null,"event_type"?: string,"id"?: string,"payload"?: NonNullable<Json>,"start_date"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "employee_events_employee_id_fkey"
      columns: ["employee_id"]
isOneToOne: false
      referencedRelation: "employees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "employee_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"employees": {
                  Row: {
                    "created_at": string,"department": string | null,"email": string | null,"full_name": string,"id": string,"metadata": Json | null,"phone": string | null,"position": string | null,"record_key": string | null,"salary": number | null,"sort_position": number | null,"status": string,"tenant_id": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"department"?: string | null,"email"?: string | null,"full_name": string,"id"?: string,"metadata"?: Json | null,"phone"?: string | null,"position"?: string | null,"record_key"?: string | null,"salary"?: number | null,"sort_position"?: number | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"department"?: string | null,"email"?: string | null,"full_name"?: string,"id"?: string,"metadata"?: Json | null,"phone"?: string | null,"position"?: string | null,"record_key"?: string | null,"salary"?: number | null,"sort_position"?: number | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "employees_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"entity_timeline": {
                  Row: {
                    "channel": string | null,"created_at": string,"created_by": string | null,"detail": string | null,"entity_id": string,"entity_type": string,"event_type": string,"id": string,"metadata": NonNullable<Json>,"tenant_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel"?: string | null,"created_at"?: string,"created_by"?: string | null,"detail"?: string | null,"entity_id": string,"entity_type": string,"event_type": string,"id"?: string,"metadata"?: NonNullable<Json>,"tenant_id": string,"title": string
                  }
                  Update: {
                    "channel"?: string | null,"created_at"?: string,"created_by"?: string | null,"detail"?: string | null,"entity_id"?: string,"entity_type"?: string,"event_type"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"tenant_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entity_timeline_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"erp_reconciliation_reports": {
                  Row: {
                    "created_at": string,"created_by": string | null,"critical_count": number,"id": string,"report": NonNullable<Json>,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"critical_count"?: number,"id"?: string,"report"?: NonNullable<Json>,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"critical_count"?: number,"id"?: string,"report"?: NonNullable<Json>,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "erp_reconciliation_reports_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"exchange_rates": {
                  Row: {
                    "created_at": string,"currency_code": string,"id": string,"rate": number,"rate_date": string,"source": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency_code": string,"id"?: string,"rate": number,"rate_date"?: string,"source"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency_code"?: string,"id"?: string,"rate"?: number,"rate_date"?: string,"source"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exchange_rates_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_categories": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_categories_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "project_id": string | null
                    "account_id": string | null,"amount": number,"approved_at": string | null,"approved_by": string | null,"cash_account_id": string | null,"cash_transaction_id": string | null,"category": string,"created_at": string,"created_by": string,"currency": string,"description": string | null,"expense_date": string,"expense_no": string,"id": string,"note": string | null,"source": string | null,"status": string,"tenant_id": string,"updated_at": string,"vat_amount": number
                  }
                  ComputedFields: never
                  Insert: {
                    "project_id"?: string | null
                    "account_id"?: string | null,"amount": number,"approved_at"?: string | null,"approved_by"?: string | null,"cash_account_id"?: string | null,"cash_transaction_id"?: string | null,"category": string,"created_at"?: string,"created_by"?: string,"currency"?: string,"description"?: string | null,"expense_date"?: string,"expense_no": string,"id"?: string,"note"?: string | null,"source"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"vat_amount"?: number
                  }
                  Update: {
                    "project_id"?: string | null
                    "account_id"?: string | null,"amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"cash_account_id"?: string | null,"cash_transaction_id"?: string | null,"category"?: string,"created_at"?: string,"created_by"?: string,"currency"?: string,"description"?: string | null,"expense_date"?: string,"expense_no"?: string,"id"?: string,"note"?: string | null,"source"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"vat_amount"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_cash_account_id_fkey"
      columns: ["cash_account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_cash_transaction_id_fkey"
      columns: ["cash_transaction_id"]
isOneToOne: false
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_account_records": {
                  Row: {
                    "code": string | null,"currency": string | null,"metadata": NonNullable<Json>,"name": string | null,"opening_balance": number | null,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string,"type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string | null,"currency"?: string | null,"metadata"?: NonNullable<Json>,"name"?: string | null,"opening_balance"?: number | null,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string,"type"?: string | null
                  }
                  Update: {
                    "code"?: string | null,"currency"?: string | null,"metadata"?: NonNullable<Json>,"name"?: string | null,"opening_balance"?: number | null,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string,"type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_account_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_budgets": {
                  Row: {
                    "actual_amount": number,"approved_at": string | null,"approved_by": string | null,"category": string,"cost_center_id": string,"created_at": string,"created_by": string,"currency": string,"fiscal_year": number,"id": string,"period_month": number,"planned_amount": number,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"category": string,"cost_center_id": string,"created_at"?: string,"created_by"?: string,"currency"?: string,"fiscal_year": number,"id"?: string,"period_month": number,"planned_amount"?: number,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "actual_amount"?: number,"approved_at"?: string | null,"approved_by"?: string | null,"category"?: string,"cost_center_id"?: string,"created_at"?: string,"created_by"?: string,"currency"?: string,"fiscal_year"?: number,"id"?: string,"period_month"?: number,"planned_amount"?: number,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_budgets_cost_center_id_fkey"
      columns: ["cost_center_id"]
isOneToOne: false
      referencedRelation: "finance_cost_centers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_budgets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_cost_centers": {
                  Row: {
                    "code": string,"created_at": string,"id": string,"is_active": boolean,"manager_id": string | null,"name": string,"parent_id": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"manager_id"?: string | null,"name": string,"parent_id"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"manager_id"?: string | null,"name"?: string,"parent_id"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_cost_centers_parent_id_fkey"
      columns: ["parent_id"]
isOneToOne: false
      referencedRelation: "finance_cost_centers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_cost_centers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_credit_records": {
                  Row: {
                    "balance": number | null,"contract_id": string | null,"customer": string | null,"initial_payment": number | null,"metadata": NonNullable<Json>,"months": number | null,"order_id": string | null,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string,"total": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "balance"?: number | null,"contract_id"?: string | null,"customer"?: string | null,"initial_payment"?: number | null,"metadata"?: NonNullable<Json>,"months"?: number | null,"order_id"?: string | null,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string,"total"?: number | null
                  }
                  Update: {
                    "balance"?: number | null,"contract_id"?: string | null,"customer"?: string | null,"initial_payment"?: number | null,"metadata"?: NonNullable<Json>,"months"?: number | null,"order_id"?: string | null,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string,"total"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_credit_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_entries": {
                  Row: {
                    "account_id": string | null,"amount": number | null,"category": string | null,"currency": string | null,"date": string | null,"description": string | null,"direction": string | null,"metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"amount"?: number | null,"category"?: string | null,"currency"?: string | null,"date"?: string | null,"description"?: string | null,"direction"?: string | null,"metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"amount"?: number | null,"category"?: string | null,"currency"?: string | null,"date"?: string | null,"description"?: string | null,"direction"?: string | null,"metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"financial_reconciliations": {
                  Row: {
                    "account_id": string | null,"approved_at": string | null,"approved_by": string | null,"created_at": string,"created_by": string,"difference": number | null,"id": string,"ledger_balance": number,"payload": NonNullable<Json>,"period_end": string,"period_start": string,"statement_balance": number,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"difference"?: never,"id"?: string,"ledger_balance"?: number,"payload"?: NonNullable<Json>,"period_end": string,"period_start": string,"statement_balance"?: number,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"created_at"?: string,"created_by"?: string,"difference"?: never,"id"?: string,"ledger_balance"?: number,"payload"?: NonNullable<Json>,"period_end"?: string,"period_start"?: string,"statement_balance"?: number,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "financial_reconciliations_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "financial_reconciliations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"goods_receipt_lines": {
                  Row: {
                    "created_at": string,"grn_id": string,"id": string,"po_line_id": string,"qty_received": number,"qty_rejected": number,"unit_volume_m3": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"grn_id": string,"id"?: string,"po_line_id": string,"qty_received": number,"qty_rejected"?: number,"unit_volume_m3"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"grn_id"?: string,"id"?: string,"po_line_id"?: string,"qty_received"?: number,"qty_rejected"?: number,"unit_volume_m3"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "goods_receipt_lines_grn_id_fkey"
      columns: ["grn_id"]
isOneToOne: false
      referencedRelation: "goods_receipts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "goods_receipt_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_line_id"]
    },{
      foreignKeyName: "goods_receipt_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "purchase_order_lines"
      referencedColumns: ["id"]
    }
                  ]
                },"goods_receipts": {
                  Row: {
                    "created_at": string,"grn_number": string,"id": string,"notes": string | null,"po_id": string,"receipt_date": string,"received_by": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"grn_number": string,"id"?: string,"notes"?: string | null,"po_id": string,"receipt_date"?: string,"received_by"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"grn_number"?: string,"id"?: string,"notes"?: string | null,"po_id"?: string,"receipt_date"?: string,"received_by"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "goods_receipts_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_id"]
    },{
      foreignKeyName: "goods_receipts_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "goods_receipts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_departments": {
                  Row: {
                    "description": string | null,"metadata": NonNullable<Json>,"name": string | null,"parent_department": string | null,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string | null,"metadata"?: NonNullable<Json>,"name"?: string | null,"parent_department"?: string | null,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "description"?: string | null,"metadata"?: NonNullable<Json>,"name"?: string | null,"parent_department"?: string | null,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_departments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_leave_requests": {
                  Row: {
                    "approver": string | null,"days": number | null,"department": string | null,"employee_id": string | null,"employee_name": string | null,"from_date": string | null,"metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"status": string | null,"tenant_id": string,"to_date": string | null,"type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approver"?: string | null,"days"?: number | null,"department"?: string | null,"employee_id"?: string | null,"employee_name"?: string | null,"from_date"?: string | null,"metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"status"?: string | null,"tenant_id": string,"to_date"?: string | null,"type"?: string | null
                  }
                  Update: {
                    "approver"?: string | null,"days"?: number | null,"department"?: string | null,"employee_id"?: string | null,"employee_name"?: string | null,"from_date"?: string | null,"metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string,"to_date"?: string | null,"type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_leave_requests_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"hr_vacancies": {
                  Row: {
                    "candidates": number | null,"department": string | null,"metadata": NonNullable<Json>,"owner": string | null,"record_key": string,"role": string | null,"sort_position": number,"stage": string | null,"status": string | null,"target_date": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "candidates"?: number | null,"department"?: string | null,"metadata"?: NonNullable<Json>,"owner"?: string | null,"record_key": string,"role"?: string | null,"sort_position"?: number,"stage"?: string | null,"status"?: string | null,"target_date"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "candidates"?: number | null,"department"?: string | null,"metadata"?: NonNullable<Json>,"owner"?: string | null,"record_key"?: string,"role"?: string | null,"sort_position"?: number,"stage"?: string | null,"status"?: string | null,"target_date"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "hr_vacancies_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_accounting_settings": {
                  Row: {
                    "tenant_id": string,"updated_at": string,"valuation_method": string
                  }
                  ComputedFields: never
                  Insert: {
                    "tenant_id": string,"updated_at"?: string,"valuation_method"?: string
                  }
                  Update: {
                    "tenant_id"?: string,"updated_at"?: string,"valuation_method"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_accounting_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_cost_layers": {
                  Row: {
                    "id": string,"original_qty": number,"product_id": string,"received_at": string,"remaining_qty": number,"source_id": string | null,"source_movement_id": string | null,"source_type": string,"tenant_id": string,"unit_cost": number,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"original_qty": number,"product_id": string,"received_at"?: string,"remaining_qty": number,"source_id"?: string | null,"source_movement_id"?: string | null,"source_type": string,"tenant_id": string,"unit_cost": number,"warehouse_id": string
                  }
                  Update: {
                    "id"?: string,"original_qty"?: number,"product_id"?: string,"received_at"?: string,"remaining_qty"?: number,"source_id"?: string | null,"source_movement_id"?: string | null,"source_type"?: string,"tenant_id"?: string,"unit_cost"?: number,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_cost_layers_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_cost_layers_source_movement_id_fkey"
      columns: ["source_movement_id"]
isOneToOne: true
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_cost_layers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_cost_layers_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_return_lines": {
                  Row: {
                    "condition": string,"created_at": string,"disposition": string,"id": string,"note": string | null,"product_id": string,"quantity": number,"repair_note": string | null,"repair_started_at": string | null,"repair_started_by": string | null,"repair_status": string,"repaired_at": string | null,"repaired_by": string | null,"return_id": string,"stock_movement_id": string | null,"tenant_id": string,"unit_cost": number
                  }
                  ComputedFields: never
                  Insert: {
                    "condition": string,"created_at"?: string,"disposition": string,"id"?: string,"note"?: string | null,"product_id": string,"quantity": number,"repair_note"?: string | null,"repair_started_at"?: string | null,"repair_started_by"?: string | null,"repair_status"?: string,"repaired_at"?: string | null,"repaired_by"?: string | null,"return_id": string,"stock_movement_id"?: string | null,"tenant_id": string,"unit_cost"?: number
                  }
                  Update: {
                    "condition"?: string,"created_at"?: string,"disposition"?: string,"id"?: string,"note"?: string | null,"product_id"?: string,"quantity"?: number,"repair_note"?: string | null,"repair_started_at"?: string | null,"repair_started_by"?: string | null,"repair_status"?: string,"repaired_at"?: string | null,"repaired_by"?: string | null,"return_id"?: string,"stock_movement_id"?: string | null,"tenant_id"?: string,"unit_cost"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_return_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_return_lines_return_id_fkey"
      columns: ["return_id"]
isOneToOne: false
      referencedRelation: "inventory_returns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_return_lines_stock_movement_id_fkey"
      columns: ["stock_movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_return_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_returns": {
                  Row: {
                    "completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string | null,"id": string,"order_id": string | null,"reason": string | null,"return_no": string,"return_type": string,"status": string,"tenant_id": string,"updated_at": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id"?: string | null,"reason"?: string | null,"return_no": string,"return_type": string,"status"?: string,"tenant_id": string,"updated_at"?: string,"warehouse_id": string
                  }
                  Update: {
                    "completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id"?: string | null,"reason"?: string | null,"return_no"?: string,"return_type"?: string,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_returns_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_returns_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_returns_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_units": {
                  Row: {
                    "batch_no": string | null,"bin_code": string | null,"created_at": string,"expiry_date": string | null,"id": string,"imei": string | null,"location_code": string | null,"metadata": NonNullable<Json>,"product_id": string,"quantity": number,"rack_code": string | null,"serial_no": string | null,"source_id": string | null,"source_type": string | null,"status": string,"tenant_id": string,"unit_cost": number,"updated_at": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_no"?: string | null,"bin_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: string,"imei"?: string | null,"location_code"?: string | null,"metadata"?: NonNullable<Json>,"product_id": string,"quantity"?: number,"rack_code"?: string | null,"serial_no"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"status"?: string,"tenant_id": string,"unit_cost"?: number,"updated_at"?: string,"warehouse_id": string
                  }
                  Update: {
                    "batch_no"?: string | null,"bin_code"?: string | null,"created_at"?: string,"expiry_date"?: string | null,"id"?: string,"imei"?: string | null,"location_code"?: string | null,"metadata"?: NonNullable<Json>,"product_id"?: string,"quantity"?: number,"rack_code"?: string | null,"serial_no"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"status"?: string,"tenant_id"?: string,"unit_cost"?: number,"updated_at"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_units_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_units_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_units_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_payments": {
                  Row: {
                    "account_id": string | null,"amount": number,"cash_transaction_id": string | null,"created_at": string,"created_by": string | null,"currency": string,"id": string,"invoice_id": string,"journal_entry_id": string | null,"method": string,"paid_at": string,"reference": string | null,"reversal_journal_entry_id": string | null,"reversed_at": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"amount": number,"cash_transaction_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"invoice_id": string,"journal_entry_id"?: string | null,"method"?: string,"paid_at"?: string,"reference"?: string | null,"reversal_journal_entry_id"?: string | null,"reversed_at"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"amount"?: number,"cash_transaction_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"id"?: string,"invoice_id"?: string,"journal_entry_id"?: string | null,"method"?: string,"paid_at"?: string,"reference"?: string | null,"reversal_journal_entry_id"?: string | null,"reversed_at"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_payments_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payments_cash_transaction_id_fkey"
      columns: ["cash_transaction_id"]
isOneToOne: false
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payments_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "sales_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payments_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payments_reversal_journal_entry_id_fkey"
      columns: ["reversal_journal_entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"journal_entries": {
                  Row: {
                    "created_at": string,"created_by": string | null,"description": string | null,"entry_date": string,"id": string,"posted": boolean,"posted_at": string | null,"reference": string | null,"source_id": string | null,"source_type": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"entry_date"?: string,"id"?: string,"posted"?: boolean,"posted_at"?: string | null,"reference"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"description"?: string | null,"entry_date"?: string,"id"?: string,"posted"?: boolean,"posted_at"?: string | null,"reference"?: string | null,"source_id"?: string | null,"source_type"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"journal_lines": {
                  Row: {
                    "account_id": string,"created_at": string,"credit": number,"debit": number,"entry_id": string,"id": string,"line_no": number,"memo": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"credit"?: number,"debit"?: number,"entry_id": string,"id"?: string,"line_no"?: number,"memo"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"credit"?: number,"debit"?: number,"entry_id"?: string,"id"?: string,"line_no"?: number,"memo"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_lines_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "chart_of_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_lines_entry_id_fkey"
      columns: ["entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    }
                  ]
                },"ledger_reconciliation_runs": {
                  Row: {
                    "checked_at": string,"created_by": string | null,"id": string,"mismatch_count": number,"results": NonNullable<Json>,"source": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string,"created_by"?: string | null,"id"?: string,"mismatch_count"?: number,"results"?: NonNullable<Json>,"source"?: string,"tenant_id": string
                  }
                  Update: {
                    "checked_at"?: string,"created_by"?: string | null,"id"?: string,"mismatch_count"?: number,"results"?: NonNullable<Json>,"source"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_reconciliation_runs_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"knowledge_base_articles": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "knowledge_base_articles_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"kpi_periods": {
                  Row: {
                    "account_id": string | null,"approved_at": string | null,"approved_by": string | null,"closed_at": string,"closed_by": string,"expense_id": string | null,"id": string,"paid_at": string | null,"payout_amount": number,"period": string,"snapshot": NonNullable<Json>,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"closed_at"?: string,"closed_by": string,"expense_id"?: string | null,"id"?: string,"paid_at"?: string | null,"payout_amount": number,"period": string,"snapshot": NonNullable<Json>,"status": string,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"closed_at"?: string,"closed_by"?: string,"expense_id"?: string | null,"id"?: string,"paid_at"?: string | null,"payout_amount"?: number,"period"?: string,"snapshot"?: NonNullable<Json>,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "kpi_periods_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kpi_periods_expense_id_fkey"
      columns: ["expense_id"]
isOneToOne: true
      referencedRelation: "expenses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "kpi_periods_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"message_threads": {
                  Row: {
                    "last_at": string | null,"metadata": NonNullable<Json>,"participant_user_ids": string[],"person": string | null,"record_key": string,"sort_position": number,"status": string | null,"team": string | null,"tenant_id": string,"ticket_id": string | null,"title": string | null,"type": string | null,"unread": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "last_at"?: string | null,"metadata"?: NonNullable<Json>,"participant_user_ids"?: string[],"person"?: string | null,"record_key": string,"sort_position"?: number,"status"?: string | null,"team"?: string | null,"tenant_id": string,"ticket_id"?: string | null,"title"?: string | null,"type"?: string | null,"unread"?: number | null
                  }
                  Update: {
                    "last_at"?: string | null,"metadata"?: NonNullable<Json>,"participant_user_ids"?: string[],"person"?: string | null,"record_key"?: string,"sort_position"?: number,"status"?: string | null,"team"?: string | null,"tenant_id"?: string,"ticket_id"?: string | null,"title"?: string | null,"type"?: string | null,"unread"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "message_threads_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_deliveries": {
                  Row: {
                    "attempts": number,"body": string,"channel": string,"created_at": string,"created_by": string | null,"delivered_at": string | null,"entity_id": string | null,"entity_type": string | null,"id": string,"last_error": string | null,"metadata": NonNullable<Json>,"provider": string | null,"provider_message_id": string | null,"recipient": string,"scheduled_at": string,"sent_at": string | null,"status": string,"subject": string | null,"template_code": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"body": string,"channel": string,"created_at"?: string,"created_by"?: string | null,"delivered_at"?: string | null,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"last_error"?: string | null,"metadata"?: NonNullable<Json>,"provider"?: string | null,"provider_message_id"?: string | null,"recipient": string,"scheduled_at"?: string,"sent_at"?: string | null,"status"?: string,"subject"?: string | null,"template_code"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "attempts"?: number,"body"?: string,"channel"?: string,"created_at"?: string,"created_by"?: string | null,"delivered_at"?: string | null,"entity_id"?: string | null,"entity_type"?: string | null,"id"?: string,"last_error"?: string | null,"metadata"?: NonNullable<Json>,"provider"?: string | null,"provider_message_id"?: string | null,"recipient"?: string,"scheduled_at"?: string,"sent_at"?: string | null,"status"?: string,"subject"?: string | null,"template_code"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_deliveries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_send_log": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_send_log_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"operation_requests": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"created_by": string,"error_code": string | null,"id": string,"operation": string,"request_hash": string,"request_key": string,"result": Json | null,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"error_code"?: string | null,"id"?: string,"operation": string,"request_hash": string,"request_key": string,"result"?: Json | null,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"error_code"?: string | null,"id"?: string,"operation"?: string,"request_hash"?: string,"request_key"?: string,"result"?: Json | null,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "operation_requests_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"order_accounting_events": {
                  Row: {
                    "amount": number,"cogs": number,"created_at": string,"created_by": string | null,"event_type": string,"id": string,"journal_entry_id": string,"order_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"cogs"?: number,"created_at"?: string,"created_by"?: string | null,"event_type": string,"id"?: string,"journal_entry_id": string,"order_id": string,"tenant_id": string
                  }
                  Update: {
                    "amount"?: number,"cogs"?: number,"created_at"?: string,"created_by"?: string | null,"event_type"?: string,"id"?: string,"journal_entry_id"?: string,"order_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_accounting_events_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_accounting_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_accounting_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"order_bonus_assignments": {
                  Row: {
                    "created_at": string,"created_by": string | null,"effective_from": string,"effective_to": string | null,"id": string,"order_id": string,"position": number,"rate": number,"reason": string | null,"seller_name": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from": string,"effective_to"?: string | null,"id"?: string,"order_id": string,"position"?: number,"rate": number,"reason"?: string | null,"seller_name": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from"?: string,"effective_to"?: string | null,"id"?: string,"order_id"?: string,"position"?: number,"rate"?: number,"reason"?: string | null,"seller_name"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_bonus_assignments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_bonus_assignments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"order_items": {
                  Row: {
                    "created_at": string,"description": string | null,"discount_pct": number,"id": string,"line_no": number,"line_total": number,"order_id": string,"product_id": string | null,"qty": number,"tax_rate": number,"tenant_id": string,"unit_price": number,"updated_at": string,"vat_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"discount_pct"?: number,"id"?: string,"line_no"?: number,"line_total"?: number,"order_id": string,"product_id"?: string | null,"qty"?: number,"tax_rate"?: number,"tenant_id": string,"unit_price"?: number,"updated_at"?: string,"vat_rate"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"discount_pct"?: number,"id"?: string,"line_no"?: number,"line_total"?: number,"order_id"?: string,"product_id"?: string | null,"qty"?: number,"tax_rate"?: number,"tenant_id"?: string,"unit_price"?: number,"updated_at"?: string,"vat_rate"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_items_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_items_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"orders": {
                  Row: {
                    "project_id": string | null
                    "created_at": string,"created_by": string | null,"currency": string,"fx_rate": number,"customer_id": string | null,"discount_total": number,"due_date": string | null,"id": string,"notes": string | null,"order_date": string,"order_no": string,"paid_amount": number,"payment_method": string | null,"payment_status": Database["public"]['Enums']["payment_status"],"quote_id": string | null,"status": Database["public"]['Enums']["order_status"],"subtotal": number,"tax_total": number,"tenant_id": string,"total": number,"updated_at": string,"vat_total": number
                  }
                  ComputedFields: never
                  Insert: {
                    "project_id"?: string | null
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"fx_rate"?: number,"customer_id"?: string | null,"discount_total"?: number,"due_date"?: string | null,"id"?: string,"notes"?: string | null,"order_date"?: string,"order_no": string,"paid_amount"?: number,"payment_method"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"],"quote_id"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"subtotal"?: number,"tax_total"?: number,"tenant_id": string,"total"?: number,"updated_at"?: string,"vat_total"?: number
                  }
                  Update: {
                    "project_id"?: string | null
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"fx_rate"?: number,"customer_id"?: string | null,"discount_total"?: number,"due_date"?: string | null,"id"?: string,"notes"?: string | null,"order_date"?: string,"order_no"?: string,"paid_amount"?: number,"payment_method"?: string | null,"payment_status"?: Database["public"]['Enums']["payment_status"],"quote_id"?: string | null,"status"?: Database["public"]['Enums']["order_status"],"subtotal"?: number,"tax_total"?: number,"tenant_id"?: string,"total"?: number,"updated_at"?: string,"vat_total"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "orders_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orders_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"po_payments": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"notes": string | null,"payment_date": string,"payment_method": string | null,"po_id": string,"reference_no": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"notes"?: string | null,"payment_date"?: string,"payment_method"?: string | null,"po_id": string,"reference_no"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"notes"?: string | null,"payment_date"?: string,"payment_method"?: string | null,"po_id"?: string,"reference_no"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "po_payments_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_id"]
    },{
      foreignKeyName: "po_payments_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "po_payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_cost_allocations": {
                  Row: {
                    "allocated_amount": number,"basis_amount": number,"costing_version": number,"created_at": string,"id": string,"share": number,"shipment_cost_id": string,"shipment_id": string,"shipment_line_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "allocated_amount": number,"basis_amount": number,"costing_version": number,"created_at"?: string,"id"?: string,"share": number,"shipment_cost_id": string,"shipment_id": string,"shipment_line_id": string,"tenant_id": string
                  }
                  Update: {
                    "allocated_amount"?: number,"basis_amount"?: number,"costing_version"?: number,"created_at"?: string,"id"?: string,"share"?: number,"shipment_cost_id"?: string,"shipment_id"?: string,"shipment_line_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_cost_allocations_shipment_cost_id_fkey"
      columns: ["shipment_cost_id"]
isOneToOne: false
      referencedRelation: "procurement_shipment_costs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_cost_allocations_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "procurement_shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_cost_allocations_shipment_line_id_fkey"
      columns: ["shipment_line_id"]
isOneToOne: false
      referencedRelation: "procurement_shipment_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_cost_allocations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_landed_cost_lines": {
                  Row: {
                    "costing_version": number,"created_at": string,"customs_amount": number,"freight_amount": number,"id": string,"invoice_amount": number,"is_approved": boolean,"landed_total": number,"other_amount": number,"shipment_id": string,"shipment_line_id": string,"tenant_id": string,"unit_landed_cost": number
                  }
                  ComputedFields: never
                  Insert: {
                    "costing_version": number,"created_at"?: string,"customs_amount"?: number,"freight_amount"?: number,"id"?: string,"invoice_amount": number,"is_approved"?: boolean,"landed_total": number,"other_amount"?: number,"shipment_id": string,"shipment_line_id": string,"tenant_id": string,"unit_landed_cost": number
                  }
                  Update: {
                    "costing_version"?: number,"created_at"?: string,"customs_amount"?: number,"freight_amount"?: number,"id"?: string,"invoice_amount"?: number,"is_approved"?: boolean,"landed_total"?: number,"other_amount"?: number,"shipment_id"?: string,"shipment_line_id"?: string,"tenant_id"?: string,"unit_landed_cost"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_landed_cost_lines_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "procurement_shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_landed_cost_lines_shipment_line_id_fkey"
      columns: ["shipment_line_id"]
isOneToOne: false
      referencedRelation: "procurement_shipment_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_landed_cost_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_receipt_lines": {
                  Row: {
                    "id": string,"landed_total": number,"lot_no": string | null,"po_line_id": string,"product_id": string,"receipt_id": string,"received_qty": number,"shipment_line_id": string,"stock_movement_id": string | null,"unit_landed_cost": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"landed_total": number,"lot_no"?: string | null,"po_line_id": string,"product_id": string,"receipt_id": string,"received_qty": number,"shipment_line_id": string,"stock_movement_id"?: string | null,"unit_landed_cost": number
                  }
                  Update: {
                    "id"?: string,"landed_total"?: number,"lot_no"?: string | null,"po_line_id"?: string,"product_id"?: string,"receipt_id"?: string,"received_qty"?: number,"shipment_line_id"?: string,"stock_movement_id"?: string | null,"unit_landed_cost"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_receipt_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_line_id"]
    },{
      foreignKeyName: "procurement_receipt_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "purchase_order_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipt_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipt_lines_receipt_id_fkey"
      columns: ["receipt_id"]
isOneToOne: false
      referencedRelation: "procurement_receipts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipt_lines_shipment_line_id_fkey"
      columns: ["shipment_line_id"]
isOneToOne: true
      referencedRelation: "procurement_shipment_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipt_lines_stock_movement_id_fkey"
      columns: ["stock_movement_id"]
isOneToOne: true
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_receipts": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"receipt_date": string,"receipt_no": string,"shipment_id": string,"tenant_id": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"receipt_date"?: string,"receipt_no": string,"shipment_id": string,"tenant_id": string,"warehouse_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"receipt_date"?: string,"receipt_no"?: string,"shipment_id"?: string,"tenant_id"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_receipts_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: true
      referencedRelation: "procurement_shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_receipts_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_shipment_costs": {
                  Row: {
                    "allocation_method": string,"amount": number,"amount_base": number | null,"cost_date": string,"cost_type": string,"created_at": string,"created_by": string | null,"currency": string,"direct_shipment_line_id": string | null,"document_no": string | null,"exchange_rate": number,"id": string,"manual_allocations": NonNullable<Json>,"notes": string | null,"shipment_id": string,"tenant_id": string,"updated_at": string,"vendor_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allocation_method": string,"amount": number,"amount_base"?: never,"cost_date"?: string,"cost_type": string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"direct_shipment_line_id"?: string | null,"document_no"?: string | null,"exchange_rate"?: number,"id"?: string,"manual_allocations"?: NonNullable<Json>,"notes"?: string | null,"shipment_id": string,"tenant_id": string,"updated_at"?: string,"vendor_id"?: string | null
                  }
                  Update: {
                    "allocation_method"?: string,"amount"?: number,"amount_base"?: never,"cost_date"?: string,"cost_type"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"direct_shipment_line_id"?: string | null,"document_no"?: string | null,"exchange_rate"?: number,"id"?: string,"manual_allocations"?: NonNullable<Json>,"notes"?: string | null,"shipment_id"?: string,"tenant_id"?: string,"updated_at"?: string,"vendor_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_shipment_costs_direct_shipment_line_id_fkey"
      columns: ["direct_shipment_line_id"]
isOneToOne: false
      referencedRelation: "procurement_shipment_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipment_costs_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "procurement_shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipment_costs_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipment_costs_vendor_id_fkey"
      columns: ["vendor_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_shipment_lines": {
                  Row: {
                    "created_at": string,"duty_rate": number,"exchange_rate": number,"id": string,"invoice_amount_base": number | null,"invoice_unit_price": number,"lot_no": string | null,"po_line_id": string,"received_qty": number,"shipment_id": string,"shipped_qty": number,"tenant_id": string,"total_volume_m3": number,"total_weight_kg": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"duty_rate"?: number,"exchange_rate"?: number,"id"?: string,"invoice_amount_base"?: never,"invoice_unit_price": number,"lot_no"?: string | null,"po_line_id": string,"received_qty"?: number,"shipment_id": string,"shipped_qty": number,"tenant_id": string,"total_volume_m3"?: number,"total_weight_kg"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"duty_rate"?: number,"exchange_rate"?: number,"id"?: string,"invoice_amount_base"?: never,"invoice_unit_price"?: number,"lot_no"?: string | null,"po_line_id"?: string,"received_qty"?: number,"shipment_id"?: string,"shipped_qty"?: number,"tenant_id"?: string,"total_volume_m3"?: number,"total_weight_kg"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_shipment_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_line_id"]
    },{
      foreignKeyName: "procurement_shipment_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "purchase_order_lines"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipment_lines_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "procurement_shipments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipment_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"procurement_shipments": {
                  Row: {
                    "actual_arrival_date": string | null,"carrier": string | null,"container_no": string | null,"costing_approved_at": string | null,"costing_approved_by": string | null,"costing_version": number,"created_at": string,"created_by": string | null,"currency": string,"destination_country": string | null,"expected_arrival_date": string | null,"id": string,"notes": string | null,"origin_country": string | null,"received_at": string | null,"received_by": string | null,"shipment_date": string | null,"shipment_no": string,"source_grn_id": string | null,"status": string,"tenant_id": string,"transport_mode": string | null,"updated_at": string,"updated_by": string | null,"warehouse_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actual_arrival_date"?: string | null,"carrier"?: string | null,"container_no"?: string | null,"costing_approved_at"?: string | null,"costing_approved_by"?: string | null,"costing_version"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"destination_country"?: string | null,"expected_arrival_date"?: string | null,"id"?: string,"notes"?: string | null,"origin_country"?: string | null,"received_at"?: string | null,"received_by"?: string | null,"shipment_date"?: string | null,"shipment_no": string,"source_grn_id"?: string | null,"status"?: string,"tenant_id": string,"transport_mode"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"warehouse_id"?: string | null
                  }
                  Update: {
                    "actual_arrival_date"?: string | null,"carrier"?: string | null,"container_no"?: string | null,"costing_approved_at"?: string | null,"costing_approved_by"?: string | null,"costing_version"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"destination_country"?: string | null,"expected_arrival_date"?: string | null,"id"?: string,"notes"?: string | null,"origin_country"?: string | null,"received_at"?: string | null,"received_by"?: string | null,"shipment_date"?: string | null,"shipment_no"?: string,"source_grn_id"?: string | null,"status"?: string,"tenant_id"?: string,"transport_mode"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"warehouse_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "procurement_shipments_source_grn_id_fkey"
      columns: ["source_grn_id"]
isOneToOne: true
      referencedRelation: "goods_receipts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "procurement_shipments_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"production_batch_materials": {
                  Row: {
                    "batch_id": string,"id": string,"product_id": string,"quantity": number,"stock_movement_id": string,"total_cost": number
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id": string,"id"?: string,"product_id": string,"quantity": number,"stock_movement_id": string,"total_cost": number
                  }
                  Update: {
                    "batch_id"?: string,"id"?: string,"product_id"?: string,"quantity"?: number,"stock_movement_id"?: string,"total_cost"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "production_batch_materials_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "production_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "production_batch_materials_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "production_batch_materials_stock_movement_id_fkey"
      columns: ["stock_movement_id"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"production_batches": {
                  Row: {
                    "batch_no": string,"completed_at": string,"created_by": string,"id": string,"journal_entry_id": string,"product_id": string,"quantity": number,"reversal_journal_entry_id": string | null,"reversal_reason": string | null,"reversed_at": string | null,"reversed_by": string | null,"tenant_id": string,"total_cost": number,"unit_cost": number,"valuation_method": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_no": string,"completed_at"?: string,"created_by": string,"id"?: string,"journal_entry_id": string,"product_id": string,"quantity": number,"tenant_id": string,"total_cost": number,"unit_cost": number,"valuation_method": string,"warehouse_id": string
                  }
                  Update: {
                    "batch_no"?: string,"completed_at"?: string,"created_by"?: string,"id"?: string,"journal_entry_id"?: string,"product_id"?: string,"quantity"?: number,"tenant_id"?: string,"total_cost"?: number,"unit_cost"?: number,"valuation_method"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "production_batches_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "production_batches_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "production_batches_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "production_batches_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"production_plan_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "production_plan_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"products": {
                  Row: {
                    "cost_price": number,"created_at": string,"created_by": string | null,"currency": string,"description": string | null,"id": string,"image_path": string | null,"is_active": boolean,"minimum_stock": number,"name": string,"price": number,"recommended_order_qty": number,"serial_tracked": boolean,"sku": string,"tenant_id": string,"unit": string,"updated_at": string,"vat_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_price"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"minimum_stock"?: number,"name": string,"price"?: number,"recommended_order_qty"?: number,"serial_tracked"?: boolean,"sku": string,"tenant_id": string,"unit"?: string,"updated_at"?: string,"vat_rate"?: number
                  }
                  Update: {
                    "cost_price"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"id"?: string,"image_path"?: string | null,"is_active"?: boolean,"minimum_stock"?: number,"name"?: string,"price"?: number,"recommended_order_qty"?: number,"serial_tracked"?: boolean,"sku"?: string,"tenant_id"?: string,"unit"?: string,"updated_at"?: string,"vat_rate"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "products_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "active_tenant_id": string | null,"avatar_url": string | null,"created_at": string,"email": string | null,"full_name": string | null,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active_tenant_id"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id": string,"updated_at"?: string
                  }
                  Update: {
                    "active_tenant_id"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"email"?: string | null,"full_name"?: string | null,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_active_tenant_id_fkey"
      columns: ["active_tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"project_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "legacy_record_key": string | null
                    "roi_metadata": NonNullable<Json>
                    "budget": number,"created_at": string,"description": string | null,"end_date": string | null,"id": string,"name": string,"start_date": string | null,"status": string,"tenant_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "legacy_record_key"?: string | null
                    "roi_metadata"?: NonNullable<Json>
                    "budget"?: number,"created_at"?: string,"description"?: string | null,"end_date"?: string | null,"id"?: string,"name": string,"start_date"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "legacy_record_key"?: string | null
                    "roi_metadata"?: NonNullable<Json>
                    "budget"?: number,"created_at"?: string,"description"?: string | null,"end_date"?: string | null,"id"?: string,"name"?: string,"start_date"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_order_lines": {
                  Row: {
                    "created_at": string,"description": string | null,"duty_rate": number,"hs_code": string | null,"id": string,"line_no": number,"po_id": string,"product_id": string | null,"product_sku": string,"qty_ordered": number,"qty_received": number,"tax_rate": number,"unit": string,"unit_gross_weight_kg": number,"unit_net_weight_kg": number,"unit_price": number,"unit_volume_m3": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"duty_rate"?: number,"hs_code"?: string | null,"id"?: string,"line_no": number,"po_id": string,"product_id"?: string | null,"product_sku": string,"qty_ordered": number,"qty_received"?: number,"tax_rate"?: number,"unit"?: string,"unit_gross_weight_kg"?: number,"unit_net_weight_kg"?: number,"unit_price": number,"unit_volume_m3"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"duty_rate"?: number,"hs_code"?: string | null,"id"?: string,"line_no"?: number,"po_id"?: string,"product_id"?: string | null,"product_sku"?: string,"qty_ordered"?: number,"qty_received"?: number,"tax_rate"?: number,"unit"?: string,"unit_gross_weight_kg"?: number,"unit_net_weight_kg"?: number,"unit_price"?: number,"unit_volume_m3"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_order_lines_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_id"]
    },{
      foreignKeyName: "purchase_order_lines_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_order_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_orders": {
                  Row: {
                    "created_at": string,"created_by": string | null,"currency": string,"exchange_rate": number,"expected_date": string | null,"factory_name": string | null,"id": string,"notes": string | null,"order_date": string,"payment_terms": string | null,"po_number": string,"status": Database["public"]['Enums']["po_status"],"tenant_id": string,"updated_at": string,"vendor_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"exchange_rate"?: number,"expected_date"?: string | null,"factory_name"?: string | null,"id"?: string,"notes"?: string | null,"order_date"?: string,"payment_terms"?: string | null,"po_number": string,"status"?: Database["public"]['Enums']["po_status"],"tenant_id": string,"updated_at"?: string,"vendor_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"exchange_rate"?: number,"expected_date"?: string | null,"factory_name"?: string | null,"id"?: string,"notes"?: string | null,"order_date"?: string,"payment_terms"?: string | null,"po_number"?: string,"status"?: Database["public"]['Enums']["po_status"],"tenant_id"?: string,"updated_at"?: string,"vendor_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_orders_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_orders_vendor_id_fkey"
      columns: ["vendor_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_items": {
                  Row: {
                    "created_at": string,"description": string,"discount_pct": number,"id": string,"line_total": number,"product_id": string | null,"qty": number,"quote_id": string,"sort_order": number,"tax_rate": number,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"discount_pct"?: number,"id"?: string,"line_total"?: number,"product_id"?: string | null,"qty"?: number,"quote_id": string,"sort_order"?: number,"tax_rate"?: number,"unit_price"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"discount_pct"?: number,"id"?: string,"line_total"?: number,"product_id"?: string | null,"qty"?: number,"quote_id"?: string,"sort_order"?: number,"tax_rate"?: number,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_items_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_items_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quotes": {
                  Row: {
                    "created_at": string,"currency": string,"customer_id": string | null,"discount_total": number,"id": string,"notes": string | null,"number": string,"order_id": string | null,"owner_id": string | null,"status": Database["public"]['Enums']["quote_status"],"subtotal": number,"tax_total": number,"tenant_id": string,"total": number,"updated_at": string,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency"?: string,"customer_id"?: string | null,"discount_total"?: number,"id"?: string,"notes"?: string | null,"number": string,"order_id"?: string | null,"owner_id"?: string | null,"status"?: Database["public"]['Enums']["quote_status"],"subtotal"?: number,"tax_total"?: number,"tenant_id": string,"total"?: number,"updated_at"?: string,"valid_until"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"currency"?: string,"customer_id"?: string | null,"discount_total"?: number,"id"?: string,"notes"?: string | null,"number"?: string,"order_id"?: string | null,"owner_id"?: string | null,"status"?: Database["public"]['Enums']["quote_status"],"subtotal"?: number,"tax_total"?: number,"tenant_id"?: string,"total"?: number,"updated_at"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotes_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"receivable_closure_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "receivable_closure_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"receivable_settlements": {
                  Row: {
                    "account_id": string,"amount": number,"created_at": string,"created_by": string,"credit_id": string | null,"currency": string,"id": string,"invoice_id": string | null,"order_id": string | null,"receipt_id": string,"result": NonNullable<Json>,"source_id": string,"source_type": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"created_at"?: string,"created_by": string,"credit_id"?: string | null,"currency": string,"id"?: string,"invoice_id"?: string | null,"order_id"?: string | null,"receipt_id": string,"result": NonNullable<Json>,"source_id": string,"source_type": string,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"created_at"?: string,"created_by"?: string,"credit_id"?: string | null,"currency"?: string,"id"?: string,"invoice_id"?: string | null,"order_id"?: string | null,"receipt_id"?: string,"result"?: NonNullable<Json>,"source_id"?: string,"source_type"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "receivable_settlements_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "receivable_settlements_credit_id_fkey"
      columns: ["credit_id"]
isOneToOne: false
      referencedRelation: "credit_contracts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "receivable_settlements_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "vendor_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "receivable_settlements_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "receivable_settlements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"reconciliation_lines": {
                  Row: {
                    "created_at": string,"id": string,"ledger_transaction_id": string | null,"matched_at": string | null,"matched_by": string | null,"note": string | null,"reconciliation_id": string,"statement_amount": number,"statement_date": string | null,"statement_reference": string | null,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"ledger_transaction_id"?: string | null,"matched_at"?: string | null,"matched_by"?: string | null,"note"?: string | null,"reconciliation_id": string,"statement_amount"?: number,"statement_date"?: string | null,"statement_reference"?: string | null,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"ledger_transaction_id"?: string | null,"matched_at"?: string | null,"matched_by"?: string | null,"note"?: string | null,"reconciliation_id"?: string,"statement_amount"?: number,"statement_date"?: string | null,"statement_reference"?: string | null,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reconciliation_lines_ledger_transaction_id_fkey"
      columns: ["ledger_transaction_id"]
isOneToOne: false
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reconciliation_lines_reconciliation_id_fkey"
      columns: ["reconciliation_id"]
isOneToOne: false
      referencedRelation: "financial_reconciliations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reconciliation_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"report_export_records": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_export_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "can_edit": boolean,"can_view": boolean,"created_at": string,"id": string,"module": string,"role": Database["public"]['Enums']["app_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "can_edit"?: boolean,"can_view"?: boolean,"created_at"?: string,"id"?: string,"module": string,"role": Database["public"]['Enums']["app_role"]
                  }
                  Update: {
                    "can_edit"?: boolean,"can_view"?: boolean,"created_at"?: string,"id"?: string,"module"?: string,"role"?: Database["public"]['Enums']["app_role"]
                  }
                  Relationships: [
                    
                  ]
                },"sales_bonus_entries": {
                  Row: {
                    "accrued_on": string,"assignment_id": string | null,"bonus_amount": number,"cash_transaction_id": string,"created_at": string,"created_by": string | null,"id": string,"order_id": string,"payment_amount": number,"rate": number,"reversed_at": string | null,"seller_name": string,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accrued_on": string,"assignment_id"?: string | null,"bonus_amount": number,"cash_transaction_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id": string,"payment_amount": number,"rate": number,"reversed_at"?: string | null,"seller_name": string,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "accrued_on"?: string,"assignment_id"?: string | null,"bonus_amount"?: number,"cash_transaction_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id"?: string,"payment_amount"?: number,"rate"?: number,"reversed_at"?: string | null,"seller_name"?: string,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_bonus_entries_assignment_id_fkey"
      columns: ["assignment_id"]
isOneToOne: false
      referencedRelation: "order_bonus_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_bonus_entries_cash_transaction_id_fkey"
      columns: ["cash_transaction_id"]
isOneToOne: false
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_bonus_entries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_bonus_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"sales_cost_allocations": {
                  Row: {
                    "cost_layer_id": string | null,"created_at": string,"id": string,"order_id": string,"order_item_id": string,"product_id": string,"quantity": number,"reversed_at": string | null,"stock_movement_id": string | null,"tenant_id": string,"total_cost": number,"unit_cost": number,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_layer_id"?: string | null,"created_at"?: string,"id"?: string,"order_id": string,"order_item_id": string,"product_id": string,"quantity": number,"reversed_at"?: string | null,"stock_movement_id"?: string | null,"tenant_id": string,"total_cost": number,"unit_cost": number,"warehouse_id": string
                  }
                  Update: {
                    "cost_layer_id"?: string | null,"created_at"?: string,"id"?: string,"order_id"?: string,"order_item_id"?: string,"product_id"?: string,"quantity"?: number,"reversed_at"?: string | null,"stock_movement_id"?: string | null,"tenant_id"?: string,"total_cost"?: number,"unit_cost"?: number,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_cost_allocations_cost_layer_id_fkey"
      columns: ["cost_layer_id"]
isOneToOne: false
      referencedRelation: "inventory_cost_layers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_stock_movement_id_fkey"
      columns: ["stock_movement_id"]
isOneToOne: true
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_cost_allocations_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"sales_invoice_lines": {
                  Row: {
                    "created_at": string,"description": string | null,"discount_pct": number,"id": string,"invoice_id": string,"line_no": number,"line_total": number,"product_id": string | null,"qty": number,"tenant_id": string,"unit_price": number,"vat_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"discount_pct"?: number,"id"?: string,"invoice_id": string,"line_no"?: number,"line_total"?: number,"product_id"?: string | null,"qty"?: number,"tenant_id": string,"unit_price"?: number,"vat_rate"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"discount_pct"?: number,"id"?: string,"invoice_id"?: string,"line_no"?: number,"line_total"?: number,"product_id"?: string | null,"qty"?: number,"tenant_id"?: string,"unit_price"?: number,"vat_rate"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_invoice_lines_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "sales_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_invoice_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_invoice_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"sales_invoices": {
                  Row: {
                    "created_at": string,"created_by": string | null,"currency": string,"customer_id": string | null,"discount_total": number,"due_date": string | null,"id": string,"invoice_date": string,"invoice_no": string,"journal_entry_id": string | null,"notes": string | null,"order_id": string | null,"paid_amount": number,"posted": boolean,"status": Database["public"]['Enums']["sales_invoice_status"],"subtotal": number,"tenant_id": string,"total": number,"updated_at": string,"vat_total": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string | null,"discount_total"?: number,"due_date"?: string | null,"id"?: string,"invoice_date"?: string,"invoice_no": string,"journal_entry_id"?: string | null,"notes"?: string | null,"order_id"?: string | null,"paid_amount"?: number,"posted"?: boolean,"status"?: Database["public"]['Enums']["sales_invoice_status"],"subtotal"?: number,"tenant_id": string,"total"?: number,"updated_at"?: string,"vat_total"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string | null,"discount_total"?: number,"due_date"?: string | null,"id"?: string,"invoice_date"?: string,"invoice_no"?: string,"journal_entry_id"?: string | null,"notes"?: string | null,"order_id"?: string | null,"paid_amount"?: number,"posted"?: boolean,"status"?: Database["public"]['Enums']["sales_invoice_status"],"subtotal"?: number,"tenant_id"?: string,"total"?: number,"updated_at"?: string,"vat_total"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_invoices_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_invoices_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_invoices_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_invoices_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"sales_shipment_items": {
                  Row: {
                    "created_at": string,"id": string,"order_item_id": string,"qty_shipped": number,"shipment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"order_item_id": string,"qty_shipped"?: number,"shipment_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"order_item_id"?: string,"qty_shipped"?: number,"shipment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_shipment_items_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_shipment_items_shipment_id_fkey"
      columns: ["shipment_id"]
isOneToOne: false
      referencedRelation: "sales_shipments"
      referencedColumns: ["id"]
    }
                  ]
                },"sales_shipments": {
                  Row: {
                    "carrier": string | null,"created_at": string,"delivered_at": string | null,"id": string,"notes": string | null,"order_id": string,"shipment_no": string,"shipped_at": string | null,"status": Database["public"]['Enums']["shipment_status"],"tenant_id": string,"tracking_no": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "carrier"?: string | null,"created_at"?: string,"delivered_at"?: string | null,"id"?: string,"notes"?: string | null,"order_id": string,"shipment_no": string,"shipped_at"?: string | null,"status"?: Database["public"]['Enums']["shipment_status"],"tenant_id": string,"tracking_no"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "carrier"?: string | null,"created_at"?: string,"delivered_at"?: string | null,"id"?: string,"notes"?: string | null,"order_id"?: string,"shipment_no"?: string,"shipped_at"?: string | null,"status"?: Database["public"]['Enums']["shipment_status"],"tenant_id"?: string,"tracking_no"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sales_shipments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "sales_shipments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_balances": {
                  Row: {
                    "avg_cost": number,"minimum_level": number,"on_hand": number,"problem_qty": number,"product_id": string,"reserved": number,"tenant_id": string,"updated_at": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_cost"?: number,"minimum_level"?: number,"on_hand"?: number,"problem_qty"?: number,"product_id": string,"reserved"?: number,"tenant_id": string,"updated_at"?: string,"warehouse_id": string
                  }
                  Update: {
                    "avg_cost"?: number,"minimum_level"?: number,"on_hand"?: number,"problem_qty"?: number,"product_id"?: string,"reserved"?: number,"tenant_id"?: string,"updated_at"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_balances_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_balances_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_balances_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_count_lines": {
                  Row: {
                    "book_qty": number | null,"count_id": string,"counted_qty": number | null,"difference": number | null,"id": string,"movement_id": string | null,"product_id": string,"system_qty": number,"tenant_id": string,"unit_cost": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "book_qty"?: number | null,"count_id": string,"counted_qty"?: number | null,"difference"?: number | null,"id"?: string,"movement_id"?: string | null,"product_id": string,"system_qty"?: number,"tenant_id": string,"unit_cost"?: number | null
                  }
                  Update: {
                    "book_qty"?: number | null,"count_id"?: string,"counted_qty"?: number | null,"difference"?: number | null,"id"?: string,"movement_id"?: string | null,"product_id"?: string,"system_qty"?: number,"tenant_id"?: string,"unit_cost"?: number | null
                  }
                  Relationships: [
    {
      foreignKeyName: "stock_count_lines_count_id_fkey"
      columns: ["count_id"]
isOneToOne: false
      referencedRelation: "stock_counts"
      referencedColumns: ["id"]
    },    {
      foreignKeyName: "stock_count_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_counts": {
                  Row: {
                    "count_no": string,"created_at": string,"created_by": string | null,"id": string,"note": string | null,"posted_at": string | null,"posted_by": string | null,"status": string,"tenant_id": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count_no": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"posted_at"?: string | null,"posted_by"?: string | null,"status"?: string,"tenant_id": string,"warehouse_id": string
                  }
                  Update: {
                    "count_no"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"posted_at"?: string | null,"posted_by"?: string | null,"status"?: string,"tenant_id"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
    {
      foreignKeyName: "stock_counts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },    {
      foreignKeyName: "stock_counts_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "created_at": string,"created_by": string,"id": string,"movement_type": string,"note": string | null,"product_id": string,"quantity": number,"reference_id": string | null,"reference_type": string | null,"reversal_of": string | null,"tenant_id": string,"unit_cost": number,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"movement_type": string,"note"?: string | null,"product_id": string,"quantity": number,"reference_id"?: string | null,"reference_type"?: string | null,"reversal_of"?: string | null,"tenant_id": string,"unit_cost"?: number,"warehouse_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"id"?: string,"movement_type"?: string,"note"?: string | null,"product_id"?: string,"quantity"?: number,"reference_id"?: string | null,"reference_type"?: string | null,"reversal_of"?: string | null,"tenant_id"?: string,"unit_cost"?: number,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_reversal_of_fkey"
      columns: ["reversal_of"]
isOneToOne: false
      referencedRelation: "stock_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_reservations": {
                  Row: {
                    "created_at": string,"created_by": string,"expires_at": string | null,"id": string,"order_id": string,"order_item_id": string | null,"product_id": string,"quantity": number,"status": string,"tenant_id": string,"updated_at": string,"warehouse_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string,"expires_at"?: string | null,"id"?: string,"order_id": string,"order_item_id"?: string | null,"product_id": string,"quantity": number,"status"?: string,"tenant_id": string,"updated_at"?: string,"warehouse_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"expires_at"?: string | null,"id"?: string,"order_id"?: string,"order_item_id"?: string | null,"product_id"?: string,"quantity"?: number,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"warehouse_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_reservations_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_reservations_order_item_id_fkey"
      columns: ["order_item_id"]
isOneToOne: false
      referencedRelation: "order_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_reservations_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_reservations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_reservations_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"support_tickets": {
                  Row: {
                    "linked_label": string | null,"linked_type": string | null,"metadata": NonNullable<Json>,"module": string | null,"opened_at": string | null,"owner": string | null,"priority": string | null,"record_key": string,"requester": string | null,"sla_hours": number | null,"sort_position": number,"status": string | null,"tenant_id": string,"thread_id": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "linked_label"?: string | null,"linked_type"?: string | null,"metadata"?: NonNullable<Json>,"module"?: string | null,"opened_at"?: string | null,"owner"?: string | null,"priority"?: string | null,"record_key": string,"requester"?: string | null,"sla_hours"?: number | null,"sort_position"?: number,"status"?: string | null,"tenant_id": string,"thread_id"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "linked_label"?: string | null,"linked_type"?: string | null,"metadata"?: NonNullable<Json>,"module"?: string | null,"opened_at"?: string | null,"owner"?: string | null,"priority"?: string | null,"record_key"?: string,"requester"?: string | null,"sla_hours"?: number | null,"sort_position"?: number,"status"?: string | null,"tenant_id"?: string,"thread_id"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_tickets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tax_calendar_entries": {
                  Row: {
                    "metadata": NonNullable<Json>,"record_key": string,"sort_position": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "metadata"?: NonNullable<Json>,"record_key": string,"sort_position"?: number,"tenant_id": string
                  }
                  Update: {
                    "metadata"?: NonNullable<Json>,"record_key"?: string,"sort_position"?: number,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tax_calendar_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_collection_records": {
                  Row: {
                    "collection": string,"created_at": string,"created_by": string | null,"data": NonNullable<Json>,"id": string,"position": number,"record_key": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "collection": string,"created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"id"?: string,"position"?: number,"record_key": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "collection"?: string,"created_at"?: string,"created_by"?: string | null,"data"?: NonNullable<Json>,"id"?: string,"position"?: number,"record_key"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_collection_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_invites": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"role": Database["public"]['Enums']["app_role"],"tenant_id": string,"token": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by": string,"role"?: Database["public"]['Enums']["app_role"],"tenant_id": string,"token"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"role"?: Database["public"]['Enums']["app_role"],"tenant_id"?: string,"token"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_invites_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_limits": {
                  Row: {
                    "enabled_modules": (string)[],"max_storage_mb": number,"max_users": number,"max_warehouses": number,"security_policy": NonNullable<Json>,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled_modules"?: (string)[],"max_storage_mb"?: number,"max_users"?: number,"max_warehouses"?: number,"security_policy"?: NonNullable<Json>,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "enabled_modules"?: (string)[],"max_storage_mb"?: number,"max_users"?: number,"max_warehouses"?: number,"security_policy"?: NonNullable<Json>,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_limits_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_members": {
                  Row: {
                    "created_at": string,"id": string,"role": Database["public"]['Enums']["app_role"],"tenant_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"role"?: Database["public"]['Enums']["app_role"],"tenant_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"role"?: Database["public"]['Enums']["app_role"],"tenant_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_members_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_modules": {
                  Row: {
                    "module": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "module": string,"tenant_id": string
                  }
                  Update: {
                    "module"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_modules_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_state_snapshots": {
                  Row: {
                    "schema_version": number,"state": NonNullable<Json>,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "schema_version"?: number,"state"?: NonNullable<Json>,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "schema_version"?: number,"state"?: NonNullable<Json>,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_state_snapshots_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenants": {
                  Row: {
                    "created_at": string,"created_by": string,"deleted_at": string | null,"expires_at": string | null,"frozen_at": string | null,"id": string,"max_users": number,"name": string,"notes": string | null,"plan_name": string,"slug": string,"status": Database["public"]['Enums']["tenant_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"deleted_at"?: string | null,"expires_at"?: string | null,"frozen_at"?: string | null,"id"?: string,"max_users"?: number,"name": string,"notes"?: string | null,"plan_name"?: string,"slug": string,"status"?: Database["public"]['Enums']["tenant_status"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"deleted_at"?: string | null,"expires_at"?: string | null,"frozen_at"?: string | null,"id"?: string,"max_users"?: number,"name"?: string,"notes"?: string | null,"plan_name"?: string,"slug"?: string,"status"?: Database["public"]['Enums']["tenant_status"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"vendor_invoice_lines": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"invoice_id": string,"po_line_id": string | null,"qty_invoiced": number,"tax_rate": number,"unit_price": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"invoice_id": string,"po_line_id"?: string | null,"qty_invoiced": number,"tax_rate"?: number,"unit_price": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"invoice_id"?: string,"po_line_id"?: string | null,"qty_invoiced"?: number,"tax_rate"?: number,"unit_price"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendor_invoice_lines_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "vendor_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_line_id"]
    },{
      foreignKeyName: "vendor_invoice_lines_po_line_id_fkey"
      columns: ["po_line_id"]
isOneToOne: false
      referencedRelation: "purchase_order_lines"
      referencedColumns: ["id"]
    }
                  ]
                },"vendor_invoice_payments": {
                  Row: {
                    "account_id": string,"amount": number,"cash_transaction_id": string,"created_by": string,"currency": string,"id": string,"invoice_id": string,"journal_entry_id": string,"paid_at": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"cash_transaction_id": string,"created_by": string,"currency": string,"id"?: string,"invoice_id": string,"journal_entry_id": string,"paid_at"?: string,"tenant_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"cash_transaction_id"?: string,"created_by"?: string,"currency"?: string,"id"?: string,"invoice_id"?: string,"journal_entry_id"?: string,"paid_at"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendor_invoice_payments_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "cash_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_payments_cash_transaction_id_fkey"
      columns: ["cash_transaction_id"]
isOneToOne: true
      referencedRelation: "cash_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_payments_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: true
      referencedRelation: "vendor_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_payments_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: true
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"vendor_invoice_tax_postings": {
                  Row: {
                    "created_by": string,"currency": string,"gross_amount": number,"id": string,"invoice_id": string,"journal_entry_id": string,"net_amount": number,"posted_at": string,"tax_account_id": string,"tax_amount": number,"tax_treatment": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_by": string,"currency": string,"gross_amount": number,"id"?: string,"invoice_id": string,"journal_entry_id": string,"net_amount": number,"posted_at"?: string,"tax_account_id": string,"tax_amount": number,"tax_treatment": string,"tenant_id": string
                  }
                  Update: {
                    "created_by"?: string,"currency"?: string,"gross_amount"?: number,"id"?: string,"invoice_id"?: string,"journal_entry_id"?: string,"net_amount"?: number,"posted_at"?: string,"tax_account_id"?: string,"tax_amount"?: number,"tax_treatment"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendor_invoice_tax_postings_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: true
      referencedRelation: "vendor_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_tax_postings_journal_entry_id_fkey"
      columns: ["journal_entry_id"]
isOneToOne: true
      referencedRelation: "journal_entries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_tax_postings_tax_account_id_fkey"
      columns: ["tax_account_id"]
isOneToOne: false
      referencedRelation: "chart_of_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoice_tax_postings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"vendor_invoices": {
                  Row: {
                    "created_at": string,"created_by": string | null,"currency": string,"due_date": string | null,"id": string,"invoice_date": string,"invoice_number": string,"match_notes": string | null,"po_id": string | null,"status": Database["public"]['Enums']["invoice_status"],"tenant_id": string,"updated_at": string,"vendor_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"due_date"?: string | null,"id"?: string,"invoice_date"?: string,"invoice_number": string,"match_notes"?: string | null,"po_id"?: string | null,"status"?: Database["public"]['Enums']["invoice_status"],"tenant_id": string,"updated_at"?: string,"vendor_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"due_date"?: string | null,"id"?: string,"invoice_date"?: string,"invoice_number"?: string,"match_notes"?: string | null,"po_id"?: string | null,"status"?: Database["public"]['Enums']["invoice_status"],"tenant_id"?: string,"updated_at"?: string,"vendor_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendor_invoices_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "po_line_match"
      referencedColumns: ["po_id"]
    },{
      foreignKeyName: "vendor_invoices_po_id_fkey"
      columns: ["po_id"]
isOneToOne: false
      referencedRelation: "purchase_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoices_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vendor_invoices_vendor_id_fkey"
      columns: ["vendor_id"]
isOneToOne: false
      referencedRelation: "vendors"
      referencedColumns: ["id"]
    }
                  ]
                },"vendors": {
                  Row: {
                    "address": string | null,"created_at": string,"email": string | null,"id": string,"is_active": boolean,"name": string,"phone": string | null,"tax_id": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"phone"?: string | null,"tax_id"?: string | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"created_at"?: string,"email"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"phone"?: string | null,"tax_id"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vendors_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"warehouses": {
                  Row: {
                    "address": string | null,"code": string,"created_at": string,"created_by": string,"id": string,"is_active": boolean,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"code": string,"created_at"?: string,"created_by"?: string,"id"?: string,"is_active"?: boolean,"name": string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"code"?: string,"created_at"?: string,"created_by"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "warehouses_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_dispatches": {
                  Row: {
                    "attempt_id": string | null,"attempts": number,"completed_at": string | null,"created_at": string,"created_by": string,"endpoint_id": string,"error_code": string | null,"id": string,"latency_ms": number | null,"lease_until": string | null,"payload": NonNullable<Json>,"request_key": string,"response_code": number | null,"status": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_id"?: string | null,"attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by": string,"endpoint_id": string,"error_code"?: string | null,"id"?: string,"latency_ms"?: number | null,"lease_until"?: string | null,"payload": NonNullable<Json>,"request_key": string,"response_code"?: number | null,"status"?: string,"tenant_id": string
                  }
                  Update: {
                    "attempt_id"?: string | null,"attempts"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"endpoint_id"?: string,"error_code"?: string | null,"id"?: string,"latency_ms"?: number | null,"lease_until"?: string | null,"payload"?: NonNullable<Json>,"request_key"?: string,"response_code"?: number | null,"status"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "webhook_dispatches_endpoint_id_fkey"
      columns: ["endpoint_id"]
isOneToOne: false
      referencedRelation: "webhook_endpoints"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "webhook_dispatches_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_endpoints": {
                  Row: {
                    "created_at": string,"id": string,"key_version": number,"name": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"key_version"?: number,"name"?: string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"key_version"?: number,"name"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "webhook_endpoints_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"webhook_receipts": {
                  Row: {
                    "dispatch_id": string,"payload_hash": string,"received_at": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dispatch_id": string,"payload_hash": string,"received_at"?: string,"tenant_id": string
                  }
                  Update: {
                    "dispatch_id"?: string,"payload_hash"?: string,"received_at"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "webhook_receipts_dispatch_id_fkey"
      columns: ["dispatch_id"]
isOneToOne: true
      referencedRelation: "webhook_dispatches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "webhook_receipts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"workflow_approvals": {
                  Row: {
                    "approver_id": string | null,"comment": string | null,"created_at": string,"decided_at": string | null,"id": string,"role_code": string | null,"status": string,"step_no": number,"tenant_id": string,"workflow_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "approver_id"?: string | null,"comment"?: string | null,"created_at"?: string,"decided_at"?: string | null,"id"?: string,"role_code"?: string | null,"status"?: string,"step_no": number,"tenant_id": string,"workflow_id": string
                  }
                  Update: {
                    "approver_id"?: string | null,"comment"?: string | null,"created_at"?: string,"decided_at"?: string | null,"id"?: string,"role_code"?: string | null,"status"?: string,"step_no"?: number,"tenant_id"?: string,"workflow_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workflow_approvals_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_approvals_workflow_id_fkey"
      columns: ["workflow_id"]
isOneToOne: false
      referencedRelation: "workflow_records"
      referencedColumns: ["id"]
    }
                  ]
                },"workflow_lines": {
                  Row: {
                    "created_at": string,"description": string,"id": string,"line_no": number,"payload": NonNullable<Json>,"product_id": string | null,"quantity": number,"tax_rate": number,"tenant_id": string,"unit_price": number,"workflow_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"id"?: string,"line_no": number,"payload"?: NonNullable<Json>,"product_id"?: string | null,"quantity"?: number,"tax_rate"?: number,"tenant_id": string,"unit_price"?: number,"workflow_id": string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"id"?: string,"line_no"?: number,"payload"?: NonNullable<Json>,"product_id"?: string | null,"quantity"?: number,"tax_rate"?: number,"tenant_id"?: string,"unit_price"?: number,"workflow_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workflow_lines_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_lines_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workflow_lines_workflow_id_fkey"
      columns: ["workflow_id"]
isOneToOne: false
      referencedRelation: "workflow_records"
      referencedColumns: ["id"]
    }
                  ]
                },"workflow_records": {
                  Row: {
                    "amount": number,"completed_at": string | null,"created_at": string,"created_by": string,"currency": string,"due_at": string | null,"id": string,"module": string,"owner_id": string | null,"parent_id": string | null,"parent_type": string | null,"party_id": string | null,"party_type": string | null,"payload": NonNullable<Json>,"record_no": string,"record_type": string,"status": string,"tenant_id": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"currency"?: string,"due_at"?: string | null,"id"?: string,"module": string,"owner_id"?: string | null,"parent_id"?: string | null,"parent_type"?: string | null,"party_id"?: string | null,"party_type"?: string | null,"payload"?: NonNullable<Json>,"record_no": string,"record_type": string,"status"?: string,"tenant_id": string,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"completed_at"?: string | null,"created_at"?: string,"created_by"?: string,"currency"?: string,"due_at"?: string | null,"id"?: string,"module"?: string,"owner_id"?: string | null,"parent_id"?: string | null,"parent_type"?: string | null,"party_id"?: string | null,"party_type"?: string | null,"payload"?: NonNullable<Json>,"record_no"?: string,"record_type"?: string,"status"?: string,"tenant_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "workflow_records_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "inventory_aging_v": {
                  Row: {
                    "age_days": number | null,"aging_bucket": string | null,"product_id": string,"product_name": string,"received_at": string,"remaining_qty": number,"sku": string,"stock_value": number | null,"tenant_id": string,"unit_cost": number,"warehouse_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "inventory_cost_layers_product_id_fkey"
      columns: ["product_id"]
isOneToOne: false
      referencedRelation: "products"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_cost_layers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_cost_layers_warehouse_id_fkey"
      columns: ["warehouse_id"]
isOneToOne: false
      referencedRelation: "warehouses"
      referencedColumns: ["id"]
    }
                  ]
                },"po_line_match": {
                  Row: {
                    "avg_invoice_price": number | null,"line_no": number,"po_id": string,"po_line_id": string,"po_number": string,"po_unit_price": number,"product_sku": string,"qty_accepted": number | null,"qty_invoiced": number | null,"qty_ordered": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "purchase_orders_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "list_my_sessions":
{ Args: never; Returns: { "id": string; "device": string | null; "signed_in": string; "refreshed": string; "is_current": boolean }[] },
            "revoke_my_session":
{ Args: { "_session_id": string }; Returns: boolean },
            "erp_pre_request":
{ Args: never; Returns: undefined },
            "accept_expense":
{ Args: { "_expense_id": string,"_tenant_id": string }; Returns: Json
                           },
"accept_tenant_invite":
{ Args: { "_token": string }; Returns: string
                           },
"apply_collection_changes":
{ Args: { "_changes": Json,"_tenant": string }; Returns: Json
                           },
"apply_invoice_match":
{ Args: { "_invoice_id": string,"_price_tolerance"?: number,"_qty_tolerance"?: number }; Returns: Database["public"]['Enums']["invoice_status"]
                           },
"audit_tenant_rls":
{ Args: Record<PropertyKey, never>; Returns: {
              "rls_enabled": boolean,"secure": boolean,"select_policy_count": number,"table_name": string,"write_policy_count": number
            }[]
                           },
"backfill_sales_bonus_for_order":
{ Args: { "_order_id": string }; Returns: number
                           },
"cancel_expense":
{ Args: { "_expense_id": string,"_reason"?: string,"_tenant_id": string }; Returns: Json
                           },
"cancel_sales_invoice":
{ Args: { "_invoice_id": string }; Returns: undefined
                           },
"cashbook_ledger_summary":
{ Args: { "_tenant_id": string }; Returns: Json
                           },
"check_my_access":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"check_project_access":
{ Args: { "_project": string }; Returns: Json
                           },
"claim_webhook_audit":
{ Args: { "_actor_id": string,"_dispatch_id": string }; Returns: Json
                           },
"complete_delivery":
{ Args: { "_delivery_id": string,"_recipient_document"?: string,"_recipient_name": string,"_tenant_id": string }; Returns: undefined
                           },
"complete_inventory_repair":
{ Args: { "_line": string,"_note"?: string }; Returns: string
                           },
"complete_inventory_return":
{ Args: { "_return": string }; Returns: string
                           },
"complete_sales_delivery":
{ Args: { "_acceptance": Json,"_order_id": string,"_request_key": string,"_tenant_id": string,"_warehouse_id": string }; Returns: Json
                           },
"convert_quote_to_order":
{ Args: { "_quote_id": string }; Returns: string
                           },
"create_cash_expense_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"create_credit_contract":
{ Args: { "_contract_no": string,"_customer_id": string,"_initial_payment": number,"_order_id": string,"_principal": number,"_required_initial"?: number,"_start_date": string,"_tenant_id": string,"_term_months": number }; Returns: string
                           },
"create_manual_journal_entry":
{ Args: { "_description": string,"_entry_date": string,"_lines": Json,"_reference": string,"_tenant": string }; Returns: string
                           },
"create_sales_invoice_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"create_sales_order":
{ Args: { "_currency": string,"_customer_id": string,"_items": Json,"_notes": string,"_order_date": string,"_order_no": string,"_tenant_id": string }; Returns: string
                           },
"create_sales_order_atomic":
{ Args: { "_credit"?: Json,"_currency": string,"_customer_id": string,"_items": Json,"_notes": string,"_order_date": string,"_order_no": string,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"create_sales_order_complete":
{ Args: { "_account_id"?: string,"_bonus_allocations"?: Json,"_credit"?: Json,"_currency": string,"_customer_id": string,"_initial_payment"?: number,"_items": Json,"_notes": string,"_order_date": string,"_order_no": string,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"create_tenant":
{ Args: { "_name": string,"_slug": string }; Returns: string
                           },
"create_tenant_invite":
{ Args: { "_email": string,"_role": Database["public"]['Enums']["app_role"],"_tenant": string }; Returns: {
              "id": string,"token": string
            }[]
                           },
"crm_pipeline_summary":
{ Args: { "_pipeline": string }; Returns: {
              "color": string,"deal_count": number,"sort_order": number,"stage_id": string,"stage_name": string,"total_amount": number
            }[]
                           },
"customer_360":
{ Args: { "_customer": string }; Returns: Json
                           },
"customer_360_snapshot":
{ Args: { "_customer_id": string,"_tenant_id": string }; Returns: Json
                           },
"customer_sales_metrics":
{ Args: { "_tenant": string }; Returns: {
              "customer_id": string,"order_count": number,"paid_total": number,"sales_total": number
            }[]
                           },
"decide_credit_adjustment":
{ Args: { "_adjustment": string,"_decision": string,"_note"?: string,"_tenant": string }; Returns: {
              "adjustment_type": string,
"approval_status": string,
"created_at": string,
"created_by": string,
"credit_id": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"id": string,
"installment_id": string | null,
"new_value": NonNullable<Json>,
"old_value": NonNullable<Json>,
"reason": string,
"requested_amount": number | null,
"tenant_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "credit_adjustments"
        isOneToOne: true
        isSetofReturn: false
      } },
"delete_sales_order_safe":
{ Args: { "_order_id": string }; Returns: undefined
                           },
"edit_cash_expense_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"edit_sales_order_atomic":
{ Args: { "_order_id": string,"_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"ensure_inventory_accounts":
{ Args: { "_tenant": string }; Returns: undefined
                           },
"ensure_rls_helper_grants":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"erp_runtime_capabilities":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"evaluate_invoice_match":
{ Args: { "_invoice_id": string,"_price_tolerance"?: number,"_qty_tolerance"?: number }; Returns: {
              "invoice_unit_price": number,"line_no": number,"po_line_id": string,"po_unit_price": number,"price_ok": boolean,"product_sku": string,"qty_accepted": number,"qty_invoiced": number,"qty_ok": boolean,"qty_ordered": number,"status": string
            }[]
                           },
"finish_webhook_audit":
{ Args: { "_attempt_id": string,"_code": number,"_dispatch_id": string,"_error": string,"_latency": number }; Returns: Json
                           },
"generate_doc_number":
{ Args: { "_column": string,"_prefix": string,"_table": string,"_tenant": string }; Returns: string
                           },
"get_exchange_rate":
{ Args: { "_code": string,"_on_date"?: string,"_tenant": string }; Returns: number
                           },
"get_tenant_invite_token":
{ Args: { "_invite": string }; Returns: string
                           },
"gl_account_by_code":
{ Args: { "_code": string,"_tenant": string }; Returns: string
                           },
"import_opening_balances":
{ Args: { "_kind": string,"_request_key": string,"_rows": Json,"_tenant_id": string }; Returns: Json
                           },
"import_warehouse_stock_atomic":
{ Args: { "_request_key": string,"_rows": Json,"_tenant_id": string }; Returns: Json
                           },
"is_period_locked":
{ Args: { "_date": string,"_tenant": string }; Returns: boolean
                           },
"is_platform_admin":
{ Args: { "_user": string }; Returns: boolean
                           },
"is_tenant_admin":
{ Args: { "_tenant": string,"_user": string }; Returns: boolean
                           },
"is_tenant_member":
{ Args: { "_tenant": string,"_user": string }; Returns: boolean
                           },
"search_company_audit_logs":
{ Args: { "_tenant_id": string,"_query"?: string,"_table"?: string,"_action"?: string,"_from"?: string,"_through"?: string,"_offset"?: number }; Returns: Json
                           },
"list_tenant_members":
{ Args: { "_tenant_id": string }; Returns: {
              "created_at": string,"email": string,"full_name": string,"id": string,"role": string,"user_id": string
            }[]
                           },
"list_suspended_tenant_members":
{ Args: { "_tenant_id": string }; Returns: {
              "email": string,"full_name": string,"id": string,"role": string,"user_id": string
            }[]
                           },
"list_support_access_restrictions":
{ Args: { "_tenant_id": string }; Returns: { "user_id": string,"access_level": string }[]
                           },
"set_support_access_restriction":
{ Args: { "_tenant_id": string,"_member_id": string,"_access_level": string }; Returns: undefined
                           },
"set_tenant_membership_suspended":
{ Args: { "_tenant_id": string,"_member_id": string,"_suspended": boolean }; Returns: undefined
                           },
"employee_directory":
{ Args: { "_tenant_id": string }; Returns: { "id": string,"record_key": string | null,"user_id": string | null,"full_name": string,"position": string | null,"department": string | null }[]
                           },
"list_message_participants":
{ Args: { "_tenant_id": string }; Returns: { "user_id": string,"full_name": string | null }[]
                           },
"assign_erp_project":
{ Args: { "_tenant_id": string,"_kind": string,"_record_id": string,"_project_id": string | null,"_expected_project_id": string | null }; Returns: string | null
                           },
"lock_accounting_period":
{ Args: { "_period_end": string,"_period_start": string,"_reason"?: string,"_tenant_id": string }; Returns: string
                           },
"mark_sales_order_delivered":
{ Args: { "_order_id": string }; Returns: undefined
                           },
"pay_expense":
{ Args: { "_cash_account_id": string,"_expense_id": string,"_tenant_id": string }; Returns: string
                           },
"pay_vendor_invoice_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"pay_vendor_invoice_with_tax_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"platform_bootstrap_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"platform_create_tenant":
{ Args: { "_admin_email"?: string,"_expires_at"?: string,"_max_users"?: number,"_modules"?: (string)[],"_name": string,"_notes"?: string,"_plan"?: string,"_slug": string }; Returns: string
                           },
"platform_delete_tenant":
{ Args: { "_tenant": string }; Returns: undefined
                           },
"platform_health_check":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"platform_list_tenants":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"deleted_at": string,"expires_at": string,"frozen_at": string,"id": string,"max_users": number,"member_count": number,"modules": (string)[],"name": string,"notes": string,"plan_name": string,"slug": string,"status": Database["public"]['Enums']["tenant_status"]
            }[]
                           },
"platform_set_tenant_limits":
{ Args: { "_enabled_modules"?: (string)[],"_max_storage_mb"?: number,"_max_users": number,"_max_warehouses"?: number,"_tenant": string }; Returns: {
              "enabled_modules": (string)[],
"max_storage_mb": number,
"max_users": number,
"max_warehouses": number,
"security_policy": NonNullable<Json>,
"tenant_id": string,
"updated_at": string,
"updated_by": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "tenant_limits"
        isOneToOne: true
        isSetofReturn: false
      } },
"platform_set_tenant_modules":
{ Args: { "_modules": (string)[],"_tenant": string }; Returns: undefined
                           },
"platform_set_tenant_status":
{ Args: { "_status": Database["public"]['Enums']["tenant_status"],"_tenant": string }; Returns: undefined
                           },
"platform_tenant_usage":
{ Args: Record<PropertyKey, never>; Returns: {
              "enabled_modules": (string)[],"max_storage_mb": number,"max_users": number,"max_warehouses": number,"member_count": number,"tenant_id": string,"tenant_name": string,"tenant_status": string,"warehouse_count": number
            }[]
                           },
"platform_update_tenant":
{ Args: { "_expires_at"?: string,"_max_users"?: number,"_name"?: string,"_notes"?: string,"_plan"?: string,"_tenant": string }; Returns: undefined
                           },
"post_credit_initial_payment":
{ Args: { "_amount": number,"_cash_account_id"?: string,"_credit_id": string,"_note"?: string,"_request_key": string,"_tenant_id": string }; Returns: number
                           },
"post_credit_payment":
{ Args: { "_amount": number,"_cash_account_id"?: string,"_credit_id": string,"_note"?: string,"_payment_method"?: string,"_penalty_amount"?: number,"_receipt_no": string,"_tenant_id": string }; Returns: string
                           },
"post_invoice_to_gl":
{ Args: { "_invoice_id": string }; Returns: string
                           },
"post_manual_cash_transaction":
{ Args: { "_account_id": string,"_amount": number,"_category": string,"_counterparty"?: string,"_customer_id"?: string,"_description"?: string,"_direction": string,"_occurred_at"?: string,"_tenant_id": string,"_transaction_no": string }; Returns: string
                           },
"post_manual_journal_entry":
{ Args: { "_entry": string }; Returns: undefined
                           },
"post_material_production":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"post_payment_to_gl":
{ Args: { "_payment_id": string }; Returns: string
                           },
"prepare_webhook_audit":
{ Args: { "_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"preview_sales_order_reversal":
{ Args: { "_order_id": string }; Returns: Json
                           },
"process_sales_order_status":
{ Args: { "_order_id": string,"_status": string }; Returns: undefined
                           },
"prune_operational_logs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"recalculate_shipment_landed_cost":
{ Args: { "_approve"?: boolean,"_shipment": string }; Returns: number
                           },
"receivable_ledger_snapshot":
{ Args: { "_tenant_id": string }; Returns: Json
                           },
"receive_landed_cost_shipment":
{ Args: { "_receipt_date"?: string,"_shipment": string,"_warehouse": string }; Returns: string
                           },
"receive_stock":
{ Args: { "_note"?: string,"_product_id": string,"_quantity": number,"_reference_id"?: string,"_reference_type"?: string,"_tenant_id": string,"_unit_cost": number,"_warehouse_id": string }; Returns: string
                           },
"record_invoice_payment_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"record_problem_stock_action":
{ Args: { "_action": string,"_product": string,"_quantity": number,"_reason": string,"_warehouse": string }; Returns: string
                           },
"record_webhook_audit_receipt":
{ Args: { "_dispatch_id": string,"_hash": string }; Returns: boolean
                           },
"refresh_credit_overdue":
{ Args: { "_as_of"?: string,"_tenant_id": string }; Returns: {
              "overdue_contracts": number,"updated_installments": number
            }[]
                           },
"refund_cash_expense_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"register_order_payment":
{ Args: { "_account_id": string,"_amount": number,"_order_id": string }; Returns: string
                           },
"release_stock_reservation":
{ Args: { "_reservation_id": string,"_tenant_id": string }; Returns: undefined
                           },
"post_manual_stock_movement":
{ Args: { "_document_no"?: string,"_kind": string,"_note"?: string,"_product_id": string,"_quantity": number,"_tenant_id": string,"_unit_cost"?: number,"_warehouse_id": string }; Returns: string
                           },
"remove_customer":
{ Args: { "_customer_id": string }; Returns: string
                           },
"pay_payroll_period":
{ Args: { "_account_id": string,"_period": string,"_tenant_id": string }; Returns: Json
                           },
"pay_payroll_taxes":
{ Args: { "_account_id": string,"_period": string,"_tenant_id": string }; Returns: Json
                           },
"pay_shipment_cost":
{ Args: { "_account_id": string,"_cost_id": string | null,"_shipment_id": string,"_tenant_id": string }; Returns: Json
                           },
"shipment_cost_payables":
{ Args: { "_shipment_id": string,"_tenant_id": string }; Returns: Json
                           },
"start_stock_count":
{ Args: { "_note"?: string | null,"_tenant_id": string,"_warehouse_id": string }; Returns: string
                           },
"save_stock_count_line":
{ Args: { "_count_id": string,"_counted_qty": number | null,"_product_id": string,"_tenant_id": string }; Returns: undefined
                           },
"post_stock_count":
{ Args: { "_count_id": string,"_tenant_id": string }; Returns: Json
                           },
"cancel_stock_count":
{ Args: { "_count_id": string,"_tenant_id": string }; Returns: undefined
                           },
"delete_manual_journal_draft":
{ Args: { "_entry": string }; Returns: undefined
                           },
"manual_journal_control_accounts":
{ Args: { "_tenant": string }; Returns: string[]
                           },
"set_role_permission":
{ Args: { "_can_edit": boolean,"_can_view": boolean,"_module": string,"_role": Database["public"]["Enums"]["app_role"] }; Returns: undefined
                           },
"customer_credit_exposure":
{ Args: { "_customer_id": string,"_tenant_id": string }; Returns: Json
                           },
"register_fixed_asset":
{ Args: { "_account_id"?: string | null,"_acquired_on": string,"_category": string,"_cost": number,"_name": string,"_notes"?: string | null,"_opening_accumulated"?: number,"_salvage_value": number,"_tenant_id": string,"_useful_life_months": number }; Returns: Json
                           },
"run_fx_revaluation":
{ Args: { "_period": string,"_tenant_id": string }; Returns: Json
                           },
"fx_revaluation_preview":
{ Args: { "_period": string,"_tenant_id": string }; Returns: { account_name: string; book_value: number; cash_account_id: string; currency: string; difference: number | null; done: boolean; foreign_balance: number; later_done: boolean; rate: number | null; rate_missing: boolean; revalued_value: number | null }[]
                           },
"fx_receivable_revaluation_preview":
{ Args: { "_period": string,"_tenant_id": string }; Returns: { book_value: number; currency: string; customer_name: string; difference: number | null; done: boolean; foreign_balance: number; later_done: boolean; order_id: string; order_no: string; rate: number | null; rate_missing: boolean; revalued_value: number | null }[]
                           },
"run_fixed_asset_depreciation":
{ Args: { "_period": string,"_tenant_id": string }; Returns: Json
                           },
"dispose_fixed_asset":
{ Args: { "_account_id"?: string | null,"_asset_id": string,"_disposed_on": string,"_notes"?: string | null,"_sale_amount"?: number,"_tenant_id": string }; Returns: Json
                           },
"cancel_fixed_asset":
{ Args: { "_asset_id": string,"_tenant_id": string }; Returns: Json
                           },
"fixed_asset_register":
{ Args: { "_tenant_id": string }; Returns: { accumulated: number; acquired_on: string; asset_no: string; book_value: number; category: string; cost: number; depreciation_count: number; disposal_amount: number | null; disposed_on: string | null; funding: string; id: string; last_period: string | null; monthly_amount: number; name: string; salvage_value: number; status: string; useful_life_months: number }[]
                           },
"pay_vat":
{ Args: { "_account_id": string,"_period": string,"_tenant_id": string }; Returns: Json
                           },
"vat_balance":
{ Args: { "_period": string,"_tenant_id": string }; Returns: Json
                           },
"payroll_tax_balance":
{ Args: { "_period": string,"_tenant_id": string }; Returns: Json
                           },
"run_ledger_reconciliation":
{ Args: { "_tenant_id": string }; Returns: Json
                           },
"next_sales_numbers":
{ Args: { "_tenant_id": string }; Returns: Json
                           },
"find_customer_duplicates":
{ Args: { "_email"?: string | null,"_exclude_id"?: string | null,"_fin"?: string | null,"_phone"?: string | null,"_tenant_id": string }; Returns: Json
                           },
"customer_duplicate_pairs":
{ Args: { "_limit"?: number,"_tenant_id": string }; Returns: Json
                           },
"set_sales_order_payment_method":
{ Args: { "_method": string,"_order_id": string,"_tenant_id": string }; Returns: string
                           },
"remove_product":
{ Args: { "_product_id": string }; Returns: string
                           },
"reopen_accounting_period":
{ Args: { "_period_lock_id": string,"_reason": string,"_tenant_id": string }; Returns: undefined
                           },
"repair_erp_integrity_issue":
{ Args: { "_order_id": string,"_reason": string,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"report_module_summary":
{ Args: { "_from"?: string,"_tenant_id": string,"_to"?: string }; Returns: Json
                           },
"report_monthly_trend":
{ Args: { "_anchor"?: string,"_months"?: number,"_tenant_id": string }; Returns: Json
                           },
"report_risk_rows":
{ Args: { "_limit"?: number,"_tenant_id": string }; Returns: Json
                           },
"report_totals":
{ Args: { "_from"?: string,"_tenant_id": string,"_to"?: string,"_warehouse_id"?: string }; Returns: Json
                           },
"reserve_stock":
{ Args: { "_order_id": string,"_order_item_id"?: string,"_product_id": string,"_quantity"?: number,"_tenant_id": string,"_warehouse_id": string }; Returns: string
                           },
"restructure_credit_contract":
{ Args: { "_credit": string,"_reason": string,"_start_date": string,"_tenant": string,"_term": number }; Returns: string
                           },
"reverse_cash_transaction":
{ Args: { "_reason": string,"_tenant_id": string,"_transaction_id": string }; Returns: string
                           },
"reverse_material_production":
{ Args: { "_batch_id": string,"_reason": string,"_tenant_id": string }; Returns: Json
                           },
"reverse_journal_entry":
{ Args: { "_entry": string,"_reason": string }; Returns: string
                           },
"reverse_sales_order":
{ Args: { "_order_id": string,"_reason": string }; Returns: Json
                           },
"reverse_sales_order_v3":
{ Args: { "_order_id": string,"_reason": string,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"rotate_webhook_audit_key":
{ Args: { "_endpoint_id": string,"_tenant_id": string }; Returns: number
                           },
"run_kpi_period_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"sales_dashboard":
{ Args: { "_from": string,"_tenant": string,"_to": string }; Returns: Json
                           },
"save_goods_receipt":
{ Args: { "_grn_id": string,"_header": Json,"_lines": Json,"_tenant_id": string }; Returns: Json
                           },
"save_purchase_order":
{ Args: { "_header": Json,"_lines": Json,"_po_id": string,"_tenant_id": string }; Returns: Json
                           },
"save_vendor_invoice":
{ Args: { "_header": Json,"_invoice_id": string,"_lines": Json,"_tenant_id": string }; Returns: Json
                           },
"save_tenant_state_patch":
{ Args: { "_patch": Json,"_schema_version"?: number,"_tenant_id": string }; Returns: Json
                           },
"scan_erp_integrity":
{ Args: { "_tenant_id": string }; Returns: Json
                           },
"seed_default_coa":
{ Args: { "_tenant": string }; Returns: number
                           },
"seed_default_crm_pipeline":
{ Args: { "_tenant": string }; Returns: string
                           },
"set_credit_collection_stage":
{ Args: { "_credit_id": string,"_reason"?: string,"_stage": string,"_tenant_id": string }; Returns: undefined
                           },
"set_order_bonus_assignments":
{ Args: { "_allocations": Json,"_effective_from": string,"_order_id": string,"_reason"?: string }; Returns: undefined
                           },
"settle_receivable_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"start_credit_contract":
{ Args: { "_credit_id": string,"_start_date": string,"_tenant_id": string }; Returns: string
                           },
"start_inventory_repair":
{ Args: { "_line": string }; Returns: string
                           },
"sync_expense_cash":
{ Args: { "_expense_no": string,"_status": string,"_tenant_id": string }; Returns: Json
                           },
"sync_grn_landed_cost_shipment":
{ Args: { "_grn": string }; Returns: string
                           },
"transfer_cash_atomic":
{ Args: { "_payload": Json,"_request_key": string,"_tenant_id": string }; Returns: Json
                           },
"transfer_stock":
{ Args: { "_from_warehouse_id": string,"_note"?: string,"_product_id": string,"_quantity": number,"_tenant_id": string,"_to_warehouse_id": string }; Returns: Json
                           },
"trial_balance":
{ Args: { "_from": string,"_tenant": string,"_to": string }; Returns: {
              "account_id": string,"balance": number,"code": string,"credit": number,"debit": number,"name": string,"type": Database["public"]['Enums']["account_type"]
            }[]
                           },
"update_sales_order_header":
{ Args: { "_customer_id": string,"_notes": string,"_order_date": string,"_order_id": string,"_tenant_id": string }; Returns: undefined
                           },
"webhook_audit_receipt_context":
{ Args: { "_dispatch_id": string }; Returns: Json
                           }
          }
          Enums: {
            "account_type": "asset"|"liability"|"equity"|"revenue"|"expense","app_role": "owner"|"admin"|"member"|"viewer"|"seller"|"cashier"|"storekeeper"|"accountant","invoice_status": "draft"|"matched"|"exception"|"approved"|"paid"|"cancelled","order_status": "draft"|"confirmed"|"shipped"|"delivered"|"cancelled","payment_status": "unpaid"|"partial"|"paid"|"refunded","po_status": "draft"|"approved"|"partial"|"received"|"closed"|"cancelled","quote_status": "draft"|"sent"|"accepted"|"rejected"|"expired","sales_invoice_status": "draft"|"issued"|"partial"|"paid"|"overdue"|"cancelled","shipment_status": "pending"|"packed"|"shipped"|"delivered"|"cancelled","tenant_status": "active"|"frozen"|"deleted"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_type": ["asset", "liability", "equity", "revenue", "expense"],"app_role": ["owner", "admin", "member", "viewer", "seller", "cashier", "storekeeper", "accountant"],"invoice_status": ["draft", "matched", "exception", "approved", "paid", "cancelled"],"order_status": ["draft", "confirmed", "shipped", "delivered", "cancelled"],"payment_status": ["unpaid", "partial", "paid", "refunded"],"po_status": ["draft", "approved", "partial", "received", "closed", "cancelled"],"quote_status": ["draft", "sent", "accepted", "rejected", "expired"],"sales_invoice_status": ["draft", "issued", "partial", "paid", "overdue", "cancelled"],"shipment_status": ["pending", "packed", "shipped", "delivered", "cancelled"],"tenant_status": ["active", "frozen", "deleted"]
          }
        }
} as const
