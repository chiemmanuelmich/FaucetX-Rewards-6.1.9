BEGIN;
SELECT plan(1);
SET LOCAL ROLE postgres;

INSERT INTO auth.users (id) VALUES
  ('00000000-0000-0000-0000-000000009981'),
  ('00000000-0000-0000-0000-000000009982');
INSERT INTO public.profiles (id, telegram_id) VALUES
  ('00000000-0000-0000-0000-000000009981', 99881),
  ('00000000-0000-0000-0000-000000009982', 99882);
INSERT INTO public.advertisers (user_id, wallet_balance, status)
VALUES ('00000000-0000-0000-0000-000000009981', 0.8, 'active');
INSERT INTO public.admin_users (user_id, role)
VALUES ('00000000-0000-0000-0000-000000009982', 'admin');
UPDATE public.platform_settings
SET surf_ad_enabled = true,
  surf_ad_minimum_cpc_usd = 0.02,
    surf_ad_platform_charge_usd = 0.01,
    surf_ad_geography_surcharge_usd = 0.02,
    surf_ad_minimum_budget_usd = 0.01,
    surf_ad_viewing_time_required = true,
    surf_ad_view_time_presets = ARRAY[1, 5, 10],
    surf_ad_max_view_seconds = 60,
    exchange_rate_fcx_usd = 0.001
WHERE id = 1;

SET LOCAL ROLE service_role;
SET LOCAL request.jwt.claim.role = 'service_role';

