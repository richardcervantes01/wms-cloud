# WMS Cloud Corporativo

Plataforma ejecutiva de gestión de almacén (**Almacén Unificado Multicliente**), diseñada para desplegarse con **GitHub** (GitHub Pages, Vercel o Netlify) y conectarse directamente a **Supabase** (PostgreSQL + Authentication + Row Level Security).

## Arquitectura

- **Sin separación por Empresa**: Todos los clientes operan juntos dentro de un único almacén unificado, manteniendo trazabilidad de propiedad por cliente en Recepción, Inventario por Ubicación, Mapa de Calor, Pedidos, Despacho y Kardex.
- **Modo Híbrido Automático**:
  - Cuando `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` están configuradas, la aplicación se autentica contra **Supabase Auth** y persiste todos los registros en PostgreSQL.
  - Cuando las variables aún no están configuradas, opera en modo local con almacenamiento persistente y contraseñas cifradas (SHA-256) para evaluación inmediata.

## Configuración paso a paso con GitHub y Supabase

1. **Crear proyecto en Supabase**:
   - Ingresa a [supabase.com](https://supabase.com) y crea un proyecto nuevo.
   - Abre **SQL Editor** y ejecuta el contenido completo de `supabase/schema.sql`.
2. **Crear primer usuario Administrador**:
   - En **Authentication -> Users**, crea tu correo y contraseña.
   - Inserta su perfil en `public.profiles` con `rol = 'Administrador'` y `activo = true`.
3. **Configurar variables de entorno en tu repositorio / despliegue (GitHub / Vercel / Netlify)**:
   ```env
   VITE_SUPABASE_URL="https://TU-PROYECTO.supabase.co"
   VITE_SUPABASE_ANON_KEY="tu-anon-public-key"
   ```
4. **Comandos locales**:
   ```bash
   npm install
   npm run dev
   npm run build
   ```
