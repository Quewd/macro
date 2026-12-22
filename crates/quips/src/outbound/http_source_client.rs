//! Reads source feeds from their sites over public, free, official routes:
//! YouTube channel feeds, Bluesky's public API, and RSS or Atom feeds. Never
//! a scraped page and never a signed-in session. X needs its paid API, which
//! is not set up, so X sources answer "not set up".

#[cfg(test)]
mod test;

use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::Deserialize;

use crate::domain::sources::{DueSource, FetchError, FetchedPost, Presence, SourceClient, StoredPost};

use super::feed_xml::{self, Element};

/// Who we are to the sites.
const USER_AGENT: &str = "QuewdFeeds/1.0 (+https://quewd.com)";
const TIMEOUT: Duration = Duration::from_secs(15);
/// Largest feed read; anything bigger is refused.
const MAX_BYTES: usize = 3 * 1024 * 1024;
const YOUTUBE_FEED: &str = "https://www.youtube.com/feeds/videos.xml?channel_id=";
const YOUTUBE_OEMBED: &str = "https://www.youtube.com/oembed?format=json&url=";
const BLUESKY_API: &str = "https://public.api.bsky.app/xrpc";

/// The sites over HTTP.
pub struct HttpSourceClient {
    http: reqwest::Client,
}

impl HttpSourceClient {
    /// Build the client.
    pub fn new() -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(TIMEOUT)
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()?;
        Ok(Self { http })
    }

    async fn get(&self, url: &str) -> Result<(reqwest::StatusCode, Vec<u8>), FetchError> {
        let response = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|e| FetchError::Failed(format!("request failed: {}", e.without_url())))?;
        let status = response.status();
        if response
            .content_length()
            .is_some_and(|n| n as usize > MAX_BYTES)
        {
            return Err(FetchError::Failed("response too large".into()));
        }
        let bytes = response
            .bytes()
            .await
            .map_err(|e| FetchError::Failed(format!("read failed: {}", e.without_url())))?;
        if bytes.len() > MAX_BYTES {
            return Err(FetchError::Failed("response too large".into()));
        }
        Ok((status, bytes.to_vec()))
    }

    async fn get_ok(&self, url: &str) -> Result<Vec<u8>, FetchError> {
        let (status, body) = self.get(url).await?;
        if !status.is_success() {
            return Err(FetchError::Failed(format!("answered {status}")));
        }
        Ok(body)
    }

    async fn status(&self, url: &str) -> Presence {
        match self.http.get(url).send().await {
            Ok(r) if r.status().is_success() => Presence::Present,
            Ok(r) if matches!(r.status().as_u16(), 401 | 403 | 404 | 410) => Presence::Gone,
            _ => Presence::Unknown,
        }
    }
}

impl SourceClient for HttpSourceClient {
    async fn fetch(&self, source: &DueSource) -> Result<Vec<FetchedPost>, FetchError> {
        match source.platform.as_str() {
            "youtube" => {
                let body = self
                    .get_ok(&format!("{YOUTUBE_FEED}{}", urlencode(&source.feed_ref)))
                    .await?;
                parse_feed(&body)
            }
            "rss" => {
                if !source.feed_ref.starts_with("https://") {
                    return Err(FetchError::Failed("feed address must be https".into()));
                }
                let body = self.get_ok(&source.feed_ref).await?;
                parse_feed(&body)
            }
            "bluesky" => {
                let url = format!(
                    "{BLUESKY_API}/app.bsky.feed.getAuthorFeed?actor={}&filter=posts_no_replies&limit=30",
                    urlencode(&source.feed_ref)
                );
                let body = self.get_ok(&url).await?;
                parse_bluesky(&body, &source.feed_ref)
            }
            "x" => Err(FetchError::NotConfigured("the paid X API")),
            _ => Err(FetchError::NotConfigured("this platform")),
        }
    }

    async fn presence(&self, post: &StoredPost) -> Presence {
        match post.platform.as_str() {
            // YouTube's oEmbed says 401/403/404 for a deleted or private video.
            "youtube" => {
                self.status(&format!("{YOUTUBE_OEMBED}{}", urlencode(&post.url)))
                    .await
            }
            "bluesky" => {
                let url = format!(
                    "{BLUESKY_API}/app.bsky.feed.getPosts?uris={}",
                    urlencode(&post.external_id)
                );
                match self.get(&url).await {
                    Ok((status, body)) if status.is_success() => {
                        match serde_json::from_slice::<BskyPosts>(&body) {
                            Ok(found) if found.posts.is_empty() => Presence::Gone,
                            Ok(_) => Presence::Present,
                            Err(_) => Presence::Unknown,
                        }
                    }
                    _ => Presence::Unknown,
                }
            }
            "rss" if post.url.starts_with("https://") => self.status(&post.url).await,
            _ => Presence::Unknown,
        }
    }
}

