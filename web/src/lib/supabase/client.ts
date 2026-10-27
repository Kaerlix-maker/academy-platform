"use client";

import { createBrowserClient } from "@supabase/ssr";

// Browser client: used only for direct file uploads to Storage, which keeps
// large files off our server. Storage RLS decides what the user may upload.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
