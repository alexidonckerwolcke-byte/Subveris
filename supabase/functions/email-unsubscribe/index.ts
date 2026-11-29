import { createClient } from "npm:@supabase/supabase-js@2";
import { createEmailUnsubscribeHandler } from "./handler.ts";

Deno.serve(createEmailUnsubscribeHandler({
  getEnv: (name) => Deno.env.get(name),
  createClient: (url, key) =>
    createClient(url, key, { auth: { persistSession: false } }),
}));
