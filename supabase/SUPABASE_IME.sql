-- ============================================================================
--  IME - Informe de Movimiento Económico de farmacia
-- ============================================================================
--
--  QUÉ RESUELVE
--
--    El IME de cada establecimiento y mes (un solo IME por establecimiento, con
--    todas sus farmacias y puestos sumados), que antes vivía en las hojas ocultas
--    del libro INFOSISMED v4.1. Reglas y decisiones en docs/IME_FARMACIA.md.
--
--    Cada fila es un mes de un establecimiento:
--      source    'libro' (importado del libro INFOSISMED) o 'web' (registrado en
--                la web).
--      data      lo registrado: boletas, depósitos T6 (cada uno con lo que paga),
--                gastos del 10 %, fondos de la DISA, lo leído del SISMED y las
--                explicaciones. En los del libro, la fila del libro tal cual y, si
--                la UNGET lo regularizó, `regularizado` (qué deudas pagó ese mes y
--                cuánto quedó debiendo, revisando sus T6).
--      balances  los saldos con que cierra el mes (90 %, 10 %, reembolso SIS e
--                intervención y lo que falta depositar, mes por mes). Los calcula
--                la web; al corregir un mes, la web manda también los saldos de
--                los meses siguientes.
--
--  REGLAS (acordadas con el usuario el 2026-11-11 y el 2026-12-01)
--
--    Ver y      El responsable de farmacia, su establecimiento; la UNGET, los
--    registrar  suyos (el informático SISMED corrige el IME cuando le llevan el
--               informe, y queda corregido); el ADMIN, todo. La DIRESA, la OGESS
--               y la microred NO lo ven. Hace falta el módulo «IME de farmacia»
--               en el rol (salvo el ADMIN) y la acción «Registrar y corregir».
--    Meses      Solo meses cerrados (hora de Lima) y con el mes anterior ya
--               registrado o importado. De un mes del libro solo se regularizan
--               sus deudas, y solo la UNGET o el ADMIN (2026-12-02: «también
--               puede regularizar eso, puede revisar el T6 como ha llenado»).
--    Corregido  Cuando la UNGET o el ADMIN cambia un mes ya guardado, queda su
--               nombre y la fecha (corrected_by, corrected_at).
--    T6         Un número de T6 no puede estar en dos IME.
--    Importar   El ADMIN y la UNGET (acción «Importar del libro»), solo sus
--               establecimientos. Se puede repetir: agrega o actualiza los meses
--               del libro y nunca toca un mes registrado en la web ni uno del
--               libro que la UNGET regularizó. Después, la web vuelve a calcular
--               los saldos de esos establecimientos (`app_ime_balances`).
--
--  Nadie lee ni escribe la tabla directamente (RLS sin políticas): todo pasa por
--  las funciones de abajo, que exigen una sesión válida.
--
--  CÓMO EJECUTARLO
--
--    Pega el archivo completo en el SQL Editor de Supabase y ejecútalo. Es
--    idempotente. Requiere `SUPABASE_SEGURIDAD_APLICAR_ESTO.sql` (sesiones),
--    `SUPABASE_ROLES_ACCIONES.sql` (acciones por rol) y
--    `SUPABASE_DISPONIBILIDAD_HISTORIAL.sql` (de ahí usa `app_history_scope_codes`,
--    la jurisdicción de cada usuario). Publique primero la web y ejecute esto
--    después: sin él, el módulo dice qué archivo falta. Al final debe aparecer
--    "TODO CORRECTO".
--
--  REVERSIÓN al final del archivo.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ime_reports (
  facility_code text        NOT NULL CHECK (facility_code ~ '^[0-9]{5}$'),
  period        text        NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  source        text        NOT NULL CHECK (source IN ('libro', 'web')),
  data          jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  balances      jsonb       NOT NULL CHECK (jsonb_typeof(balances) = 'object'),
  created_by    text        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    text        NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (facility_code, period)
);

CREATE INDEX IF NOT EXISTS ime_reports_period_idx ON public.ime_reports (period);

-- Corrección de la UNGET (2026-12-02). Se agregan aparte para que el archivo se pueda volver a
-- ejecutar sobre una tabla ya creada.
ALTER TABLE public.ime_reports ADD COLUMN IF NOT EXISTS corrected_by text;
ALTER TABLE public.ime_reports ADD COLUMN IF NOT EXISTS corrected_at timestamptz;

ALTER TABLE public.ime_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ime_reports FROM anon, authenticated;


