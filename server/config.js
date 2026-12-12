import dotenv from 'dotenv'

dotenv.config()

export function loadConfig() {
  const port = Number(process.env.PORT || 3001)
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim()
  const supabaseServiceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const requireSupabase = String(process.env.REQUIRE_SUPABASE || '').toLowerCase() === 'true'
  const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:4173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  const hasUrl = Boolean(supabaseUrl)
  const hasKey = Boolean(supabaseServiceRoleKey)

  if (hasUrl !== hasKey) {
    throw new Error(
      'Incomplete Supabase configuration: both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set together.',
    )
  }

  if (requireSupabase && (!hasUrl || !hasKey)) {
    throw new Error(
      'REQUIRE_SUPABASE=true, but SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured.',
    )
  }

  return {
    port,
    supabaseUrl,
    supabaseServiceRoleKey,
    supabaseConfigured: hasUrl && hasKey,
    corsOrigins,
  }
}
