-- Money Reboot reproducible tenant-isolation test.
-- TEST TYPE: simulated authenticated database sessions, NOT real JWT/API tests.
-- Requires: at least one confirmed auth.users record and ZERO financial records.
-- All test writes are fictional and explicitly rolled back.
BEGIN;
DO $test$
DECLARE
  owner_id uuid;
  stranger_id uuid := '00000000-0000-4000-8000-000000000bad';
  n integer;
  rev bigint;
  denied boolean := false;
BEGIN
  SELECT id INTO owner_id FROM auth.users
    WHERE email_confirmed_at IS NOT NULL ORDER BY created_at DESC LIMIT 1;
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'A confirmed test account is required';
  END IF;
  IF owner_id = stranger_id THEN RAISE EXCEPTION 'Synthetic ID collision'; END IF;
  IF (SELECT count(*) FROM public.money_reboot_documents) <> 0 THEN
    RAISE EXCEPTION 'Refusing transaction: nonempty document table';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  PERFORM set_config('role', 'authenticated', true);
  IF auth.uid() IS DISTINCT FROM owner_id THEN
    RAISE EXCEPTION 'Owner identity simulation failed';
  END IF;
  INSERT INTO public.money_reboot_documents(user_id) VALUES(owner_id);
  SELECT count(*), max(revision) INTO n,rev
    FROM public.money_reboot_documents WHERE user_id=owner_id;
  IF n<>1 OR rev<>1 THEN RAISE EXCEPTION 'Owner INSERT or SELECT failed'; END IF;

  PERFORM set_config('request.jwt.claim.sub', stranger_id::text, true);
  SELECT count(*) INTO n FROM public.money_reboot_documents WHERE user_id=owner_id;
  IF n<>0 THEN RAISE EXCEPTION 'Stranger SELECT was allowed'; END IF;
  UPDATE public.money_reboot_documents SET payload=payload WHERE user_id=owner_id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'Stranger UPDATE was allowed'; END IF;
  DELETE FROM public.money_reboot_documents WHERE user_id=owner_id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'Stranger DELETE was allowed'; END IF;

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, true);
  UPDATE public.money_reboot_documents SET payload=payload WHERE user_id=owner_id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Owner UPDATE failed'; END IF;
  SELECT revision INTO rev FROM public.money_reboot_documents WHERE user_id=owner_id;
  IF rev<>2 THEN RAISE EXCEPTION 'Revision bump failed'; END IF;
  DELETE FROM public.money_reboot_documents WHERE user_id=owner_id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Owner DELETE failed'; END IF;

  PERFORM set_config('request.jwt.claim.sub', stranger_id::text, true);
  BEGIN
    INSERT INTO public.money_reboot_documents(user_id) VALUES(owner_id);
  EXCEPTION WHEN insufficient_privilege THEN
    denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Stranger forged INSERT was allowed'; END IF;
  RAISE NOTICE 'PASS: owner CRUD, outsider CRUD blocked, revisions enforced';
END $test$;
ROLLBACK;
-- Confirm 0 records with a separate SELECT after this transaction if rerunning.
