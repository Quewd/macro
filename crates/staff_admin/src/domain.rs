//! Domain layer: models, ports (trait interfaces), and service implementation.

pub mod models;
pub mod ports;
pub mod service;

#[cfg(test)]
pub(crate) mod fakes;