/// Percent-encode a query value.
fn urlencode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for b in value.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn parse_time(text: &str) -> Option<DateTime<Utc>> {
    let text = text.trim();
    DateTime::parse_from_rfc3339(text)
        .or_else(|_| DateTime::parse_from_rfc2822(text))
        .ok()
        .map(|t| t.with_timezone(&Utc))
}

fn https(url: &str) -> Option<String> {
    let url = url.trim();
    url.starts_with("https://").then(|| url.to_string())
}

/// Posts in a YouTube channel feed, an Atom feed or an RSS 2.0 feed.
pub fn parse_feed(body: &[u8]) -> Result<Vec<FetchedPost>, FetchError> {
    let text = String::from_utf8_lossy(body);
    let root = feed_xml::parse(&text).map_err(|e| FetchError::Failed(e.to_string()))?;
    let entries: Vec<&Element> = match root.name.as_str() {
        "feed" => root.all("entry").collect(),
        "rss" => root
            .child("channel")
            .map(|c| c.all("item").collect())
            .unwrap_or_default(),
        // RSS 1.0 (RDF): items sit next to the channel.
        "RDF" => root.all("item").collect(),
        other => return Err(FetchError::Failed(format!("not a feed: <{other}>"))),
    };
    Ok(entries.into_iter().filter_map(entry_post).collect())
}

fn entry_post(entry: &Element) -> Option<FetchedPost> {
    let video_id = entry.child_text("videoId");
    let url = match video_id {
        Some(id) => Some(format!("https://www.youtube.com/watch?v={id}")),
        None => entry
            .all("link")
            .find(|l| matches!(l.attribute("rel"), None | Some("alternate")))
            .and_then(|l| l.attribute("href").map(str::to_string).or_else(|| Some(l.text.clone())))
            .and_then(|u| https(&u)),
    }?;
    let external_id = video_id
        .map(str::to_string)
        .or_else(|| entry.child_text("id").map(str::to_string))
        .or_else(|| entry.child_text("guid").map(str::to_string))
        .unwrap_or_else(|| url.clone());
    let published_at = ["published", "pubDate", "date", "updated"]
        .iter()
        .find_map(|name| entry.child_text(name).and_then(parse_time))?;
    let title = entry
        .child_text("title")
        .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|t| !t.is_empty());
    let preview_image_url = entry
        .find("thumbnail")
        .and_then(|t| t.attribute("url"))
        .and_then(https);
    let views = entry
        .find("statistics")
        .and_then(|s| s.attribute("views"))
        .and_then(|v| v.parse().ok());
    Some(FetchedPost {
        external_id: external_id.chars().take(300).collect(),
        url,
        text: None,
        title,
        preview_image_url,
        published_at,
        likes: None,
        replies: None,
        views,
    })
}

#[derive(Deserialize)]
struct BskyFeed {
    feed: Vec<BskyFeedItem>,
}

#[derive(Deserialize)]
struct BskyFeedItem {
    post: BskyPost,
    /// Set on a repost: someone else's post, so it is left out.
    reason: Option<serde_json::Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BskyPost {
    uri: String,
    record: BskyRecord,
    like_count: Option<i64>,
    reply_count: Option<i64>,
    embed: Option<BskyEmbed>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BskyRecord {
    #[serde(default)]
    text: String,
    created_at: String,
}

#[derive(Deserialize)]
struct BskyEmbed {
    #[serde(default)]
    images: Vec<BskyImage>,
}

#[derive(Deserialize)]
struct BskyImage {
    thumb: Option<String>,
}

#[derive(Deserialize)]
struct BskyPosts {
    posts: Vec<serde_json::Value>,
}

/// A Bluesky author's own posts (no reposts, no replies).
pub fn parse_bluesky(body: &[u8], handle: &str) -> Result<Vec<FetchedPost>, FetchError> {
    let feed: BskyFeed =
        serde_json::from_slice(body).map_err(|e| FetchError::Failed(format!("bad answer: {e}")))?;
    Ok(feed
        .feed
        .into_iter()
        .filter(|item| item.reason.is_none())
        .filter_map(|item| {
            let post = item.post;
            let rkey = post.uri.rsplit('/').next()?.to_string();
            Some(FetchedPost {
                url: format!("https://bsky.app/profile/{handle}/post/{rkey}"),
                external_id: post.uri,
                text: Some(post.record.text),
                title: None,
                preview_image_url: post
                    .embed
                    .and_then(|e| e.images.into_iter().find_map(|i| i.thumb))
                    .and_then(|u| https(&u)),
                published_at: parse_time(&post.record.created_at)?,
                likes: post.like_count,
                replies: post.reply_count,
                views: None,
            })
        })
        .collect())
}
