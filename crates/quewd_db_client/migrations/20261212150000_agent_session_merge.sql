-- Past chats on the same topic, merged into the most recent one. A merged chat
-- is archived, never deleted; this row links it to the chat it went into and
-- lets one action put it back.
SET LOCAL lock_timeout = '5s';

CREATE TABLE agent_session_merge (
    id UUID PRIMARY KEY,
    survivor_id UUID NOT NULL REFERENCES agent_session (id) ON DELETE CASCADE,
    merged_id UUID NOT NULL REFERENCES agent_session (id) ON DELETE CASCADE,
    -- What the merged chat covered, for the surviving chat's agent.
    summary TEXT NOT NULL,
    merged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- When the surviving chat's agent was given the summary.
    delivered_at TIMESTAMPTZ,
    -- When a person put the merged chat back. Kept, so it is never merged again.
    undone_at TIMESTAMPTZ,
    CONSTRAINT agent_session_merge_not_itself CHECK (survivor_id <> merged_id)
);

-- A chat is merged into at most one other chat at a time.
CREATE UNIQUE INDEX agent_session_merge_live_merged_idx
    ON agent_session_merge (merged_id) WHERE undone_at IS NULL;
CREATE INDEX agent_session_merge_merged_idx ON agent_session_merge (merged_id);
CREATE INDEX agent_session_merge_survivor_idx ON agent_session_merge (survivor_id, merged_at);

-- The activity a chat was last compared with the owner's other chats at: it is
-- compared again only after it changes.
CREATE TABLE agent_session_merge_judgement (
    agent_session_id UUID PRIMARY KEY REFERENCES agent_session (id) ON DELETE CASCADE,
    judged_modified_at TIMESTAMPTZ NOT NULL
);

-- Everyone who can open a chat, as one comparable value: its link and team
-- sharing, every grant, and the people following it. Two chats are merged, or
-- found from one another, only when these are equal.
CREATE FUNCTION agent_session_audience(session_id UUID) RETURNS TEXT
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_array(
        (
            SELECT jsonb_build_array(
                COALESCE(permission."linkShare"::text, 'NONE'),
                permission."linkShareAccessLevel"::text,
                permission.team_share_access_level::text
            )
            FROM agent_session session
            LEFT JOIN "SharePermission" permission ON permission.id = session.share_permission_id
            WHERE session.id = $1
        ),
        (
            SELECT jsonb_agg(
                jsonb_build_array(
                    access.source_type::text,
                    access.source_id,
                    access.access_level::text,
                    access.granted_from_project_id
                )
                ORDER BY access.source_type::text, access.source_id,
                    access.granted_from_project_id, access.access_level::text
            )
            FROM entity_access access
            WHERE access.entity_id = $1 AND access.entity_type = 'agent_session'
        ),
        (
            SELECT jsonb_agg(follower.user_id ORDER BY follower.user_id)
            FROM agent_session_follower follower
            JOIN agent_session session ON session.id = follower.agent_session_id
            WHERE follower.agent_session_id = $1 AND follower.user_id <> session.owner_id
        )
    )::text
$$;
