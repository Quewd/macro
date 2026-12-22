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
