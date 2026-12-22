use super::*;

const YOUTUBE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <title>A Channel</title>
 <entry>
  <id>yt:video:abc123DEF45</id>
  <yt:videoId>abc123DEF45</yt:videoId>
  <title>Making a film &amp; a cake</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abc123DEF45"/>
  <published>2026-12-20T15:00:06+00:00</published>
  <updated>2026-12-21T01:00:00+00:00</updated>
  <media:group>
   <media:title>Making a film &amp; a cake</media:title>
   <media:thumbnail url="https://i2.ytimg.com/vi/abc123DEF45/hqdefault.jpg" width="480" height="360"/>
   <media:community>
    <media:starRating count="1500" average="5.00" min="1" max="5"/>
    <media:statistics views="123456"/>
   </media:community>
  </media:group>
 </entry>
</feed>"#;

const RSS: &str = r#"<?xml version="1.0"?>
<rss version="2.0"><channel><title>News</title>
<item><title><![CDATA[A new model ships]]></title><link>https://example.com/news/model</link>
<guid isPermaLink="false">news-1</guid><pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate>
<description>Text&nbsp;here</description></item>
<item><title>Plain http is skipped</title><link>http://example.com/insecure</link>
<pubDate>Mon, 21 Dec 2026 09:00:00 GMT</pubDate></item>
</channel></rss>"#;

const BLUESKY: &str = r#"{"feed":[
 {"post":{"uri":"at://did:plc:abc/app.bsky.feed.post/3kxyz","cid":"c","record":{"text":"Hello from Bluesky","createdAt":"2026-12-21T12:00:00.000Z"},"likeCount":42,"replyCount":7,"repostCount":3}},
 {"post":{"uri":"at://did:plc:other/app.bsky.feed.post/3kaaa","cid":"c","record":{"text":"someone else","createdAt":"2026-12-21T11:00:00.000Z"}},"reason":{"$type":"app.bsky.feed.defs#reasonRepost"}}
]}"#;

#[test]
fn reads_a_youtube_channel_feed() {
    let posts = parse_feed(YOUTUBE.as_bytes()).expect("parses");
    assert_eq!(posts.len(), 1);
    let p = &posts[0];
    assert_eq!(p.external_id, "abc123DEF45");
    assert_eq!(p.url, "https://www.youtube.com/watch?v=abc123DEF45");
    assert_eq!(p.title.as_deref(), Some("Making a film & a cake"));
    assert_eq!(
        p.preview_image_url.as_deref(),
        Some("https://i2.ytimg.com/vi/abc123DEF45/hqdefault.jpg")
    );
    assert_eq!(p.views, Some(123_456));
    assert_eq!(p.published_at.to_rfc3339(), "2026-12-20T15:00:06+00:00");
}

#[test]
fn reads_rss_and_skips_links_that_are_not_https() {
    let posts = parse_feed(RSS.as_bytes()).expect("parses");
    assert_eq!(posts.len(), 1);
    assert_eq!(posts[0].external_id, "news-1");
    assert_eq!(posts[0].title.as_deref(), Some("A new model ships"));
    assert_eq!(posts[0].url, "https://example.com/news/model");
}

#[test]
fn a_page_that_is_not_a_feed_is_an_error() {
    assert!(parse_feed(b"<html><body>hi</body></html>").is_err());
}

#[test]
fn reads_a_bluesky_authors_own_posts_only() {
    let posts = parse_bluesky(BLUESKY.as_bytes(), "someone.bsky.social").expect("parses");
    assert_eq!(posts.len(), 1);
    let p = &posts[0];
    assert_eq!(p.text.as_deref(), Some("Hello from Bluesky"));
    assert_eq!(p.url, "https://bsky.app/profile/someone.bsky.social/post/3kxyz");
    assert_eq!(p.likes, Some(42));
    assert_eq!(p.replies, Some(7));
}

#[test]
fn query_values_are_encoded() {
    assert_eq!(urlencode("a b/c?d"), "a%20b%2Fc%3Fd");
}

