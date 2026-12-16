-- Memory made while its research could still read connected mail and calendars.
-- Every row that exists now may hold some, and so may rows written by the
-- release this migration replaces, so the default is true. The code that
-- writes memory without mail says so on each write.
--
-- Such rows are shown to their owner only, are not used to make new memory,
-- and are removed when the owner disconnects an inbox.
ALTER TABLE memory_profile ADD COLUMN may_hold_mail BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE memory_activity ADD COLUMN may_hold_mail BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE memory_refresh_piece ADD COLUMN may_hold_mail BOOLEAN NOT NULL DEFAULT TRUE;
