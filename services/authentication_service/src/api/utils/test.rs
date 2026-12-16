use super::app_url;

#[test]
fn the_app_is_under_app_on_its_origin() {
    for origin in ["https://app.example.test", "https://app.example.test/"] {
        assert_eq!(
            app_url(origin).unwrap().as_str(),
            "https://app.example.test/app"
        );
    }
}
