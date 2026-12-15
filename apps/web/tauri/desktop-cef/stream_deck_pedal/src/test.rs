use super::*;
use std::collections::VecDeque;

/// One attempt to connect: refused, or a pedal with the reads it answers.
type Attempt = Result<Vec<Vec<u8>>, Status>;

struct Script(VecDeque<Attempt>);
struct Reads(VecDeque<Vec<u8>>);

impl Pedals for Script {
    type Pedal = Reads;
    fn connect(&mut self) -> Result<Reads, Status> {
        self.0
            .pop_front()
            .unwrap_or(Err(Status::Missing))
            .map(|reads| Reads(reads.into()))
    }
}

impl Pedal for Reads {
    /// Runs out as an unplugged pedal does.
    fn presses(&mut self, _: Duration) -> Option<Vec<u8>> {
        self.0.pop_front()
    }
}

/// Follows `attempts` one after the other, then stops.
fn events(attempts: Vec<Attempt>) -> Vec<Event> {
    let mut left = attempts.len();
    let mut seen = Vec::new();
    follow(
        Script(attempts.into()),
        |pause| {
            if !pause.is_zero() {
                left -= 1;
            }
            left > 0
        },
        |event| seen.push(event),
    );
    seen
}

#[test]
fn reports_each_press_in_order() {
    assert_eq!(
        events(vec![Ok(vec![vec![0], vec![], vec![1, 2]])]),
        [
            Event::Status(Status::Connected),
            Event::Press(0),
            Event::Press(1),
            Event::Press(2),
            Event::Status(Status::Missing),
        ]
    );
}

#[test]
fn comes_back_after_it_is_unplugged_and_plugged_in_again() {
    assert_eq!(
        events(vec![
            Ok(vec![vec![0]]),
            Err(Status::Missing),
            Ok(vec![vec![2]]),
        ]),
        [
            Event::Status(Status::Connected),
            Event::Press(0),
            Event::Status(Status::Missing),
            Event::Status(Status::Connected),
            Event::Press(2),
            Event::Status(Status::Missing),
        ]
    );
}

#[test]
fn says_once_that_another_app_holds_it_and_connects_when_it_lets_go() {
    assert_eq!(
        events(vec![
            Err(Status::Busy),
            Err(Status::Busy),
            Err(Status::Busy),
            Ok(vec![]),
        ]),
        [
            Event::Status(Status::Busy),
            Event::Status(Status::Connected),
            Event::Status(Status::Missing),
        ]
    );
}

#[test]
fn a_press_after_the_stop_is_not_reported() {
    let mut seen = Vec::new();
    follow(
        Script(VecDeque::from([Ok(vec![vec![1]])])),
        |_| false,
        |event| seen.push(event),
    );
    assert_eq!(seen, [Event::Status(Status::Connected)]);
}

/// With no pedal on this machine the real source must say so, not fail.
#[test]
fn usb_without_a_pedal_is_missing() {
    let status = Elgato::default().connect().err();
    assert!(
        matches!(status, None | Some(Status::Missing | Status::Busy)),
        "{status:?}"
    );
}
