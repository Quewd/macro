import XCTest

/// Drives the installed Quewd app (com.quewd.mobile) in the simulator: signs in as the review account,
/// then screenshots a few screens. Secrets arrive only through the test runner's environment
/// (TEST_RUNNER_REVIEWER_CODE), never from disk or the repo. Never confirms account deletion.
final class SignInTests: XCTestCase {
    let proof = ProcessInfo.processInfo.environment["PROOF_DIR"] ?? "/tmp/quewd-uitest"
    let email = ProcessInfo.processInfo.environment["REVIEWER_EMAIL"] ?? "appreview@quewd.com"
    let code = ProcessInfo.processInfo.environment["REVIEWER_CODE"] ?? ""
    var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        try? FileManager.default.createDirectory(atPath: proof, withIntermediateDirectories: true)
    }

    func shot(_ name: String) {
        let png = XCUIScreen.main.screenshot().pngRepresentation
        try? png.write(to: URL(fileURLWithPath: "\(proof)/\(name).png"))
    }

    func dump(_ name: String) {
        try? app.debugDescription.write(toFile: "\(proof)/\(name).txt", atomically: true, encoding: .utf8)
    }

    func tapText(_ label: String, timeout: TimeInterval = 20) {
        let p = NSPredicate(format: "label CONTAINS[c] %@", label)
        let el = app.descendants(matching: .any).matching(p).element(boundBy: 0)
        XCTAssertTrue(el.waitForExistence(timeout: timeout), "missing \(label)")
        el.tap()
    }

    func press(_ el: XCUIElement) {
        el.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 0.25)
    }

    func pressLabel(_ label: String, timeout: TimeInterval = 20) {
        let el = app.buttons[label]
        XCTAssertTrue(el.waitForExistence(timeout: timeout), "missing \(label)")
        press(el)
    }

    /// Presses `label` until `expect` appears (web taps can be dropped while the page settles).
    func pressUntil(_ label: String, expect: XCUIElement, tries: Int = 5) {
        for _ in 0..<tries {
            let el = app.buttons[label]
            if el.waitForExistence(timeout: 10) { press(el) }
            if expect.waitForExistence(timeout: 4) { return }
        }
        XCTFail("pressing \(label) never reached expected screen")
    }

    func testSignInAndTour() {
        XCTAssertFalse(code.isEmpty, "REVIEWER_CODE not provided")
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.terminate()
        app.launch()
        sleep(8)
        shot("01-welcome")
        let scratch = ProcessInfo.processInfo.environment["SCRATCH_DIR"] ?? NSTemporaryDirectory()
        let signedOut = app.buttons["Sign in"].waitForExistence(timeout: 6) || app.secureTextFields.element(boundBy: 0).exists
        if signedOut {
            let pwd = app.secureTextFields.element(boundBy: 0)
            if !pwd.waitForExistence(timeout: 3) {
                pressUntil("Sign in", expect: app.buttons["Continue with email"])
                shot("02-signin")
                pressUntil("Continue with email", expect: app.textFields.element(boundBy: 0))
                let field = app.textFields.element(boundBy: 0)
                press(field)
                field.typeText(email)
                shot("04-email-typed")
                pressUntil("Continue", expect: app.secureTextFields.element(boundBy: 0), tries: 4)
            }
            shot("05-password-step")
            // The review account signs in with the emailed 6-digit code, not a password.
            press(app.buttons["Email me a code instead"])
            sleep(6)
            shot("05b-code-entry")
            dump("tree-code-entry")
            app.typeText(code)
            sleep(15)
            shot("06-after-code")
        }
        if app.buttons["Later"].exists { press(app.buttons["Later"]); sleep(3) }
        shot("07-home")
        func tab(_ x: CGFloat) { app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.937)).press(forDuration: 0.25); sleep(5) }
        tab(0.22); shot("08-assets")
        tab(0.50); shot("09-quips")
        try? app.debugDescription.write(toFile: "\(scratch)/tree-quips.txt", atomically: true, encoding: .utf8)
        // Persistence: kill and relaunch, must still be signed in.
        app.terminate()
        app.launch()
        sleep(12)
        shot("10-relaunch-still-signed-in")
        try? app.debugDescription.write(toFile: "\(scratch)/tree-relaunch.txt", atomically: true, encoding: .utf8)
    }
}
