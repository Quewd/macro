use super::attachment;

#[test]
fn a_download_name_cannot_break_the_header() {
    assert_eq!(
        attachment("cut v2.mp4"),
        "attachment; filename=\"cut v2.mp4\"; filename*=UTF-8''cut%20v2.mp4"
    );
    let evil = attachment("a\"; x=\r\n.mp4");
    assert!(!evil.contains('\r') && !evil.contains('\n'));
    assert!(evil.starts_with("attachment; filename=\"a__ x___.mp4\";"));
    assert_eq!(
        attachment(""),
        "attachment; filename=\"video\"; filename*=UTF-8''"
    );
}
