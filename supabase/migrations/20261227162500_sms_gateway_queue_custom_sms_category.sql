-- Allow Quick SMS page rows in the gateway queue
alter table public.sms_gateway_queue drop constraint if exists sms_gateway_queue_category_check;
alter table public.sms_gateway_queue add constraint sms_gateway_queue_category_check
  check (category = any (array['broadcast'::text,'checkup'::text,'blood_request'::text,'otp'::text,'manual'::text,'custom_sms'::text]));
