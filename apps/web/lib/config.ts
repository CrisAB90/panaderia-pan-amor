/** Configuración pública (cliente). Las claves secretas nunca se leen aquí. */
export const config = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  weatherProvider: (process.env.NEXT_PUBLIC_WEATHER_PROVIDER ?? 'open-meteo') as 'open-meteo' | 'none',
};

export const isSupabaseConfigured = () => Boolean(config.supabaseUrl && config.supabaseAnonKey);