SELECT lives_ok(
  $test$
DO $body$
DECLARE
  v_wizard jsonb;
  v_result jsonb;
  v_task_id uuid;
  v_session_id uuid;
  v_token_hash text := repeat('a', 64);
  v_reward numeric;
  v_balance numeric;
BEGIN
  v_wizard := public.start_telegram_surf_ad_wizard(
    '00000000-0000-0000-0000-000000009981', 99881
  );
  v_result := public.save_telegram_surf_ad_wizard(
    '00000000-0000-0000-0000-000000009981', 99881,
    (v_wizard->>'wizard_id')::uuid, 0, 'review',
    jsonb_build_object(
      'title', 'Surf lifecycle test',
      'description', 'Visit the test advertiser website.',
      'destination_url', 'https://example.com/surf',
      'viewing_mode', 'iframe',
      'cpc_usd', 0.1,
      'budget_usd', 0.24,
      'countries', jsonb_build_array('US'),
      'max_completions', 4,
      'viewing_duration_seconds', 1,
      'vpn_exclusion_requested', false
    )
  );
  IF v_result->>'success' <> 'true' THEN
    RAISE EXCEPTION 'Surf Ad wizard draft could not be saved: %', v_result;
  END IF;

  v_result := public.submit_telegram_surf_ad_wizard(
    '00000000-0000-0000-0000-000000009981', 99881,
    (v_wizard->>'wizard_id')::uuid
  );
  IF v_result->>'status' <> 'pending_approval' THEN
    RAISE EXCEPTION 'New Surf Ad did not enter pending approval: %', v_result;
  END IF;
  v_task_id := (v_result->>'task_id')::uuid;
  IF (SELECT status FROM public.sponsored_tasks WHERE id = v_task_id)
       <> 'pending_approval' THEN
    RAISE EXCEPTION 'New Surf Ad is not pending approval';
  END IF;

  v_result := public.telegram_surf_ad_next(
    '00000000-0000-0000-0000-000000009981', 99881, 'US', v_token_hash
  );
  IF v_result->>'success' <> 'false' THEN
    RAISE EXCEPTION 'Pending Surf Ad was available to earners: %', v_result;
  END IF;

  v_result := public.review_telegram_surf_ad(
    99882, v_task_id, 'approve', NULL
  );
  IF v_result->>'status' <> 'active' THEN
    RAISE EXCEPTION 'Surf Ad approval failed: %', v_result;
  END IF;
  IF (SELECT max_participants FROM public.sponsored_tasks WHERE id = v_task_id) <> 2 THEN
    RAISE EXCEPTION 'Initial Surf Ad capacity did not reflect the reserved budget';
  END IF;

  v_result := public.manage_telegram_surf_ad(
    '00000000-0000-0000-0000-000000009981', 99881, v_task_id,
    'fund', 0.24, NULL,
    format('surf-fund:%s:%s:%s', v_task_id, 99881, 1)
  );
  IF v_result->>'success' <> 'true'
     OR (SELECT max_participants FROM public.sponsored_tasks WHERE id = v_task_id) <> 4 THEN
    RAISE EXCEPTION 'Additional Surf Ad funding did not increase completion capacity';
  END IF;

  v_result := public.manage_telegram_surf_ad(
    '00000000-0000-0000-0000-000000009981', 99881, v_task_id,
    'fund', 0.24, NULL,
    format('surf-fund:%s:%s:%s', v_task_id, 99881, 2)
  );
  IF v_result->>'success' <> 'true'
     OR (SELECT max_participants FROM public.sponsored_tasks WHERE id = v_task_id) <> 4 THEN
    RAISE EXCEPTION 'Surf Ad funding exceeded the advertiser completion limit';
  END IF;

  v_result := public.telegram_surf_ad_next(
    '00000000-0000-0000-0000-000000009981', 99881, 'US', v_token_hash
  );
  IF v_result->>'success' <> 'true'
     OR v_result->>'viewing_mode' <> 'iframe' THEN
    RAISE EXCEPTION 'Approved Surf Ad was not discoverable in its saved mode: %', v_result;
  END IF;
  v_session_id := (v_result->>'session_id')::uuid;

  v_result := public.start_telegram_surf_ad_visit(v_token_hash, 'iframe');
  IF v_result->>'success' <> 'true' THEN
    RAISE EXCEPTION 'Authorized Surf Ad viewer session did not start: %', v_result;
  END IF;
  BEGIN
    PERFORM public.complete_telegram_surf_ad_visit(
      '00000000-0000-0000-0000-000000009981', 99881, v_session_id
    );
    RAISE EXCEPTION 'Surf Ad completed before the server-side viewing duration elapsed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Surf Ad completed before the server-side viewing duration elapsed' THEN
      RAISE;
    END IF;
  END;

  UPDATE public.telegram_surf_ad_visit_sessions
  SET started_at = now() - interval '2 seconds'
  WHERE id = v_session_id;
  v_result := public.complete_telegram_surf_ad_visit(
    '00000000-0000-0000-0000-000000009981', 99881, v_session_id
  );
  IF v_result->>'success' <> 'true' THEN
    RAISE EXCEPTION 'Eligible Surf Ad completion failed: %', v_result;
  END IF;
  v_reward := (v_result->>'reward_fcx')::numeric;
  SELECT earned_balance INTO v_balance FROM public.profiles
  WHERE id = '00000000-0000-0000-0000-000000009981';
  IF v_balance <> v_reward THEN
    RAISE EXCEPTION 'Surf Ad reward was not credited exactly once';
  END IF;

  v_result := public.complete_telegram_surf_ad_visit(
    '00000000-0000-0000-0000-000000009981', 99881, v_session_id
  );
  IF v_result->>'duplicate' <> 'true'
     OR (SELECT earned_balance FROM public.profiles
         WHERE id = '00000000-0000-0000-0000-000000009981') <> v_reward THEN
    RAISE EXCEPTION 'Duplicate Surf Ad completion credited another reward';
  END IF;

  v_result := public.manage_telegram_surf_ad(
    '00000000-0000-0000-0000-000000009981', 99881, v_task_id,
    'delete', NULL, NULL, NULL
  );
  IF (v_result->>'refunded_usd')::numeric <> 0.6
     OR (SELECT wallet_balance FROM public.advertisers
         WHERE user_id = '00000000-0000-0000-0000-000000009981') <> 0.68 THEN
    RAISE EXCEPTION 'Surf Ad deletion did not refund the unused budget exactly once';
  END IF;
END;
$body$;
  $test$,
  'Surf Ad campaign approval, funding, visit verification, reward, and refund are atomic'
);

SELECT * FROM finish();
ROLLBACK;