/// Reads real feeds over the network: `cargo test -p quips --all-features -- --ignored live_`.
#[tokio::test]
#[ignore = "reads the real sites"]
async fn live_feeds_read() {
    use crate::domain::sources::{DueSource, SourceClient};
    let client = HttpSourceClient::new().expect("client");
    let mut read = 0;
    for (platform, feed_ref) in [
        ("youtube", "UCtinbF-Q-fVthA0qrFQTgXQ"),
        ("youtube", "UCX6OQ3DkcsbYNE6H8uQQuVA"),
        ("rss", "https://openai.com/news/rss.xml"),
        ("rss", "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml"),
        ("bluesky", "barackobama.bsky.social"),
    ] {
        let source = DueSource {
            profile_id: uuid::Uuid::now_v7(),
            platform: platform.into(),
            feed_ref: feed_ref.into(),
            fail_count: 0,
        };
        let posts = match client.fetch(&source).await {
            Ok(posts) => posts,
            Err(error) => {
                println!("{platform} {feed_ref} FAILED: {error}");
                continue;
            }
        };
        read += usize::from(!posts.is_empty());
        for post in posts.iter().take(2) {
            println!(
                "{platform} {} | {} | {}",
                post.published_at,
                post.title.as_deref().or(post.text.as_deref()).unwrap_or(""),
                post.url
            );
        }
    }
    assert!(read > 0, "no feed could be read");
}

/// Turns saved raw feeds into the feed API's own JSON with the real parsers,
/// labels and quip text, for the Quips lab page: set `QUIPS_LAB_RAW` to a
/// folder holding `manifest.tsv` (slug, name, platform, topic, home url) and
/// `<slug>.xml`, then run with `--ignored lab_`.
#[test]
#[ignore = "writes the lab's sample feed"]
fn lab_feed_from_saved_feeds() {
    use crate::domain::{
        models::{
            Origin, Quip, QuipAuthor, QuipPage, SourceLabel, SourceTopic, platform_name,
            source_label_text,
        },
        sources::{body_for, quip_id_at},
    };
    let Ok(dir) = std::env::var("QUIPS_LAB_RAW") else {
        return;
    };
    let dir = std::path::PathBuf::from(dir);
    let manifest = std::fs::read_to_string(dir.join("manifest.tsv")).expect("manifest");
    let now = chrono::Utc::now();
    let mut quips = Vec::new();
    for line in manifest.lines().filter(|l| !l.trim().is_empty()) {
        let cols: Vec<&str> = line.split('\t').collect();
        let [slug, name, platform, topic, home] = cols[..] else {
            panic!("bad manifest line {line}");
        };
        let Ok(raw) = std::fs::read(dir.join(format!("{slug}.xml"))) else {
            continue;
        };
        let posts = match parse_feed(&raw) {
            Ok(posts) => posts,
            Err(error) => {
                println!("{slug}: {error}");
                continue;
            }
        };
        let author = QuipAuthor {
            profile_id: uuid::Uuid::now_v7(),
            handle: format!("feed_{slug}"),
            name: format!(
                "{name} · {} feed",
                if platform == "rss" { "Web" } else { platform_name(platform) }
            ),
            avatar_url: None,
            avatar_file_id: None,
            official: false,
            source: Some(SourceLabel {
                platform: platform.into(),
                platform_name: platform_name(platform).into(),
                person_name: name.into(),
                label: source_label_text(platform, name),
                home_url: home.into(),
                topic: SourceTopic::parse(topic).expect("topic"),
            }),
        };
        let mut sorted = posts;
        sorted.sort_by(|a, b| b.published_at.cmp(&a.published_at));
        for post in sorted.into_iter().take(2) {
            let id = quip_id_at(post.published_at, now);
            quips.push(Quip {
                id,
                parent_id: None,
                body: body_for(&post),
                created_at: post.published_at.min(now),
                author: author.clone(),
                like_count: 0,
                reply_count: 0,
                liked_by_me: false,
                is_mine: false,
                repost_count: 0,
                reposted_by_me: false,
                media: Vec::new(),
                quote: None,
                reposted_by: None,
                pinned: false,
                origin: Some(Origin {
                    url: post.url.clone(),
                    title: post.title.clone(),
                    preview_image_url: post.preview_image_url.clone(),
                    published_at: post.published_at,
                    likes: post.likes,
                    replies: post.replies,
                    views: post.views,
                }),
                cursor: id,
            });
        }
    }
    quips.sort_by(|a, b| b.id.cmp(&a.id));
    let page = QuipPage {
        quips,
        next_cursor: None,
        next_source_cursor: None,
    };
    let out = dir.join("../feed.json");
    std::fs::write(&out, serde_json::to_string_pretty(&page).expect("json")).expect("write");
    println!("wrote {} quips to {}", page.quips.len(), out.display());
}
