/* Configuración de cuentas (Supabase). Estos dos valores son PÚBLICOS por diseño (clave "anon public"):
 * la seguridad está en las políticas RLS del esquema SQL, no en ocultar la clave.
 * Déjalos vacíos para usar la app SIN cuentas. */
window.APP_CONFIG = {
  supabaseUrl: 'https://gfquninofkgzofyqjsgx.supabase.co', // Ej: https://abcdefghij.supabase.co
  supabaseKey: 'sb_publishable_90U1LHG04umILAUi-YxtHQ_H7tXWGp7', // clave "anon public" (Project Settings → API)
  app: 'cobraya',
  nombre: 'CobraYa',
  terminosV: '1.1',
  terminosKey: 'cobraya-terminos'
};
