use super::*;

#[test]
fn picks_a_reader_by_kind_mime_then_extension() {
    assert_eq!(
        reader_for("video", Some("video/mp4"), "a.mp4"),
        Reader::Media
    );
    assert_eq!(
        reader_for("document", Some("image/png"), "a.png"),
        Reader::Media
    );
    assert_eq!(reader_for("document", None, "Brief.PDF"), Reader::Pdf);
    assert_eq!(
        reader_for("document", Some("application/pdf"), "x"),
        Reader::Pdf
    );
    assert_eq!(reader_for("document", None, "notes.docx"), Reader::Word);
    assert_eq!(
        reader_for("document", Some("text/plain"), "x"),
        Reader::Text
    );
    assert_eq!(reader_for("document", None, "plan.md"), Reader::Text);
    assert_eq!(
        reader_for("document", Some("application/zip"), "a.zip"),
        Reader::Unsupported
    );
}

#[test]
fn word_xml_keeps_paragraphs_and_drops_tags() {
    let xml = "<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p>\
               <w:p><w:r><w:t>Second</w:t></w:r><w:tab/><w:r><w:t>line</w:t></w:r></w:p></w:body></w:document>";
    assert_eq!(word_xml_text(xml), "Hello & welcome\nSecond\tline\n");
}

#[test]
fn clip_reports_the_full_length_only_when_it_cuts() {
    assert_eq!(clip("short".into(), 10), ("short".into(), None));
    assert_eq!(clip("héllo wörld".into(), 5), ("héllo".into(), Some(11)));
}

#[test]
fn like_patterns_match_literally() {
    assert_eq!(contains_pattern("50%_a\\b"), "%50\\%\\_a\\\\b%");
}

#[test]
fn html_loses_tags_and_keeps_words() {
    assert_eq!(
        strip_html("<p>Hi &amp; <b>bye</b></p>")
            .split_whitespace()
            .collect::<Vec<_>>(),
        ["Hi", "&", "bye"]
    );
}
