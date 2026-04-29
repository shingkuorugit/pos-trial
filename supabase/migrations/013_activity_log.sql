-- Tracks staff login events for the activity feed
CREATE TABLE activity_log (
  id          uuid         DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     uuid         REFERENCES auth.users(id) ON DELETE SET NULL,
  user_name   text,
  user_email  text,
  role        text,
  action      text         NOT NULL DEFAULT 'login',
  logged_at   timestamptz  DEFAULT now()
);

ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can insert activity logs"
  ON activity_log FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated users can read activity logs"
  ON activity_log FOR SELECT TO authenticated USING (true);

CREATE INDEX activity_log_logged_at_idx ON activity_log (logged_at DESC);
