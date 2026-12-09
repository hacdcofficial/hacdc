/*
 * Public Supabase settings for the website (the SAME project the Admin Panel uses).
 * Only the project URL and the public "anon"/publishable key go here. They are meant to be public;
 * Row Level Security in the database decides what visitors may read (published tournaments only).
 * NEVER put the service_role key here. Leave the values empty to hide the Tournament page's live data.
 */
export const SUPABASE_URL = 'https://cxxozbdseiajjonuclyf.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_PrjxUuzr2VmuWNKcSQ7-NQ_C1m790t6';
// supabase-js is loaded once from this ES-module URL (replace with a self-hosted copy if you prefer).
export const SUPABASE_JS_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
