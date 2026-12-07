/* Configuración de cuentas (Supabase). Estos dos valores son PÚBLICOS por diseño (clave "anon public"):
 * la seguridad está en las políticas RLS del esquema SQL, no en ocultar la clave.
 * Déjalos vacíos para usar la app SIN cuentas. */
window.APP_CONFIG = {
  supabaseUrl: 'https://gfquninofkgzofyqjsgx.supabase.co', // Ej: https://abcdefghij.supabase.co
  supabaseKey: 'sb_publishable_90U1LHG04umILAUi-YxtHQ_H7tXWGp7', // clave "anon public" (Project Settings → API)
  app: 'cobraya',
  nombre: 'CobraYa',
  trialDias: 30, // días de prueba gratis
  precio: 5, // US$ por mes del plan
  whatsapp: '573157876997', // WhatsApp (con código de país, sin +) donde te escriben para activar el plan
  terminosV: '1.4',
  terminosKey: 'cobraya-terminos'
};
