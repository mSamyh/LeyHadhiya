-- sms_gateway_device_charging: nullable charging state reported by gateway heartbeats
alter table public.sms_gateway_devices
  add column if not exists is_charging boolean;
