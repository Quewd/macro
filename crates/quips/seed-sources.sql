-- Source feeds for Quips: labelled public posts of well-known accounts, read from
-- free, official feeds (YouTube channel feeds, Bluesky's public API, RSS).
-- Generated from 08_DOCS/proof/quips-feeds/sources.tsv (each feed checked live).
-- X accounts are listed but off: reading X needs its paid API and Eric's yes.
-- Run by hand after the migration; safe to run again (nothing is duplicated):
--   psql "$DATABASE_URL" -f crates/quips/seed-sources.sql
\set ON_ERROR_STOP on
BEGIN;

CREATE TEMP TABLE seed_source (
  handle TEXT, person_name TEXT, platform TEXT, topic TEXT,
  home_url TEXT, feed_ref TEXT, bio TEXT, enabled BOOLEAN
) ON COMMIT DROP;

INSERT INTO seed_source VALUES
  ('feed_elonmusk', 'Elon Musk', 'x', 'tech_ai', 'https://x.com/elonmusk', 'elonmusk', 'Public posts by Elon Musk from X. Not run by Elon Musk.', false),
  ('feed_sama', 'Sam Altman', 'rss', 'tech_ai', 'https://blog.samaltman.com', 'https://blog.samaltman.com/posts.atom', 'Public posts by Sam Altman from their site. Not run by Sam Altman.', true),
  ('feed_mkbhd', 'Marques Brownlee', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ', 'UCBJycsmduvYEL83R_U4JriQ', 'Public posts by Marques Brownlee from YouTube. Not run by Marques Brownlee.', true),
  ('feed_lexfridman', 'Lex Fridman', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCSHZKyawb77ixDdsGog4iWA', 'UCSHZKyawb77ixDdsGog4iWA', 'Public posts by Lex Fridman from YouTube. Not run by Lex Fridman.', true),
  ('feed_openai', 'OpenAI', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCXZCJLdBC09xxGZ6gcdrc6A', 'UCXZCJLdBC09xxGZ6gcdrc6A', 'Public posts by OpenAI from YouTube. Not run by OpenAI.', true),
  ('feed_anthropic', 'Anthropic', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCrDwWp7EBBv4NwvScIpBDOA', 'UCrDwWp7EBBv4NwvScIpBDOA', 'Public posts by Anthropic from YouTube. Not run by Anthropic.', true),
  ('feed_nvidia', 'NVIDIA', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCHuiy8bXnmK5nisYHUd1J5g', 'UCHuiy8bXnmK5nisYHUd1J5g', 'Public posts by NVIDIA from YouTube. Not run by NVIDIA.', true),
  ('feed_deepmind', 'Google DeepMind', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCP7jMXSY2xbc3KCAE0MHQ-A', 'UCP7jMXSY2xbc3KCAE0MHQ-A', 'Public posts by Google DeepMind from YouTube. Not run by Google DeepMind.', true),
  ('feed_karpathy', 'Andrej Karpathy', 'rss', 'tech_ai', 'https://karpathy.bearblog.dev', 'https://karpathy.bearblog.dev/feed/', 'Public posts by Andrej Karpathy from their site. Not run by Andrej Karpathy.', true),
  ('feed_linustech', 'Linus Tech Tips', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCXuqSBlHAE6Xw-yeJA0Tunw', 'UCXuqSBlHAE6Xw-yeJA0Tunw', 'Public posts by Linus Tech Tips from YouTube. Not run by Linus Tech Tips.', true),
  ('feed_billgates', 'Bill Gates', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCnEiGCE13SUI7ZvojTAVBKw', 'UCnEiGCE13SUI7ZvojTAVBKw', 'Public posts by Bill Gates from YouTube. Not run by Bill Gates.', true),
  ('feed_fireship', 'Fireship', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCsBjURrPoezykLs9EqgamOA', 'UCsBjURrPoezykLs9EqgamOA', 'Public posts by Fireship from YouTube. Not run by Fireship.', true),
  ('feed_veritasium', 'Veritasium', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCHnyfMqiRRG1u-2MsSQLbXA', 'UCHnyfMqiRRG1u-2MsSQLbXA', 'Public posts by Veritasium from YouTube. Not run by Veritasium.', true),
  ('feed_mrwhosetheboss', 'Mrwhosetheboss', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCMiJRAwDNSNzuYeN2uWa0pA', 'UCMiJRAwDNSNzuYeN2uWa0pA', 'Public posts by Mrwhosetheboss from YouTube. Not run by Mrwhosetheboss.', true),
  ('feed_ijustine', 'iJustine', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCey_c7U86mJGz1VJWH5CYPA', 'UCey_c7U86mJGz1VJWH5CYPA', 'Public posts by iJustine from YouTube. Not run by iJustine.', true),
  ('feed_unboxtherapy', 'Unbox Therapy', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCsTcErHg8oDvUnTzoqsYeNw', 'UCsTcErHg8oDvUnTzoqsYeNw', 'Public posts by Unbox Therapy from YouTube. Not run by Unbox Therapy.', true),
  ('feed_microsoft', 'Microsoft', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCFtEEv80fQVKkD4h1PF-Xqw', 'UCFtEEv80fQVKkD4h1PF-Xqw', 'Public posts by Microsoft from YouTube. Not run by Microsoft.', true),
  ('feed_apple', 'Apple', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCE_M8A5yxnLfW0KghEeajjw', 'UCE_M8A5yxnLfW0KghEeajjw', 'Public posts by Apple from YouTube. Not run by Apple.', true),
  ('feed_google', 'Google', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCK8sQmJBp8GCxrOtXWBpyEA', 'UCK8sQmJBp8GCxrOtXWBpyEA', 'Public posts by Google from YouTube. Not run by Google.', true),
  ('feed_tesla', 'Tesla', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UC5WjFrtBdufl6CZojX3D8dQ', 'UC5WjFrtBdufl6CZojX3D8dQ', 'Public posts by Tesla from YouTube. Not run by Tesla.', true),
  ('feed_spacex', 'SpaceX', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCtI0Hodo5o5dUb67FeUjDeA', 'UCtI0Hodo5o5dUb67FeUjDeA', 'Public posts by SpaceX from YouTube. Not run by SpaceX.', true),
  ('feed_nasa', 'NASA', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCLA_DiR1FfKNvjuUpBHmylQ', 'UCLA_DiR1FfKNvjuUpBHmylQ', 'Public posts by NASA from YouTube. Not run by NASA.', true),
  ('feed_twominutepaper', 'Two Minute Papers', 'youtube', 'tech_ai', 'https://www.youtube.com/channel/UCbfYPyITQ-7l4upoX8nvctg', 'UCbfYPyITQ-7l4upoX8nvctg', 'Public posts by Two Minute Papers from YouTube. Not run by Two Minute Papers.', true),
  ('feed_mcuban', 'Mark Cuban', 'bluesky', 'tech_ai', 'https://bsky.app/profile/mcuban.bsky.social', 'mcuban.bsky.social', 'Public posts by Mark Cuban from Bluesky. Not run by Mark Cuban.', true),
  ('feed_apnews', 'Associated Press', 'youtube', 'news', 'https://www.youtube.com/channel/UC52X5wxOL_s5yw0dQk7NtgA', 'UC52X5wxOL_s5yw0dQk7NtgA', 'Public posts by Associated Press from YouTube. Not run by Associated Press.', true),
  ('feed_reuters', 'Reuters', 'youtube', 'news', 'https://www.youtube.com/channel/UChqUTb7kYRX8-EiaN3XFrSQ', 'UChqUTb7kYRX8-EiaN3XFrSQ', 'Public posts by Reuters from YouTube. Not run by Reuters.', true),
  ('feed_bbcnews', 'BBC News', 'youtube', 'news', 'https://www.youtube.com/channel/UC16niRr50-MSBwiO3YDb3RA', 'UC16niRr50-MSBwiO3YDb3RA', 'Public posts by BBC News from YouTube. Not run by BBC News.', true),
  ('feed_nytimes', 'The New York Times', 'youtube', 'news', 'https://www.youtube.com/channel/UCqnbDFdCpuN8CMEg0VuEBqA', 'UCqnbDFdCpuN8CMEg0VuEBqA', 'Public posts by The New York Times from YouTube. Not run by The New York Times.', true),
  ('feed_cnn', 'CNN', 'youtube', 'news', 'https://www.youtube.com/channel/UCupvZG-5ko_eiXAupbDfxWw', 'UCupvZG-5ko_eiXAupbDfxWw', 'Public posts by CNN from YouTube. Not run by CNN.', true),
  ('feed_foxnews', 'Fox News', 'youtube', 'news', 'https://www.youtube.com/channel/UCXIJgqnII2ZOINSWNOGFThA', 'UCXIJgqnII2ZOINSWNOGFThA', 'Public posts by Fox News from YouTube. Not run by Fox News.', true),
  ('feed_nbcnews', 'NBC News', 'youtube', 'news', 'https://www.youtube.com/channel/UCeY0bbntWzzVIaj2z3QigXg', 'UCeY0bbntWzzVIaj2z3QigXg', 'Public posts by NBC News from YouTube. Not run by NBC News.', true),
  ('feed_abcnews', 'ABC News', 'youtube', 'news', 'https://www.youtube.com/channel/UCBi2mrWuNuyYy4gbM6fU18Q', 'UCBi2mrWuNuyYy4gbM6fU18Q', 'Public posts by ABC News from YouTube. Not run by ABC News.', true),
  ('feed_cbsnews', 'CBS News', 'youtube', 'news', 'https://www.youtube.com/channel/UC8p1vwvWtl6T73JiExfWs1g', 'UC8p1vwvWtl6T73JiExfWs1g', 'Public posts by CBS News from YouTube. Not run by CBS News.', true),
  ('feed_wsj', 'The Wall Street Journal', 'youtube', 'news', 'https://www.youtube.com/channel/UCK7tptUDHh-RYDsdxO1-5QQ', 'UCK7tptUDHh-RYDsdxO1-5QQ', 'Public posts by The Wall Street Journal from YouTube. Not run by The Wall Street Journal.', true),
  ('feed_bloomberg', 'Bloomberg', 'youtube', 'news', 'https://www.youtube.com/channel/UCIALMKvObZNtJ6AmdCLP7Lg', 'UCIALMKvObZNtJ6AmdCLP7Lg', 'Public posts by Bloomberg from YouTube. Not run by Bloomberg.', true),
  ('feed_cnbc', 'CNBC', 'youtube', 'news', 'https://www.youtube.com/channel/UCvJJ_dzjViJCoLf5uKUTwoA', 'UCvJJ_dzjViJCoLf5uKUTwoA', 'Public posts by CNBC from YouTube. Not run by CNBC.', true),
  ('feed_guardian', 'The Guardian', 'youtube', 'news', 'https://www.youtube.com/channel/UCIRYBXDze5krPDzAEOxFGVA', 'UCIRYBXDze5krPDzAEOxFGVA', 'Public posts by The Guardian from YouTube. Not run by The Guardian.', true),
  ('feed_washpost', 'The Washington Post', 'youtube', 'news', 'https://www.youtube.com/channel/UCHd62-u_v4DvJ8TCFtpi4GA', 'UCHd62-u_v4DvJ8TCFtpi4GA', 'Public posts by The Washington Post from YouTube. Not run by The Washington Post.', true),
  ('feed_aljazeera', 'Al Jazeera English', 'youtube', 'news', 'https://www.youtube.com/channel/UCNye-wNBqNL5ZzHSJj3l8Bg', 'UCNye-wNBqNL5ZzHSJj3l8Bg', 'Public posts by Al Jazeera English from YouTube. Not run by Al Jazeera English.', true),
  ('feed_skynews', 'Sky News', 'youtube', 'news', 'https://www.youtube.com/channel/UCoMdktPbSTixAyNGwb-UYkQ', 'UCoMdktPbSTixAyNGwb-UYkQ', 'Public posts by Sky News from YouTube. Not run by Sky News.', true),
  ('feed_economist', 'The Economist', 'youtube', 'news', 'https://www.youtube.com/channel/UC0p5jTq6Xx_DosDFxVXnWaQ', 'UC0p5jTq6Xx_DosDFxVXnWaQ', 'Public posts by The Economist from YouTube. Not run by The Economist.', true),
  ('feed_time', 'TIME', 'youtube', 'news', 'https://www.youtube.com/channel/UC8Su5vZCXWRag13H53zWVwA', 'UC8Su5vZCXWRag13H53zWVwA', 'Public posts by TIME from YouTube. Not run by TIME.', true),
  ('feed_npr', 'NPR', 'rss', 'news', 'https://www.npr.org', 'https://feeds.npr.org/1001/rss.xml', 'Public posts by NPR from their site. Not run by NPR.', true),
  ('feed_politico', 'Politico', 'youtube', 'news', 'https://www.youtube.com/channel/UCgjtvMmHXbutALaw9XzRkAg', 'UCgjtvMmHXbutALaw9XzRkAg', 'Public posts by Politico from YouTube. Not run by Politico.', true),
  ('feed_mrbeast', 'MrBeast', 'youtube', 'creators', 'https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA', 'UCX6OQ3DkcsbYNE6H8uQQuVA', 'Public posts by MrBeast from YouTube. Not run by MrBeast.', true),
  ('feed_caseyneistat', 'Casey Neistat', 'youtube', 'creators', 'https://www.youtube.com/channel/UCtinbF-Q-fVthA0qrFQTgXQ', 'UCtinbF-Q-fVthA0qrFQTgXQ', 'Public posts by Casey Neistat from YouTube. Not run by Casey Neistat.', true),
  ('feed_daviddobrik', 'David Dobrik', 'youtube', 'creators', 'https://www.youtube.com/channel/UCmh5gdwCx6lN7gEC20leNVA', 'UCmh5gdwCx6lN7gEC20leNVA', 'Public posts by David Dobrik from YouTube. Not run by David Dobrik.', true),
  ('feed_emmachamberlain', 'Emma Chamberlain', 'x', 'creators', 'https://x.com/emmachamberlain', 'emmachamberlain', 'Public posts by Emma Chamberlain from X. Not run by Emma Chamberlain.', false),
  ('feed_ludwig', 'Ludwig Ahgren', 'youtube', 'creators', 'https://www.youtube.com/channel/UCrPseYLGpNygVi34QpGNqpA', 'UCrPseYLGpNygVi34QpGNqpA', 'Public posts by Ludwig Ahgren from YouTube. Not run by Ludwig Ahgren.', true),
  ('feed_pewdiepie', 'PewDiePie', 'youtube', 'creators', 'https://www.youtube.com/channel/UC-lHJZR3Gqxm24_Vd_AJ5Yw', 'UC-lHJZR3Gqxm24_Vd_AJ5Yw', 'Public posts by PewDiePie from YouTube. Not run by PewDiePie.', true),
  ('feed_loganpaul', 'Logan Paul', 'youtube', 'creators', 'https://www.youtube.com/channel/UCG8rbF3g2AMX70yOd8vqIZg', 'UCG8rbF3g2AMX70yOd8vqIZg', 'Public posts by Logan Paul from YouTube. Not run by Logan Paul.', true),
  ('feed_ksi', 'KSI', 'youtube', 'creators', 'https://www.youtube.com/channel/UCGmnsW623G1r-Chmo5RB4Yw', 'UCGmnsW623G1r-Chmo5RB4Yw', 'Public posts by KSI from YouTube. Not run by KSI.', true),
  ('feed_markrober', 'Mark Rober', 'youtube', 'creators', 'https://www.youtube.com/channel/UCY1kMZp36IQSyNx_9h4mpCg', 'UCY1kMZp36IQSyNx_9h4mpCg', 'Public posts by Mark Rober from YouTube. Not run by Mark Rober.', true),
  ('feed_dudeperfect', 'Dude Perfect', 'youtube', 'creators', 'https://www.youtube.com/channel/UCRijo3ddMTht_IHyNSNXpNQ', 'UCRijo3ddMTht_IHyNSNXpNQ', 'Public posts by Dude Perfect from YouTube. Not run by Dude Perfect.', true),
  ('feed_kaicenat', 'Kai Cenat', 'youtube', 'creators', 'https://www.youtube.com/channel/UCoEmptob-eEGKk18c2VplJg', 'UCoEmptob-eEGKk18c2VplJg', 'Public posts by Kai Cenat from YouTube. Not run by Kai Cenat.', true),
  ('feed_ishowspeed', 'IShowSpeed', 'youtube', 'creators', 'https://www.youtube.com/channel/UCWsDFcIhY2DBi3GB5uykGXA', 'UCWsDFcIhY2DBi3GB5uykGXA', 'Public posts by IShowSpeed from YouTube. Not run by IShowSpeed.', true),
  ('feed_zachking', 'Zach King', 'youtube', 'creators', 'https://www.youtube.com/channel/UCq8DICunczvLuJJq414110A', 'UCq8DICunczvLuJJq414110A', 'Public posts by Zach King from YouTube. Not run by Zach King.', true),
  ('feed_lillysingh', 'Lilly Singh', 'youtube', 'creators', 'https://www.youtube.com/channel/UCfm4y4rHF5HGrSr-qbvOwOg', 'UCfm4y4rHF5HGrSr-qbvOwOg', 'Public posts by Lilly Singh from YouTube. Not run by Lilly Singh.', true),
  ('feed_rhettandlink', 'Rhett & Link', 'youtube', 'creators', 'https://www.youtube.com/channel/UC4PooiX37Pld1T8J5SYT-SQ', 'UC4PooiX37Pld1T8J5SYT-SQ', 'Public posts by Rhett & Link from YouTube. Not run by Rhett & Link.', true),
  ('feed_ryantrahan', 'Ryan Trahan', 'youtube', 'creators', 'https://www.youtube.com/channel/UCnmGIkw-KdI0W5siakKPKog', 'UCnmGIkw-KdI0W5siakKPKog', 'Public posts by Ryan Trahan from YouTube. Not run by Ryan Trahan.', true),
  ('feed_michellekhare', 'Michelle Khare', 'youtube', 'creators', 'https://www.youtube.com/channel/UCGGZ_POGmIWG1pQXTDzQv-g', 'UCGGZ_POGmIWG1pQXTDzQv-g', 'Public posts by Michelle Khare from YouTube. Not run by Michelle Khare.', true),
  ('feed_jakepaul', 'Jake Paul', 'youtube', 'creators', 'https://www.youtube.com/channel/UCcgVECVN4OKV6DH1jLkqmcA', 'UCcgVECVN4OKV6DH1jLkqmcA', 'Public posts by Jake Paul from YouTube. Not run by Jake Paul.', true),
  ('feed_gordonramsay', 'Gordon Ramsay', 'youtube', 'creators', 'https://www.youtube.com/channel/UCIEv3lZ_tNXHzL3ox-_uUGQ', 'UCIEv3lZ_tNXHzL3ox-_uUGQ', 'Public posts by Gordon Ramsay from YouTube. Not run by Gordon Ramsay.', true),
  ('feed_joerogan', 'Joe Rogan', 'youtube', 'creators', 'https://www.youtube.com/channel/UCzQUP1qoWDoEbmsQxvdjxgQ', 'UCzQUP1qoWDoEbmsQxvdjxgQ', 'Public posts by Joe Rogan from YouTube. Not run by Joe Rogan.', true),
  ('feed_ninja', 'Ninja', 'youtube', 'creators', 'https://www.youtube.com/channel/UCAW-NpUFkMyCNrvRSSGIvDQ', 'UCAW-NpUFkMyCNrvRSSGIvDQ', 'Public posts by Ninja from YouTube. Not run by Ninja.', true),
  ('feed_pokimane', 'Pokimane', 'youtube', 'creators', 'https://www.youtube.com/channel/UChXKjLEzAB1K7EZQey7Fm1Q', 'UChXKjLEzAB1K7EZQey7Fm1Q', 'Public posts by Pokimane from YouTube. Not run by Pokimane.', true),
  ('feed_airrack', 'Airrack', 'youtube', 'creators', 'https://www.youtube.com/channel/UCyps-v4WNjWDnYRKmZ4BUGw', 'UCyps-v4WNjWDnYRKmZ4BUGw', 'Public posts by Airrack from YouTube. Not run by Airrack.', true),
  ('feed_taylorswift', 'Taylor Swift', 'x', 'music', 'https://x.com/taylorswift13', 'taylorswift13', 'Public posts by Taylor Swift from X. Not run by Taylor Swift.', false),
  ('feed_billieeilish', 'Billie Eilish', 'youtube', 'music', 'https://www.youtube.com/channel/UCiGm_E4ZwYSHV3bcW1pnSeQ', 'UCiGm_E4ZwYSHV3bcW1pnSeQ', 'Public posts by Billie Eilish from YouTube. Not run by Billie Eilish.', true),
  ('feed_drake', 'Drake', 'youtube', 'music', 'https://www.youtube.com/channel/UCByOQJjav0CUDwxCk-jVNRQ', 'UCByOQJjav0CUDwxCk-jVNRQ', 'Public posts by Drake from YouTube. Not run by Drake.', true),
  ('feed_madisonbeer', 'Madison Beer', 'youtube', 'music', 'https://www.youtube.com/channel/UC7zjjW_bvcVsPcBiqUPJf1w', 'UC7zjjW_bvcVsPcBiqUPJf1w', 'Public posts by Madison Beer from YouTube. Not run by Madison Beer.', true),
  ('feed_arianagrande', 'Ariana Grande', 'youtube', 'music', 'https://www.youtube.com/channel/UC9CoOnJkIBMdeijd9qYoT_g', 'UC9CoOnJkIBMdeijd9qYoT_g', 'Public posts by Ariana Grande from YouTube. Not run by Ariana Grande.', true),
  ('feed_justinbieber', 'Justin Bieber', 'youtube', 'music', 'https://www.youtube.com/channel/UCIwFjwMjI0y7PDBVEO9-bkQ', 'UCIwFjwMjI0y7PDBVEO9-bkQ', 'Public posts by Justin Bieber from YouTube. Not run by Justin Bieber.', true),
  ('feed_selenagomez', 'Selena Gomez', 'youtube', 'music', 'https://www.youtube.com/channel/UCPNxhDvTcytIdvwXWAm43cA', 'UCPNxhDvTcytIdvwXWAm43cA', 'Public posts by Selena Gomez from YouTube. Not run by Selena Gomez.', true),
  ('feed_edsheeran', 'Ed Sheeran', 'youtube', 'music', 'https://www.youtube.com/channel/UC0C-w0YjGpqDXGB8IHb662A', 'UC0C-w0YjGpqDXGB8IHb662A', 'Public posts by Ed Sheeran from YouTube. Not run by Ed Sheeran.', true),
  ('feed_theweeknd', 'The Weeknd', 'youtube', 'music', 'https://www.youtube.com/channel/UC0WP5P-ufpRfjbNrmOWwLBQ', 'UC0WP5P-ufpRfjbNrmOWwLBQ', 'Public posts by The Weeknd from YouTube. Not run by The Weeknd.', true),
  ('feed_dualipa', 'Dua Lipa', 'youtube', 'music', 'https://www.youtube.com/channel/UC-J-KZfRV8c13fOCkhXdLiQ', 'UC-J-KZfRV8c13fOCkhXdLiQ', 'Public posts by Dua Lipa from YouTube. Not run by Dua Lipa.', true),
  ('feed_oliviarodrigo', 'Olivia Rodrigo', 'youtube', 'music', 'https://www.youtube.com/channel/UCy3zgWom-5AGypGX_FVTKpg', 'UCy3zgWom-5AGypGX_FVTKpg', 'Public posts by Olivia Rodrigo from YouTube. Not run by Olivia Rodrigo.', true),
  ('feed_sabrina', 'Sabrina Carpenter', 'youtube', 'music', 'https://www.youtube.com/channel/UCPKWE1H6xhxwPlqUlKgHb_w', 'UCPKWE1H6xhxwPlqUlKgHb_w', 'Public posts by Sabrina Carpenter from YouTube. Not run by Sabrina Carpenter.', true),
  ('feed_postmalone', 'Post Malone', 'youtube', 'music', 'https://www.youtube.com/channel/UCeLHszkByNZtPKcaVXOCOQQ', 'UCeLHszkByNZtPKcaVXOCOQQ', 'Public posts by Post Malone from YouTube. Not run by Post Malone.', true),
  ('feed_ladygaga', 'Lady Gaga', 'youtube', 'music', 'https://www.youtube.com/channel/UCNL1ZadSjHpjm4q9j2sVtOA', 'UCNL1ZadSjHpjm4q9j2sVtOA', 'Public posts by Lady Gaga from YouTube. Not run by Lady Gaga.', true),
  ('feed_rihanna', 'Rihanna', 'x', 'music', 'https://x.com/rihanna', 'rihanna', 'Public posts by Rihanna from X. Not run by Rihanna.', false),
  ('feed_kendricklamar', 'Kendrick Lamar', 'x', 'music', 'https://x.com/kendricklamar', 'kendricklamar', 'Public posts by Kendrick Lamar from X. Not run by Kendrick Lamar.', false),
  ('feed_dojacat', 'Doja Cat', 'youtube', 'music', 'https://www.youtube.com/channel/UCzpl23pGTHVYqvKsgY0A-_w', 'UCzpl23pGTHVYqvKsgY0A-_w', 'Public posts by Doja Cat from YouTube. Not run by Doja Cat.', true),
  ('feed_realdonaldtrump', 'Donald Trump', 'x', 'politics', 'https://x.com/realDonaldTrump', 'realDonaldTrump', 'Public posts by Donald Trump from X. Not run by Donald Trump.', false),
  ('feed_barackobama', 'Barack Obama', 'bluesky', 'politics', 'https://bsky.app/profile/barackobama.bsky.social', 'barackobama.bsky.social', 'Public posts by Barack Obama from Bluesky. Not run by Barack Obama.', true),
  ('feed_aoc', 'Alexandria Ocasio-Cortez', 'youtube', 'politics', 'https://www.youtube.com/channel/UCElqfal0wzzpLsHlRuqZjaA', 'UCElqfal0wzzpLsHlRuqZjaA', 'Public posts by Alexandria Ocasio-Cortez from YouTube. Not run by Alexandria Ocasio-Cortez.', true),
  ('feed_berniesanders', 'Bernie Sanders', 'youtube', 'politics', 'https://www.youtube.com/channel/UCH1dpzjCEiGAt8CXkryhkZg', 'UCH1dpzjCEiGAt8CXkryhkZg', 'Public posts by Bernie Sanders from YouTube. Not run by Bernie Sanders.', true),
  ('feed_whitehouse', 'The White House', 'youtube', 'politics', 'https://www.youtube.com/channel/UCYxRlFDqcWM4y7FfpiAN3KQ', 'UCYxRlFDqcWM4y7FfpiAN3KQ', 'Public posts by The White House from YouTube. Not run by The White House.', true),
  ('feed_jdvance', 'JD Vance', 'x', 'politics', 'https://x.com/JDVance', 'JDVance', 'Public posts by JD Vance from X. Not run by JD Vance.', false),
  ('feed_narendramodi', 'Narendra Modi', 'youtube', 'politics', 'https://www.youtube.com/channel/UC1NF71EwP41VdjAU1iXdLkw', 'UC1NF71EwP41VdjAU1iXdLkw', 'Public posts by Narendra Modi from YouTube. Not run by Narendra Modi.', true),
  ('feed_macron', 'Emmanuel Macron', 'youtube', 'politics', 'https://www.youtube.com/channel/UCFqGa9uitcB-fWyNZK2xImw', 'UCFqGa9uitcB-fWyNZK2xImw', 'Public posts by Emmanuel Macron from YouTube. Not run by Emmanuel Macron.', true),
  ('feed_keirstarmer', 'Keir Starmer', 'youtube', 'politics', 'https://www.youtube.com/channel/UCclw_dv8UAQs86ZsRJ3H5jg', 'UCclw_dv8UAQs86ZsRJ3H5jg', 'Public posts by Keir Starmer from YouTube. Not run by Keir Starmer.', true),
  ('feed_gavinnewsom', 'Gavin Newsom', 'x', 'politics', 'https://x.com/GavinNewsom', 'GavinNewsom', 'Public posts by Gavin Newsom from X. Not run by Gavin Newsom.', false),
  ('feed_kamalaharris', 'Kamala Harris', 'bluesky', 'politics', 'https://bsky.app/profile/kamalaharris.com', 'kamalaharris.com', 'Public posts by Kamala Harris from Bluesky. Not run by Kamala Harris.', true),
  ('feed_joebiden', 'Joe Biden', 'youtube', 'politics', 'https://www.youtube.com/channel/UCWNpXitY8eJ-ku6M-v25MKw', 'UCWNpXitY8eJ-ku6M-v25MKw', 'Public posts by Joe Biden from YouTube. Not run by Joe Biden.', true),
  ('feed_petebuttigieg', 'Pete Buttigieg', 'bluesky', 'politics', 'https://bsky.app/profile/petebuttigieg.bsky.social', 'petebuttigieg.bsky.social', 'Public posts by Pete Buttigieg from Bluesky. Not run by Pete Buttigieg.', true),
  ('feed_tedcruz', 'Ted Cruz', 'youtube', 'politics', 'https://www.youtube.com/channel/UCOTZ-6H1rri1lSsj6IzhUyw', 'UCOTZ-6H1rri1lSsj6IzhUyw', 'Public posts by Ted Cruz from YouTube. Not run by Ted Cruz.', true),
  ('feed_shakira', 'Shakira', 'youtube', 'music', 'https://www.youtube.com/channel/UCYLNGLIzMhRTi6ZOLjAPSmw', 'UCYLNGLIzMhRTi6ZOLjAPSmw', 'Public posts by Shakira from YouTube. Not run by Shakira.', true),
  ('feed_georgetakei', 'George Takei', 'bluesky', 'creators', 'https://bsky.app/profile/georgetakei.bsky.social', 'georgetakei.bsky.social', 'Public posts by George Takei from Bluesky. Not run by George Takei.', true),
  ('feed_openai_news', 'OpenAI News', 'rss', 'tech_ai', 'https://openai.com/news', 'https://openai.com/news/rss.xml', 'Public posts by OpenAI News from their site. Not run by OpenAI News.', true),
  ('feed_google_ai', 'Google AI Blog', 'rss', 'tech_ai', 'https://blog.google/technology/ai/', 'https://blog.google/technology/ai/rss/', 'Public posts by Google AI Blog from their site. Not run by Google AI Blog.', true),
  ('feed_deepmind_blog', 'Google DeepMind Blog', 'rss', 'tech_ai', 'https://deepmind.google/blog/', 'https://deepmind.google/blog/rss.xml', 'Public posts by Google DeepMind Blog from their site. Not run by Google DeepMind Blog.', true),
  ('feed_hf_blog', 'Hugging Face Blog', 'rss', 'tech_ai', 'https://huggingface.co/blog', 'https://huggingface.co/blog/feed.xml', 'Public posts by Hugging Face Blog from their site. Not run by Hugging Face Blog.', true),
  ('feed_nvidia_blog', 'NVIDIA Blog', 'rss', 'tech_ai', 'https://blogs.nvidia.com', 'https://blogs.nvidia.com/feed/', 'Public posts by NVIDIA Blog from their site. Not run by NVIDIA Blog.', true),
  ('feed_arxiv_csai', 'arXiv cs.AI', 'rss', 'tech_ai', 'https://arxiv.org/list/cs.AI/recent', 'https://rss.arxiv.org/rss/cs.AI', 'Public posts by arXiv cs.AI from their site. Not run by arXiv cs.AI.', true),
  ('feed_verge_ai', 'The Verge AI', 'rss', 'news', 'https://www.theverge.com/ai-artificial-intelligence', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 'Public posts by The Verge AI from their site. Not run by The Verge AI.', true),
  ('feed_techcrunch_ai', 'TechCrunch AI', 'rss', 'news', 'https://techcrunch.com/category/artificial-intelligence/', 'https://techcrunch.com/category/artificial-intelligence/feed/', 'Public posts by TechCrunch AI from their site. Not run by TechCrunch AI.', true),
  ('feed_ars_ai', 'Ars Technica AI', 'rss', 'news', 'https://arstechnica.com/ai/', 'https://arstechnica.com/ai/feed/', 'Public posts by Ars Technica AI from their site. Not run by Ars Technica AI.', true),
  ('feed_mittr_ai', 'MIT Technology Review AI', 'rss', 'news', 'https://www.technologyreview.com/topic/artificial-intelligence/', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', 'Public posts by MIT Technology Review AI from their site. Not run by MIT Technology Review AI.', true),
  ('feed_wired_ai', 'WIRED AI', 'rss', 'news', 'https://www.wired.com/tag/ai/', 'https://www.wired.com/feed/tag/ai/latest/rss', 'Public posts by WIRED AI from their site. Not run by WIRED AI.', true),
  ('feed_google_research', 'Google Research Blog', 'rss', 'tech_ai', 'https://research.google/blog/', 'https://research.google/blog/rss/', 'Public posts by Google Research Blog from their site. Not run by Google Research Blog.', true),
  ('feed_aws_ml_blog', 'AWS Machine Learning Blog', 'rss', 'tech_ai', 'https://aws.amazon.com/blogs/machine-learning/', 'https://aws.amazon.com/blogs/machine-learning/feed/', 'Public posts by AWS Machine Learning Blog from their site. Not run by AWS Machine Learning Blog.', true),
  ('feed_ms_blog', 'Official Microsoft Blog', 'rss', 'tech_ai', 'https://blogs.microsoft.com', 'https://blogs.microsoft.com/feed/', 'Public posts by Official Microsoft Blog from their site. Not run by Official Microsoft Blog.', true),
  ('feed_meta_ai_eng', 'Meta AI Research (Engineering at Meta)', 'rss', 'tech_ai', 'https://engineering.fb.com/category/ai-research/', 'https://engineering.fb.com/category/ai-research/feed/', 'Public posts by Meta AI Research (Engineering at Meta) from their site. Not run by Meta AI Research (Engineering at Meta).', true);

-- UUIDv7 ids from the clock, as seed-official.sql makes them.
INSERT INTO quip_profile (id, user_id, handle, kind, bio)
SELECT (lpad(to_hex((extract(epoch FROM clock_timestamp()) * 1000)::bigint), 12, '0')
        || '7' || substr(md5(random()::text), 1, 3) || '8' || substr(md5(random()::text), 1, 15))::uuid,
       NULL, s.handle, 'source', s.bio
FROM seed_source s
ON CONFLICT (handle) DO NOTHING;

INSERT INTO quip_source (profile_id, person_name, platform, topic, home_url, feed_ref, enabled)
SELECT p.id, s.person_name, s.platform, s.topic, s.home_url, s.feed_ref, s.enabled
FROM seed_source s
JOIN quip_profile p ON p.handle = s.handle AND p.kind = 'source'
ON CONFLICT (profile_id) DO UPDATE SET
  person_name = EXCLUDED.person_name, topic = EXCLUDED.topic, home_url = EXCLUDED.home_url;

COMMIT;
