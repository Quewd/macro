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
                // Some builds go straight to the code screen (reviewer fast path); others ask for a password first.
                let codeScreen = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "6-digit code")).element(boundBy: 0)
                for _ in 0..<4 {
                    let el = app.buttons["Continue"]
                    if el.waitForExistence(timeout: 10) { press(el) }
                    if app.secureTextFields.element(boundBy: 0).waitForExistence(timeout: 4) || codeScreen.exists { break }
                }
            }
            shot("05-password-step")
            // The review account signs in with the emailed 6-digit code, not a password.
            if app.buttons["Email me a code instead"].exists { press(app.buttons["Email me a code instead"]) }
            sleep(6)
            shot("05b-code-entry")
            dump("tree-code-entry")
            app.typeText(code)
            sleep(15)
            shot("06-after-code")
        }
        if app.buttons["Later"].exists { press(app.buttons["Later"]); sleep(3) }
        shot("07-home")
        func go(_ label: String, _ name: String) {
            for _ in 0..<3 {
                if app.buttons[label].waitForExistence(timeout: 8) { press(app.buttons[label]) }
                sleep(5)
                shot(name)
                break
            }
        }
        func byLabel(_ l: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", l)).element(boundBy: 0) }
        /// Presses the element labelled `l` until an element labelled `expect` shows (first web taps are often dropped).
        func pressLbl(_ l: String, expect: String, _ shotName: String) {
            for _ in 0..<4 {
                let el = byLabel(l)
                if el.waitForExistence(timeout: 12) { press(el) }
                sleep(3)
                if byLabel(expect).exists { break }
            }
            sleep(2)
            shot(shotName)
            try? app.debugDescription.write(toFile: "\(scratch)/tree-\(shotName).txt", atomically: true, encoding: .utf8)
            XCTAssertTrue(byLabel(expect).exists, "\(expect) never appeared after \(l)")
        }
        pressLbl("More views", expect: "Customize dock", "11-more")
        // Assets is in the More views drawer (labels on its rows work).
        pressLbl("Assets", expect: "Recent", "08-assets")
        pressLbl("More views", expect: "Customize dock", "11b-more-again")
        pressLbl("Profile", expect: "Profile, web dialog", "12-profile-sheet")
        // Sheet rows are all labelled "close" (a11y gap), so press Settings by position.
        for _ in 0..<4 {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.71)).press(forDuration: 0.25)
            sleep(4)
            if !byLabel("Profile, web dialog").exists { break }
        }
        shot("13-settings")
        pressLbl("Account", expect: "Delete account", "14-account")
        shot("14-account")
        // Delete account lives at the bottom of Account; scroll to it. NEVER press the hold button.
        let delBtn = app.buttons["Delete account"]
        for _ in 0..<6 where !delBtn.exists || !delBtn.isHittable { app.swipeUp(); sleep(1) }
        shot("15-account-delete-row")
        for _ in 0..<4 {
            press(delBtn); sleep(3)
            if app.buttons["Continue"].exists { break }
        }
        shot("16-delete-dialog-1")
        for _ in 0..<4 {
            press(app.buttons["Continue"]); sleep(3)
            if byLabel("Hold to delete my account").exists { break }
        }
        shot("17-delete-confirm-hold-screen")
        XCTAssertTrue(byLabel("Hold to delete my account").exists, "confirmation screen not reached")
        // Back out without confirming.
        for _ in 0..<4 {
            press(app.buttons["Cancel"]); sleep(2)
            if !byLabel("Hold to delete my account").exists { break }
        }
        shot("18-cancelled")
        // Persistence: kill and relaunch, must still be signed in.
        app.terminate()
        app.launch()
        sleep(12)
        shot("10-relaunch-still-signed-in")
        try? app.debugDescription.write(toFile: "\(scratch)/tree-relaunch.txt", atomically: true, encoding: .utf8)
    }

    /// A reviewer taps the bottom dock first: each tab must open on the FIRST plain tap (no retries).
    /// Needs the app already signed in (run testSignInAndTour first).
    func testDockTabsOpenOnFirstTap() {
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.launch()
        sleep(8)
        func firstTap(_ label: String, expectNav: String) {
            let el = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).element(boundBy: 0)
            XCTAssertTrue(el.waitForExistence(timeout: 12), "missing dock tab \(label)")
            el.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            sleep(4)
            shot("20-dock-\(label)")
            try? app.debugDescription.write(toFile: "\(proof)/dock-tree-\(label).txt", atomically: true, encoding: .utf8)
            let ok = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", expectNav)).firstMatch.exists
            XCTAssertTrue(ok, "tapping \(label) once did not open (expected \(expectNav))")
        }
        firstTap("Quips", expectNav: "Quips")
        // The dock tab labelled "quewd" is the Tasks view (its add button reads "Quew"); Assets lives in More views.
        firstTap("quewd", expectNav: "Quew")
    }

    /// App Store screenshots: signs in if needed, then captures Home, Assets, Explore, Quips and Chat.
    /// Writes <PROOF_DIR>/<SHOT_PREFIX>-<n>-<name>.png. Run after the status bar override and a Recents check.
    func testStoreScreenshots() {
        XCTAssertFalse(code.isEmpty, "REVIEWER_CODE not provided")
        let prefix = ProcessInfo.processInfo.environment["SHOT_PREFIX"] ?? "shot"
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.terminate()
        app.launch()
        sleep(8)
        if app.buttons["Sign in"].waitForExistence(timeout: 6) {
            pressUntil("Sign in", expect: app.buttons["Continue with email"])
            pressUntil("Continue with email", expect: app.textFields.element(boundBy: 0))
            let field = app.textFields.element(boundBy: 0)
            press(field)
            field.typeText(email)
            let codeScreen = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "6-digit code")).element(boundBy: 0)
            for _ in 0..<4 {
                let el = app.buttons["Continue"]
                if el.waitForExistence(timeout: 10) { press(el) }
                if app.secureTextFields.element(boundBy: 0).waitForExistence(timeout: 4) || codeScreen.exists { break }
            }
            if app.buttons["Email me a code instead"].exists { press(app.buttons["Email me a code instead"]) }
            sleep(6)
            app.typeText(code)
            sleep(15)
        }
        if app.buttons["Later"].exists { press(app.buttons["Later"]); sleep(3) }
        func byLabel(_ l: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", l)).element(boundBy: 0) }
        func open(_ l: String, expect: String) {
            for _ in 0..<4 {
                let el = byLabel(l)
                if el.waitForExistence(timeout: 12) { press(el) }
                sleep(3)
                if byLabel(expect).exists || app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", expect)).firstMatch.exists { return }
            }
            dump("store-tree-\(l)")
            XCTFail("\(l) never showed \(expect)")
        }
        sleep(6)
        // The first Home load right after sign-in can fail; retry before capturing.
        for _ in 0..<3 where byLabel("Try again").exists { press(byLabel("Try again")); sleep(8) }
        if byLabel("Try again").exists { app.terminate(); app.launch(); sleep(15) }
        shot("\(prefix)-1-home")
        dump("store-tree-home")
        if !app.buttons["Assets"].waitForExistence(timeout: 3) { open("More views", expect: "Customize dock") }
        open("Assets", expect: "Recent")
        sleep(12)
        shot("\(prefix)-2-assets")
        dump("store-tree-assets")
        open("Explore", expect: "Explore")
        sleep(8)
        shot("\(prefix)-3-explore")
        open("Quips", expect: "Search Quips")
        sleep(4)
        shot("\(prefix)-4-quips")
        open("Chat", expect: "Chat")
        sleep(4)
        shot("\(prefix)-5-chat")
    }

    /// Opens More views, then the Agents (iQ) view, asks PROMPT and waits for the reply.
    func testAskAgent() {
        let prompt = ProcessInfo.processInfo.environment["PROMPT"] ?? ""
        XCTAssertFalse(prompt.isEmpty)
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.launch()
        sleep(10)
        func byLabel(_ l: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", l)).element(boundBy: 0) }
        for _ in 0..<4 {
            press(byLabel("More views")); sleep(3)
            if byLabel("Customize dock").exists { break }
        }
        shot("agent-drawer")
        dump("tree-agent-drawer")
        let ag = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label == %@ OR label == %@", "Agents", "iQ", "Agent")).element(boundBy: 0)
        XCTAssertTrue(ag.waitForExistence(timeout: 5), "no Agents entry")
        press(ag); sleep(6)
        shot("agent-open")
        dump("tree-agent-open")
        if ProcessInfo.processInfo.environment["OPEN_ONLY"] != nil {
            if ProcessInfo.processInfo.environment["NEW_CHAT"] == nil {
                let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Agent Session")).element(boundBy: 0)
                press(row); sleep(8)
            }
            shot("agent-session-a"); dump("tree-agent-session-a")
            let box = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@", "Message ", "Reply to iQ", "Ask anything")).element(boundBy: 0)
            XCTAssertTrue(box.waitForExistence(timeout: 8), "no composer")
            press(box); sleep(2)
            shot("agent-box-tap1")
            if !app.keyboards.element.exists { press(box); sleep(2); shot("agent-box-tap2") }
            app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 120))
            app.typeText(prompt); sleep(1)
            shot("agent-session-typed")
            let snd = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "send")).element(boundBy: 0)
            XCTAssertTrue(snd.waitForExistence(timeout: 5), "no send")
            for i in 0..<4 {
                press(snd); sleep(4)
                shot("agent-send-\(i)")
                if app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Before you use AI")).firstMatch.exists { dump("tree-consent"); break }
                if !app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", String(prompt.prefix(12)))).firstMatch.exists { break }
            }
            let agree = app.buttons["Agree and continue"]
            if agree.waitForExistence(timeout: 5) { press(agree); sleep(3); shot("agent-after-agree") }
            sleep(45)
            shot("agent-session-after"); dump("tree-agent-session-after")
            return
        }
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)).tap()
        sleep(2)
        app.typeText(prompt)
        sleep(1)
        shot("agent-typed")
        let send = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "send")).element(boundBy: 0)
        if send.waitForExistence(timeout: 5) { send.tap() } else { app.typeText("\n") }
        sleep(60)
        shot("agent-after")
        dump("tree-agent-after")
    }

    /// Explore: taps the dock chevron (More views) and dumps the drawer.
    func testDumpMoreDrawer() {
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.launch()
        sleep(10)
        let more = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "More views")).element(boundBy: 0)
        more.press(forDuration: 0.1)
        sleep(3)
        shot("more-drawer-a")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.6, dy: 0.94)).press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.94)))
        sleep(3)
        shot("more-drawer")
        dump("tree-more-drawer")
    }

    /// Posts one message in the Quewd Support channel (PROMPT env) and waits for the agent's reply.
    func testAskInSupportChannel() {
        let prompt = ProcessInfo.processInfo.environment["PROMPT"] ?? ""
        XCTAssertFalse(prompt.isEmpty)
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.launch()
        sleep(10)
        func byLabel(_ l: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", l)).element(boundBy: 0) }
        let chat = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Chat")).element(boundBy: 0)
        XCTAssertTrue(chat.waitForExistence(timeout: 15))
        chat.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(5)
        let ch = byLabel("Quewd Support")
        XCTAssertTrue(ch.waitForExistence(timeout: 10))
        ch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(6)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.87)).tap()
        sleep(2)
        app.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 90))
        app.typeText(prompt)
        sleep(1)
        shot("ask-typed")
        let send = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "send")).element(boundBy: 0)
        XCTAssertTrue(send.waitForExistence(timeout: 5), "no Send button")
        send.tap()
        sleep(75)
        shot("ask-after")
        dump("tree-ask-after")
    }

    /// Explore: opens the Quewd Support channel in Chat and dumps it (to find how to talk to iQ).
    func testDumpSupportChannel() {
        app = XCUIApplication(bundleIdentifier: "com.quewd.mobile")
        app.launch()
        sleep(10)
        func byLabel(_ l: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", l)).element(boundBy: 0) }
        let chat = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Chat")).element(boundBy: 0)
        XCTAssertTrue(chat.waitForExistence(timeout: 15))
        chat.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(5)
        let ch = byLabel("Quewd Support")
        XCTAssertTrue(ch.waitForExistence(timeout: 10))
        ch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(6)
        shot("support-channel")
        dump("tree-support-channel")
    }
}
