import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { MemoryStore } from './stores/memoryStore.js'
import { SupabaseStore } from './stores/supabaseStore.js'

const config = loadConfig()

const store = config.supabaseConfigured
  ? new SupabaseStore(config.supabaseUrl, config.supabaseServiceRoleKey)
  : new MemoryStore()

const databaseMode = config.supabaseConfigured ? 'supabase' : 'memory-fallback'

if (!config.supabaseConfigured) {
  console.warn(
    '[forage-leaf-api] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not configured. Running with local in-memory store for development only.',
  )
}

const app = createApp(store, {
  databaseMode,
  supabaseConfigured: config.supabaseConfigured,
  corsOrigins: config.corsOrigins,
})

app.listen(config.port, () => {
  console.log(
    `[forage-leaf-api] Listening on http://localhost:${config.port} (databaseMode=${databaseMode})`,
  )
})
