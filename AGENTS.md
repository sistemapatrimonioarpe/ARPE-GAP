# AGENTS.md
- Data access uses the browser Supabase client with realtime invalidation (`useRealtime` in src/lib/patrimonio.ts) — app requirement is live updates of lists/progress.
- All signed-in users share full access to patrimony tables (RLS: authenticated) — single-agency internal tool.
- Protected pages live under src/routes/_authenticated/; `/` redirects to dashboard or /auth.
- Admin user management (create/edit/reset password) runs in createServerFn handlers in src/lib/usuarios.functions.ts using the service client after checking the caller's admin row — never service keys in the browser; Edge Functions are not used.
- Login is username-based: username maps to a synthetic `<login>@arpe.local` email; profiles live in `perfis`, roles in `user_roles` (never on the profile).
- Barcode scanning goes through src/lib/barcode.ts (native BarcodeDetector, then zxing fallback); lookups use the generated `tombamento_normalizado` column.
- Render the sector map as an auto-height responsive tile grid rather than proportional rectangles, so low-count sectors retain readable names and quantities.
- Sector charts share SectorEquipmentChart and sectorChartData; detail pages use setores_.$id to avoid nesting under the sector list without an Outlet.
- MovementCard owns its query and throttled realtime subscription so failures stay local; movement aggregation uses conference items and transfer audits in the agency's timezone, never inventing an actor absent from the audit.
