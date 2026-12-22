-- ============================================================================
--  TEMPORADA NAVIDEÑA - interruptor de los adornos de la web
-- ============================================================================
--
--  QUÉ RESUELVE
--
--    En Parámetros del Sistema el administrador enciende o apaga los adornos
--    navideños (nieve, gorrito en el logo, guirnalda y saludo en Inicio) para
--    todos los usuarios. Al encenderlos se guarda hasta cuándo duran (el 6 de
--    enero siguiente): el 7 de enero desaparecen solos aunque nadie los apague.
--
--  Por qué no vive en `system_config`: esa tabla la puede escribir cualquiera
--  con la clave pública. Leer exige una sesión válida (cualquier usuario);
--  guardar exige sesión de ADMIN.
--
--  La aplicación funciona sin este script (sin adornos), así que se puede
--  desplegar primero y ejecutar esto después.
--
--  CÓMO EJECUTARLO
--
--    Pega el archivo completo en el SQL Editor de Supabase y ejecútalo. Es
--    idempotente. Requiere `SUPABASE_SEGURIDAD_APLICAR_ESTO.sql` (sesiones).
--    Al final debe aparecer "TODO CORRECTO".
--
--  REVERSIÓN al final del archivo.
-- ============================================================================


-- Una sola fila.
CREATE TABLE IF NOT EXISTS public.season_settings (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  christmas   boolean NOT NULL DEFAULT false,
  until_date  date,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.season_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

ALTER TABLE public.season_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.season_settings FROM anon, authenticated;


-- Leer: cualquier sesión válida.
CREATE OR REPLACE FUNCTION public.app_season_get(p_token uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  s record;
BEGIN
  IF public.app_session_user(p_token) IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida o expirada. Vuelva a iniciar sesión.';
  END IF;
  SELECT * INTO s FROM public.season_settings WHERE id;
  RETURN jsonb_build_object(
    'enabled',   COALESCE(s.christmas, false),
    'until',     to_char(s.until_date, 'YYYY-MM-DD'),
    'updatedBy', s.updated_by,
    'updatedAt', s.updated_at);
END;
$$;

REVOKE ALL ON FUNCTION public.app_season_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_season_get(uuid) TO anon, authenticated;


-- Guardar: solo el administrador.
CREATE OR REPLACE FUNCTION public.app_season_save(p_token uuid, p_enabled boolean, p_until date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_admin text;
BEGIN
  v_admin := public.app_require_admin(p_token);
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Falta indicar si se enciende o se apaga.';
  END IF;
  IF p_enabled AND (p_until IS NULL OR p_until < (now() AT TIME ZONE 'America/Lima')::date OR p_until > (now() AT TIME ZONE 'America/Lima')::date + 60) THEN
    RAISE EXCEPTION 'La fecha en que se apaga sola no es válida.';
  END IF;
  INSERT INTO public.season_settings (id, christmas, until_date, updated_by, updated_at)
  VALUES (true, p_enabled, CASE WHEN p_enabled THEN p_until END, v_admin, now())
  ON CONFLICT (id) DO UPDATE
    SET christmas  = EXCLUDED.christmas,
        until_date = EXCLUDED.until_date,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.app_season_save(uuid, boolean, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_season_save(uuid, boolean, date) TO anon, authenticated;


SELECT 'TODO CORRECTO' AS resultado,
       (SELECT christmas  FROM public.season_settings WHERE id) AS navidad_encendida,
       (SELECT until_date FROM public.season_settings WHERE id) AS hasta;


-- ============================================================================
--  REVERSIÓN (no ejecutar salvo para deshacer)
-- ============================================================================
--  DROP FUNCTION IF EXISTS public.app_season_save(uuid, boolean, date);
--  DROP FUNCTION IF EXISTS public.app_season_get(uuid);
--  DROP TABLE IF EXISTS public.season_settings;