-- ----------------------------------------------------------------------------
--  Quién llama: nivel (con la misma regla de la web, `jurisdictionService.ts`),
--  si puede ver, registrar o importar.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_caller(p_token uuid)
RETURNS TABLE (username text, personnel_id text, level text, is_admin boolean, can_view boolean, can_edit boolean, can_import boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user   record;
  v_level  text;
  v_admin  boolean;
  v_denied jsonb;
  v_module boolean;
BEGIN
  SELECT u.username, u.personnel_id::text AS personnel_id,
         upper(COALESCE(u.role, '')) AS role,
         upper(COALESCE(rc.jurisdiction_level, '')) AS jlevel,
         COALESCE(rc.allowed_modules, '[]'::jsonb) AS modules,
         COALESCE(to_jsonb(rc) -> 'denied_actions', '[]'::jsonb) AS denied
    INTO v_user
  FROM public.app_sessions s
  JOIN public.users u ON u.username = s.username
  LEFT JOIN public.roles_config rc ON rc.role = u.role
  WHERE s.token = p_token AND s.expires_at > now() AND u.is_active
  LIMIT 1;

  IF v_user.username IS NULL THEN
    RAISE EXCEPTION 'Sesión no válida o expirada. Vuelva a iniciar sesión.';
  END IF;

  v_admin := v_user.role = 'ADMIN';
  v_level := CASE
    WHEN v_admin OR v_user.jlevel IN ('GLOBAL', 'DIRESA') OR v_user.role IN ('SUPERADMIN', 'ADMINISTRADOR')
         OR v_user.role LIKE '%DIRESA%' OR v_user.role LIKE '%GLOBAL%' THEN 'GLOBAL'
    WHEN v_user.jlevel = 'OGESS' OR v_user.role LIKE '%OGESS%' THEN 'OGESS'
    WHEN v_user.jlevel = 'UNGET' OR v_user.role LIKE '%UNGET%' OR v_user.role LIKE '%RED%' THEN 'UNGET'
    WHEN v_user.jlevel = 'MICRORED' OR v_user.role LIKE '%MICRORED%' THEN 'MICRORED'
    ELSE 'IPRESS'
  END;
  v_denied := CASE WHEN jsonb_typeof(v_user.denied) = 'array' THEN v_user.denied ELSE '[]'::jsonb END;
  v_module := jsonb_typeof(v_user.modules) = 'array' AND v_user.modules ? 'PHARMACY_IME';

  username := v_user.username;
  personnel_id := v_user.personnel_id;
  level := v_level;
  is_admin := v_admin;
  -- La DIRESA, la OGESS y la microred no ven el IME (decisión del usuario del 2026-11-11).
  can_view := v_admin OR (v_module AND v_level IN ('UNGET', 'IPRESS'));
  can_edit := v_admin OR (v_module AND v_level IN ('UNGET', 'IPRESS') AND NOT v_denied ? 'PHARMACY_IME:edit');
  can_import := v_admin OR (v_module AND v_level = 'UNGET' AND NOT v_denied ? 'PHARMACY_IME:import');
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_caller(uuid) FROM PUBLIC, anon, authenticated;


-- ----------------------------------------------------------------------------
--  Los establecimientos (códigos de 5 cifras) que ve quien llama. El ADMIN, todos
--  los del registro y los que ya tienen IME.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_codes(p_admin boolean, p_level text, p_personnel text)
RETURNS TABLE (code text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT f.code FROM public.facilities f WHERE p_admin AND f.code ~ '^[0-9]{5}$'
  UNION
  SELECT DISTINCT r.facility_code FROM public.ime_reports r WHERE p_admin
  UNION
  SELECT s.code FROM public.app_history_scope_codes(p_level, p_personnel) s WHERE NOT p_admin AND p_level IN ('UNGET', 'IPRESS');
$$;

REVOKE ALL ON FUNCTION public.app_ime_codes(boolean, text, text) FROM PUBLIC, anon, authenticated;


-- Nombre de una cuenta (nombre y apellido del personal) o, si no lo tiene, su usuario.
CREATE OR REPLACE FUNCTION public.app_ime_user_name(p_username text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN p_username IS NULL THEN NULL ELSE COALESCE((
    SELECT NULLIF(trim(concat_ws(' ', p.first_name, p.last_name)), '')
    FROM public.users u JOIN public.personnel p ON p.id::text = u.personnel_id::text
    WHERE u.username = p_username LIMIT 1), p_username) END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_user_name(text) FROM PUBLIC, anon, authenticated;


-- Fila para la web: { code, period, source, data, balances, quién lo registró, quién lo
-- corrigió y la última vez que se guardó }.
CREATE OR REPLACE FUNCTION public.app_ime_row(r public.ime_reports, p_full boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'code', r.facility_code,
    'period', r.period,
    'source', r.source,
    'data', CASE WHEN p_full THEN r.data ELSE jsonb_build_object('boletas', r.data -> 'boletas') END,
    'balances', r.balances,
    'createdBy', r.created_by,
    'createdByName', public.app_ime_user_name(r.created_by),
    'createdAt', r.created_at,
    'correctedBy', r.corrected_by,
    'correctedByName', public.app_ime_user_name(r.corrected_by),
    'correctedAt', r.corrected_at,
    'updatedBy', r.updated_by,
    'updatedByName', public.app_ime_user_name(r.updated_by),
    'updatedAt', r.updated_at);
$$;

REVOKE ALL ON FUNCTION public.app_ime_row(public.ime_reports, boolean) FROM PUBLIC, anon, authenticated;


-- ----------------------------------------------------------------------------
--  Un mes de toda la jurisdicción: los IME de ese mes (completos) y, del mes
--  anterior, los saldos y las boletas (para seguir la numeración).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_month(p_token uuid, p_period text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c        record;
  v_prev   text;
  v_codes  text[];
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_view THEN
    RAISE EXCEPTION 'Su rol no tiene el módulo IME de farmacia.';
  END IF;
  IF p_period IS NULL OR p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Mes no válido: %', p_period;
  END IF;
  v_prev := to_char(to_date(p_period || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM');
  SELECT COALESCE(array_agg(x.code), '{}') INTO v_codes FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x;

  RETURN jsonb_build_object(
    'level', c.level,
    'canEdit', c.can_edit,
    'canImport', c.can_import,
    'codes', to_jsonb(v_codes),
    'reports', COALESCE((
      SELECT jsonb_agg(public.app_ime_row(r, true) ORDER BY r.facility_code)
      FROM public.ime_reports r WHERE r.period = p_period AND r.facility_code = ANY (v_codes)), '[]'::jsonb),
    'previous', COALESCE((
      SELECT jsonb_agg(public.app_ime_row(r, false) ORDER BY r.facility_code)
      FROM public.ime_reports r WHERE r.period = v_prev AND r.facility_code = ANY (v_codes)), '[]'::jsonb),
    'periods', COALESCE((
      SELECT jsonb_agg(DISTINCT r.period ORDER BY r.period)
      FROM public.ime_reports r WHERE r.facility_code = ANY (v_codes)), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_month(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_month(uuid, text) TO anon, authenticated;


-- ----------------------------------------------------------------------------
--  Todos los meses de un establecimiento, completos (sus IME registrados y para
--  recalcular los saldos de los meses siguientes al corregir uno).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_site(p_token uuid, p_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_view THEN
    RAISE EXCEPTION 'Su rol no tiene el módulo IME de farmacia.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x WHERE x.code = p_code) THEN
    RAISE EXCEPTION 'El establecimiento % no es de su jurisdicción.', p_code;
  END IF;

  RETURN jsonb_build_object(
    'canEdit', c.can_edit,
    'reports', COALESCE((
      SELECT jsonb_agg(public.app_ime_row(r, true) ORDER BY r.period)
      FROM public.ime_reports r WHERE r.facility_code = p_code), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_site(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_site(uuid, text) TO anon, authenticated;


-- ----------------------------------------------------------------------------
--  En qué IME están estos números de T6 (sin contar el mes que se registra).
--  Devuelve [{ numero, code, period }].
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_t6_used(p_token uuid, p_numbers text[], p_code text, p_period text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_view THEN
    RAISE EXCEPTION 'Su rol no tiene el módulo IME de farmacia.';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(DISTINCT jsonb_build_object('numero', d ->> 'numero', 'code', r.facility_code, 'period', r.period))
    FROM public.ime_reports r
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.data -> 'depositos') = 'array' THEN r.data -> 'depositos' ELSE '[]'::jsonb END) d
    WHERE trim(d ->> 'numero') = ANY (p_numbers)
      AND NOT (r.facility_code = p_code AND r.period = p_period)), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_t6_used(uuid, text[], text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_t6_used(uuid, text[], text, text) TO anon, authenticated;



-- ----------------------------------------------------------------------------
--  Saldos recalculados de los meses siguientes a uno que se guardó (de la web o
--  del libro): p_later = [{ period, balances }]. Solo cambia los saldos.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_later(p_code text, p_period text, p_later jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_later   jsonb;
  v_count   integer := 0;
BEGIN
  FOR v_later IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_later) = 'array' THEN p_later ELSE '[]'::jsonb END)
  LOOP
    IF (v_later ->> 'period') > p_period AND jsonb_typeof(v_later -> 'balances') = 'object' THEN
      UPDATE public.ime_reports r
         SET balances = v_later -> 'balances'
       WHERE r.facility_code = p_code AND r.period = v_later ->> 'period';
      IF FOUND THEN v_count := v_count + 1; END IF;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_later(text, text, jsonb) FROM PUBLIC, anon, authenticated;


-- ----------------------------------------------------------------------------
--  Registrar o corregir el IME de un mes. p_later: [{ period, balances }] con los
--  saldos recalculados de los meses siguientes del mismo establecimiento.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_save(p_token uuid, p_code text, p_period text, p_data jsonb, p_balances jsonb, p_later jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c          record;
  v_prev     text;
  v_now      text := to_char(now() AT TIME ZONE 'America/Lima', 'YYYY-MM');
  v_existing text;
  v_numbers  text[];
  v_repeated text;
  v_used     record;
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_edit THEN
    RAISE EXCEPTION 'Su rol no puede registrar ni corregir el IME.';
  END IF;
  IF p_code IS NULL OR p_code !~ '^[0-9]{5}$' THEN
    RAISE EXCEPTION 'Código de establecimiento no válido: %', p_code;
  END IF;
  IF p_period IS NULL OR p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Mes no válido: %', p_period;
  END IF;
  IF p_period >= v_now THEN
    RAISE EXCEPTION 'El IME de un mes se registra cuando el mes termina.';
  END IF;
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR jsonb_typeof(p_balances) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Datos del IME no válidos.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x WHERE x.code = p_code) THEN
    RAISE EXCEPTION 'El establecimiento % no es de su jurisdicción.', p_code;
  END IF;

  SELECT r.source INTO v_existing FROM public.ime_reports r WHERE r.facility_code = p_code AND r.period = p_period;
  IF v_existing = 'libro' THEN
    RAISE EXCEPTION 'Este mes viene del libro INFOSISMED: corríjalo en el libro y vuelva a importarlo.';
  END IF;

  v_prev := to_char(to_date(p_period || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM');
  IF NOT EXISTS (SELECT 1 FROM public.ime_reports r WHERE r.facility_code = p_code AND r.period = v_prev) THEN
    RAISE EXCEPTION 'Primero debe estar el IME de % (registrado o importado del libro).', v_prev;
  END IF;

  -- Los T6: sin repetir en el mes ni en otro IME.
  SELECT COALESCE(array_agg(trim(d ->> 'numero')), '{}') INTO v_numbers
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_data -> 'depositos') = 'array' THEN p_data -> 'depositos' ELSE '[]'::jsonb END) d;
  SELECT n INTO v_repeated FROM unnest(v_numbers) n GROUP BY n HAVING count(*) > 1 LIMIT 1;
  IF v_repeated IS NOT NULL THEN
    RAISE EXCEPTION 'El T6 % está escrito dos veces.', v_repeated;
  END IF;
  SELECT trim(d ->> 'numero') AS numero, r.facility_code, r.period INTO v_used
  FROM public.ime_reports r
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.data -> 'depositos') = 'array' THEN r.data -> 'depositos' ELSE '[]'::jsonb END) d
  WHERE trim(d ->> 'numero') = ANY (v_numbers) AND NOT (r.facility_code = p_code AND r.period = p_period)
  LIMIT 1;
  IF v_used.numero IS NOT NULL THEN
    RAISE EXCEPTION 'El T6 % ya está en el IME de % (%).', v_used.numero, v_used.period, v_used.facility_code;
  END IF;

  INSERT INTO public.ime_reports AS r (facility_code, period, source, data, balances, created_by, updated_by)
  VALUES (p_code, p_period, 'web', p_data, p_balances, c.username, c.username)
  ON CONFLICT (facility_code, period) DO UPDATE
    SET source = 'web', data = EXCLUDED.data, balances = EXCLUDED.balances,
        updated_by = EXCLUDED.updated_by, updated_at = now(),
        -- La UNGET (o el ADMIN) corrige lo que registró la farmacia: queda su nombre.
        corrected_by = CASE WHEN c.level <> 'IPRESS' THEN c.username ELSE r.corrected_by END,
        corrected_at = CASE WHEN c.level <> 'IPRESS' THEN now() ELSE r.corrected_at END;

  PERFORM public.app_ime_later(p_code, p_period, p_later);

  RETURN jsonb_build_object('saved', true, 'period', p_period);
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_save(uuid, text, text, jsonb, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_save(uuid, text, text, jsonb, jsonb, jsonb) TO anon, authenticated;


-- ----------------------------------------------------------------------------
--  Regularizar las deudas de un mes del libro (solo la UNGET y el ADMIN), revisando
--  sus T6: p_regularizado = { pagos: [{ period, amount }], deuda, nota } o null para
--  volver a lo que dice el libro. La web manda los saldos del mes y los de los
--  meses siguientes, recalculados.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_regularize(p_token uuid, p_code text, p_period text, p_regularizado jsonb, p_balances jsonb, p_later jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c        record;
  v_source text;
  v_clear  boolean := p_regularizado IS NULL OR jsonb_typeof(p_regularizado) = 'null';
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_edit OR NOT (c.is_admin OR c.level = 'UNGET') THEN
    RAISE EXCEPTION 'Solo la UNGET regulariza las deudas de un mes del libro.';
  END IF;
  IF p_code IS NULL OR p_code !~ '^[0-9]{5}$' OR p_period IS NULL OR p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'Establecimiento o mes no válido.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x WHERE x.code = p_code) THEN
    RAISE EXCEPTION 'El establecimiento % no es de su jurisdicción.', p_code;
  END IF;
  IF jsonb_typeof(p_balances) IS DISTINCT FROM 'object'
     OR (NOT v_clear AND (jsonb_typeof(p_regularizado) IS DISTINCT FROM 'object' OR jsonb_typeof(p_regularizado -> 'pagos') IS DISTINCT FROM 'array')) THEN
    RAISE EXCEPTION 'Datos de la regularización no válidos.';
  END IF;
  SELECT r.source INTO v_source FROM public.ime_reports r WHERE r.facility_code = p_code AND r.period = p_period;
  IF v_source IS DISTINCT FROM 'libro' THEN
    RAISE EXCEPTION 'Solo se regulariza un mes importado del libro.';
  END IF;

  UPDATE public.ime_reports r
     SET data = CASE WHEN v_clear THEN r.data - 'regularizado' ELSE jsonb_set(r.data, '{regularizado}', p_regularizado) END,
         balances = p_balances,
         corrected_by = CASE WHEN v_clear THEN NULL ELSE c.username END,
         corrected_at = CASE WHEN v_clear THEN NULL ELSE now() END,
         updated_by = c.username,
         updated_at = now()
   WHERE r.facility_code = p_code AND r.period = p_period;

  PERFORM public.app_ime_later(p_code, p_period, p_later);
  RETURN jsonb_build_object('saved', true, 'period', p_period);
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_regularize(uuid, text, text, jsonb, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_regularize(uuid, text, text, jsonb, jsonb, jsonb) TO anon, authenticated;


-- ----------------------------------------------------------------------------
--  Guardar saldos recalculados de meses ya guardados de un establecimiento
--  (después de importar el libro). p_rows = [{ period, balances }].
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_balances(p_token uuid, p_code text, p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c record;
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT (c.can_edit OR c.can_import) THEN
    RAISE EXCEPTION 'Su rol no puede registrar ni corregir el IME.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x WHERE x.code = p_code) THEN
    RAISE EXCEPTION 'El establecimiento % no es de su jurisdicción.', p_code;
  END IF;
  RETURN jsonb_build_object('updated', public.app_ime_later(p_code, '0000-00', p_rows));
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_balances(uuid, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_balances(uuid, text, jsonb) TO anon, authenticated;


-- ----------------------------------------------------------------------------
--  Importar meses del libro INFOSISMED. p_rows: [{ code, period, data, balances }].
--  Solo establecimientos de la jurisdicción; nunca pisa un mes registrado en la web
--  ni uno del libro que la UNGET regularizó. Devuelve en `rebalance` los
--  establecimientos con meses así, para que la web recalcule sus saldos.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_ime_import(p_token uuid, p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c            record;
  v_codes      text[];
  v_row        jsonb;
  v_code       text;
  v_period     text;
  v_source     text;
  v_fixed      boolean;
  v_imported   integer := 0;
  v_web        integer := 0;
  v_corrected  integer := 0;
  v_outside    text[] := '{}';
  v_touched    text[] := '{}';
BEGIN
  SELECT * INTO c FROM public.app_ime_caller(p_token);
  IF NOT c.can_import THEN
    RAISE EXCEPTION 'Su rol no puede importar el libro INFOSISMED.';
  END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Datos de importación no válidos.';
  END IF;
  SELECT COALESCE(array_agg(x.code), '{}') INTO v_codes FROM public.app_ime_codes(c.is_admin, c.level, c.personnel_id) x;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_code := v_row ->> 'code';
    v_period := v_row ->> 'period';
    IF v_code IS NULL OR v_code !~ '^[0-9]{5}$' OR v_period IS NULL OR v_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
       OR jsonb_typeof(v_row -> 'data') IS DISTINCT FROM 'object' OR jsonb_typeof(v_row -> 'balances') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Fila del libro no válida: %', left(v_row::text, 120);
    END IF;
    -- El ADMIN importa también establecimientos que aún no están en el registro.
    IF NOT c.is_admin AND NOT v_code = ANY (v_codes) THEN
      IF NOT v_code = ANY (v_outside) THEN v_outside := v_outside || v_code; END IF;
      CONTINUE;
    END IF;
    IF NOT v_code = ANY (v_touched) THEN v_touched := v_touched || v_code; END IF;
    v_source := NULL;
    v_fixed := false;
    SELECT r.source, r.data ? 'regularizado' INTO v_source, v_fixed FROM public.ime_reports r WHERE r.facility_code = v_code AND r.period = v_period;
    IF v_source = 'web' THEN
      v_web := v_web + 1;
      CONTINUE;
    END IF;
    IF v_fixed THEN
      v_corrected := v_corrected + 1;
      CONTINUE;
    END IF;
    INSERT INTO public.ime_reports AS r (facility_code, period, source, data, balances, created_by, updated_by)
    VALUES (v_code, v_period, 'libro', v_row -> 'data', v_row -> 'balances', c.username, c.username)
    ON CONFLICT (facility_code, period) DO UPDATE
      SET data = EXCLUDED.data, balances = EXCLUDED.balances, updated_by = EXCLUDED.updated_by, updated_at = now()
      WHERE r.source = 'libro' AND NOT (r.data ? 'regularizado');
    v_imported := v_imported + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'imported', v_imported, 'skippedWeb', v_web, 'skippedCorrected', v_corrected, 'outside', to_jsonb(v_outside),
    'rebalance', COALESCE((
      SELECT jsonb_agg(DISTINCT r.facility_code)
      FROM public.ime_reports r
      WHERE r.facility_code = ANY (v_touched) AND (r.source = 'web' OR r.data ? 'regularizado')), '[]'::jsonb));
END;
$$;

REVOKE ALL ON FUNCTION public.app_ime_import(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_ime_import(uuid, jsonb) TO anon, authenticated;


SELECT 'TODO CORRECTO' AS resultado,
       (SELECT count(*) FROM public.ime_reports) AS meses_guardados,
       (SELECT count(DISTINCT facility_code) FROM public.ime_reports) AS establecimientos;


-- ============================================================================
--  REVERSIÓN (no ejecutar salvo para deshacer: borra todos los IME)
-- ============================================================================
--  DROP FUNCTION IF EXISTS public.app_ime_import(uuid, jsonb);
--  DROP FUNCTION IF EXISTS public.app_ime_balances(uuid, text, jsonb);
--  DROP FUNCTION IF EXISTS public.app_ime_regularize(uuid, text, text, jsonb, jsonb, jsonb);
--  DROP FUNCTION IF EXISTS public.app_ime_later(text, text, jsonb);
--  DROP FUNCTION IF EXISTS public.app_ime_save(uuid, text, text, jsonb, jsonb, jsonb);
--  DROP FUNCTION IF EXISTS public.app_ime_t6_used(uuid, text[], text, text);
--  DROP FUNCTION IF EXISTS public.app_ime_site(uuid, text);
--  DROP FUNCTION IF EXISTS public.app_ime_month(uuid, text);
--  DROP FUNCTION IF EXISTS public.app_ime_row(public.ime_reports, boolean);
--  DROP FUNCTION IF EXISTS public.app_ime_user_name(text);
--  DROP FUNCTION IF EXISTS public.app_ime_codes(boolean, text, text);
--  DROP FUNCTION IF EXISTS public.app_ime_caller(uuid);
--  DROP TABLE IF EXISTS public.ime_reports;
