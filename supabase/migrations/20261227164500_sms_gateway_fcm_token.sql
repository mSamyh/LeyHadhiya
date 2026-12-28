-- sms_gateway_fcm_token: nullable FCM registration token for lock-screen push wakeups
alter table public.sms_gateway_devices
  add column if not exists fcm_token text;
