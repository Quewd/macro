-- Whether Google currently notifies each Gmail inbox, and when its upkeep is
-- due. An inbox without a row is due for both. No row and no expires_at both
-- mean live updates are off, so the inbox is polled.
CREATE TABLE public.email_gmail_watches (
    link_id uuid PRIMARY KEY REFERENCES public.email_links (id) ON DELETE CASCADE,
    -- When the registered watch lapses; NULL after a refused registration.
    expires_at timestamptz,
    -- Why the last registration was refused; NULL once one succeeds.
    last_error text,
    next_registration_at timestamptz NOT NULL DEFAULT now(),
    next_poll_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
