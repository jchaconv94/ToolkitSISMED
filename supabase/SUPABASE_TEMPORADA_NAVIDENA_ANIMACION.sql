-- ============================================================================
--  TEMPORADA NAVIDEÑA - animación de bienvenida, una sola vez por usuario
-- ============================================================================
--
--  QUÉ RESUELVE
--
--    Con la temporada navideña encendida, cada usuario ve una vez la animación
--    navideña de bienvenida (hasta el 30 de diciembre). Se guarda aquí que ya
--    la vio, así no vuelve a salir aunque entre desde otra PC o el celular. La
--    Navidad siguiente vuelve a salir una vez (se guarda por año).
--
--  La aplicación funciona sin este script: simplemente no muestra la
--  animación. Se puede desplegar primero y ejecutar esto después.
--
--  CÓMO EJECUTARLO
--
--    Pega el archivo completo en el SQL Editor de Supabase y ejecútalo. Es
--    idempotente. Requiere `SUPABASE_SEGURIDAD_APLICAR_ESTO.sql` (sesiones).
--    Al final debe aparecer "TODO CORRECTO".
--
--  REVERSIÓN al final del archivo.
-- ============================================================================


CREATE TABLE IF NOT EXISTS public.season_intro_seen (
  username  text    NOT NULL,
  year      integer NOT NULL,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (username, year)
);

ALTER TABLE public.season_intro_seen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.season_intro_seen FROM anon, authenticated;


-- ¿Ya la vio este año? Solo lee; la web pregunta esto antes de mostrar la caja.
CREATE OR REPLACE FUNCTION public.app_season_intro_seen(p_token uuid, p_year integer)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_user text;
BEGIN
  v_user := public.app_session_user(p_token);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida o expirada. Vuelva a iniciar sesión.';
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.season_intro_seen WHERE username = lower(v_user) AND year = p_year);
END;
$$;

REVOKE ALL ON FUNCTION public.app_season_intro_seen(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_season_intro_seen(uuid, integer) TO anon, authenticated;


-- La deja marcada como vista (la web lo hace al abrirse la caja). Devuelve true
-- la primera vez de ese año; después, false.
CREATE OR REPLACE FUNCTION public.app_season_intro_claim(p_token uuid, p_year integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_user text;
  v_rows integer;
BEGIN
  v_user := public.app_session_user(p_token);
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida o expirada. Vuelva a iniciar sesión.';
  END IF;
  IF p_year IS NULL OR p_year < 2026 OR p_year > 2100 THEN
    RAISE EXCEPTION 'Año no válido.';
  END IF;
  INSERT INTO public.season_intro_seen (username, year)
  VALUES (lower(v_user), p_year)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.app_season_intro_claim(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_season_intro_claim(uuid, integer) TO anon, authenticated;


SELECT 'TODO CORRECTO' AS resultado,
       (SELECT count(*) FROM public.season_intro_seen) AS ya_la_vieron;


-- ============================================================================
--  REVERSIÓN (no ejecutar salvo para deshacer)
-- ============================================================================
--  DROP FUNCTION IF EXISTS public.app_season_intro_claim(uuid, integer);
--  DROP FUNCTION IF EXISTS public.app_season_intro_seen(uuid, integer);
--  DROP TABLE IF EXISTS public.season_intro_seen;
--
--  Para volver a ver la animación (pruebas), borrar la fila del usuario:
--  DELETE FROM public.season_intro_seen WHERE username = 'usuario' AND year = 2026;
