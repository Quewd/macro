//! The real pedal, over USB.

use std::{sync::Arc, time::Duration};

use elgato_streamdeck::{
    DeviceStateReader, DeviceStateUpdate, StreamDeck, StreamDeckError, info::Kind, list_devices,
    new_hidapi, refresh_device_list,
};

use hidapi::HidApi;

use crate::{Pedal, Pedals, Status};

/// IOKit's `kIOReturnNotPermitted`, as hidapi writes it in its message.
const NOT_PERMITTED: &str = "0xE00002E2";

/// The pedals on this Mac's USB ports. Opening one takes it for this app
/// alone, so a press never also runs an action in Elgato's app.
#[derive(Default)]
pub struct Elgato {
    usb: Option<HidApi>,
}

impl Pedals for Elgato {
    type Pedal = ElgatoPedal;

    fn connect(&mut self) -> Result<ElgatoPedal, Status> {
        if self.usb.is_none() {
            self.usb = new_hidapi().ok();
        }
        let usb = self.usb.as_mut().ok_or(Status::Missing)?;
        refresh_device_list(usb).map_err(|_| Status::Missing)?;
        let (kind, serial) = list_devices(usb)
            .into_iter()
            .find(|(kind, _)| *kind == Kind::Pedal)
            .ok_or(Status::Missing)?;
        let device = StreamDeck::connect(usb, kind, &serial).map_err(|error| refusal(&error))?;
        #[expect(
            clippy::arc_with_non_send_sync,
            reason = "`get_reader` takes an `Arc`; the pedal stays on one thread"
        )]
        let device = Arc::new(device);
        Ok(ElgatoPedal {
            reader: device.get_reader(),
        })
    }
}

fn refusal(error: &StreamDeckError) -> Status {
    if error.to_string().contains(NOT_PERMITTED) {
        Status::Denied
    } else {
        Status::Busy
    }
}

pub struct ElgatoPedal {
    reader: Arc<DeviceStateReader>,
}

impl Pedal for ElgatoPedal {
    fn presses(&mut self, timeout: Duration) -> Option<Vec<u8>> {
        let updates = match self.reader.read(Some(timeout)) {
            Ok(updates) => updates,
            // One garbled report is not an unplugged pedal.
            Err(StreamDeckError::BadData) => return Some(Vec::new()),
            Err(_) => return None,
        };
        Some(
            updates
                .into_iter()
                .filter_map(|update| match update {
                    DeviceStateUpdate::ButtonDown(key) => Some(key),
                    _ => None,
                })
                .collect(),
        )
    }
}
