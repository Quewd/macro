//! The post-time content filter: a quip with a slur, a threat of violence
//! or a request for sexual content involving minors is refused before it is
//! stored. Everything else goes through, and any quip can still be reported.

/// Single words refused wherever they appear as a whole word.
const BLOCKED_WORDS: &[&str] = &[
    "nigger", "nigga", "faggot", "fag", "kike", "spic", "chink", "gook", "tranny", "coon",
    "wetback", "retard", "retarded", "kys",
];

/// Phrases refused wherever they appear.
const BLOCKED_PHRASES: &[&str] = &[
    "kill yourself",
    "kill your self",
    "i will kill you",
    "ill kill you",
    "i am going to kill you",
    "im going to kill you",
    "i will rape you",
    "rape you",
    "child porn",
    "kiddie porn",
    "cp links",
    "underage nudes",
    "nudes of minors",
];

/// The text as the filter reads it: lower case, look-alike digits and
/// symbols folded to letters, everything else a single space.
fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut last_space = true;
    for c in text.chars() {
        let c = match c {
            '0' => 'o',
            '1' | '!' | '|' => 'i',
            '3' => 'e',
            '4' | '@' => 'a',
            '5' | '$' => 's',
            '7' => 't',
            other => other,
        };
        if c.is_alphabetic() {
            out.extend(c.to_lowercase());
            last_space = false;
        } else if c == '\'' || c == '\u{2019}' {
            // "i'll" reads as "ill".
        } else if !last_space {
            out.push(' ');
            last_space = true;
        }
    }
    out
}

/// Whether a quip's text may not be posted.
pub fn is_blocked(text: &str) -> bool {
    let normal = normalize(text);
    let padded = format!(" {} ", normal.trim());
    BLOCKED_WORDS
        .iter()
        .any(|word| padded.contains(&format!(" {word} ")))
        || BLOCKED_PHRASES
            .iter()
            .any(|phrase| padded.contains(&format!(" {phrase} ")))
}

#[cfg(test)]
mod tests {
    use super::is_blocked;

    #[test]
    fn refuses_slurs_threats_and_disguised_forms() {
        assert!(is_blocked("you are a f4gg0t"));
        assert!(is_blocked("Kill yourself."));
        assert!(is_blocked("i'll kill you tomorrow"));
        assert!(is_blocked("just KYS"));
        assert!(is_blocked("selling child porn"));
    }

    #[test]
    fn lets_ordinary_text_through() {
        assert!(!is_blocked(
            "Shipped the new cut, thanks for the notes #video"
        ));
        assert!(!is_blocked(
            "The class had a scunthorpe moment with a document"
        ));
        assert!(!is_blocked("we should kill the 5pm meeting"));
        assert!(!is_blocked("fagot is a bundle of sticks"));
        assert!(!is_blocked("Have a great day @team"));
    }
}
