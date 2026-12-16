//! Follows an Elgato Stream Deck Pedal: whether it can be read, and which of
//! its three keys was pressed. Plugging it in, pulling it out, and another app
//! letting go of it are noticed without anyone asking again.

use std::time::Duration;

mod elgato;

pub use elgato::Elgato;

/// Whether the pedal can be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// None is plugged in.
    Missing,
    /// One is plugged in, but another app holds it.
    Busy,
    /// One is plugged in, but macOS doesn't let this app read it.
    Denied,
    Connected,
}

/// What [`follow`] reports.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Event {
    /// The status, at the start and at every change.
    Status(Status),
    /// A key went down; 0 is the left one.
    Press(u8),
}

/// Where pedals come from: USB, or a test.
pub trait Pedals {
    type Pedal: Pedal;
    /// Opens the plugged-in pedal, or says why it can't.
    fn connect(&mut self) -> Result<Self::Pedal, Status>;
}

/// An open pedal.
pub trait Pedal {
    /// The keys that went down, waiting up to `timeout` for one. `None` once
    /// the pedal is gone.
    fn presses(&mut self, timeout: Duration) -> Option<Vec<u8>>;
}

/// How long one read waits, so also how soon a stop is noticed.
const READ_TIMEOUT: Duration = Duration::from_millis(250);

/// Reports the pedal's status and presses until `wait` answers `false`.
///
/// `wait` is called with no time between reads, and with the time to pause
/// before the pedal is looked for again.
pub fn follow<P: Pedals>(
    mut pedals: P,
    mut wait: impl FnMut(Duration) -> bool,
    mut report: impl FnMut(Event),
) {
    const RETRY: Duration = Duration::from_secs(1);
    let mut last = None;
    let mut status = |now: Status, report: &mut dyn FnMut(Event)| {
        if last != Some(now) {
            last = Some(now);
            report(Event::Status(now));
        }
    };
    loop {
        match pedals.connect() {
            Ok(mut pedal) => {
                status(Status::Connected, &mut report);
                while let Some(keys) = pedal.presses(READ_TIMEOUT) {
                    if !wait(Duration::ZERO) {
                        return;
                    }
                    for key in keys {
                        report(Event::Press(key));
                    }
                }
                status(Status::Missing, &mut report);
            }
            Err(reason) => status(reason, &mut report),
        }
        if !wait(RETRY) {
            return;
        }
    }
}

#[cfg(test)]
mod test;
